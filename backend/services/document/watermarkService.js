const db = require("../../db");
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const mime = require("mime-types");
const { PDFDocument, StandardFonts, rgb, degrees } = require("pdf-lib");

/**
 * Resolves user email from request object (JWT user or DB fallback)
 */
async function resolveUserEmail(req) {
  if (!req) return "";
  if (req.user?.email && typeof req.user.email === "string" && req.user.email.trim()) {
    return req.user.email.trim();
  }
  const uId = req.user?.userId || req.user?.id;
  if (uId) {
    try {
      const [rows] = await db.query("SELECT email FROM userstable WHERE id = ?", [
        uId,
      ]);
      if (rows.length > 0 && rows[0].email) {
        return rows[0].email.trim();
      }
    } catch (err) {
      console.error("Error resolving user email from db:", err);
    }
  }
  if (req.query?.email && typeof req.query.email === "string" && req.query.email.trim()) {
    return req.query.email.trim();
  }
  if (req.body?.email && typeof req.body.email === "string" && req.body.email.trim()) {
    return req.body.email.trim();
  }
  return "";
}

/**
 * Formats bottom watermark action label
 */
function getActionLabel(action = "") {
  const act = (action || "").toUpperCase().trim();
  if (act === "DOWNLOAD" || act === "DOWNLOADED") return "Downloaded";
  if (act === "PRINT" || act === "PRINTED") return "Printed";
  if (act === "SHARE" || act === "SHARED") return "Shared";
  if (act) {
    const capitalized = act.charAt(0).toUpperCase() + act.slice(1).toLowerCase();
    return capitalized.endsWith("ed") ? capitalized : `${capitalized}ed`;
  }
  return "Shared";
}

/**
 * Generates mandatory bottom watermark text:
 * Format: "Confidential: Downloaded by user@example.com"
 * Format: "Confidential: Printed by user@example.com"
 * Format: "Confidential: Shared by user@example.com"
 */
function getBottomWatermarkText(userEmail = "", action = "Shared") {
  const email = (userEmail || "").trim();
  const act = (action || "").toUpperCase().trim();

  if (email) {
    if (act === "DOWNLOAD" || act === "DOWNLOADED") {
      return `Confidential: Downloaded by ${email}`;
    }
    if (act === "PRINT" || act === "PRINTED") {
      return `Confidential: Printed by ${email}`;
    }
    return `Confidential: ${email}`;
  }
  if (act) {
    const actionLabel = getActionLabel(action);
    return `Confidential: ${actionLabel}`;
  }
  return `Confidential`;
}

/**
 * Fetches active copyright text from DB
 */
async function getActiveCopyrightText(userEmail = "") {
  try {
    const [rows] = await db.query(
      "SELECT text FROM copyright_text WHERE id = 1"
    );

    let text = "© 2026 All rights reserved.";
    if (rows.length > 0 && rows[0].text) {
      text = rows[0].text;
    }

    // Dynamic variable replacements (clean up if legacy tags remain)
    if (userEmail) {
      text = text
        .replace(/\{email\}/gi, userEmail)
        .replace(/\{user_email\}/gi, userEmail)
        .replace(/\{userEmail\}/g, userEmail);
    }
    const today = new Date().toLocaleDateString("en-GB"); // DD/MM/YYYY
    text = text
      .replace(/\{date\}/gi, today)
      .replace(/\{year\}/gi, new Date().getFullYear().toString());

    return text;
  } catch (err) {
    console.error("Error fetching copyright text:", err);
    return "© 2026 All rights reserved.";
  }
}

/**
 * Applies diagonal center watermark and mandatory bottom watermark to a PDF
 */
async function addPdfWatermark(arrayBufferOrBuffer, watermarkText, options = {}) {
  const opts = typeof options === "string" ? { userEmail: options } : (options || {});
  const {
    userEmail = "",
    action = "Share",
    showBottomEmail = true,
    bottomText: customBottomText,
  } = opts;

  let effectiveBottomText = customBottomText;
  if (!effectiveBottomText && showBottomEmail) {
    effectiveBottomText = getBottomWatermarkText(userEmail, action);
  }

  const existingPdfBytes = arrayBufferOrBuffer;
  const pdfDoc = await PDFDocument.load(existingPdfBytes, { ignoreEncryption: true });
  const helveticaFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBoldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pages = pdfDoc.getPages();
  const angle = 30;
  const rad = (angle * Math.PI) / 180;
  const cosTheta = Math.cos(rad);
  const sinTheta = Math.sin(rad);

  for (const page of pages) {
    const { width, height } = page.getSize();
    const mediaBox = page.getMediaBox ? page.getMediaBox() : { x: 0, y: 0 };
    const originX = mediaBox.x || 0;
    const originY = mediaBox.y || 0;

    // 1. Center Rotated Watermark (Copyright / Watermark text - bolder and slightly larger)
    const allowCenter = opts.showCenterWatermark !== false;
    let centerText = (watermarkText && watermarkText.trim()) ? watermarkText.trim() : "";
    if (!centerText && userEmail) {
      centerText = userEmail;
    }

    if (allowCenter && centerText) {
      // Clean, compact font size stuck firmly within the page
      const fontSize = Math.min(24, Math.max(16, Math.floor(Math.min(width, height) / 28)));
      const textWidth = helveticaBoldFont.widthOfTextAtSize(centerText, fontSize);
      const textHeight = fontSize * 0.8; // cap-height estimate

      // Centering formula for rotated text
      const x = originX + width / 2 - (textWidth / 2) * cosTheta + (textHeight / 2) * sinTheta;
      const y = originY + height / 2 - (textWidth / 2) * sinTheta - (textHeight / 2) * cosTheta;

      page.drawText(centerText, {
        x,
        y,
        size: fontSize,
        font: helveticaBoldFont,
        color: rgb(0.15, 0.15, 0.15),
        rotate: degrees(angle),
        opacity: 0.16,
      });
    }

    // 2. Bottom Dynamic Watermark (e.g. "Confidential: Share by user@example.com")
    if (showBottomEmail && effectiveBottomText && effectiveBottomText.trim()) {
      const bottomFontSize = Math.min(10.5, Math.max(9.0, Math.floor(Math.min(width, height) / 55)));
      const bottomString = effectiveBottomText.trim();
      const bottomTextWidth = helveticaBoldFont.widthOfTextAtSize(bottomString, bottomFontSize);

      // Centered at bottom of page with safe margin above edge
      const bottomX = originX + (width - bottomTextWidth) / 2;
      const bottomY = originY + 22; // 22 points from bottom edge

      // Subtle backing bar for readability over tables/graphics
      const padX = 8;
      const padY = 3;
      page.drawRectangle({
        x: Math.max(originX + 4, bottomX - padX),
        y: bottomY - padY,
        width: bottomTextWidth + padX * 2,
        height: bottomFontSize + padY * 2,
        color: rgb(0.98, 0.98, 0.98),
        opacity: 0.75,
      });

      page.drawText(bottomString, {
        x: Math.max(originX + 8, bottomX),
        y: bottomY,
        size: bottomFontSize,
        font: helveticaBoldFont,
        color: rgb(0.12, 0.12, 0.12),
        opacity: 0.88,
      });
    }
  }

  const modifiedBytes = await pdfDoc.save();
  return Buffer.from(modifiedBytes);
}

function escapeXml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Applies diagonal center watermark and mandatory bottom watermark to an Image
 */
async function addImageWatermark(filePath, watermarkText, options = {}) {
  const opts = typeof options === "string" ? { userEmail: options } : (options || {});
  const {
    opacity = 0.16,
    rotate = -30,
    fontSizeRatio = 0.055,
    dx = 0,
    dy = 0,
    userEmail = "",
    action = "Share",
    showBottomEmail = true,
    bottomText: customBottomText,
  } = opts;

  let effectiveBottomText = customBottomText;
  if (!effectiveBottomText && showBottomEmail) {
    effectiveBottomText = getBottomWatermarkText(userEmail, action);
  }

  const image = sharp(filePath);
  const metadata = await image.metadata();

  const width = metadata.width || 800;
  const height = metadata.height || 600;

  const fontSize = Math.max(
    18,
    Math.floor(Math.min(width, height) * fontSizeRatio)
  );

  const bottomFontSize = Math.max(14, Math.floor(Math.min(width, height) * 0.028));

  const svg = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <style>
        .wm { fill: #000; fill-opacity: ${opacity}; font-family: Arial, Helvetica, sans-serif; font-weight: 700; font-size: ${fontSize}px; letter-spacing: 1px; text-anchor: middle; }
        .wm-bg { fill: #fff; fill-opacity: 0.75; rx: 4; ry: 4; }
        .wm-bottom { fill: #111; fill-opacity: 0.88; font-family: Arial, Helvetica, sans-serif; font-weight: 700; font-size: ${bottomFontSize}px; text-anchor: middle; }
      </style>
      ${(opts.showCenterWatermark !== false && ((watermarkText && watermarkText.trim()) || userEmail)) ? `
      <g transform="translate(${width / 2 + dx}, ${height / 2 + dy}) rotate(${rotate})">
        <text class="wm" x="0" y="0">${escapeXml((watermarkText && watermarkText.trim()) ? watermarkText : `Confidential: ${userEmail}`)}</text>
      </g>` : ''}
      ${showBottomEmail && effectiveBottomText && effectiveBottomText.trim() ? `
      <rect class="wm-bg" x="${width * 0.15}" y="${height - 34}" width="${width * 0.7}" height="${bottomFontSize + 10}" />
      <text class="wm-bottom" x="${width / 2}" y="${height - 20}">${escapeXml(effectiveBottomText.trim())}</text>
      ` : ''}
    </svg>
  `;

  const format =
    metadata.format === "png" || metadata.format === "webp"
      ? metadata.format
      : "jpeg";

  const outputBuffer = await image
    .composite([{ input: Buffer.from(svg), blend: "over" }])
    .toFormat(format)
    .toBuffer();

  const mimeType =
    format === "png"
      ? "image/png"
      : format === "webp"
      ? "image/webp"
      : "image/jpeg";

  const resolvedFilename = typeof filePath === "string" ? path.basename(filePath) : "image";
  return {
    buffer: outputBuffer,
    mime: mimeType,
    filename: resolvedFilename,
  };
}

/**
 * Adds native watermark / confidential note to Word (.docx) documents
 */
async function addDocxWatermark(filePathOrBuffer, watermarkText, options = {}) {
  const JSZip = require("jszip");
  const { userEmail = "", action = "Downloaded" } = options;
  const bottomWatermark = getBottomWatermarkText(userEmail, action);
  const effectiveBottomText = (watermarkText && watermarkText.trim())
    ? `${watermarkText} - ${bottomWatermark}`
    : bottomWatermark;

  try {
    const fileBuffer = Buffer.isBuffer(filePathOrBuffer)
      ? filePathOrBuffer
      : fs.readFileSync(filePathOrBuffer);
    const zip = await JSZip.loadAsync(fileBuffer);
    const docXmlFile = zip.file("word/document.xml");

    if (docXmlFile) {
      let docXml = await docXmlFile.async("string");
      const footerParagraph = `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="240" w:after="120"/></w:pPr><w:r><w:rPr><w:i/><w:color w:val="666666"/><w:sz w:val="18"/></w:rPr><w:t>${escapeXml(effectiveBottomText)}</w:t></w:r></w:p>`;

      // OpenXML requires w:sectPr to be the last child of w:body.
      // Inserting after w:sectPr invalidates document layout, section properties, and table direction.
      const lastSectIdx = docXml.lastIndexOf("<w:sectPr");
      if (lastSectIdx !== -1) {
        docXml = docXml.substring(0, lastSectIdx) + footerParagraph + docXml.substring(lastSectIdx);
      } else if (docXml.includes("</w:body>")) {
        docXml = docXml.replace("</w:body>", `${footerParagraph}</w:body>`);
      }
      zip.file("word/document.xml", docXml);
      return await zip.generateAsync({
        type: "nodebuffer",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
      });
    }

    return fileBuffer;
  } catch (err) {
    console.error("Error adding native Word watermark:", err.message);
    return Buffer.isBuffer(filePathOrBuffer) ? filePathOrBuffer : fs.readFileSync(filePathOrBuffer);
  }
}

/**
 * Returns watermarked buffer ONLY for PDF, Images, and Docs (.docx, .doc, .odt, .rtf).
 * All other file formats (Excel .xlsx/.xls/.csv, Text, etc.) return original untouched buffers.
 */
async function getWatermarkedBuffer(filePath, originalFilename, watermarkText, options = {}) {
  const mimeType = mime.lookup(originalFilename || filePath) || "application/octet-stream";
  const ext = path.extname(originalFilename || filePath).toLowerCase();
  const opts = typeof options === "string" ? { userEmail: options } : (options || {});

  // 1. PDF Files
  if (mimeType === "application/pdf" || ext === ".pdf") {
    let fileBuffer = fs.readFileSync(filePath);
    if (opts.redactions && opts.redactions.length > 0) {
      try {
        const { processRedactions } = require("./redactionService");
        fileBuffer = await processRedactions(fileBuffer, originalFilename || filePath, opts.redactions);
      } catch (rErr) {
        console.error("Error applying redactions in getWatermarkedBuffer:", rErr.message);
      }
    }
    const stamped = await addPdfWatermark(fileBuffer, watermarkText, opts);

    let outputFilename = originalFilename || path.basename(filePath);
    if (!outputFilename.toLowerCase().endsWith(".pdf")) {
      outputFilename = `${path.basename(outputFilename, path.extname(outputFilename))}.pdf`;
    }

    return {
      buffer: stamped,
      mime: "application/pdf",
      filename: outputFilename,
    };
  }

  // 2. Image Files
  if (mimeType && mimeType.startsWith("image/")) {
    let imgInput = filePath;
    if (opts.redactions && opts.redactions.length > 0) {
      try {
        const { processRedactions } = require("./redactionService");
        imgInput = await processRedactions(filePath, originalFilename || filePath, opts.redactions);
      } catch (rErr) {
        console.error("Error applying image redactions in getWatermarkedBuffer:", rErr.message);
      }
    }
    const result = await addImageWatermark(imgInput, watermarkText, opts);
    result.filename = originalFilename || result.filename;
    return result;
  }

  // 3. Print Action - Convert Word docs to PDF for browser printing with watermark
  const isPrintAction = String(opts.action || "").toUpperCase() === "PRINT" || String(opts.action || "").toUpperCase() === "PRINTED";

  if (isPrintAction) {
    const printableDocExts = [".docx", ".doc", ".odt", ".rtf"];

    if (printableDocExts.includes(ext)) {
      try {
        const { performRealConversion } = require("./conversionService");
        const pdfBuffer = await performRealConversion(filePath, "pdf");

        if (pdfBuffer && pdfBuffer.length > 0) {
          const stamped = await addPdfWatermark(pdfBuffer, watermarkText, opts);
          let baseName = originalFilename || path.basename(filePath);
          baseName = baseName.replace(/\.[^/.]+$/, "");
          const outputFilename = `${baseName}.pdf`;

          return {
            buffer: stamped,
            mime: "application/pdf",
            filename: outputFilename,
          };
        }
      } catch (conversionErr) {
        console.error(`Error converting ${ext} to PDF for print watermarking:`, conversionErr.message);
      }
    }
  }

  // 4. Native Word (.docx, .doc) documents with Redactions (co-editing preserved in native docx)
  if (ext === ".docx" || ext === ".doc") {
    let docxBuffer = fs.readFileSync(filePath);
    const hasRedactions = opts.redactions && opts.redactions.length > 0;
    if (hasRedactions) {
      try {
        const { applyRedactionsToDocx } = require("./redactionService");
        docxBuffer = await applyRedactionsToDocx(docxBuffer, opts.redactions);
      } catch (rErr) {
        console.error("Error applying redactions to Word document:", rErr.message);
      }
    }
    const buffer = await addDocxWatermark(docxBuffer, watermarkText, opts);
    return {
      buffer,
      mime: mimeType || "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      filename: originalFilename || path.basename(filePath),
    };
  }

  // 5. Native PowerPoint (.pptx, .ppt) documents with Redactions (co-editing preserved)
  if (ext === ".pptx" || ext === ".ppt") {
    let effectivePath = filePath;
    let effectiveFilename = originalFilename || path.basename(filePath);
    if (ext === ".ppt") {
      const baseName = path.basename(filePath, path.extname(filePath));
      const pptxPath = path.join(path.dirname(filePath), baseName + ".pptx");
      if (fs.existsSync(pptxPath)) {
        effectivePath = pptxPath;
        effectiveFilename = effectiveFilename.replace(/\.ppt$/i, ".pptx");
      }
    }
    let pptxBuffer = fs.readFileSync(effectivePath);
    const hasRedactions = opts.redactions && opts.redactions.length > 0;
    if (hasRedactions) {
      try {
        const { applyRedactionsToPptx } = require("./redactionService");
        pptxBuffer = await applyRedactionsToPptx(pptxBuffer, opts.redactions);
      } catch (rErr) {
        console.error("Error applying redactions to PowerPoint document:", rErr.message);
      }
    }
    return {
      buffer: pptxBuffer,
      mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      filename: effectiveFilename,
    };
  }

  // 6. Native Excel (.xlsx, .xls) documents with Redactions (co-editing preserved)
  if (ext === ".xlsx" || ext === ".xls") {
    let xlsxBuffer = fs.readFileSync(filePath);
    const hasRedactions = opts.redactions && opts.redactions.length > 0;
    if (hasRedactions) {
      try {
        const { applyRedactionsToXlsx } = require("./redactionService");
        xlsxBuffer = await applyRedactionsToXlsx(xlsxBuffer, opts.redactions);
      } catch (rErr) {
        console.error("Error applying redactions to Excel document:", rErr.message);
      }
    }
    return {
      buffer: xlsxBuffer,
      mime: mimeType || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      filename: originalFilename || path.basename(filePath),
    };
  }

  // 7. Native Text (.txt, .csv) files with Redactions
  if (ext === ".txt" || ext === ".csv" || ext === ".log") {
    let textBuffer = fs.readFileSync(filePath);
    const hasRedactions = opts.redactions && opts.redactions.length > 0;
    if (hasRedactions) {
      try {
        const { applyRedactionsToText } = require("./redactionService");
        textBuffer = applyRedactionsToText(textBuffer, opts.redactions);
      } catch (rErr) {
        console.error("Error applying redactions to Text document:", rErr.message);
      }
    }
    return {
      buffer: textBuffer,
      mime: mimeType || (ext === ".csv" ? "text/csv" : "text/plain"),
      filename: originalFilename || path.basename(filePath),
    };
  }

  // 8. Fallback for all other files
  const fileBuffer = fs.readFileSync(filePath);

  return {
    buffer: fileBuffer,
    mime: mimeType,
    filename: originalFilename || path.basename(filePath),
  };
}

module.exports = {
  addImageWatermark,
  addPdfWatermark,
  addDocxWatermark,
  getActiveCopyrightText,
  getBottomWatermarkText,
  getWatermarkedBuffer,
  resolveUserEmail,
};
