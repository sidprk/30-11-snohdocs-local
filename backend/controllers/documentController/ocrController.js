const path = require("path");
const fs = require("fs");
const db = require("../../db");
const { searchOcrDocument } = require("../../services/ocrService");

exports.ocrSearchDocument = async (req, res) => {
  try {
    const { id } = req.params;
    const { q, versionId } = req.query;

    if (!q || !q.trim()) {
      return res.json({ success: true, matches: [], totalMatches: 0 });
    }

    // 1. Fetch document or version filepath
    let docPath = null;
    if (versionId) {
      const [vRows] = await db.query(
        "SELECT filepath FROM document_versions WHERE id = ?",
        [versionId]
      );
      if (vRows.length > 0) {
        docPath = vRows[0].filepath;
      }
    }

    if (!docPath) {
      const [dRows] = await db.query(
        "SELECT filepath FROM documents WHERE id = ?",
        [id]
      );
      if (dRows.length === 0) {
        return res.status(404).json({ message: "Document not found" });
      }
      docPath = dRows[0].filepath;
    }

    const absolutePath = path.resolve(process.cwd(), docPath);
    if (!fs.existsSync(absolutePath)) {
      return res.status(404).json({ message: "File not found on server disk" });
    }

    // 2. Perform OCR search
    const cacheKey = versionId ? `v_${versionId}` : `d_${id}`;
    const matches = await searchOcrDocument(cacheKey, absolutePath, q);

    return res.json({
      success: true,
      query: q,
      totalMatches: matches.length,
      matches,
    });
  } catch (err) {
    console.error("Error in ocrSearchDocument:", err);
    return res.status(500).json({
      message: "OCR Search failed",
      error: err.message,
    });
  }
};
