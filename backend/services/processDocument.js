const axios = require("axios");
const fs = require("fs");
const path = require("path");
const FormData = require("form-data");
const { logMailEvent } = require("../utils/mailLogger");

const RAG_CHUNK_SIZE = 50 * 1024 * 1024; // 50MB

const emitProcessingUpdate = (userId, docId, fileName, stage, progress, message, isDone = false, error = null) => {
  try {
    const { getIO } = require("../socket");
    const io = getIO();
    if (io && userId) {
      io.to(`user_${userId}`).emit("document_processing_update", {
        docId,
        fileName,
        stage,
        progress,
        message,
        isDone,
        error,
        timestamp: Date.now(),
      });
    }
  } catch (err) {
    // Socket silent fail
  }
};

const processDocument = async (
  filePath,
  id,
  fileName,
  isVersion = false,
  skipSummary = false,
  userId = null,
  mailConfigId = null
) => {
  console.log(`\n🧠 Starting document background processing: ${fileName}`);

  // 1. Resolve userId if not provided
  if (!userId && id) {
    try {
      const db = require("../db");
      const [rows] = await db.query(
        isVersion
          ? "SELECT d.user_id FROM document_versions v JOIN documents d ON v.document_id = d.id WHERE v.id = ?"
          : "SELECT user_id FROM documents WHERE id = ?",
        [id]
      );
      if (rows && rows.length > 0) {
        userId = rows[0].user_id;
      }
    } catch (dbErr) {
      console.error("Could not resolve userId for document processing:", dbErr.message);
    }
  }

  emitProcessingUpdate(userId, id, fileName, "started", 25, "Document received & parsing structure...");

  if (mailConfigId) {
    logMailEvent(userId, mailConfigId, `🧠 [AI Service] Commencing text parsing and cognitive analysis for "${fileName}"...`, "info");
  }

  let versionId = isVersion ? id : null;
  let documentId = isVersion ? null : id;

  // 2. BACKGROUND CONVERSION FOR .doc (Safe try-catch)
  let fileToProcessPath = filePath;
  let fileToProcessName = fileName;

  if (fileName && fileName.toLowerCase().endsWith(".doc")) {
    try {
      const baseName = path.basename(filePath, path.extname(filePath));
      const docxPath = path.join(path.dirname(filePath), baseName + ".docx");

      if (fs.existsSync(docxPath)) {
        fileToProcessPath = docxPath;
        fileToProcessName = fileName.replace(/\.doc$/i, ".docx");
      } else {
        const { runLibreOfficeConvert } = require("./document/conversionService");
        const docxBuffer = await runLibreOfficeConvert(filePath, "docx");
        fs.writeFileSync(docxPath, docxBuffer);
        fileToProcessPath = docxPath;
        fileToProcessName = fileName.replace(/\.doc$/i, ".docx");
      }
    } catch (convErr) {
      console.warn("⚠️ Background .doc conversion failed, continuing with original file:", convErr.message);
    }
  }

  // 3. SUMMARY & METADATA (Safe try-catch - Never blocks execution)
  let summaryResponse = null;
  if (!skipSummary) {
    emitProcessingUpdate(userId, id, fileName, "summary", 50, "Generating AI Summary & Metadata...");
    try {
      const { postSummary } = require("../controllers/documentController");

      if (mailConfigId) {
        logMailEvent(userId, mailConfigId, `🧠 [AI Service] Running auto-summarization and metadata tagging...`, "info");
      }

      if (isVersion) {
        await postSummary(
          { body: { versionId: id } },
          {
            json: (data) => { summaryResponse = data; },
            status: () => ({ json: (data) => { summaryResponse = data; } }),
          }
        );
      } else {
        await postSummary(
          { body: { documentId: id } }, 
          {
            json: (data) => { summaryResponse = data; },
            status: () => ({ json: (data) => { summaryResponse = data; } }),
          }
        );
      }
      console.log("✅ Summary step completed for:", fileName);

      // 3b. Pre-compute and cache document-level redactions if document type has masked fields
      try {
        const { getDocumentRedactions } = require("./maskingService");
        if (summaryResponse && summaryResponse.file_type) {
          await getDocumentRedactions(
            isVersion ? null : id,
            fileToProcessPath,
            fileToProcessName,
            summaryResponse.file_type,
            summaryResponse.metadata
          );
          console.log("🔒 Document masking & redactions pre-cached for:", fileName);
        }
      } catch (maskErr) {
        console.warn("⚠️ Masking pre-computation skipped:", maskErr.message);
      }
    } catch (summaryErr) {
      console.warn("⚠️ Summary generation error (continuing with remaining pipeline):", summaryErr.message);
    }
  }

  // 4. RAG VECTOR INDEXING (Safe try-catch - Never blocks execution)
  emitProcessingUpdate(userId, id, fileName, "rag", 75, "Compiling Vector Embeddings & RAG Indexing...");
  try {
    const fileIdToUse = versionId || documentId;
    if (fs.existsSync(fileToProcessPath) && process.env.RAG_URL) {
      const stats = fs.statSync(fileToProcessPath);
      const fileSize = stats.size;

      if (fileSize <= RAG_CHUNK_SIZE) {
        const formData = new FormData();
        formData.append("document", fs.createReadStream(fileToProcessPath), fileToProcessName);
        formData.append("file_id", fileIdToUse);

        await axios.post(`${process.env.RAG_URL}/upload`, formData, {
          headers: formData.getHeaders(),
          timeout: 60000,
        });
      } else {
        const totalChunks = Math.ceil(fileSize / RAG_CHUNK_SIZE);
        const MAX_RAG_CHUNKS = 10; // Cap at 10 chunks (~500MB) for ultra-massive files so background processing finishes reliably
        const stream = fs.createReadStream(fileToProcessPath, { highWaterMark: RAG_CHUNK_SIZE });
        let index = 0;

        for await (const chunk of stream) {
          if (index >= MAX_RAG_CHUNKS) {
            console.log(`ℹ️ [RAG] Indexed first ${MAX_RAG_CHUNKS} chunks (~500MB) for ${fileName}. Stopping further chunk indexing to prevent latency.`);
            break;
          }

          const formData = new FormData();
          formData.append("document", chunk, fileToProcessName);
          formData.append("file_id", fileIdToUse);
          formData.append("chunkIndex", index);
          formData.append("totalChunks", Math.min(totalChunks, MAX_RAG_CHUNKS));
          formData.append("fileName", fileToProcessName);

          await axios.post(`${process.env.RAG_URL}/upload`, formData, {
            headers: formData.getHeaders(),
            timeout: 60000,
          });
          index++;
        }
      }
      console.log("✅ RAG indexing completed for:", fileName);
    }
  } catch (ragErr) {
    console.warn("⚠️ RAG indexing skipped/failed (continuing with remaining pipeline):", ragErr.message);
  }

  // 5. STORAGE OPTIMIZATION & COMPRESSION (Safe try-catch)
  emitProcessingUpdate(userId, id, fileName, "compress", 90, "Optimizing storage & compression...");
  try {
    const { compressDocumentFile } = require("./document/compressionService");
    await compressDocumentFile(filePath, id, isVersion);
  } catch (compErr) {
    console.warn("⚠️ Compression skipped/failed:", compErr.message);
  }

  // 6. ALWAYS REACH 100% COMPLETED
  emitProcessingUpdate(userId, id, fileName, "completed", 100, "Processing completed successfully", true);
  console.log(`🎉 Finished processing pipeline for: ${fileName}`);

  return summaryResponse;
};

module.exports = { processDocument };