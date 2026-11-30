const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const db = require("../../db");
const sharp = require("sharp");
const JSZip = require("jszip");
const {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
} = require("pdf-lib");

/**
 * High-efficiency Image Compressor using Sharp (Target: 75-85% size reduction)
 * @param {Buffer} buffer 
 * @param {string} ext 
 * @returns {Promise<Buffer>}
 */
async function compressImageBuffer(buffer, ext) {
  try {
    let pipeline = sharp(buffer, { failOnError: false }).rotate(); // Auto-rotate EXIF
    const metadata = await pipeline.metadata();

    // Standard HD dimension: 1280px max dimension ensures crisp visual fidelity while slashing 75-85% size
    const MAX_DIMENSION = 1280;
    if (
      (metadata.width && metadata.width > MAX_DIMENSION) ||
      (metadata.height && metadata.height > MAX_DIMENSION)
    ) {
      pipeline = pipeline.resize({
        width: metadata.width > metadata.height ? MAX_DIMENSION : undefined,
        height: metadata.height >= metadata.width ? MAX_DIMENSION : undefined,
        fit: "inside",
        withoutEnlargement: true,
      });
    }

    const format = (ext || "").replace(".", "").toLowerCase();

    if (format === "png") {
      if (metadata.hasAlpha) {
        // PNG with transparency: use 8-bit adaptive color quantization & max DEFLATE
        const quantizedPng = await pipeline
          .png({
            compressionLevel: 9,
            quality: 45,
            palette: true,
            colours: 128,
            effort: 10,
          })
          .toBuffer();
        return quantizedPng;
      } else {
        // Solid PNGs (photos, documents, scans): mozjpeg yields ~80% size savings
        const [jpegBuf, pngBuf] = await Promise.all([
          pipeline
            .clone()
            .jpeg({
              quality: 48,
              progressive: true,
              mozjpeg: true,
              chromaSubsampling: "4:2:0",
              trellisQuantisation: true,
              overshootDeringing: true,
            })
            .toBuffer(),
          pipeline
            .clone()
            .png({
              compressionLevel: 9,
              quality: 45,
              palette: true,
              colours: 128,
              effort: 10,
            })
            .toBuffer(),
        ]);
        return jpegBuf.length < pngBuf.length ? jpegBuf : pngBuf;
      }
    } else if (format === "webp") {
      return await pipeline
        .webp({ quality: 45, effort: 6, smartSubsample: true })
        .toBuffer();
    } else if (format === "avif") {
      return await pipeline
        .avif({ quality: 45, effort: 6 })
        .toBuffer();
    } else {
      // JPG / JPEG / BMP / TIFF / JFIF / Fallback
      return await pipeline
        .jpeg({
          quality: 48,
          progressive: true,
          mozjpeg: true,
          chromaSubsampling: "4:2:0",
          trellisQuantisation: true,
          overshootDeringing: true,
        })
        .toBuffer();
    }
  } catch (err) {
    console.warn("⚠️ [Image Compression Error]:", err.message);
    return buffer;
  }
}

/**
 * Compress an image file on disk.
 * @param {string} filePath 
 * @param {string} ext 
 * @returns {Promise<Buffer>}
 */
async function compressImage(filePath, ext) {
  const fileBuffer = await fs.promises.readFile(filePath);
  const compressed = await compressImageBuffer(fileBuffer, ext);
  return compressed && compressed.length < fileBuffer.length ? compressed : fileBuffer;
}

/**
 * Compress Office OpenXML files (.docx, .xlsx, .pptx) by re-compressing inner media & re-zipping DEFLATE level 9.
 * @param {string} filePath 
 * @returns {Promise<Buffer>}
 */
async function compressOfficeXml(filePath) {
  const fileBuffer = await fs.promises.readFile(filePath);
  const zip = await JSZip.loadAsync(fileBuffer);

  const mediaEntries = [];
  const xmlEntries = [];

  zip.forEach((relativePath, file) => {
    if (!file.dir) {
      const lower = relativePath.toLowerCase();
      if (
        lower.endsWith(".png") ||
        lower.endsWith(".jpg") ||
        lower.endsWith(".jpeg") ||
        lower.endsWith(".webp") ||
        lower.endsWith(".bmp") ||
        lower.endsWith(".tif") ||
        lower.endsWith(".tiff")
      ) {
        mediaEntries.push({ relativePath, file });
      } else if (lower.endsWith(".xml") || lower.endsWith(".rels")) {
        xmlEntries.push({ relativePath, file });
      }
    }
  });

  // Re-compress all embedded media images
  for (const { relativePath, file } of mediaEntries) {
    try {
      const imgBuffer = await file.async("nodebuffer");
      const imgExt = path.extname(relativePath);
      const compressedImg = await compressImageBuffer(imgBuffer, imgExt);
      if (compressedImg && compressedImg.length < imgBuffer.length) {
        zip.file(relativePath, compressedImg);
      }
    } catch (err) {
      // Ignore single inner media failure
    }
  }

  // Minify XML files (strip inter-tag whitespace safely)
  for (const { relativePath, file } of xmlEntries) {
    try {
      const xmlStr = await file.async("string");
      const minifiedXml = xmlStr.replace(/>\s+</g, "><").trim();
      if (minifiedXml.length < xmlStr.length) {
        zip.file(relativePath, minifiedXml);
      }
    } catch (err) {
      // Ignore single XML failure
    }
  }

  // Re-generate zip with maximum DEFLATE compression level 9
  const compressedBuffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: {
      level: 9,
    },
  });

  return compressedBuffer.length < fileBuffer.length ? compressedBuffer : fileBuffer;
}

/**
 * Deep PDF Compression: Re-encodes embedded image XObjects with sharp & recompresses object streams.
 * Target: 70-85% size reduction on PDFs with scans, photos, or unoptimized streams.
 * @param {string} filePath 
 * @returns {Promise<Buffer>}
 */
async function compressPdf(filePath) {
  const fileBuffer = await fs.promises.readFile(filePath);
  try {
    const pdfDoc = await PDFDocument.load(fileBuffer, { ignoreEncryption: true });
    const initialPageCount = pdfDoc.getPageCount();
    if (initialPageCount === 0) return fileBuffer;

    const indirectObjects = pdfDoc.context.enumerateIndirectObjects();
    let modifiedImages = 0;

    for (const [ref, obj] of indirectObjects) {
      if (!(obj instanceof PDFRawStream)) continue;
      const dict = obj.dict;
      if (!dict) continue;

      const subtype = dict.get(PDFName.of("Subtype"))?.toString();
      if (subtype !== "/Image") continue;

      const filter = dict.get(PDFName.of("Filter"))?.toString();
      const widthObj = dict.get(PDFName.of("Width"));
      const heightObj = dict.get(PDFName.of("Height"));
      const origWidth = widthObj ? (widthObj.asNumber ? widthObj.asNumber() : Number(widthObj.toString())) : null;
      const origHeight = heightObj ? (heightObj.asNumber ? heightObj.asNumber() : Number(heightObj.toString())) : null;

      let compressedImgBuf = null;
      let newWidth = origWidth;
      let newHeight = origHeight;

      if (filter === "/DCTDecode") {
        // Embedded JPEG XObject
        try {
          const imgBuf = Buffer.from(obj.contents);
          let pipeline = sharp(imgBuf, { failOnError: false });
          const meta = await pipeline.metadata();

          const MAX_DIM = 1280;
          if ((meta.width && meta.width > MAX_DIM) || (meta.height && meta.height > MAX_DIM)) {
            pipeline = pipeline.resize({
              width: meta.width > meta.height ? MAX_DIM : undefined,
              height: meta.height >= meta.width ? MAX_DIM : undefined,
              fit: "inside",
              withoutEnlargement: true,
            });
          }

          const compressed = await pipeline
            .jpeg({
              quality: 55,
              mozjpeg: true,
              progressive: false,
              chromaSubsampling: "4:2:0",
            })
            .toBuffer();

          if (compressed.length < imgBuf.length) {
            compressedImgBuf = compressed;
            const newMeta = await sharp(compressed).metadata();
            newWidth = newMeta.width || origWidth;
            newHeight = newMeta.height || origHeight;
          }
        } catch (e) {
          // Keep original
        }
      } else if (filter === "/FlateDecode" || !filter) {
        // Embedded Deflate or Raw pixel stream
        try {
          let rawData;
          try {
            rawData = zlib.inflateSync(Buffer.from(obj.contents));
          } catch {
            rawData = Buffer.from(obj.contents);
          }

          const cs = dict.get(PDFName.of("ColorSpace"))?.toString();
          const bpc = dict.get(PDFName.of("BitsPerComponent"))?.asNumber
            ? dict.get(PDFName.of("BitsPerComponent")).asNumber()
            : 8;

          let channels = 3;
          if (cs === "/DeviceGray") channels = 1;
          else if (cs === "/DeviceRGB") channels = 3;
          else if (cs === "/DeviceCMYK") channels = 4;

          if (
            origWidth &&
            origHeight &&
            bpc === 8 &&
            (channels === 1 || channels === 3 || channels === 4) &&
            rawData.length >= origWidth * origHeight * channels
          ) {
            let pipeline = sharp(rawData.slice(0, origWidth * origHeight * channels), {
              raw: { width: origWidth, height: origHeight, channels },
            });

            const MAX_DIM = 1280;
            if (origWidth > MAX_DIM || origHeight > MAX_DIM) {
              pipeline = pipeline.resize({
                width: origWidth > origHeight ? MAX_DIM : undefined,
                height: origHeight >= origWidth ? MAX_DIM : undefined,
                fit: "inside",
                withoutEnlargement: true,
              });
            }

            const compressed = await pipeline
              .jpeg({ quality: 55, mozjpeg: true, chromaSubsampling: "4:2:0" })
              .toBuffer();

            if (compressed.length < obj.contents.length) {
              compressedImgBuf = compressed;
              const newMeta = await sharp(compressed).metadata();
              newWidth = newMeta.width || origWidth;
              newHeight = newMeta.height || origHeight;

              // Convert Filter to DCTDecode (JPEG) and standard RGB
              dict.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
              dict.delete(PDFName.of("DecodeParms"));
              dict.set(PDFName.of("ColorSpace"), PDFName.of("DeviceRGB"));
              dict.set(PDFName.of("BitsPerComponent"), PDFNumber.of(8));
            }
          }
        } catch (e) {
          // Keep original
        }
      }

      if (compressedImgBuf) {
        obj.contents = new Uint8Array(compressedImgBuf);
        dict.set(PDFName.of("Length"), PDFNumber.of(compressedImgBuf.length));
        if (newWidth && newHeight) {
          dict.set(PDFName.of("Width"), PDFNumber.of(newWidth));
          dict.set(PDFName.of("Height"), PDFNumber.of(newHeight));
        }
        modifiedImages++;
      }
    }

    // If no images were actually compressed, do NOT touch or rewrite the PDF
    if (modifiedImages === 0) {
      return fileBuffer;
    }

    // Do NOT use useObjectStreams: true as it causes pdf-lib to corrupt existing cross-reference object stream structures
    const compressedPdfBytes = await pdfDoc.save({
      useObjectStreams: false,
    });
    const resultBuf = Buffer.from(compressedPdfBytes);
    return resultBuf.length < fileBuffer.length ? resultBuf : fileBuffer;
  } catch (err) {
    console.warn("⚠️ [PDF Compression Warning]:", err.message);
    return fileBuffer;
  }
}

/**
 * Compress text-based files (.json, .txt, .csv, .md, .xml, .log)
 * @param {string} filePath 
 * @param {string} ext 
 * @returns {Promise<Buffer>}
 */
async function compressText(filePath, ext) {
  const stats = await fs.promises.stat(filePath);
  if (stats.size > 15 * 1024 * 1024) {
    return null; // Skip in-memory text/CSV splitting for files > 15MB
  }
  const content = await fs.promises.readFile(filePath, "utf8");
  const extClean = (ext || "").toLowerCase();

  if (extClean === ".json") {
    try {
      const parsed = JSON.parse(content);
      const minified = JSON.stringify(parsed);
      return Buffer.from(minified, "utf8");
    } catch (e) {
      return Buffer.from(content, "utf8");
    }
  } else if (extClean === ".csv" || extClean === ".tsv") {
    // Clean CSV lines, strip trailing spaces from cells, eliminate trailing empty lines
    const delimiter = extClean === ".tsv" ? "\t" : ",";
    const cleanedLines = content
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line, idx, arr) => idx < arr.length - 1 || line.trim().length > 0);
    return Buffer.from(cleanedLines.join("\n"), "utf8");
  } else {
    // Clean text, normalize CRLF to LF, collapse excessive trailing whitespace
    const cleaned = content
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+$/gm, "")
      .trim();
    return Buffer.from(cleaned, "utf8");
  }
}

/**
 * Main function to compress document file after metadata / summary generation.
 * @param {string} filePath - Absolute or relative path to file.
 * @param {number|null} docOrVersionId - Database ID of document or version.
 * @param {boolean} isVersion - True if docOrVersionId belongs to `versions` table.
 */
async function compressDocumentFile(filePath, docOrVersionId = null, isVersion = false) {
  try {
    if (!filePath) {
      return { compressed: false, reason: "No file path provided" };
    }

    const absPath = path.resolve(filePath);
    if (!fs.existsSync(absPath)) {
      console.warn(`[Compression] File not found: ${absPath}`);
      return { compressed: false, reason: "File not found" };
    }

    const statsBefore = await fs.promises.stat(absPath);
    const originalSize = statsBefore.size;

    if (originalSize === 0) {
      return { compressed: false, compressedSize: 0, reason: "Empty file" };
    }

    // 🛡️ Safety check for Big Files: Prevent V8 memory / buffer crashes on files > 50MB
    const MAX_SAFE_IN_MEMORY_COMPRESSION = 50 * 1024 * 1024; // 50MB
    if (originalSize > MAX_SAFE_IN_MEMORY_COMPRESSION) {
      console.log(
        `ℹ️ [Compression Skipped] ${path.basename(absPath)} (${(originalSize / (1024 * 1024)).toFixed(1)} MB) exceeds 50MB safe memory threshold. Preserving original file safely.`
      );
      return { compressed: false, compressedSize: originalSize, reason: "File too large for safe in-memory compression" };
    }

    const ext = path.extname(absPath).toLowerCase();
    let compressedBuffer = null;

    if (
      [
        ".jpg",
        ".jpeg",
        ".png",
        ".webp",
        ".bmp",
        ".tif",
        ".tiff",
        ".jfif",
        ".avif",
      ].includes(ext)
    ) {
      compressedBuffer = await compressImage(absPath, ext);
    } else if ([".docx", ".xlsx", ".pptx"].includes(ext)) {
      compressedBuffer = await compressOfficeXml(absPath);
    } else if (ext === ".pdf") {
      compressedBuffer = await compressPdf(absPath);
    } else if (
      [".json", ".txt", ".csv", ".tsv", ".md", ".xml", ".log"].includes(ext)
    ) {
      compressedBuffer = await compressText(absPath, ext);
    }

    if (compressedBuffer && compressedBuffer.length < originalSize) {
      const compressedSize = compressedBuffer.length;
      await fs.promises.writeFile(absPath, compressedBuffer);

      const savedBytes = originalSize - compressedSize;
      const ratio = ((savedBytes / originalSize) * 100).toFixed(1);

      console.log(
        `🗜️ [Compression Success] ${path.basename(absPath)} | ${originalSize} -> ${compressedSize} bytes (${ratio}% compressed)`
      );

      // Update Database size if ID provided
      if (docOrVersionId) {
        try {
          if (isVersion) {
            await db.query("UPDATE versions SET size = ? WHERE id = ?", [
              compressedSize,
              docOrVersionId,
            ]);
          } else {
            await db.query("UPDATE documents SET size = ? WHERE id = ?", [
              compressedSize,
              docOrVersionId,
            ]);
          }

          // 📡 Broadcast realtime socket update so UI refreshes automatically without page reload
          try {
            const { getIO } = require("../../socket");
            const io = getIO();
            if (io) {
              io.emit("documentsUpdated", {
                type: "file_compressed",
                documentId: docOrVersionId,
                isVersion,
                newSize: compressedSize,
              });
              console.log(
                `📡 [Realtime Socket] Broadcasted documentsUpdated for compressed document ID ${docOrVersionId}`
              );
            }
          } catch (socketErr) {
            console.warn("⚠️ Could not emit socket event for compression:", socketErr.message);
          }
        } catch (dbErr) {
          console.error(
            `[Compression] Database size update failed for ID ${docOrVersionId}:`,
            dbErr.message
          );
        }
      }

      return {
        compressed: true,
        originalSize,
        compressedSize,
        savedBytes,
        ratio: `${ratio}%`,
      };
    } else {
      console.log(`🗜️ [Compression Skipped] ${path.basename(absPath)} is already optimal.`);
      return {
        compressed: false,
        compressedSize: originalSize,
        reason: "No size reduction",
      };
    }
  } catch (err) {
    console.error(`❌ [Compression Error] ${filePath}:`, err.message);
    return { compressed: false, error: err.message };
  }
}

module.exports = {
  compressDocumentFile,
  compressImage,
  compressImageBuffer,
  compressOfficeXml,
  compressPdf,
  compressText,
};

