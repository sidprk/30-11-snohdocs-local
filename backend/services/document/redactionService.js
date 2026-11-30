const { PDFDocument, rgb, StandardFonts } = require("pdf-lib");
const sharp = require("sharp");
const path = require("path");
const fs = require("fs");
const mime = require("mime-types");

/**
 * Normalizes input redactions into a standard structure.
 * Supports both normalized ratios (0..1) and pixel values.
 */
function normalizeRedactionBoxes(redactions = []) {
  if (!Array.isArray(redactions)) {
    if (typeof redactions === "string") {
      try {
        redactions = JSON.parse(redactions);
      } catch (e) {
        return [];
      }
    } else {
      return [];
    }
  }

  return redactions.map((box) => ({
    pageNumber: Number(box.pageNumber || box.page || (box.sheetIndex !== undefined && box.sheetIndex !== null ? Number(box.sheetIndex) + 1 : 1)),
    x: Number(box.x !== undefined && box.x !== null ? box.x : (box.normX !== undefined ? box.normX : 0)),
    y: Number(box.y !== undefined && box.y !== null ? box.y : (box.normY !== undefined ? box.normY : 0)),
    width: Number(box.width !== undefined && box.width !== null ? box.width : (box.normW !== undefined ? box.normW : 0)),
    height: Number(box.height !== undefined && box.height !== null ? box.height : (box.normH !== undefined ? box.normH : 0)),
    label: box.label !== undefined && box.label !== null ? String(box.label) : "",
    matchedText: box.matchedText || box.rawText || "",
    rawText: box.rawText || box.matchedText || "",
    color: box.color || "black", // "black" | "white"
    type: box.type || "manual", // "manual" | "aadhaar" | "pan" | "email" | "phone" | "keyword"
    cellRef: box.cellRef ? String(box.cellRef).toUpperCase().trim() : "",
    sheetName: box.sheetName ? String(box.sheetName).trim() : "",
    sheetIndex: box.sheetIndex !== undefined && box.sheetIndex !== null ? Number(box.sheetIndex) : null,
    row: box.row !== undefined && box.row !== null ? Number(box.row) : null,
    col: box.col !== undefined && box.col !== null ? Number(box.col) : null,
  })).filter((b) => (b.width > 0 && b.height > 0) || Boolean(b.matchedText) || Boolean(b.label && b.label.trim()) || Boolean(b.cellRef));
}

/**
 * Burns redaction boxes onto a PDF document buffer using pdf-lib.
 * @param {Buffer|ArrayBuffer} pdfBuffer - Input PDF buffer
 * @param {Array} redactions - List of redaction box objects
 * @returns {Promise<Buffer>} - Redacted PDF buffer
 */
async function applyRedactionsToPdf(pdfBuffer, redactions = []) {
  const boxes = normalizeRedactionBoxes(redactions);
  if (boxes.length === 0) {
    return Buffer.isBuffer(pdfBuffer) ? pdfBuffer : Buffer.from(pdfBuffer);
  }

  const pdfDoc = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
  const helveticaFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();

  for (const box of boxes) {
    const pageIdx = box.pageNumber - 1;
    if (pageIdx < 0 || pageIdx >= pages.length) continue;

    const page = pages[pageIdx];
    const { width: pageWidth, height: pageHeight } = page.getSize();
    const mediaBox = page.getMediaBox ? page.getMediaBox() : { x: 0, y: 0 };
    const originX = mediaBox.x || 0;
    const originY = mediaBox.y || 0;

    // Convert coordinates:
    // If coordinates are normalized (0 <= val <= 1), scale to page dimensions
    const isNormalized = box.x <= 1 && box.y <= 1 && box.width <= 1 && box.height <= 1;

    const w = isNormalized ? box.width * pageWidth : box.width;
    const h = isNormalized ? box.height * pageHeight : box.height;
    const x = originX + (isNormalized ? box.x * pageWidth : box.x);
    // In PDF coordinates, (0,0) is bottom-left, UI canvas is top-left
    const y = originY + pageHeight - (isNormalized ? (box.y * pageHeight + h) : (box.y + h));

    // Fill Color
    let fillColor = rgb(0.08, 0.08, 0.08); // Deep black
    let textColor = rgb(0.95, 0.95, 0.95);

    if (box.color === "white") {
      fillColor = rgb(1, 1, 1);
      textColor = rgb(0.2, 0.2, 0.2);
    }

    // Draw opaque solid mask
    page.drawRectangle({
      x,
      y,
      width: w,
      height: h,
      color: fillColor,
      opacity: 1.0,
      borderWidth: 0,
    });

    // Draw subtle border around mask
    page.drawRectangle({
      x,
      y,
      width: w,
      height: h,
      borderColor: box.color === "white" ? rgb(0.85, 0.85, 0.85) : rgb(0.2, 0.2, 0.2),
      borderWidth: 0.5,
      opacity: 0.7,
    });

    // If user manually typed a custom heading / label on the mask, print it bold in center
    if (box.label && String(box.label).trim()) {
      const labelText = String(box.label).trim();
      let fontSize = Math.min(16, Math.max(8, Math.floor(h * 0.45)));
      let textWidth = helveticaFont.widthOfTextAtSize(labelText, fontSize);

      // Auto-fit font size if text is wider than available box width
      while (textWidth > Math.max(10, w - 6) && fontSize > 6) {
        fontSize -= 0.5;
        textWidth = helveticaFont.widthOfTextAtSize(labelText, fontSize);
      }

      if (textWidth <= w + 6) {
        const textX = Math.max(originX, x + (w - textWidth) / 2);
        // Precise vertical centering based on font cap-height
        const textY = y + (h - fontSize * 0.72) / 2;
        page.drawText(labelText, {
          x: textX,
          y: textY,
          size: fontSize,
          font: helveticaFont,
          color: box.color === "white" ? rgb(0.1, 0.1, 0.1) : rgb(1, 1, 1),
          opacity: 1.0,
        });
      }
    }
  }

  const modifiedBytes = await pdfDoc.save();
  return Buffer.from(modifiedBytes);
}

function escapeXml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeRegex(str = "") {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Burns redaction boxes onto an image using Sharp.
 * @param {string|Buffer} imageInput - File path or buffer
 * @param {Array} redactions - List of redaction box objects
 * @returns {Promise<Buffer>} - Redacted image buffer (JPEG/PNG)
 */
async function applyRedactionsToImage(imageInput, redactions = []) {
  const boxes = normalizeRedactionBoxes(redactions);
  const image = sharp(imageInput).rotate();
  const metadata = await image.metadata();
  const { width: imgW, height: imgH } = metadata;

  if (boxes.length === 0 || !imgW || !imgH) {
    return await image.toBuffer();
  }

  // Generate SVG overlay containing all redaction rectangles
  let svgRects = "";
  for (const box of boxes) {
    const isNormalized = box.x <= 1 && box.y <= 1 && box.width <= 1 && box.height <= 1;
    const x = Math.max(0, Math.round(isNormalized ? box.x * imgW : box.x));
    const y = Math.max(0, Math.round(isNormalized ? box.y * imgH : box.y));
    const w = Math.min(imgW - x, Math.round(isNormalized ? box.width * imgW : box.width));
    const h = Math.min(imgH - y, Math.round(isNormalized ? box.height * imgH : box.height));

    if (w <= 0 || h <= 0) continue;

    const fillColor = box.color === "white" ? "#ffffff" : "#111827";
    const strokeColor = box.color === "white" ? "#e5e7eb" : "#374151";
    const textColor = box.color === "white" ? "#6b7280" : "#f3f4f6";

    svgRects += `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${fillColor}" stroke="${strokeColor}" stroke-width="1" />
    `;

    if (box.label && String(box.label).trim()) {
      const labelText = escapeXml(String(box.label).trim());
      const fontSize = Math.min(12, Math.max(9, Math.floor(h * 0.45)));
      const textX = x + w / 2;
      const textY = y + h / 2 + fontSize / 3;
      svgRects += `
        <text x="${textX}" y="${textY}" font-family="sans-serif" font-size="${fontSize}" font-weight="bold" fill="${textColor}" text-anchor="middle">
          ${labelText}
        </text>
      `;
    }
  }

  const svgOverlay = Buffer.from(`
    <svg width="${imgW}" height="${imgH}" viewBox="0 0 ${imgW} ${imgH}" xmlns="http://www.w3.org/2000/svg">
      ${svgRects}
    </svg>
  `);

  return await image
    .composite([{ input: svgOverlay, top: 0, left: 0 }])
    .toBuffer();
}

function escapeRegex(str = "") {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Applies redactions directly to a Word (.docx) document XML.
 * Replaces matching text with blackout blocks and adds <w:highlight w:val="black"/> / <w:shd w:fill="000000"/>
 */
async function applyRedactionsToDocx(docxBufferOrPath, redactions = []) {
  const JSZip = require("jszip");
  const fileBuffer = Buffer.isBuffer(docxBufferOrPath)
    ? docxBufferOrPath
    : fs.readFileSync(docxBufferOrPath);

  const boxes = normalizeRedactionBoxes(redactions);
  if (boxes.length === 0) {
    return fileBuffer;
  }

  // Collect terms to mask
  const itemsToMask = [];
  const seenTerms = new Set();

  const addTerm = (term, color, label = "") => {
    if (!term || typeof term !== "string") return;
    const clean = term.trim();
    if (clean.length >= 2 && !seenTerms.has(clean.toLowerCase())) {
      seenTerms.add(clean.toLowerCase());
      itemsToMask.push({
        term: clean,
        color: color || "black",
        label: label || "",
      });
    }
  };

  const PII_TAGS = new Set(["REDACTED", "AADHAAR", "PAN", "PHONE", "EMAIL", "CARD", "SSN", "MATCH"]);

  for (const box of redactions) {
    const customLabel = box.label && String(box.label).trim() ? String(box.label).trim() : "";
    let term = "";
    if (box.matchedText && box.matchedText.trim()) {
      term = box.matchedText.trim();
    } else if (box.rawText && box.rawText.trim()) {
      term = box.rawText.trim();
    } else if (customLabel && !PII_TAGS.has(customLabel.toUpperCase())) {
      term = customLabel;
    }

    if (term) {
      // If term contains multiple lines (separated by \n), add individual lines too
      const lines = term.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 2);
      for (const line of lines) {
        addTerm(line, box.color, customLabel);
      }
      if (lines.length > 1) {
        addTerm(term, box.color, customLabel);
      }

      // Also add unbracketed version if term has brackets e.g. [Company Name] -> Company Name
      const unbracketed = term.replace(/[\[\]]/g, "").trim();
      if (unbracketed && unbracketed !== term && unbracketed.length >= 2) {
        addTerm(unbracketed, box.color, customLabel);
      }
    }
  }

  if (itemsToMask.length === 0) {
    return fileBuffer;
  }

  // Sort itemsToMask by length descending so longer phrases match before sub-words
  itemsToMask.sort((a, b) => b.term.length - a.term.length);

  const zip = await JSZip.loadAsync(fileBuffer);

  // Files in docx archive that contain body or header/footer text
  const xmlFileNames = Object.keys(zip.files).filter(
    (name) => name.startsWith("word/") && name.endsWith(".xml")
  );

  for (const fileName of xmlFileNames) {
    const xmlFile = zip.file(fileName);
    if (!xmlFile) continue;

    let xml = await xmlFile.async("string");
    let modified = false;

    // Process paragraph by paragraph: <w:p ...> ... </w:p>
    const pRegex = /(<w:p(?:[\s>][\s\S]*?)?<\/w:p>)/g;
    xml = xml.replace(pRegex, (pXml) => {
      let currentPXml = pXml;

      for (const item of itemsToMask) {
        const term = item.term ? item.term.trim() : "";
        if (!term || term.length < 2) continue;

        const isWhite = item.color === "white";
        const maskChar = isWhite ? " " : "█";
        const maskString = maskChar.repeat(Math.max(4, term.length));
        const safeTerm = escapeRegex(term);

        // 1. Direct replacement inside ALL <w:t> elements across all runs
        const tRegex = /(<w:t(?:\s+[^>]*)?>)([\s\S]*?)(<\/w:t>)/g;
        if (new RegExp(safeTerm, "i").test(currentPXml)) {
          const replaced = currentPXml.replace(tRegex, (match, openT, textContent, closeT) => {
            const regex = new RegExp(safeTerm, "gi");
            if (regex.test(textContent)) {
              modified = true;
              return `${openT}${textContent.replace(regex, maskString)}${closeT}`;
            }
            return match;
          });
          currentPXml = replaced;
        }

        // 2. Cross-run matching within paragraph (for terms spanning across multiple <w:t> tags)
        let crossPass = 0;
        while (crossPass < 10) {
          crossPass++;
          const tMatches = [];
          let tm;
          const tFinder = /(<w:t(?:\s+[^>]*)?>)([\s\S]*?)(<\/w:t>)/g;
          while ((tm = tFinder.exec(currentPXml)) !== null) {
            tMatches.push({
              fullMatch: tm[0],
              openT: tm[1],
              text: tm[2],
              closeT: tm[3],
              index: tm.index,
              length: tm[0].length,
            });
          }

          let combinedText = "";
          const charToNode = [];
          tMatches.forEach((node, nodeIdx) => {
            for (let i = 0; i < node.text.length; i++) {
              charToNode.push({ nodeIdx, charOffset: i });
              combinedText += node.text[i];
            }
          });

          const matchIdx = combinedText.toLowerCase().indexOf(term.toLowerCase());
          if (matchIdx === -1 || matchIdx + term.length - 1 >= charToNode.length) {
            break;
          }

          modified = true;
          const startInfo = charToNode[matchIdx];
          const endInfo = charToNode[matchIdx + term.length - 1];
          if (!startInfo || !endInfo) break;
          if (startInfo.nodeIdx === endInfo.nodeIdx) break;

          for (let nIdx = startInfo.nodeIdx; nIdx <= endInfo.nodeIdx; nIdx++) {
            const node = tMatches[nIdx];
            let newText = "";
            if (nIdx === startInfo.nodeIdx) {
              const before = node.text.substring(0, startInfo.charOffset);
              const count = node.text.length - startInfo.charOffset;
              newText = before + maskChar.repeat(count);
            } else if (nIdx === endInfo.nodeIdx) {
              const after = node.text.substring(endInfo.charOffset + 1);
              const count = endInfo.charOffset + 1;
              newText = maskChar.repeat(count) + after;
            } else {
              newText = maskChar.repeat(node.text.length);
            }
            const replacement = `${node.openT}${newText}${node.closeT}`;
            currentPXml = currentPXml.substring(0, node.index) + replacement + currentPXml.substring(node.index + node.length);
            break;
          }
        }
      }

      return currentPXml;
    });

    if (modified) {
      zip.file(fileName, xml);
    }
  }

  return await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

/**
 * Applies redactions directly to a PowerPoint (.pptx) presentation XML.
 * Injects native DrawingML shape masks (<p:sp>) for visual boxes and redacts matching text runs.
 */
async function applyRedactionsToPptx(pptxBufferOrPath, redactions = []) {
  const JSZip = require("jszip");
  let fileBuffer;
  if (Buffer.isBuffer(pptxBufferOrPath)) {
    fileBuffer = pptxBufferOrPath;
  } else if (typeof pptxBufferOrPath === "string") {
    let resolvedPath = pptxBufferOrPath;
    if (resolvedPath.toLowerCase().endsWith(".ppt")) {
      const baseName = path.basename(resolvedPath, path.extname(resolvedPath));
      const pptxPath = path.join(path.dirname(resolvedPath), baseName + ".pptx");
      if (fs.existsSync(pptxPath)) {
        resolvedPath = pptxPath;
      }
    }
    fileBuffer = fs.readFileSync(resolvedPath);
  } else {
    return Buffer.alloc(0);
  }

  const boxes = normalizeRedactionBoxes(redactions);
  if (boxes.length === 0) return fileBuffer;

  const zip = await JSZip.loadAsync(fileBuffer);

  // 1. Resolve Slide Dimensions (in EMUs) from presentation.xml
  let slideWidthEmu = 10080625;
  let slideHeightEmu = 7559675;

  const presFile = zip.file("ppt/presentation.xml");
  if (presFile) {
    try {
      const presXml = await presFile.async("string");
      const sldSzMatch = presXml.match(/cx="(\d+)"[^>]*cy="(\d+)"/i) || presXml.match(/cy="(\d+)"[^>]*cx="(\d+)"/i);
      if (sldSzMatch) {
        slideWidthEmu = parseInt(sldSzMatch[1], 10);
        slideHeightEmu = parseInt(sldSzMatch[2], 10);
      }
    } catch (e) {}
  }

  // 2. Group boxes by slide number and collect text items
  const boxesBySlide = {};
  const textItemsToMask = [];
  const seenTerms = new Set();

  for (let idx = 0; idx < boxes.length; idx++) {
    const box = boxes[idx];
    const pageNum = Number(box.pageNumber || box.page || 1);
    if (!boxesBySlide[pageNum]) boxesBySlide[pageNum] = [];
    boxesBySlide[pageNum].push({
      ...box,
      shapeId: 9200 + idx,
    });

    const customLabel = box.label && String(box.label).trim() ? String(box.label).trim() : "";
    let term = (box.matchedText || box.rawText || "").trim();
    if (term) {
      const lines = term.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 2);
      for (const line of lines) {
        if (!seenTerms.has(line.toLowerCase())) {
          seenTerms.add(line.toLowerCase());
          textItemsToMask.push({ term: line, color: box.color || "black", label: customLabel });
        }
      }
      if (lines.length > 1 && !seenTerms.has(term.toLowerCase())) {
        seenTerms.add(term.toLowerCase());
        textItemsToMask.push({ term, color: box.color || "black", label: customLabel });
      }
    }
  }

  // 3. Process each slide
  const slideFiles = Object.keys(zip.files).filter(
    (name) => (name.startsWith("ppt/slides/") || name.startsWith("ppt/notesSlides/")) && name.endsWith(".xml")
  );

  let anyModified = false;

  for (const fileName of slideFiles) {
    const file = zip.file(fileName);
    if (!file) continue;

    let xml = await file.async("string");
    let modified = false;

    // A. Visual DrawingML shape mask injection:
    // Injects precise blackout rectangle shapes (<p:sp>) into slide XML (<p:spTree>)
    const slideMatch = fileName.match(/slide(\d+)\.xml/i);
    if (slideMatch) {
      const slideNum = parseInt(slideMatch[1], 10);
      const slideBoxes = boxesBySlide[slideNum] || [];

      if (slideBoxes.length > 0) {

        // 2. Inject visual shape masks into slide XML (<p:spTree>)
        if (xml.includes("</p:spTree>") || xml.includes("</spTree>")) {
          let injectedShapesXml = "";

          for (const box of slideBoxes) {
            const offX = Math.round(box.x * slideWidthEmu);
            const offY = Math.round(box.y * slideHeightEmu);
            const extX = Math.round(box.width * slideWidthEmu);
            const extY = Math.round(box.height * slideHeightEmu);
            const fillHex = box.color === "white" ? "FFFFFF" : "000000";
            const borderHex = box.color === "white" ? "CCCCCC" : "222222";
            const textHex = box.color === "white" ? "000000" : "FFFFFF";
            const labelText = box.label ? String(box.label).trim() : "";

            // Font size scaled to box height: ~40% of box height in pts (1 pt = 100 in OpenXML sz attribute)
            const heightPt = (extY / 914400) * 72;
            const fontSz = Math.min(2400, Math.max(900, Math.round(heightPt * 35)));

            const shape = `<p:sp><p:nvSpPr><p:cNvPr id="${box.shapeId}" name="RedactionMask_${box.shapeId}" descr="REDACTION_MASK"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${offX}" y="${offY}"/><a:ext cx="${extX}" cy="${extY}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="${borderHex}"/></a:solidFill></a:ln></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="45720" tIns="45720" rIns="45720" bIns="45720" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/>${labelText ? `<a:r><a:rPr lang="en-US" b="1" sz="${fontSz}"><a:solidFill><a:srgbClr val="${textHex}"/></a:solidFill></a:rPr><a:t>${escapeXml(labelText)}</a:t></a:r>` : ""}</a:p></p:txBody></p:sp>`;

            injectedShapesXml += shape;
          }

          if (xml.includes("</p:spTree>")) {
            xml = xml.replace("</p:spTree>", `${injectedShapesXml}</p:spTree>`);
          } else if (xml.includes("</spTree>")) {
            xml = xml.replace("</spTree>", `${injectedShapesXml}</spTree>`);
          }
          modified = true;
        }
      }
    }

    // B. Redact matching text runs (both exact terms and phrases)
    for (const item of textItemsToMask) {
      const term = item.term;
      const fillHex = item.color === "white" ? "FFFFFF" : "000000";
      const textColor = item.color === "white" ? "000000" : "FFFFFF";

      let maskString = "";
      if (item.label && item.label.trim()) {
        maskString = ` [ ${item.label.trim()} ] `;
      } else if (item.color === "white") {
        maskString = " ".repeat(Math.max(4, term.length));
      } else {
        maskString = "█".repeat(Math.max(6, Math.min(30, term.length)));
      }

      const safeTerm = escapeRegex(escapeXml(term)).replace(/\\s+/g, "\\s+");
      const tRegex = new RegExp(
        `(<a:t(?:\\s+[^>]*)?>)([\\s\\S]*?)(${safeTerm})([\\s\\S]*?<\\/a:t>)`,
        "gi"
      );

      if (tRegex.test(xml)) {
        modified = true;
        xml = xml.replace(
          new RegExp(
            `(<a:r(?:\\s+[^>]*)?>)([\\s\\S]*?<a:t(?:\\s+[^>]*)?>)([\\s\\S]*?)(${safeTerm})([\\s\\S]*?<\\/a:t>[\\s\\S]*?<\\/a:r>)`,
            "gi"
          ),
          (match, rOpen, tOpen, before, matched, afterAndClose) => {
            const maskedRun = `<a:r><a:rPr b="1"><a:solidFill><a:srgbClr val="${textColor}"/></a:solidFill><a:highlight><a:srgbClr val="${fillHex}"/></a:highlight></a:rPr><a:t>${escapeXml(maskString)}</a:t></a:r>`;
            let out = "";
            if (before) out += `${rOpen}${tOpen}${before}</a:t></a:r>`;
            out += maskedRun;
            if (afterAndClose && afterAndClose !== "</a:t></a:r>") {
              out += `<a:r>${tOpen}${afterAndClose}`;
            }
            return out;
          }
        );
      }
    }

    if (modified) {
      anyModified = true;
      zip.file(fileName, xml);
    }
  }

  if (!anyModified) return fileBuffer;

  return await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

function formatMaskLabel(label, color = "black") {
  const trimmed = label ? String(label).trim() : "";
  if (trimmed) {
    const unbracketed = trimmed.replace(/^\[+\s*/, "").replace(/\s*\]+$/, "").trim();
    return unbracketed ? `[ ${unbracketed} ]` : trimmed;
  }
  return "[REDACTED]";
}

/**
 * Applies redactions directly to an Excel (.xlsx) workbook XML.
 * Supports direct cellRef replacements (<c r="B2">), term replacements in sharedStrings.xml,
 * and worksheet cell values without converting to PDF.
 */
async function applyRedactionsToXlsx(xlsxBufferOrPath, redactions = []) {
  const JSZip = require("jszip");

  const fileBuffer = Buffer.isBuffer(xlsxBufferOrPath)
    ? xlsxBufferOrPath
    : fs.readFileSync(xlsxBufferOrPath);

  const boxes = normalizeRedactionBoxes(redactions);
  if (boxes.length === 0) return fileBuffer;

  const itemsToMask = [];
  const cellsToMask = [];
  const seenTerms = new Set();

  for (const box of boxes) {
    const customLabel = box.label && String(box.label).trim() ? String(box.label).trim() : "";
    let term = (box.matchedText || box.rawText || (!box.cellRef && customLabel ? customLabel : "")).trim();
    if (term) {
      const lines = term.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 2);
      for (const line of lines) {
        if (!seenTerms.has(line.toLowerCase())) {
          seenTerms.add(line.toLowerCase());
          itemsToMask.push({ term: line, color: box.color || "black", label: customLabel });
        }
      }
      if (lines.length > 1 && !seenTerms.has(term.toLowerCase())) {
        seenTerms.add(term.toLowerCase());
        itemsToMask.push({ term, color: box.color || "black", label: customLabel });
      }
    }

    if (box.cellRef) {
      cellsToMask.push({
        cellRef: box.cellRef.toUpperCase(),
        sheetIndex: box.sheetIndex !== null ? box.sheetIndex : (box.pageNumber ? box.pageNumber - 1 : null),
        sheetName: box.sheetName ? String(box.sheetName).toLowerCase().trim() : "",
        color: box.color || "black",
        label: customLabel,
      });
    }
  }

  if (itemsToMask.length === 0 && cellsToMask.length === 0) return fileBuffer;

  const zip = await JSZip.loadAsync(fileBuffer);

  // 1. Shared Strings (most common storage in XLSX)
  const sharedStringsFile = zip.file("xl/sharedStrings.xml");
  if (sharedStringsFile && itemsToMask.length > 0) {
    let sstXml = await sharedStringsFile.async("string");
    let modified = false;

    for (const item of itemsToMask) {
      const term = item.term;
      const maskString = formatMaskLabel(item.label, item.color);

      const safeTerm = escapeRegex(escapeXml(term)).replace(/\s+/g, "\\s+");
      const safeRawTerm = escapeRegex(term).replace(/\s+/g, "\\s+");

      const tRegex = new RegExp(`(<t(?:\\s+[^>]*)?>)([\\s\\S]*?)(${safeTerm}|${safeRawTerm})([\\s\\S]*?<\\/t>)`, "gi");
      if (tRegex.test(sstXml)) {
        modified = true;
        sstXml = sstXml.replace(tRegex, (match, open, before, matched, afterAndClose) => {
          return `${open}${before}${escapeXml(maskString)}${afterAndClose}`;
        });
      }
    }

    if (modified) {
      zip.file("xl/sharedStrings.xml", sstXml);
    }
  }

  // 2. Discover Sheet order from xl/workbook.xml & rels
  const sheetMap = []; // [{ sheetName, rId, path }]
  const wbFile = zip.file("xl/workbook.xml");
  const relsFile = zip.file("xl/_rels/workbook.xml.rels");
  const relMap = {};

  if (relsFile) {
    const relsXml = await relsFile.async("string");
    const relMatches = relsXml.matchAll(/<Relationship[^>]+Id="([^"]+)"[^>]+Target="([^"]+)"/gi);
    for (const m of relMatches) {
      let target = m[2];
      if (!target.startsWith("xl/")) {
        target = `xl/${target.replace(/^\//, "")}`;
      }
      relMap[m[1]] = target;
    }
  }

  if (wbFile) {
    const wbXml = await wbFile.async("string");
    const sheetMatches = wbXml.matchAll(/<sheet[^>]+name="([^"]+)"[^>]+r:id="([^"]+)"/gi);
    for (const m of sheetMatches) {
      const sName = m[1];
      const rId = m[2];
      const sPath = relMap[rId] || `xl/worksheets/sheet${sheetMap.length + 1}.xml`;
      sheetMap.push({ name: sName, rId, path: sPath });
    }
  }

  // 3. Worksheets (handles cellRef replacements, inlineStr, t="str", and direct cell values)
  const allSheetFiles = Object.keys(zip.files).filter(
    (name) => name.startsWith("xl/worksheets/") && name.endsWith(".xml")
  ).sort((a, b) => {
    const numA = parseInt(a.replace(/\D/g, ""), 10) || 0;
    const numB = parseInt(b.replace(/\D/g, ""), 10) || 0;
    return numA - numB;
  });

  const sheetsToProcess = sheetMap.length > 0
    ? sheetMap.map((s, idx) => ({ path: s.path, name: s.name, index: idx }))
    : allSheetFiles.map((p, idx) => ({ path: p, name: `Sheet${idx + 1}`, index: idx }));

  for (const sheetInfo of sheetsToProcess) {
    const sheetFile = zip.file(sheetInfo.path);
    if (!sheetFile) continue;

    let sheetXml = await sheetFile.async("string");
    let modified = false;

    // A. Apply direct cell coordinate redactions (e.g. B2, C4)
    if (cellsToMask.length > 0) {
      const targetCells = cellsToMask.filter((c) => {
        if (c.sheetIndex !== null && c.sheetIndex !== undefined) {
          return c.sheetIndex === sheetInfo.index;
        }
        if (c.sheetName) {
          return c.sheetName === sheetInfo.name.toLowerCase();
        }
        return true;
      });

      for (const cell of targetCells) {
        const maskString = formatMaskLabel(cell.label, cell.color);

        const safeRef = escapeRegex(cell.cellRef);
        // Replace existing cell element: <c r="B2" ...> ... </c>
        const cellRegex = new RegExp(`(<c\\b[^>]*?\\br="${safeRef}"[^>]*?>)([\\s\\S]*?)(<\\/c>)`, "gi");
        if (cellRegex.test(sheetXml)) {
          modified = true;
          sheetXml = sheetXml.replace(cellRegex, () => {
            return `<c r="${cell.cellRef}" t="inlineStr"><is><t>${escapeXml(maskString)}</t></is></c>`;
          });
        } else {
          // Self-closing cell element: <c r="B2" ... />
          const selfClosingRegex = new RegExp(`<c\\b[^>]*?\\br="${safeRef}"[^>]*?\\/>`, "gi");
          if (selfClosingRegex.test(sheetXml)) {
            modified = true;
            sheetXml = sheetXml.replace(selfClosingRegex, () => {
              return `<c r="${cell.cellRef}" t="inlineStr"><is><t>${escapeXml(maskString)}</t></is></c>`;
            });
          }
        }
      }
    }

    // B. Apply term / text matches across worksheet XML
    for (const item of itemsToMask) {
      const term = item.term;
      const maskString = formatMaskLabel(item.label, item.color);

      const safeTerm = escapeRegex(escapeXml(term)).replace(/\s+/g, "\\s+");
      const safeRawTerm = escapeRegex(term).replace(/\s+/g, "\\s+");

      // Match <v>cellValue</v>
      const vRegex = new RegExp(`(<v>)([\\s\\S]*?)(${safeTerm}|${safeRawTerm})([\\s\\S]*?<\\/v>)`, "gi");
      if (vRegex.test(sheetXml)) {
        modified = true;
        sheetXml = sheetXml.replace(vRegex, (match, open, before, matched, afterAndClose) => {
          return `${open}${before}${escapeXml(maskString)}${afterAndClose}`;
        });
      }

      // Match <is><t>inlineStr</t></is>
      const isRegex = new RegExp(`(<is>[\\s\\S]*?<t(?:\\s+[^>]*)?>)([\\s\\S]*?)(${safeTerm}|${safeRawTerm})([\\s\\S]*?<\\/t>[\\s\\S]*?<\\/is>)`, "gi");
      if (isRegex.test(sheetXml)) {
        modified = true;
        sheetXml = sheetXml.replace(isRegex, (match, open, before, matched, afterAndClose) => {
          return `${open}${before}${escapeXml(maskString)}${afterAndClose}`;
        });
      }
    }

    if (modified) {
      zip.file(sheetInfo.path, sheetXml);
    }
  }

  return await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

/**
 * Applies redactions directly to plain text / CSV files.
 */
function applyRedactionsToText(textBufferOrPath, redactions = []) {
  const content = Buffer.isBuffer(textBufferOrPath)
    ? textBufferOrPath.toString("utf8")
    : fs.readFileSync(textBufferOrPath, "utf8");

  const boxes = normalizeRedactionBoxes(redactions);
  if (boxes.length === 0) {
    return Buffer.isBuffer(textBufferOrPath) ? textBufferOrPath : Buffer.from(content, "utf8");
  }

  const itemsToMask = [];
  const seenTerms = new Set();

  for (const box of redactions) {
    const customLabel = box.label && String(box.label).trim() ? String(box.label).trim() : "";
    let term = (box.matchedText || box.rawText || (box.label && String(box.label).trim()) || "").trim();
    if (term) {
      const lines = term.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 2);
      for (const line of lines) {
        if (!seenTerms.has(line.toLowerCase())) {
          seenTerms.add(line.toLowerCase());
          itemsToMask.push({ term: line, color: box.color || "black", label: customLabel });
        }
      }
      if (lines.length > 1 && !seenTerms.has(term.toLowerCase())) {
        seenTerms.add(term.toLowerCase());
        itemsToMask.push({ term, color: box.color || "black", label: customLabel });
      }
    }
  }

  if (itemsToMask.length === 0) {
    return Buffer.isBuffer(textBufferOrPath) ? textBufferOrPath : Buffer.from(content, "utf8");
  }

  let out = content;
  for (const item of itemsToMask) {
    const term = item.term;
    const maskString = item.label && item.label.trim()
      ? `[ ${item.label.trim()} ]`
      : (item.color === "white" ? " ".repeat(Math.max(4, term.length)) : "[REDACTED]");

    const safeTerm = escapeRegex(term).replace(/\s+/g, "\\s+");
    out = out.replace(new RegExp(safeTerm, "gi"), maskString);
  }

  return Buffer.from(out, "utf8");
}

/**
 * Checks whether a document or file supports redaction.
 */
function isRedactionSupported(filename = "", mimetype = "") {
  const mimeStr = (mimetype || mime.lookup(filename) || "").toLowerCase();
  const ext = path.extname(filename || "").toLowerCase();

  const isPdf = mimeStr.includes("pdf") || ext === ".pdf";
  const isImage = mimeStr.startsWith("image/") || [".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif", ".tiff"].includes(ext);
  const isDocx = [".docx", ".doc", ".odt", ".rtf"].includes(ext);
  const isPptx = [".pptx", ".ppt", ".odp"].includes(ext);
  const isXlsx = [".xlsx", ".xls", ".ods"].includes(ext);
  const isText = [".txt", ".csv", ".log"].includes(ext);
  const isSupported = isPdf || isImage || isDocx || isPptx || isXlsx || isText;

  let nativeMime = mimeStr;
  if (isDocx) nativeMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  else if (isPptx) nativeMime = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  else if (isXlsx) nativeMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  else if (isText) nativeMime = "text/plain";
  else if (isPdf) nativeMime = "application/pdf";

  return {
    isSupported,
    isPdf,
    isImage,
    isDocx,
    isPptx,
    isXlsx,
    isText,
    isOffice: isDocx || isPptx || isXlsx || isText,
    mimeType: nativeMime,
  };
}

/**
 * Redacts a file buffer or disk path, automatically selecting PDF, Docx, Pptx, Xlsx, Sharp image, or Text.
 * Never converts office formats to PDF, ensuring co-editing remains functional!
 */
async function processRedactions(filePathOrBuffer, filename, redactions = []) {
  const boxes = normalizeRedactionBoxes(redactions);
  if (boxes.length === 0) {
    if (Buffer.isBuffer(filePathOrBuffer)) return filePathOrBuffer;
    return fs.readFileSync(filePathOrBuffer);
  }

  const { isPdf, isImage, isDocx, isPptx, isXlsx, isText } = isRedactionSupported(filename);

  if (isDocx) {
    return await applyRedactionsToDocx(filePathOrBuffer, boxes);
  }

  if (isPptx) {
    return await applyRedactionsToPptx(filePathOrBuffer, boxes);
  }

  if (isXlsx) {
    return await applyRedactionsToXlsx(filePathOrBuffer, boxes);
  }

  if (isText) {
    return applyRedactionsToText(filePathOrBuffer, boxes);
  }

  const isBufferPdf = Buffer.isBuffer(filePathOrBuffer) && filePathOrBuffer.slice(0, 5).toString().startsWith("%PDF");
  if (isPdf || isBufferPdf) {
    const inputBuf = Buffer.isBuffer(filePathOrBuffer)
      ? filePathOrBuffer
      : fs.readFileSync(filePathOrBuffer);
    return await applyRedactionsToPdf(inputBuf, boxes);
  }

  if (isImage) {
    return await applyRedactionsToImage(filePathOrBuffer, boxes);
  }

  // Fallback
  if (Buffer.isBuffer(filePathOrBuffer)) return filePathOrBuffer;
  return fs.readFileSync(filePathOrBuffer);
}

module.exports = {
  normalizeRedactionBoxes,
  applyRedactionsToPdf,
  applyRedactionsToImage,
  applyRedactionsToDocx,
  applyRedactionsToPptx,
  applyRedactionsToXlsx,
  applyRedactionsToText,
  isRedactionSupported,
  processRedactions,
};
