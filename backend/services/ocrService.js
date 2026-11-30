const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const Tesseract = require("tesseract.js");

const OCR_CACHE_DIR = path.join(__dirname, "..", "temp", "ocr_cache");
if (!fs.existsSync(OCR_CACHE_DIR)) {
  fs.mkdirSync(OCR_CACHE_DIR, { recursive: true });
}

let tesseractWorkerPromise = null;

async function getTesseractWorker() {
  if (!tesseractWorkerPromise) {
    const backendRoot = path.join(__dirname, "..");
    tesseractWorkerPromise = Tesseract.createWorker("eng", 1, {
      langPath: backendRoot,
      cachePath: backendRoot,
    });
  }
  return tesseractWorkerPromise;
}

// Coordinate inverse mapping for 4 rotations (0, 90, 180, 270)
function mapCoordsToUnrotated(xr, yr, wr, hr, rot, pad = true) {
  let x0, y0, w0, h0;
  if (rot === 90) {
    x0 = yr;
    y0 = 1 - xr - wr;
    w0 = hr;
    h0 = wr;
  } else if (rot === 180) {
    x0 = 1 - xr - wr;
    y0 = 1 - yr - hr;
    w0 = wr;
    h0 = hr;
  } else if (rot === 270) {
    x0 = 1 - yr - hr;
    y0 = xr;
    w0 = hr;
    h0 = wr;
  } else {
    // 0 degrees
    x0 = xr;
    y0 = yr;
    w0 = wr;
    h0 = hr;
  }

  if (!pad) {
    return {
      normX: Math.max(0, +x0.toFixed(4)),
      normY: Math.max(0, +y0.toFixed(4)),
      normW: Math.min(1, +w0.toFixed(4)),
      normH: Math.min(1, +h0.toFixed(4)),
    };
  }

  // Add subtle, tight padding around detected mask box for clean coverage
  const padX = Math.max(0.002, w0 * 0.02);
  const padY = Math.max(0.002, h0 * 0.03);
  const finalX = Math.max(0, +(x0 - padX).toFixed(4));
  const finalY = Math.max(0, +(y0 - padY).toFixed(4));
  const finalW = Math.min(1 - finalX, +(w0 + padX * 2).toFixed(4));
  const finalH = Math.min(1 - finalY, +(h0 + padY * 2).toFixed(4));

  return { normX: finalX, normY: finalY, normW: finalW, normH: finalH };
}

// Sensitive PII / PHI Patterns
const PII_PATTERNS = [
  {
    category: "pan",
    label: "PAN",
    displayName: "PAN Card",
    badgeColor: "bg-emerald-50 text-emerald-700 border-emerald-200",
    regex: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g,
  },
  {
    category: "aadhaar",
    label: "AADHAAR",
    displayName: "Aadhaar Card",
    badgeColor: "bg-amber-50 text-amber-700 border-amber-200",
    regex: /\b[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}(?!\d|[\s-]\d{4})\b/g,
  },
  {
    category: "creditCard",
    label: "CARD",
    displayName: "Credit Card",
    badgeColor: "bg-rose-50 text-rose-700 border-rose-200",
    regex: /\b(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|6(?:011|5[0-9]{2})[0-9]{12}|3[47][0-9]{13}|(?:\d{4}[\s-]?){3}\d{4})\b/g,
  },
  {
    category: "ssn",
    label: "SSN",
    displayName: "SSN (US)",
    badgeColor: "bg-orange-50 text-orange-700 border-orange-200",
    regex: /\b(?!000|666|9\d{2})\d{3}[ -](?!00)\d{2}[ -](?!0000)\d{4}\b/g,
  },
  {
    category: "phone",
    label: "PHONE",
    displayName: "Phone Number",
    badgeColor: "bg-purple-50 text-purple-700 border-purple-200",
    regex: /(?:\+?91[\s-]?)?[6-9]\d{9}|\b(?:\+?1[\s-]?)?\(?\d{3}\)?[\s-]\d{3}[\s-]\d{4}\b/g,
  },
  {
    category: "phone",
    label: "PHONE",
    displayName: "Phone Number",
    badgeColor: "bg-purple-50 text-purple-700 border-purple-200",
    regex: /(?:Tel|Fax|Phone|Mobile|Ph)[\s.:-]*([+0-9\s-]{8,18})/gi,
  },
  {
    category: "email",
    label: "EMAIL",
    displayName: "Email Address",
    badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
    regex: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
  },
  {
    category: "email",
    label: "EMAIL",
    displayName: "Email Address",
    badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
    regex: /(?:e-mail|email)[\s.:-]*([a-zA-Z0-9._%+-]+(?:@[a-zA-Z0-9.-]+)?)/gi,
  },
];

function maskSensitiveValue(val, category) {
  if (!val) return "";
  const clean = val.trim();
  if (category === "creditCard" || category === "aadhaar") {
    const digits = clean.replace(/\D/g, "");
    return "•••• •••• •••• " + (digits.slice(-4) || "••••");
  }
  if (category === "ssn") {
    const digits = clean.replace(/\D/g, "");
    return "•••-••-" + (digits.slice(-4) || "••••");
  }
  if (category === "email") {
    const parts = clean.split("@");
    if (parts.length === 2) {
      const name = parts[0];
      return (name.length > 2 ? name.slice(0, 2) + "••••" : "••••") + "@" + parts[1];
    }
    return "••••@••••";
  }
  if (category === "phone") {
    const digits = clean.replace(/\D/g, "");
    return "••••••" + (digits.slice(-4) || "••••");
  }
  if (category === "pan") {
    return "•••••" + (clean.slice(-5) || "••••");
  }
  return clean.length > 4 ? clean.slice(0, 2) + "••••" + clean.slice(-2) : "••••";
}

/**
 * Render PDF or Image pages to PNG images for OCR processing.
 */
function renderPagesToImages(absFilePath, tempDir, maxPages = 10) {
  const ext = path.extname(absFilePath).toLowerCase();
  const isImage = /\.(jpg|jpeg|png|webp|bmp|gif)$/i.test(ext);

  if (isImage) {
    const pyScript = `
import sys, json, os
from PIL import Image

in_file = sys.argv[1]
out_dir = sys.argv[2]
img = Image.open(in_file)
out_file = os.path.join(out_dir, "page_1.png")
img.save(out_file, "PNG")
w, h = img.size
print(json.dumps([{"pageNum": 1, "file": out_file, "width": w, "height": h, "isImage": True}]))
`;
    const output = execFileSync("python", ["-c", pyScript, absFilePath, tempDir], {
      encoding: "utf8",
    });
    return JSON.parse(output.trim().split("\n").pop());
  }

  // Scanned / Digital PDF
  const pyScript = `
import sys, json, os
try:
    import pymupdf as fitz
except ImportError:
    import fitz

pdf_path = sys.argv[1]
out_dir = sys.argv[2]
max_p = int(sys.argv[3])
doc = fitz.open(pdf_path)
page_info = []

num_p = min(len(doc), max_p)
for p in range(num_p):
    page = doc[p]
    pix = page.get_pixmap(dpi=150)
    out_file = os.path.join(out_dir, f"page_{p+1}.png")
    pix.save(out_file)
    page_info.append({
        "pageNum": p + 1,
        "file": out_file,
        "width": pix.width,
        "height": pix.height,
        "isImage": False
    })

print(json.dumps(page_info))
`;

  const output = execFileSync(
    "python",
    ["-c", pyScript, absFilePath, tempDir, String(maxPages)],
    {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    }
  );
  return JSON.parse(output.trim().split("\n").pop());
}

/**
 * Perform OCR on a PDF/image and extract all words with normalized bounding boxes.
 */
async function getDocumentOcrWords(docId, filePath) {
  const cacheFile = path.join(OCR_CACHE_DIR, `doc_${docId}.json`);

  // 1. Check disk cache
  if (fs.existsSync(cacheFile)) {
    try {
      const data = JSON.parse(await fs.promises.readFile(cacheFile, "utf8"));
      if (Array.isArray(data) && data.length > 0) {
        return data;
      }
    } catch (e) {}
  }

  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`File not found: ${absPath}`);
  }

  const tempDir = path.join(OCR_CACHE_DIR, `temp_${docId}_${Date.now()}`);
  fs.mkdirSync(tempDir, { recursive: true });

  let pageList = [];
  try {
    pageList = renderPagesToImages(absPath, tempDir, 10);
  } catch (pyErr) {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) {}
    throw new Error(`Failed to render pages for OCR: ${pyErr.message}`);
  }

  const allWords = [];
  const worker = await getTesseractWorker();

  for (const page of pageList) {
    try {
      if (!fs.existsSync(page.file)) continue;

      // 1. Try rotation 0
      let bestRet = await worker.recognize(page.file, {}, { blocks: true });
      let bestRot = 0;
      let rotImgW = page.width;
      let rotImgH = page.height;

      // Check if rot 0 is low confidence and page is PDF: test 270, 90, 180
      if (bestRet.data.confidence < 60 && !page.isImage) {
        for (const rot of [270, 90, 180]) {
          const rotPy = `
import sys, pymupdf as fitz
doc = fitz.open(sys.argv[1])
p = doc[${page.pageNum - 1}]
p.set_rotation(${rot})
pix = p.get_pixmap(dpi=150)
pix.save(sys.argv[2])
`;
          const rotFile = path.join(tempDir, `page_${page.pageNum}_rot${rot}.png`);
          execFileSync("python", ["-c", rotPy, absPath, rotFile]);
          const rotRet = await worker.recognize(rotFile, {}, { blocks: true });
          if (rotRet.data.confidence > bestRet.data.confidence) {
            bestRet = rotRet;
            bestRot = rot;
            rotImgW = rot === 90 || rot === 270 ? page.height : page.width;
            rotImgH = rot === 90 || rot === 270 ? page.width : page.height;
          }
          if (rotRet.data.confidence >= 65) break;
        }
      }

      (bestRet.data?.blocks || []).forEach((b) => {
        (b.paragraphs || []).forEach((p) => {
          (p.lines || []).forEach((l) => {
            (l.words || []).forEach((w) => {
              const text = (w.text || "").trim();
              if (text && w.bbox) {
                const xr = w.bbox.x0 / rotImgW;
                const yr = w.bbox.y0 / rotImgH;
                const wr = (w.bbox.x1 - w.bbox.x0) / rotImgW;
                const hr = (w.bbox.y1 - w.bbox.y0) / rotImgH;

                const mapped = mapCoordsToUnrotated(xr, yr, wr, hr, bestRot, false);

                allWords.push({
                  id: `ocr-${docId}-${page.pageNum}-${allWords.length}`,
                  pageNum: page.pageNum,
                  text,
                  confidence: w.confidence,
                  norm: {
                    x: mapped.normX,
                    y: mapped.normY,
                    w: mapped.normW,
                    h: mapped.normH,
                  },
                });
              }
            });
          });
        });
      });
    } catch (ocrErr) {
      console.warn(`OCR failed on page ${page.pageNum}:`, ocrErr.message);
    }
  }

  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch (_) {}

  try {
    await fs.promises.writeFile(cacheFile, JSON.stringify(allWords), "utf8");
  } catch (_) {}

  return allWords;
}

/**
 * Intelligent sensitive data scanner using OCR with auto-rotation detection.
 * Returns array of detected items ready for RedactModal.
 */
async function detectSensitiveDataWithOcr(docId, filePath, options = {}) {
  const { scope = "all", pageNumber = 1, keyword = null, forceRescan = false } = options;
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`File not found: ${absPath}`);
  }

  const cacheKey = `detect_${docId}_${scope}_${scope === "current" ? pageNumber : "all"}_${keyword ? encodeURIComponent(keyword) : "pii"}.json`;
  const cachePath = path.join(OCR_CACHE_DIR, cacheKey);

  if (!forceRescan && fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(await fs.promises.readFile(cachePath, "utf8"));
      if (Array.isArray(cached)) {
        return cached;
      }
    } catch (_) {}
  }

  const tempDir = path.join(OCR_CACHE_DIR, `temp_detect_${docId}_${Date.now()}`);
  fs.mkdirSync(tempDir, { recursive: true });

  let pageList = [];
  try {
    pageList = renderPagesToImages(absPath, tempDir, 10);
  } catch (pyErr) {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) {}
    throw new Error(`Failed to render pages for sensitive detection: ${pyErr.message}`);
  }

  if (scope === "current" && pageNumber) {
    pageList = pageList.filter((p) => p.pageNum === Number(pageNumber));
  }

  const worker = await getTesseractWorker();
  const detectedItems = [];

  for (const page of pageList) {
    try {
      if (!fs.existsSync(page.file)) continue;

      let bestRet = await worker.recognize(page.file, {}, { blocks: true });
      let bestRot = 0;
      let rotImgW = page.width;
      let rotImgH = page.height;

      // Function to check how many patterns match in OCR result
      const countPatternMatches = (retData) => {
        let count = 0;
        const text = retData.text || "";
        for (const pat of PII_PATTERNS) {
          const reg = new RegExp(pat.regex.source, pat.regex.flags);
          const m = text.match(reg);
          if (m) count += m.length;
        }
        return count;
      };

      let initialMatches = countPatternMatches(bestRet.data);

      // If initial matches are 0 or confidence < 60, test rotations [270, 90, 180]
      if ((initialMatches === 0 || bestRet.data.confidence < 60) && !page.isImage) {
        for (const rot of [270, 90, 180]) {
          const rotPy = `
import sys, pymupdf as fitz
doc = fitz.open(sys.argv[1])
p = doc[${page.pageNum - 1}]
p.set_rotation(${rot})
pix = p.get_pixmap(dpi=150)
pix.save(sys.argv[2])
`;
          const rotFile = path.join(tempDir, `detect_p${page.pageNum}_rot${rot}.png`);
          execFileSync("python", ["-c", rotPy, absPath, rotFile]);
          const rotRet = await worker.recognize(rotFile, {}, { blocks: true });
          const matches = countPatternMatches(rotRet.data);

          if (matches > initialMatches || (matches === initialMatches && rotRet.data.confidence > bestRet.data.confidence)) {
            bestRet = rotRet;
            bestRot = rot;
            initialMatches = matches;
            rotImgW = rot === 90 || rot === 270 ? page.height : page.width;
            rotImgH = rot === 90 || rot === 270 ? page.width : page.height;
          }
          if (matches > 0 && rotRet.data.confidence >= 50) break;
        }
      }

      // Scan lines and words for patterns
      const occupiedRanges = [];

      (bestRet.data?.blocks || []).forEach((b) => {
        (b.paragraphs || []).forEach((p) => {
          (p.lines || []).forEach((line) => {
            const lineText = (line.text || "").trim();
            if (!lineText) return;

            // 1. Scan for standard PII Patterns
            for (const pattern of PII_PATTERNS) {
              const regex = new RegExp(pattern.regex.source, pattern.regex.flags);
              let match;
              let piiGuard = 0;
              while ((match = regex.exec(lineText)) !== null && piiGuard++ < 1000) {
                if (match.index === regex.lastIndex) {
                  regex.lastIndex++;
                }
                const rawMatchText = match[0].trim();
                if (!rawMatchText || rawMatchText.length < 3) continue;

                // Find word or line bounding box
                let matchBox = null;
                const matchedWords = (line.words || []).filter((w) =>
                  rawMatchText.includes((w.text || "").trim()) ||
                  (w.text || "").trim().includes(rawMatchText)
                );

                if (matchedWords.length > 0) {
                  let minX0 = Infinity, minY0 = Infinity, maxX1 = -Infinity, maxY1 = -Infinity;
                  matchedWords.forEach((mw) => {
                    if (mw.bbox) {
                      minX0 = Math.min(minX0, mw.bbox.x0);
                      minY0 = Math.min(minY0, mw.bbox.y0);
                      maxX1 = Math.max(maxX1, mw.bbox.x1);
                      maxY1 = Math.max(maxY1, mw.bbox.y1);
                    }
                  });
                  if (minX0 !== Infinity) {
                    matchBox = { x0: minX0, y0: minY0, x1: maxX1, y1: maxY1 };
                  }
                }

                if (!matchBox && line.bbox) {
                  matchBox = line.bbox;
                }
                if (!matchBox) continue;

                const xr = matchBox.x0 / rotImgW;
                const yr = matchBox.y0 / rotImgH;
                const wr = (matchBox.x1 - matchBox.x0) / rotImgW;
                const hr = (matchBox.y1 - matchBox.y0) / rotImgH;

                const mapped = mapCoordsToUnrotated(xr, yr, wr, hr, bestRot, true);

                // Prevent exact duplicates
                const isDup = detectedItems.some(
                  (d) =>
                    d.pageNumber === page.pageNum &&
                    Math.abs(d.normX - mapped.normX) < 0.03 &&
                    Math.abs(d.normY - mapped.normY) < 0.03
                );
                if (isDup) continue;

                detectedItems.push({
                  id: `ocr_pii_${page.pageNum}_${detectedItems.length}_${Math.random().toString(36).substr(2, 5)}`,
                  pageNumber: page.pageNum,
                  category: pattern.category,
                  label: pattern.label,
                  displayName: pattern.displayName,
                  badgeColor: pattern.badgeColor,
                  rawText: rawMatchText,
                  maskedText: maskSensitiveValue(rawMatchText, pattern.category),
                  normX: mapped.normX,
                  normY: mapped.normY,
                  normW: mapped.normW,
                  normH: mapped.normH,
                });
              }
            }

            // 2. Scan for custom keyword if requested
            if (keyword && keyword.trim()) {
              const kw = keyword.trim();
              const kwRegex = new RegExp(kw.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&"), "gi");
              let kwMatch;
              let kwGuard = 0;
              while ((kwMatch = kwRegex.exec(lineText)) !== null && kwGuard++ < 1000) {
                if (kwMatch.index === kwRegex.lastIndex) {
                  kwRegex.lastIndex++;
                }
                const rawKw = kwMatch[0].trim();
                let matchBox = null;
                const matchedWords = (line.words || []).filter((w) =>
                  rawKw.toLowerCase().includes((w.text || "").trim().toLowerCase()) ||
                  (w.text || "").trim().toLowerCase().includes(rawKw.toLowerCase())
                );

                if (matchedWords.length > 0) {
                  let minX0 = Infinity, minY0 = Infinity, maxX1 = -Infinity, maxY1 = -Infinity;
                  matchedWords.forEach((mw) => {
                    if (mw.bbox) {
                      minX0 = Math.min(minX0, mw.bbox.x0);
                      minY0 = Math.min(minY0, mw.bbox.y0);
                      maxX1 = Math.max(maxX1, mw.bbox.x1);
                      maxY1 = Math.max(maxY1, mw.bbox.y1);
                    }
                  });
                  if (minX0 !== Infinity) {
                    matchBox = { x0: minX0, y0: minY0, x1: maxX1, y1: maxY1 };
                  }
                }

                if (!matchBox && line.bbox) {
                  matchBox = line.bbox;
                }
                if (!matchBox) continue;

                const xr = matchBox.x0 / rotImgW;
                const yr = matchBox.y0 / rotImgH;
                const wr = (matchBox.x1 - matchBox.x0) / rotImgW;
                const hr = (matchBox.y1 - matchBox.y0) / rotImgH;

                const mapped = mapCoordsToUnrotated(xr, yr, wr, hr, bestRot, true);

                detectedItems.push({
                  id: `ocr_kw_${page.pageNum}_${detectedItems.length}_${Math.random().toString(36).substr(2, 5)}`,
                  pageNumber: page.pageNum,
                  category: "keyword",
                  label: "MATCH",
                  displayName: `Keyword "${rawKw}"`,
                  badgeColor: "bg-indigo-50 text-indigo-700 border-indigo-200",
                  rawText: rawKw,
                  maskedText: "••••••••",
                  normX: mapped.normX,
                  normY: mapped.normY,
                  normW: mapped.normW,
                  normH: mapped.normH,
                });
              }
            }
          });
        });
      });
    } catch (pageErr) {
      console.warn(`Error scanning page ${page.pageNum} for sensitive data:`, pageErr.message);
    }
  }

  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch (_) {}

  try {
    await fs.promises.writeFile(cachePath, JSON.stringify(detectedItems), "utf8");
  } catch (_) {}

  return detectedItems;
}

/**
 * Search for a query inside the OCR words of a document.
 */
async function searchOcrDocument(docId, pdfFilePath, query) {
  if (!query || !query.trim()) return [];

  const cleanQuery = query.trim().toLowerCase();
  const allWords = await getDocumentOcrWords(docId, pdfFilePath);

  const matches = allWords.filter((w) => {
    const wordText = w.text.toLowerCase();
    const cleanWord = wordText.replace(/^[^\w]+|[^\w]+$/g, "");
    return cleanWord.includes(cleanQuery) || wordText.includes(cleanQuery);
  });

  return matches;
}

module.exports = {
  getDocumentOcrWords,
  searchOcrDocument,
  detectSensitiveDataWithOcr,
  PII_PATTERNS,
  maskSensitiveValue,
};
