// documentController.js
// add comment
const db = require("../../db");
const path = require("path");
const fs = require("fs");
const axios = require("axios");
const FormData = require("form-data");
const mime = require("mime-types");
// import XLSX from "xlsx";
const mammoth = require("mammoth");
const XLSX = require("xlsx");
const { OpenAI } = require("openai");



const cleanBaseURL = process.env.AZURE_OPENAI_ENDPOINT;

const clientOptions = {
  apiKey: process.env.AZURE_OPENAI_API_KEY,
  baseURL: cleanBaseURL,
  defaultHeaders: {
    "api-key": process.env.AZURE_OPENAI_API_KEY
  }
};

const client = new OpenAI(clientOptions);

const normalizeFilePath = (filePath) => filePath.replace(/\\/g, "/");
const jwt = require("jsonwebtoken");
const JSZip = require("jszip");
const { Readable } = require("stream");
const crypto = require("crypto");
// const { runPythonConversion } = require("../../utils/runPython");
const { createNotification } = require("../../services/notificationService");
const { processDocument } = require("../../services/processDocument");
const { logActivity } = require("../../utils/activityLogger");
const { MODULES, ACTIONS } = require("../../helpers/activity");
const {
  //  normalizeFilePath,
  getRelativeFilePath,
  getAbsoluteFilePath,
  resolveFileFromDBPath,
  ensureFolders,
} = require("../../helpers/fileHelper");
const { generateFolderId } = require("../../helpers/generateFolderId");
const {
  getActiveCopyrightText,
  getWatermarkedBuffer,
} = require("../../services/document/watermarkService");
const {
  resolveFilePath,
  getActualFilePath,
  getFileAbsolutePath,
} = require("../../services/document/filePathService");
const { getNextVersionNumber } = require("../../services/document/versionService");
const { buildBulkInsertSQL } = require("../../services/document/excelPatchService");
const { runLibreOfficeConvert } = require("../../services/document/conversionService");
const { maskMetadata, maskSummaryText } = require("../../services/maskingService");

const readSampleFromStream = (filePath, maxBytes = 32768) => {
  return new Promise((resolve) => {
    let accumulated = "";
    if (!fs.existsSync(filePath)) return resolve("");
    const stream = fs.createReadStream(filePath, { encoding: "utf8", highWaterMark: 16384 });
    stream.on("data", (chunk) => {
      accumulated += chunk;
      if (Buffer.byteLength(accumulated, "utf8") >= maxBytes) {
        stream.destroy();
        resolve(accumulated);
      }
    });
    stream.on("end", () => resolve(accumulated));
    stream.on("error", (err) => {
      console.warn("⚠️ Stream sample read error:", err.message);
      resolve(accumulated);
    });
  });
};

const extractImagesFromDocx = async (docxPath) => {
  if (!fs.existsSync(docxPath)) return [];
  try {
    const zipData = fs.readFileSync(docxPath);
    const zip = await JSZip.loadAsync(zipData);
    const imageFiles = Object.keys(zip.files).filter((name) =>
      name.startsWith("word/media/") &&
      /\.(png|jpe?g|gif|webp|bmp|tiff)$/i.test(name)
    );

    if (imageFiles.length > 0) {
      imageFiles.sort((a, b) => {
        const numA = parseInt(a.match(/\d+/)?.[0] || "0", 10);
        const numB = parseInt(b.match(/\d+/)?.[0] || "0", 10);
        return numA - numB;
      });

      const extractedB64s = [];
      for (const imgName of imageFiles) {
        const imgFile = zip.file(imgName);
        if (imgFile) {
          const imgBuffer = await imgFile.async("nodebuffer");
          extractedB64s.push(imgBuffer.toString("base64"));
        }
      }
      return extractedB64s;
    }
  } catch (err) {
    console.error("❌ Failed to extract images from DOCX:", err);
  }
  return [];
};





exports.getSummary = async (req, res) => {
  const documentId = req.params.id;
  const userId = req.user.userId;
  console.log(`documentid..${documentId},...user_id..${userId}`)

  try {
    let document;

    // ✅ 1. Owner check
    const [ownerRows] = await db.query(
      "SELECT summary, file_type, metadata FROM documents WHERE id = ? AND user_id = ? AND is_deleted = 0",
      [documentId, userId]
    );

    if (ownerRows.length > 0) {
      document = ownerRows[0];
    } else {
      // ✅ 2. Shared check
      const [sharedRows] = await db.query(
        `SELECT d.summary, d.file_type, d.metadata
         FROM shared_documents sd
         JOIN documents d ON d.id = sd.document_id
         WHERE sd.document_id = ? 
           AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
           AND d.is_deleted = 0`,
        [documentId, userId, userId]
      );

      if (sharedRows.length > 0) {
        document = sharedRows[0];
      } else {
        // ✅ 3. Admin/Manager access
        const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;
        if (req.user.role === "Super Admin" || hasGeneralAccess) {
          const [adminRows] = await db.query(
            "SELECT summary, file_type, metadata FROM documents WHERE id = ? AND is_deleted = 0",
            [documentId]
          );
          if (adminRows.length > 0) {
            document = adminRows[0];
          }
        }
      }

      if (!document) {
        const [vSummaryRows] = await db.query(
          "SELECT summary, file_type, metadata FROM versions WHERE id = ? LIMIT 1",
          [documentId]
        );
        if (vSummaryRows.length > 0) {
          document = vSummaryRows[0];
        }
      }

      if (!document) {
        return res
          .status(404)
          .json({ message: "Document not found or access denied." });
      }
    }

    // ✅ 3. If no summary found
    if (!document.summary) {
      return res.status(404).json({ message: "Summary not generated yet." });
    }

    // ✅ 4. Send parsed metadata safely (with global field masking applied)
    const rawMetadata =
      typeof document.metadata === "string"
        ? JSON.parse(document.metadata || "{}")
        : document.metadata || {};
    const maskedMetadata = await maskMetadata(document.file_type, rawMetadata);
    const maskedSummary = await maskSummaryText(document.file_type, document.summary);

    res.json({
      summary: maskedSummary,
      file_type: document.file_type,
      metadata: maskedMetadata,
      cached: true,
    });
  } catch (err) {
    console.error("getSummary error:", err);
    res.status(500).json({ message: "Failed to fetch summary." });
  }
};


exports.postSummary = async (req, res) => {
  const { documentId, versionId } = req.body;
  let table;
  let recordId;


  try {
    // // ===============================
    // // 1️⃣ FETCH DOCUMENT
    // // ===============================

    let file;

    // ===============================
    // 🔥 VALIDATION
    // ===============================
    if (!documentId && !versionId) {
      return res.status(400).json({
        message: "Either documentId or versionId is required",
      });
    }

    // ===============================
    // 🔥 VERSION FLOW
    // ===============================
    if (versionId) {
      console.log("📌 Fetching VERSION:", versionId);
      table = "versions"
      recordId = versionId

      const [rows] = await db.query(
        "SELECT * FROM versions WHERE id = ?",
        [versionId]
      );

      if (rows.length === 0) {
        return res.status(404).json({ message: "Version not found" });
      }

      file = rows[0];
    }

    // ===============================
    // 🔥 DOCUMENT FLOW
    // ===============================
    else {
      console.log("📌 Fetching DOCUMENT:", documentId);
      table = "documents"
      recordId = documentId

      const [rows] = await db.query(
        "SELECT * FROM documents WHERE id = ?",
        [documentId]
      );

      if (rows.length === 0) {
        return res.status(404).json({ message: "Document not found" });
      }

      file = rows[0];
    }

    // ===============================
    // ✅ FINAL FILE
    // ===============================
    console.log("✅ File fetched:", file);

    if (!file) {
      return res.status(404).json({ message: "Document not found" });
    }

    console.log("✅ Original Document details fetched successfully");

    const filePath = path.resolve(file.filepath);
    const ext = path.extname(filePath).toLowerCase();
    const filename = file.filename;

    const [existingTypesRows] = await db.query(
      `SELECT DISTINCT file_type FROM documents WHERE file_type IS NOT NULL AND file_type != 'other' AND is_deleted = 0`
    );
    const existingFileTypes = existingTypesRows.map(r => r.file_type).filter(Boolean);
    const existingTypesString = existingFileTypes.length > 0 ? existingFileTypes.join(", ") : "None yet";

    let isImage = [".png", ".jpg", ".jpeg", ".bmp", ".tiff", ".webp"].includes(ext);
    const isPdf = ext === ".pdf";

    let extractedText = "";
    let base64ImagesArray = [];
    let summaryData = null;
    let failureReason = null;

    // ===============================
    // helper: safe JSON parse
    // ===============================
    const parseJsonSafely = (raw) => {
      if (!raw) return null;

      try {
        return JSON.parse(raw);
      } catch {
        const match = raw.match(/\{[\s\S]*\}/);
        if (!match) return null;

        try {
          return JSON.parse(match[0]);
        } catch {
          return null;
        }
      }
    };

    // ===============================
    // 2️⃣ FILE PROCESSING
    // ===============================
    try {
      // ✅ IMAGE
      if (isImage) {
        const b64 = fs.readFileSync(filePath, "base64");
        base64ImagesArray.push(b64);
      }

      // ✅ PDF
      else if (isPdf) {
        console.log("📄 Processing PDF...");

        let hasDigitalText = false;
        const pdfStats = fs.existsSync(filePath) ? fs.statSync(filePath) : null;
        const isPdfTooLargeForBuffer = pdfStats && pdfStats.size >= 2 * 1024 * 1024 * 1024 - 1024;
        const isLargePdf = pdfStats && pdfStats.size > 50 * 1024 * 1024;

        if (isPdfTooLargeForBuffer) {
          extractedText = `PDF Document exceeding 2GB limit: ${filename}`;
          hasDigitalText = true;
        } else {
          try {
            const pdfParse = require("pdf-parse");
            const dataBuffer = fs.readFileSync(filePath);
            const parsedData = await pdfParse(dataBuffer, isLargePdf ? { max: 10 } : {});
            extractedText = parsedData.text || "";

            if (extractedText.trim().replace(/\s+/g, " ").length >= 100) {
              hasDigitalText = true;
              console.log(`✅ [PDF] Successfully extracted digital text (length: ${extractedText.length}). Skipping vision/OCR.`);
            } else {
              console.log(`⚠️ [PDF] Extracted text too short (length: ${extractedText.trim().length}). Falling back to vision/OCR.`);
            }
          } catch (pdfErr) {
            console.error("❌ [PDF] Native text extraction failed, falling back to vision/OCR:", pdfErr.message);
          }
        }

        if (!hasDigitalText && (!pdfStats || pdfStats.size <= 50 * 1024 * 1024)) {
          const { spawn } = require("child_process");
          const scriptPath = path.join(__dirname, "..", "..", "python", "pdf_vision.py");

          const py = spawn("python", [scriptPath, filePath]);

          let stdoutBuffer = "";
          let stderrBuffer = "";

          py.stdout.on("data", (chunk) => {
            stdoutBuffer += chunk.toString();
          });

          py.stderr.on("data", (chunk) => {
            const errText = chunk.toString();
            stderrBuffer += errText;
            console.error("❌ Python error:", errText);
          });

          const exitCode = await new Promise((resolve, reject) => {
            py.on("close", resolve);
            py.on("error", reject);
          });

          if (exitCode !== 0) {
            throw new Error(`Python exited with code ${exitCode}. ${stderrBuffer || ""}`.trim());
          }

          const lines = stdoutBuffer
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean);

          console.log("✅ Python finished, batches:", lines.length);

          if (lines.length === 0) {
            throw new Error("Python returned no data");
          }

          let allSummaries = [];


          // process batches
          for (const line of lines) {
            try {
              let batch;
              try {
                batch = JSON.parse(line);
              } catch (err) {
                console.error("❌ Invalid JSON from Python:", line.slice(0, 300));
                continue;
              }

              if (!Array.isArray(batch) || batch.length === 0) {
                console.warn("⚠️ Empty/invalid batch skipped");
                continue;
              }

              const messages = [
                {
                  role: "system",
                  content:
                    "You are an OCR and document understanding assistant used in a document management system."
                },
                {
                  role: "user",
                  content: [
                    {
                      type: "text",
                      text: `
Analyze these document pages. The document may contain both English and Hindi text.

CRITICAL BILINGUAL RULES:
1. DO NOT translate Hindi text into English. Extract Hindi text EXACTLY as written using the Devanagari script.
2. If a field (like name, address, father's name, etc.) is written in BOTH English and Hindi, DO NOT create separate keys.
3. Combine both values into a SINGLE key using the format: "English Value / Hindi Value".
   Example: "name": "Prakash Gopichand Rathod / प्रकाश गोपीचंद राठोड"
   Example: "address": "Pune, Maharashtra / पुणे, महाराष्ट्र"
4. If the text is only in English or only in Hindi, just extract that single value.

Return ONLY valid JSON:
{
  "summary":"clear human readable summary of these specific pages (keep summary in English)",
  "file_type":"document category",
  "alert_date":"YYYY-MM-DD or null (extract the most critical date related to expiry, renewal, validity, contract end, license expiry, or certificate end)",
  "metadata":{
    "name": "Name in English / नाम हिंदी में",
    "address": "Address in English / पता हिंदी में",
    "any_other_key": "value"
  }
}

EXISTING FILE TYPES IN DATABASE: [${existingTypesString}].

CRITICAL CLASSIFICATION RULES:
1. Evaluate the REAL purpose of the document. DO NOT return generic file formats or extensions (e.g. "pdf", "docx", "xlsx", "csv", "txt", "png", "jpg") as a file_type. If it is an individual's career profile, CV, or career summary, ALWAYS classify it as "Resume". Do not classify official reports or legal records as a "resume".
2. Cross-reference the document's content with the EXISTING FILE TYPES. If it matches one of the existing file types (like "Invoice"), and that type is not a file format/extension, REUSE that exact string.
3. Invent a new, highly specific file_type (like "Purchase Order", "Resume", "Agreement") if the document belongs to that specific category, even if other generic types exist in the database.
4. Keys in metadata must be lowercase_with_underscores.
`
                    },
                    ...batch.map((b64) => ({
                      type: "image_url",
                      image_url: {
                        url: `data:image/jpeg;base64,${b64}`
                      }
                    }))
                  ]
                }
              ];

              const completion = await client.chat.completions.create({
                model: process.env.AZURE_DEPLOYMENT_NAME,
                messages,
                temperature: 0,
                max_completion_tokens: 1000,
                response_format: { type: "json_object" }
              });

              const raw = completion.choices?.[0]?.message?.content;
              const parsed = parseJsonSafely(raw);

              if (parsed) {
                allSummaries.push(parsed);
              } else {
                console.warn("⚠️ Batch AI returned invalid JSON");
              }
            } catch (err) {
              console.error("❌ Batch error:", err.message);
            }
          }

          if (allSummaries.length === 0) {
            throw new Error("No valid summaries were generated from PDF batches");
          }
          const limitedSummaries = allSummaries.slice(0, 10);

          // ===============================
          // ✅ FINAL MERGE (NO GPT 🚀)
          // ===============================

          const finalData = {
            summary: "",
            file_type: "",
            metadata: {}
          };

          for (const item of allSummaries) {
            // 🔹 summary combine
            if (item.summary) {
              finalData.summary += item.summary + "\n\n";
            }

            // 🔹 file_type (first valid)
            if (!finalData.file_type && item.file_type) {
              finalData.file_type = item.file_type;
            }

            // 🔹 metadata merge
            if (item.metadata && typeof item.metadata === "object") {
              for (const key in item.metadata) {
                // 🔥 first value preserve karega (overwrite nahi karega)
                if (!finalData.metadata[key]) {
                  finalData.metadata[key] = item.metadata[key];
                }
              }
            }
          }

          summaryData = finalData;

          // final merge
          //         const finalCompletion = await client.chat.completions.create({
          //           model: process.env.AZURE_DEPLOYMENT_NAME,
          //           messages: [
          //             {
          //               role: "system",
          //               content: "You are a document summarization engine. Return only valid JSON."
          //             },
          //             {
          //               role: "user",
          //               content: `
          // Combine the following batch-wise JSON summaries into ONE final JSON.

          // Batch summaries:

          // ${JSON.stringify(limitedSummaries)}

          // Return ONLY valid JSON in this format:
          // {
          //   "summary": "combined final summary",
          //   "file_type": "best overall document type",
          //   "metadata": {
          //     "key": "value"
          //   }
          // }
          //               `.trim()
          //             }
          //           ],
          //           temperature: 0,
          //           max_tokens: 1500,
          //           response_format: { type: "json_object" }
          //         });

          //         const rawFinal = finalCompletion.choices?.[0]?.message?.content;
          //         console.log("🧾 ===== RAW FINAL GPT OUTPUT START =====");
          //         console.log(rawFinal);
          //         console.log("🧾 ===== RAW FINAL GPT OUTPUT END =====");

          //         console.log("📏 Output length:", rawFinal?.length);
          //         try {
          //           summaryData = JSON.parse(rawFinal);
          //         } catch (err) {
          //           console.error("❌ FINAL JSON PARSE ERROR:", err.message);

          //           const match = rawFinal?.match(/\{[\s\S]*\}/);

          //           if (match) {
          //             console.log("🛠 Trying extracted JSON...");
          //             try {
          //               summaryData = JSON.parse(match[0]);
          //             } catch (e) {
          //               console.error("❌ Extracted JSON also failed");
          //             }
          //           } else {
          //             console.error("❌ No JSON found in GPT output");
          //           }
          //         }

          //         if (!summaryData) {
          //           throw new Error("Final merged summary returned invalid JSON");
          //         }

          //         isImage = false;
        }
      }

      // ✅ CSV / TSV (Stream-based sample to effortlessly handle 1GB - 30GB CSV files)
      else if ([".csv", ".tsv"].includes(ext)) {
        console.log("📊 Reading CSV/TSV sample via stream for metadata & summary...");
        extractedText = await readSampleFromStream(filePath, 32 * 1024);
      }

      // ✅ EXCEL (.xlsx, .xls)
      else if ([".xlsx", ".xls"].includes(ext)) {
        const fileStats = fs.existsSync(filePath) ? fs.statSync(filePath) : null;
        if (fileStats && fileStats.size > 20 * 1024 * 1024) {
          console.log("📊 Large Excel file detected (>20MB), parsing top 50 rows via SheetJS...");
          const wb = XLSX.readFile(filePath, { sheetRows: 50 });
          const sheet = wb.Sheets[wb.SheetNames[0]];
          extractedText = XLSX.utils.sheet_to_csv(sheet);
        } else {
          const wb = XLSX.readFile(filePath);
          const sheet = wb.Sheets[wb.SheetNames[0]];
          extractedText = XLSX.utils.sheet_to_csv(sheet);
        }
      }

      // ✅ DOCX
      else if (ext === ".docx") {
        const d = await mammoth.extractRawText({ path: filePath });
        extractedText = d.value || "";

        console.log("📄 DOCX parsing: checking for embedded images...");
        const docxImages = await extractImagesFromDocx(filePath);
        if (docxImages.length > 0) {
          base64ImagesArray.push(...docxImages);
          isImage = true;
          console.log(`📸 Successfully extracted ${docxImages.length} images from DOCX.`);
        }
      }

      // ✅ DOC
      else if (ext === ".doc") {
        const baseName = path.basename(filePath, path.extname(filePath));
        const docxPath = path.join(path.dirname(filePath), baseName + ".docx");
        let pathToExtract = docxPath;
        if (!fs.existsSync(docxPath)) {
          console.log(`🔄 Converting .doc file to DOCX for text extraction: ${filePath}`);
          try {
            const docxBuffer = await runLibreOfficeConvert(filePath, "docx");
            fs.writeFileSync(docxPath, docxBuffer);
          } catch (convErr) {
            console.error("❌ Failed to convert .doc to DOCX in summary controller:", convErr);
            pathToExtract = filePath;
          }
        }
        if (fs.existsSync(pathToExtract) && pathToExtract.endsWith(".docx")) {
          const d = await mammoth.extractRawText({ path: pathToExtract });
          extractedText = d.value || "";

          console.log("📄 Converted .doc DOCX parsing: checking for embedded images...");
          const docImages = await extractImagesFromDocx(pathToExtract);
          if (docImages.length > 0) {
            base64ImagesArray.push(...docImages);
            isImage = true;
            console.log(`📸 Successfully extracted ${docImages.length} images from converted .doc DOCX.`);
          }
        } else {
          extractedText = "";
        }
      }

      // ✅ TEXT / OTHER
      else {
        const fileStats = fs.existsSync(filePath) ? fs.statSync(filePath) : null;
        if (fileStats && fileStats.size > 20 * 1024 * 1024) {
          console.log("📄 Large text file detected (>20MB), reading sample via stream...");
          extractedText = await readSampleFromStream(filePath, 32 * 1024);
        } else {
          extractedText = fs.readFileSync(filePath, "utf8");
        }
      }
    } catch (err) {
      failureReason = `File processing failed: ${err.message}`;
      console.error(failureReason);
    }

    // ===============================
    // 3️⃣ GPT ANALYSIS (IMAGE / TEXT)
    // ===============================
    try {
      if (!failureReason && !summaryData) {
        let messages;

        // image files
        if (isImage && base64ImagesArray.length > 0) {
          messages = [
            {
              role: "system",
              content:
                "You are an OCR and document understanding assistant used in a document management system."
            },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: `
Analyze this document. It may contain text and page images.

${extractedText ? `Here is the raw text extracted from the document:\n"""\n${extractedText}\n"""\n` : ""}

Analyze the provided page images and any text above, then return ONLY valid JSON:
{
  "summary": "clear human readable summary",
  "file_type": "document category",
  "alert_date": "YYYY-MM-DD or null (extract the most critical date related to expiry, renewal, validity, contract end, license expiry, or certificate end)",
  "metadata": {
    "key": "value"
  }
}

EXISTING FILE TYPES IN DATABASE: [${existingTypesString}].

CRITICAL CLASSIFICATION RULES:
1. Evaluate the REAL purpose of the document. DO NOT return "document", "file", or generic file formats/extensions (e.g. "pdf", "docx", "xlsx", "csv", "txt", "png", "jpg") as a file_type.
2. Be highly specific: e.g., if it is an individual's career profile, work experience, or CV, ALWAYS classify it as "Resume". Other examples: "Purchase Order", "Invoice", "Bank Statement", "Agreement", "Identity Proof", "Letter", "Report".
3. Cross-reference with EXISTING FILE TYPES. If it matches one of the existing file types, and that type is not a file format/extension, REUSE that exact string.
4. Invent a new specific type (like "Purchase Order", "Resume", "Salary Slip") if the document belongs to that specific category, even if other generic types exist in the database.
5. metadata keys must be lowercase_with_underscores.
                  `.trim()
                },
                ...base64ImagesArray.map((b64) => ({
                  type: "image_url",
                  image_url: {
                    url: `data:image/jpeg;base64,${b64}`
                  }
                }))
              ]
            }
          ];
        } else {
          // text-based files
          const promptText = `
Analyze this document and return ONLY valid JSON:
{
  "summary": "clear human readable summary",
  "file_type": "document category",
  "alert_date": "YYYY-MM-DD or null (extract the most critical date related to expiry, renewal, validity, contract end, license expiry, or certificate end)",
  "metadata": {
    "key": "value"
  }
}

EXISTING FILE TYPES IN DATABASE: [${existingTypesString}].

CRITICAL CLASSIFICATION RULES:
1. Evaluate the REAL purpose of the document. DO NOT return "document", "file", or generic file formats/extensions (e.g. "pdf", "docx", "xlsx", "csv", "txt", "png", "jpg") as a file_type.
2. Be highly specific: e.g., if it is an individual's career profile, work experience, or CV, ALWAYS classify it as "Resume". Other examples: "Purchase Order", "Invoice", "Bank Statement", "Agreement", "Identity Proof", "Letter", "Report".
3. Cross-reference with EXISTING FILE TYPES. If it matches one of the existing file types, and that type is not a file format/extension, REUSE that exact string.
4. Invent a new specific type (like "Purchase Order", "Resume", "Salary Slip") if the document belongs to that specific category, even if other generic types exist in the database.
5. metadata keys must be lowercase_with_underscores.

Filename: ${filename}

Document Content:
"""
${extractedText ? extractedText.slice(0, 12000) : "No text extracted"}
"""
          `.trim();

          messages = [
            {
              role: "system",
              content: "You are a document understanding assistant."
            },
            {
              role: "user",
              content: promptText
            }
          ];
        }

        const completion = await client.chat.completions.create({
          model: process.env.AZURE_DEPLOYMENT_NAME,
          messages,
          temperature: 0,
          max_completion_tokens: 1500,
          response_format: { type: "json_object" }
        });

        const raw = completion.choices?.[0]?.message?.content;
        summaryData = parseJsonSafely(raw);

        if (!summaryData) {
          failureReason = "Invalid JSON returned by AI";
        }
      }
    } catch (err) {
      failureReason = `AI generation failed: ${err.message}`;
      console.error(failureReason);
    }

    console.log(`🤖 [postSummary] Extracted Text Length: ${extractedText?.length || 0}`);
    if (isImage) console.log(`🖼️ [postSummary] Processing as Image (B64 images: ${base64ImagesArray.length})`);

    // ===============================
    // 4️⃣ FALLBACK
    // ===============================
    if (!summaryData) {
      summaryData = {
        reason: failureReason || "Metadata extraction failed"
      };
    }

    // ===============================
    // 5️⃣ SAVE TO DB
    // ===============================
    const summaryText = summaryData.summary || null;
    const fileType = summaryData.file_type || ext.replace(".", "") || "other";
    const alertDate = summaryData.alert_date || null;

    console.log(`✅ [postSummary] Final Classified Type: "${fileType}", Auto-detected Alert Date: "${alertDate}"`);

    let existingMetadata = {};
    if (file && file.metadata) {
      try {
        existingMetadata = typeof file.metadata === "string"
          ? JSON.parse(file.metadata)
          : file.metadata;
      } catch (e) {
        existingMetadata = {};
      }
    }

    const mergedMetadata = {
      ...existingMetadata,
      ...summaryData
    };

    await db.query(
      `UPDATE ${table}
       SET summary = ?, file_type = ?, metadata = ?
       WHERE id = ?`,
      [
        summaryText,
        fileType,
        JSON.stringify(mergedMetadata),
        recordId
      ]
    );

    // Save alert_date to main document if no alert is currently set
    const mainDocId = versionId ? (file ? file.document_id : null) : documentId;
    if (mainDocId && alertDate) {
      try {
        const [[existingDoc]] = await db.query(
          "SELECT alert_date FROM documents WHERE id = ?",
          [mainDocId]
        );
        if (existingDoc && !existingDoc.alert_date) {
          await db.query(
            "UPDATE documents SET alert_date = ? WHERE id = ?",
            [alertDate, mainDocId]
          );
          console.log(`✅ [postSummary] Auto-populated alert_date = "${alertDate}" for document ID ${mainDocId}`);
        } else {
          console.log(`⚠️ [postSummary] Alert date already set manually on document ID ${mainDocId}. Skipping auto-populate.`);
        }
      } catch (alertErr) {
        console.error("❌ Failed to auto-populate alert_date:", alertErr.message);
      }
    }

    // ===============================
    // 6️⃣ RESPONSE
    // ===============================
    const safeResponseMetadata = await maskMetadata(
      fileType,
      typeof mergedMetadata === "string" ? JSON.parse(mergedMetadata) : mergedMetadata
    );
    const safeSummaryText = await maskSummaryText(fileType, summaryText);

    return res.json({
      success: true,
      summary: safeSummaryText,
      file_type: fileType,
      metadata: safeResponseMetadata
    });
  } catch (err) {
    console.error("❌ postSummary fatal:", err);
    return res.status(500).json({
      success: false,
      message: "Summary failed"
    });
  }
};


exports.getVersionSummary = async (req, res) => {
  const { versionId } = req.params;
  const userId = req.user.userId;
  const userRole = req.user.role;

  console.log("📄 Version Summary Request - Admin Access Check:");
  console.log("Version ID:", versionId);

  try {
    // First get version to check parent document access
    const [versionRows] = await db.query(
      `SELECT * FROM versions WHERE id = ?`,
      [versionId]
    );

    if (versionRows.length === 0) {
      // Fallback: check documents table if versionId is actually a document ID or original version 0
      const [docRows] = await db.query(
        "SELECT * FROM documents WHERE id = ? AND is_deleted = 0",
        [versionId]
      );
      if (docRows.length > 0) {
        const doc = docRows[0];
        let rawMeta = {};
        try {
          rawMeta = typeof doc.metadata === "string" ? JSON.parse(doc.metadata || "{}") : doc.metadata || {};
        } catch (e) {
          rawMeta = {};
        }
        const maskedMeta = await maskMetadata(doc.file_type || doc.filename, rawMeta);
        const maskedSummary = await maskSummaryText(doc.file_type || doc.filename, doc.summary);
        return res.json({
          summary: maskedSummary,
          metadata: maskedMeta,
          filename: doc.filename,
          upload_date: doc.upload_date,
          uploaded_by: doc.user_id,
          document_id: doc.id
        });
      }
      return res.status(404).json({ message: "Version not found" });
    }

    const version = versionRows[0];

    // ✅ Check if user has access to the parent document (same logic as getVersionDetails)
    let hasAccess = false;

    // 1. Check if user is owner of parent document
    const [ownerCheck] = await db.query(
      "SELECT id FROM documents WHERE id = ? AND user_id = ? AND is_deleted = 0",
      [version.document_id, userId]
    );

    if (ownerCheck.length > 0) {
      hasAccess = true;
    }

    // 2. Check if parent document is shared with user
    if (!hasAccess) {
      const [sharedCheck] = await db.query(
        `SELECT sd.id FROM shared_documents sd
         JOIN documents d ON d.id = sd.document_id
         WHERE sd.document_id = ? 
           AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
           AND d.is_deleted = 0`,
        [version.document_id, userId, userId]
      );

      if (sharedCheck.length > 0) {
        hasAccess = true;
      }
    }

    // 3. ✅ ENHANCED: Admin has access to all version summaries
    const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;
    if (!hasAccess && (userRole === "Super Admin" || hasGeneralAccess)) {
      hasAccess = true;
    }

    if (!hasAccess) {
      return res
        .status(403)
        .json({ message: "Access denied to this version summary" });
    }

    // Now fetch the summary
    const [rows] = await db.query(
      `SELECT summary, metadata, filename, upload_date, uploaded_by, document_id
       FROM versions 
       WHERE id = ?`,
      [versionId]
    );
    console.log(`dude..rows...${rows[0]}`)

    if (rows.length === 0) {
      return res.status(404).json({ message: "Version not found" });
    }

    const versionRow = rows[0];
    const rawVMetadata = typeof versionRow.metadata === "string"
      ? JSON.parse(versionRow.metadata || "{}")
      : versionRow.metadata || {};
    const maskedVMetadata = await maskMetadata(versionRow.filename, rawVMetadata);

    res.json({
      ...versionRow,
      metadata: maskedVMetadata,
    });
  } catch (err) {
    console.error("Error fetching version summary:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getVersionDetails = async (req, res) => {
  const { versionId } = req.params;
  const userId = req.user.userId;
  const userRole = req.user.role;

  console.log("📄 Version Details Request:", versionId);

  try {
    let version;
    let isOwner = false;
    let isShared = false;

    // 1️⃣ User is OWNER of main document?
    const [ownerRows] = await db.query(
      `
      SELECT 
        v.*,
        d.*,

        v.id AS version_id,
        v.filename AS version_filename,
        v.size AS version_size,

        COALESCE(CONCAT(u.firstname,' ',u.lastname), u.email) AS owner_name,
        u.email AS owner_email,
        f.name AS folder_name

      FROM versions v
      JOIN documents d ON v.document_id = d.id AND d.is_deleted = 0
      JOIN userstable u ON d.user_id = u.id
      LEFT JOIN folders f ON d.folder_id = f.id

      WHERE v.id = ? AND d.user_id = ?
      `,
      [versionId, userId]
    );

    if (ownerRows.length > 0) {
      version = ownerRows[0];
      isOwner = true;
      console.log("✅ User is owner of version document");
    } else {
      // 2️⃣ Document shared with user?
      const [sharedRows] = await db.query(
        `
        SELECT 
          v.*,
          d.*,

          v.id AS version_id,
          v.filename AS version_filename,
          v.size AS version_size,

          COALESCE(CONCAT(u.firstname,' ',u.lastname), u.email) AS owner_name,
          u.email AS owner_email,
          f.name AS folder_name,
          sd.role AS shared_role,
          sd.expiry_date

        FROM shared_documents sd
        JOIN documents d ON d.id = sd.document_id AND d.is_deleted = 0
        JOIN versions v ON v.document_id = d.id
        JOIN userstable u ON d.user_id = u.id
        LEFT JOIN folders f ON d.folder_id = f.id

        WHERE v.id = ? 
          AND ((sd.group_id IS NULL AND sd.shared_to = ?) OR (sd.group_id IS NOT NULL AND sd.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?)))
        `,
        [versionId, userId, userId]
      );

      if (sharedRows.length > 0) {
        version = sharedRows[0];
        isShared = true;
        console.log("✅ Version is shared with user");
      }
    }

    // 3️⃣ Super Admin access
    const hasGeneralAccess = req.user.permissions && req.user.permissions.canViewGeneralPage;
    if (!version && (userRole === "Super Admin" || hasGeneralAccess)) {
      console.log("👨‍💼 Super Admin accessing version...");

      const [adminRows] = await db.query(
        `
        SELECT 
          v.*,
          d.*,

          v.id AS version_id,
          v.filename AS version_filename,
          v.size AS version_size,

          COALESCE(CONCAT(u.firstname,' ',u.lastname), u.email) AS owner_name,
          u.email AS owner_email,
          f.name AS folder_name

        FROM versions v
        JOIN documents d ON d.id = v.document_id
        JOIN userstable u ON d.user_id = u.id
        LEFT JOIN folders f ON d.folder_id = f.id

        WHERE v.id = ?
        `,
        [versionId]
      );

      if (adminRows.length > 0) {
        version = adminRows[0];
        console.log("✅ Admin access granted");
      }
    }

    // 4️⃣ Fallback to main document if versionId was passed for an original document
    if (!version) {
      const [docRows] = await db.query(
        `SELECT 
          d.*,
          d.id AS version_id,
          d.filename AS version_filename,
          d.size AS version_size,
          d.version AS version_number,
          COALESCE(CONCAT(u.firstname,' ',u.lastname), u.email) AS owner_name,
          u.email AS owner_email,
          f.name AS folder_name
        FROM documents d
        JOIN userstable u ON d.user_id = u.id
        LEFT JOIN folders f ON d.folder_id = f.id
        WHERE d.id = ? AND d.is_deleted = 0`,
        [versionId]
      );
      if (docRows.length > 0) {
        version = docRows[0];
      }
    }

    if (!version) {
      return res.status(404).json({
        message: "Version not found or access denied",
      });
    }

    // 5️⃣ SAFE metadata parsing
    let safeMetadata = {};
    try {
      if (typeof version.metadata === "string" && version.metadata.trim() !== "") {
        safeMetadata = JSON.parse(version.metadata);
      } else if (typeof version.metadata === "object" && version.metadata !== null) {
        safeMetadata = version.metadata;
      }
    } catch (e) {
      console.log("⚠️ Invalid metadata JSON in version, ignoring");
      safeMetadata = {};
    }

    // 6️⃣ updated_at fallback safe
    const updatedAt =
      version.updated_at ||
      version.version_updated_at ||
      version.upload_date ||
      null;

    // 7️⃣ FINAL RESPONSE – SAME AS ORIGINAL DETAILS API
    const response = {
      id: version.version_id,
      document_id: version.document_id,

      filename: version.version_filename,
      mimetype: version.mimetype,
      size: version.version_size,

      upload_date: version.upload_date,
      updated_at: updatedAt,

      version_number: version.version_number,

      owner: version.owner_name,
      owner_email: version.owner_email,

      folder_name: version.folder_name || "Root",

      access_type: isOwner ? "owner" : isShared ? "shared" : "admin",

      shared_role: version.shared_role || null,
      expiry_date: version.expiry_date || null,

      is_versioned: true,
      file_type: version.file_type,
      summary: version.summary || null,

      metadata: await maskMetadata(version.file_type || version.version_filename, safeMetadata),

      user_id: version.user_id,
      original_owner: version.owner_name,
    };

    console.log("🔥 FINAL VERSION DETAILS:", response);

    res.json(response);
  } catch (err) {
    console.error("❌ Get version details error:", err);
    res.status(500).json({ message: "Server error" });
  }
};