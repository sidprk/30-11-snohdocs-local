const path = require("path");
const fs = require("fs");
const db = require("../../db");
const { detectDocumentSections } = require("../../services/sectionService");

exports.getDocumentSections = async (req, res) => {
  try {
    const { id } = req.params;
    const { versionId } = req.query;

    if (!id) {
      return res.status(400).json({ success: false, message: "Document ID is required" });
    }

    // 1. Fetch document or version filepath
    let docPath = null;
    let fileName = "";
    if (versionId) {
      try {
        const [vRows] = await db.query(
          "SELECT filepath, version_number, filename FROM versions WHERE id = ?",
          [versionId]
        );
        if (vRows.length > 0) {
          docPath = vRows[0].filepath;
          fileName = vRows[0].filename || "";
        }
      } catch (vErr) {
        console.warn("Version query warning in getDocumentSections:", vErr.message);
      }
    }

    if (!docPath) {
      const [dRows] = await db.query(
        "SELECT filepath, filename FROM documents WHERE id = ?",
        [id]
      );
      if (dRows.length === 0) {
        return res.status(404).json({ success: false, message: "Document not found" });
      }
      docPath = dRows[0].filepath;
      fileName = dRows[0].filename || "";
    }

    const absolutePath = path.resolve(process.cwd(), docPath);
    if (!fs.existsSync(absolutePath)) {
      return res.status(404).json({ success: false, message: "File not found on server disk" });
    }

    // 2. Detect sections using sectionService
    const docCacheKey = versionId ? `v_${versionId}` : `${id}`;
    const sections = await detectDocumentSections(docCacheKey, absolutePath);

    return res.json({
      success: true,
      documentId: id,
      versionId: versionId || null,
      fileName,
      totalSections: sections.length,
      sections,
    });
  } catch (err) {
    console.error("Error in getDocumentSections:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to detect document sections",
      error: err.message,
    });
  }
};
