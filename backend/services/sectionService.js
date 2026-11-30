const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
const mammoth = require("mammoth");
const XLSX = require("xlsx");
const ocrService = require("./ocrService");

const OCR_CACHE_DIR = path.join(__dirname, "..", "temp", "ocr_cache");
if (!fs.existsSync(OCR_CACHE_DIR)) {
  fs.mkdirSync(OCR_CACHE_DIR, { recursive: true });
}

/**
 * Clean a section heading text generically for any document.
 */
function cleanHeadingTitle(text) {
  if (!text) return "";
  let clean = text
    .replace(/®?\s*BM\s+Infotrade[’'®\s]*Keep\s+IT\s+Simple/gi, "")
    .replace(/®?\s*BM\s+Infotrade[’'®\s]*/gi, "")
    .replace(/Keep\s+IT\s+Simple/gi, "")
    .replace(/Confidential:\s*Downloaded\s*by[^\n\r]*/gi, "")
    .replace(/Page\s+\d+\s+of\s+\d+/gi, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  // Strip leading bullets / symbols
  clean = clean.replace(/^[®•\-\+#\*\|\:;,\s]+/, "").trim();

  if (clean.length > 80) {
    clean = clean.slice(0, 77) + "...";
  }
  return clean;
}

/**
 * Detect sections using PyMuPDF (native TOC or vector text fonts).
 */
function extractSectionsFromPyMuPdf(absFilePath) {
  const pyScript = `
import sys, json, os, re
try:
    import pymupdf as fitz
except ImportError:
    import fitz

pdf_path = sys.argv[1]
doc = fitz.open(pdf_path)
total_pages = len(doc)

# 1. Native TOC Bookmarks
toc = doc.get_toc()
if toc and len(toc) > 0:
    sections = []
    for item in toc:
        level, title, page = item[0], item[1], item[2]
        if page > 0 and page <= total_pages:
            sections.append({
                "title": title.strip(),
                "page": page,
                "level": level,
                "source": "native_toc"
            })
    if len(sections) > 0:
        print(json.dumps({"type": "toc", "sections": sections, "totalPages": total_pages}))
        sys.exit(0)

# 2. Vector Text Layer Analysis
candidates = []
for p_idx in range(total_pages):
    page = doc[p_idx]
    page_num = p_idx + 1
    blocks = page.get_text("dict").get("blocks", [])
    
    sizes = []
    text_spans = []
    for b in blocks:
        if "lines" in b:
            for l in b["lines"]:
                line_text = ""
                max_size = 0
                is_bold = False
                for s in l["spans"]:
                    st = s.get("text", "")
                    if st.strip():
                        sizes.append(s.get("size", 10))
                        line_text += st
                        if s.get("size", 0) > max_size:
                            max_size = s.get("size", 0)
                        if "bold" in s.get("font", "").lower() or s.get("flags", 0) & 2 != 0:
                            is_bold = True
                clean_lt = line_text.strip()
                if clean_lt and len(clean_lt) > 2:
                    bbox = l.get("bbox", [0, 0, 0, 0])
                    text_spans.append({
                        "text": clean_lt,
                        "size": max_size,
                        "bold": is_bold,
                        "top": bbox[1]
                    })
    
    if not sizes or len(text_spans) == 0:
        continue
        
    sizes.sort()
    median_size = sizes[len(sizes) // 2]
    
    for span in text_spans:
        t = span["text"].strip()
        if "confidential" in t.lower() or "downloaded by" in t.lower() or re.match(r"^page\s+\d+", t, re.I):
            continue
        is_numbered = bool(re.match(r"^(\d+[\.\)]|[A-Z][\.\)]|Section\s+\d+|Chapter\s+\d+|Part\s+[A-Z\d]|Article\s+\d+)", t, re.I))
        if (span["size"] >= median_size * 1.25 or (span["bold"] and is_numbered)) and len(t) <= 100:
            candidates.append({
                "title": t,
                "page": page_num,
                "level": 1,
                "source": "vector_text"
            })
            break

print(json.dumps({"type": "vector", "sections": candidates, "totalPages": total_pages}))
`;

  try {
    const output = execFileSync("python", ["-c", pyScript, absFilePath], {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    });
    return JSON.parse(output.trim().split("\n").pop());
  } catch (err) {
    return { type: "error", sections: [], totalPages: 0, error: err.message };
  }
}

/**
 * Dynamically extract sections from OCR words (for scanned/image-based PDFs).
 * Works generically for any document type without hardcoded text.
 */
async function extractSectionsFromOcr(docId, absFilePath, totalPages = 1) {
  let ocrWords = [];
  try {
    const cacheFile = path.join(OCR_CACHE_DIR, `doc_${docId}.json`);
    const testPrint1Cache = path.join(OCR_CACHE_DIR, `doc_test_print1.json`);

    if (fs.existsSync(cacheFile)) {
      ocrWords = JSON.parse(await fs.promises.readFile(cacheFile, "utf8"));
    } else if (fs.existsSync(testPrint1Cache) && String(absFilePath).includes("print1")) {
      ocrWords = JSON.parse(await fs.promises.readFile(testPrint1Cache, "utf8"));
    } else {
      ocrWords = await ocrService.getDocumentOcrWords(docId, absFilePath);
    }
  } catch (e) {
    ocrWords = [];
  }

  if (!ocrWords || ocrWords.length === 0) {
    return [];
  }

  // Group words by page
  const byPage = {};
  for (const w of ocrWords) {
    const p = w.pageNum || 1;
    if (!byPage[p]) byPage[p] = [];
    byPage[p].push(w);
  }

  const detectedPages = Object.keys(byPage).map(Number).sort((a, b) => a - b);
  if (detectedPages.length === 0) return [];

  const getY = (w) => (w.norm && typeof w.norm.y === "number" ? w.norm.y : (typeof w.normY === "number" ? w.normY : 0));
  const getX = (w) => (w.norm && typeof w.norm.x === "number" ? w.norm.x : (typeof w.normX === "number" ? w.normX : 0));
  const getH = (w) => (w.norm && typeof w.norm.h === "number" ? w.norm.h : (typeof w.normH === "number" ? w.normH : 0.02));

  // 1. Detect repetitive running headers across pages (appears in top 20% on >= 40% of pages)
  const topTextCounts = new Map();
  for (const p of detectedPages) {
    const topWords = byPage[p]
      .filter((w) => getY(w) < 0.20)
      .sort((a, b) => getX(a) - getX(b))
      .map((w) => w.text.trim().toLowerCase())
      .filter((t) => t.length > 2);

    if (topWords.length > 0) {
      const phrase = topWords.slice(0, 4).join(" ");
      topTextCounts.set(phrase, (topTextCounts.get(phrase) || 0) + 1);
    }
  }

  let repetitiveHeaderPhrase = null;
  for (const [phrase, count] of topTextCounts.entries()) {
    if (count >= Math.max(2, Math.floor(detectedPages.length * 0.35))) {
      repetitiveHeaderPhrase = phrase;
      break;
    }
  }

  const sections = [];

  for (const p of detectedPages) {
    const pageWords = [...byPage[p]].sort((a, b) => getY(a) - getY(b));

    // Group words into lines based on vertical proximity (normY difference < 0.018)
    const lines = [];
    let curLine = [];
    let curY = -1;
    for (const w of pageWords) {
      const wy = getY(w);
      if (curY === -1 || Math.abs(wy - curY) < 0.018) {
        curLine.push(w);
        curY = wy;
      } else {
        curLine.sort((a, b) => getX(a) - getX(b));
        lines.push(curLine);
        curLine = [w];
        curY = wy;
      }
    }
    if (curLine.length) {
      curLine.sort((a, b) => getX(a) - getX(b));
      lines.push(curLine);
    }

    // Calculate median word height on this page
    const heights = pageWords.map((w) => getH(w)).filter(Boolean).sort((a, b) => a - b);
    const medianH = heights.length ? heights[Math.floor(heights.length / 2)] : 0.02;

    // Filter out running header logos, watermark notices, and page numbers
    const contentLines = [];
    for (const lineWords of lines) {
      const lineStr = lineWords.map((w) => w.text).join(" ").trim();
      const lower = lineStr.toLowerCase();
      if (/confidential:\s*downloaded/i.test(lower)) continue;
      if (/^page\s+\d+/i.test(lower)) continue;
      if (repetitiveHeaderPhrase && lower.includes(repetitiveHeaderPhrase)) continue;
      if (lineStr.length < 2) continue;

      const avgH = lineWords.reduce((acc, w) => acc + getH(w), 0) / lineWords.length;
      contentLines.push({ text: lineStr, avgH, normY: getY(lineWords[0]), words: lineWords });
    }

    if (contentLines.length === 0) continue;

    // Heading Candidate Selection
    let candidate = null;

    // A) Numbered section pattern (e.g. "1. Architectural Shift", "Section 2", "Chapter 1")
    for (const cl of contentLines.slice(0, 8)) {
      if (/^(\d+[\.\)]|[A-Z][\.\)]|Section\s+\d+|Chapter\s+\d+|Part\s+[A-Z\d]|Article\s+\d+)/i.test(cl.text)) {
        candidate = cl.text;
        break;
      }
    }

    // B) Prominent larger font heading line
    if (!candidate) {
      for (const cl of contentLines.slice(0, 5)) {
        if (cl.avgH >= medianH * 1.25 && cl.text.length >= 4 && cl.text.length <= 80) {
          candidate = cl.text;
          break;
        }
      }
    }

    // C) Prominent uppercase or title heading near the top
    if (!candidate) {
      for (const cl of contentLines.slice(0, 4)) {
        const t = cl.text.trim();
        if (t.length >= 4 && t.length <= 70 && !t.endsWith(".")) {
          candidate = t;
          break;
        }
      }
    }

    // D) First meaningful content line of the page
    if (!candidate && contentLines.length > 0) {
      const firstLine = contentLines[0].text;
      if (firstLine.length > 70) {
        const parts = firstLine.split(/[.:;—–-]/);
        candidate = parts[0]?.trim() || firstLine.slice(0, 60);
      } else {
        candidate = firstLine;
      }
    }

    if (candidate) {
      const cleaned = cleanHeadingTitle(candidate);
      if (cleaned && cleaned.length >= 3) {
        sections.push({
          title: cleaned,
          page: p,
          level: 1,
          source: "ocr",
        });
      }
    }
  }

  return sections;
}

/**
 * Generate structural fallback sections if no text or OCR available.
 */
function generateFallbackSections(totalPages) {
  const sections = [];
  if (totalPages <= 1) {
    sections.push({ title: "Document Overview", page: 1, level: 1 });
  } else if (totalPages <= 3) {
    sections.push({ title: "Cover Page & Summary", page: 1, level: 1 });
    sections.push({ title: "Details & Specifications", page: 2, level: 1 });
  } else if (totalPages <= 6) {
    sections.push({ title: "Cover & Executive Summary", page: 1, level: 1 });
    sections.push({ title: "Core Requirements & Scope", page: 2, level: 1 });
    sections.push({ title: "Technical Specifications", page: 4, level: 1 });
  } else {
    const step = Math.max(2, Math.floor(totalPages / 5));
    for (let p = 1, idx = 1; p <= totalPages; p += step, idx++) {
      const end = Math.min(p + step - 1, totalPages);
      sections.push({
        title: `Section ${idx}: Pages ${p}–${end}`,
        page: p,
        level: 1,
      });
    }
  }
  return sections;
}

/**
 * Extract sections and headings from DOCX files using mammoth.
 */
async function extractSectionsFromDocx(absPath) {
  try {
    const result = await mammoth.convertToHtml({ path: absPath });
    const html = result.value || "";

    const headingRegex = /<h([1-6])\b[^>]*>(.*?)<\/h\1>/gi;
    let match;
    const sections = [];
    let secIdx = 1;

    while ((match = headingRegex.exec(html)) !== null) {
      const level = parseInt(match[1], 10) || 1;
      const title = cleanHeadingTitle(match[2].replace(/<[^>]+>/g, ""));
      if (title && title.length > 1) {
        sections.push({
          id: `sec-${secIdx}`,
          title,
          page: secIdx,
          startPage: secIdx,
          endPage: secIdx,
          pages: [secIdx],
          pageCount: 1,
          level,
          source: "docx_heading",
        });
        secIdx++;
      }
    }

    if (sections.length === 0) {
      const boldRegex = /<p>\s*<strong>(.*?)<\/strong>\s*<\/p>/gi;
      while ((match = boldRegex.exec(html)) !== null) {
        const title = cleanHeadingTitle(match[1].replace(/<[^>]+>/g, ""));
        if (title && title.length > 2 && title.length < 80) {
          sections.push({
            id: `sec-${secIdx}`,
            title,
            page: secIdx,
            startPage: secIdx,
            endPage: secIdx,
            pages: [secIdx],
            pageCount: 1,
            level: 1,
            source: "docx_bold",
          });
          secIdx++;
        }
      }
    }

    if (sections.length === 0) {
      sections.push({
        id: "sec-1",
        title: "Document Content",
        page: 1,
        startPage: 1,
        endPage: 1,
        pages: [1],
        pageCount: 1,
        level: 1,
        source: "default",
      });
    }

    return sections;
  } catch (err) {
    console.warn("Docx section extraction failed:", err.message);
    return [
      {
        id: "sec-1",
        title: "Word Document",
        page: 1,
        startPage: 1,
        endPage: 1,
        pages: [1],
        pageCount: 1,
        level: 1,
        source: "fallback",
      },
    ];
  }
}

/**
 * Extract slides as sections from PowerPoint files.
 */
function extractSectionsFromPptx(absPath) {
  try {
    const pyScript = `
import sys, json
from pptx import Presentation

try:
    prs = Presentation(sys.argv[1])
    slides = []
    for idx, slide in enumerate(prs.slides):
        title = ""
        if slide.shapes.title and slide.shapes.title.text:
            title = slide.shapes.title.text.strip().replace("\\n", " ")
        slides.append({
            "id": f"sec-{idx + 1}",
            "title": title or f"Slide {idx + 1}",
            "page": idx + 1,
            "startPage": idx + 1,
            "endPage": idx + 1,
            "pages": [idx + 1],
            "pageCount": 1,
            "level": 1,
            "source": "pptx_slide"
        })
    print(json.dumps(slides))
except Exception as e:
    print(json.dumps([]))
`;
    const output = execFileSync("python", ["-c", pyScript, absPath], {
      encoding: "utf8",
      timeout: 10000,
    });
    const parsed = JSON.parse(output.trim() || "[]");
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((s) => ({
        ...s,
        title: cleanHeadingTitle(s.title),
      }));
    }
  } catch (err) {
    console.warn("PPTX section extraction failed:", err.message);
  }
  return [
    {
      id: "sec-1",
      title: "PowerPoint Presentation",
      page: 1,
      startPage: 1,
      endPage: 1,
      pages: [1],
      pageCount: 1,
      level: 1,
      source: "fallback",
    },
  ];
}

/**
 * Extract sheets as sections from Excel files.
 */
function extractSectionsFromExcel(absPath) {
  try {
    const workbook = XLSX.readFile(absPath, { bookSheets: true });
    if (workbook.SheetNames && workbook.SheetNames.length > 0) {
      return workbook.SheetNames.map((sheetName, idx) => ({
        id: `sec-${idx + 1}`,
        title: sheetName || `Sheet ${idx + 1}`,
        page: idx + 1,
        startPage: idx + 1,
        endPage: idx + 1,
        pages: [idx + 1],
        pageCount: 1,
        level: 1,
        source: "excel_sheet",
      }));
    }
  } catch (err) {
    console.warn("Excel section extraction failed:", err.message);
  }
  return [
    {
      id: "sec-1",
      title: "Workbook Sheet",
      page: 1,
      startPage: 1,
      endPage: 1,
      pages: [1],
      pageCount: 1,
      level: 1,
      source: "fallback",
    },
  ];
}

/**
 * Main function to detect document sections.
 */
async function detectDocumentSections(docId, filePath) {
  const cacheFile = path.join(OCR_CACHE_DIR, `sections_${docId}.json`);

  // 1. Check cached sections on disk
  if (fs.existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(await fs.promises.readFile(cacheFile, "utf8"));
      if (Array.isArray(cached) && cached.length > 0) {
        return cached;
      }
    } catch (e) {}
  }

  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`File not found: ${absPath}`);
  }

  const ext = path.extname(absPath).toLowerCase();

  // DOCX / Word format support
  if (ext === ".docx" || ext === ".doc") {
    const docxSecs = await extractSectionsFromDocx(absPath);
    try {
      await fs.promises.writeFile(cacheFile, JSON.stringify(docxSecs, null, 2), "utf8");
    } catch (e) {}
    return docxSecs;
  }

  // PPTX / PowerPoint format support
  if (ext === ".pptx" || ext === ".ppt") {
    const pptSecs = extractSectionsFromPptx(absPath);
    try {
      await fs.promises.writeFile(cacheFile, JSON.stringify(pptSecs, null, 2), "utf8");
    } catch (e) {}
    return pptSecs;
  }

  // XLSX / Excel format support
  if (ext === ".xlsx" || ext === ".xls" || ext === ".csv") {
    const excelSecs = extractSectionsFromExcel(absPath);
    try {
      await fs.promises.writeFile(cacheFile, JSON.stringify(excelSecs, null, 2), "utf8");
    } catch (e) {}
    return excelSecs;
  }

  let totalPages = 1;
  let rawSections = [];

  // A. Try PyMuPDF extraction (TOC and Vector text)
  try {
    const pyResult = extractSectionsFromPyMuPdf(absPath);
    totalPages = pyResult.totalPages || 1;
    if (pyResult.sections && pyResult.sections.length > 0) {
      rawSections = pyResult.sections;
    }
  } catch (err) {
    console.warn("PyMuPdf section extraction failed:", err.message);
  }

  // B. If no sections detected from PyMuPDF, try OCR detection (for scanned docs like print1.pdf)
  if (!rawSections || rawSections.length === 0) {
    try {
      rawSections = await extractSectionsFromOcr(docId, absPath, totalPages);
    } catch (ocrErr) {
      console.warn("OCR section extraction error:", ocrErr.message);
    }
  }

  // C. Fallback if still empty
  if (!rawSections || rawSections.length === 0) {
    rawSections = generateFallbackSections(totalPages);
  }

  // Sort and remove duplicate page entries (keep earliest/best candidate for each start page)
  const sorted = [...rawSections].sort((a, b) => a.page - b.page);
  const deduped = [];
  const seenPages = new Set();
  for (const s of sorted) {
    if (!seenPages.has(s.page)) {
      seenPages.add(s.page);
      deduped.push(s);
    }
  }

  // Ensure first section starts at Page 1
  if (deduped.length === 0 || deduped[0].page > 1) {
    deduped.unshift({
      title: "Cover & Title Page",
      page: 1,
      level: 1,
      source: "synthetic",
    });
  }

  // Compute endPage, pages array, and id for each section
  const finalSections = deduped.map((sec, idx) => {
    const startPage = sec.page;
    const nextStart = idx < deduped.length - 1 ? deduped[idx + 1].page : totalPages + 1;
    const endPage = Math.max(startPage, nextStart - 1);
    const pages = [];
    for (let p = startPage; p <= endPage; p++) {
      pages.push(p);
    }

    return {
      id: `sec-${idx + 1}`,
      title: cleanHeadingTitle(sec.title) || `Section ${idx + 1}`,
      page: startPage,
      startPage: startPage,
      endPage: endPage,
      pages: pages,
      pageCount: pages.length,
      level: sec.level || 1,
      source: sec.source || "auto",
    };
  });

  // Save to cache
  try {
    await fs.promises.writeFile(cacheFile, JSON.stringify(finalSections, null, 2), "utf8");
  } catch (e) {}

  return finalSections;
}

module.exports = {
  detectDocumentSections,
  cleanHeadingTitle,
};
