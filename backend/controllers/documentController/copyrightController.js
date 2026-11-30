// documentController.js
// add comment
const db = require("../../db");
const path = require("path");
const fs = require("fs");
const axios = require("axios");
const FormData = require("form-data");
const mime = require("mime-types");
// import XLSX from "xlsx";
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
const {
  performRealConversion,
  runLibreOfficeConvert,
  runPythonConversion,
} = require("../../services/document/conversionService");


exports.getCopyright = async (req, res) => {
  try {
    const [rows] = await db.query("SELECT * FROM copyright_text WHERE id = 1");

    if (rows.length === 0) {
      // Create default copyright entry if it doesn't exist
      const defaultCopyright = {
        text: "© 2026 All rights reserved.",
        is_active: 1,
      };

      await db.query(
        "INSERT INTO copyright_text (id, text, is_active) VALUES (1, ?, 1)",
        [defaultCopyright.text]
      );

      return res.json(defaultCopyright);
    }

    res.json(rows[0]);
  } catch (err) {
    console.error("Get copyright error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.updateCopyright = async (req, res) => {
  const { text } = req.body;
  const userId = req.user.userId;
  const userRole = req.user.role;

  // Only admin can update copyright
  if (userRole !== "Super Admin") {
    return res
      .status(403)
      .json({ message: "Access denied. Admin role required." });
  }

  try {
    const [oldDataRows] = await db.query(
      "SELECT text, is_active FROM copyright_text WHERE id = 1"
    );

    const oldData = oldDataRows[0] || null;
    console.log("oldData", oldData);
    const [result] = await db.query(
      `INSERT INTO copyright_text (id, text, is_active, updated_by, updated_at) 
       VALUES (1, ?, 1, ?, NOW())
       ON DUPLICATE KEY UPDATE 
       text = VALUES(text), 
       is_active = 1,
       updated_by = VALUES(updated_by),
       updated_at = NOW()`,
      [text, userId]
    );
    // 🔥 ACTIVITY LOG (UPDATE COPYRIGHT)
    logActivity({
      userId: userId,
      module: MODULES.SYSTEM || "SYSTEM",
      action: ACTIONS.UPDATE,
      entityType: "copyright",
      entityId: 1,
      description: `Updated copyright settings`,
      oldValue: oldData
        ? {
          text: oldData.text,
          is_active: oldData.is_active
        }
        : null,
      newValue: {
        text: text,
        is_active: 1
      },
      req
    });

    res.json({
      message: "Copyright updated successfully",
      copyright: { text, is_active: 1, updated_by: userId },
    });
  } catch (err) {
    console.error("Update copyright error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


exports.deleteCopyright = async (req, res) => {
  const userId = req.user.userId;
  const userRole = req.user.role;

  // Only admin can delete copyright
  if (userRole !== "Super Admin") {
    return res
      .status(403)
      .json({ message: "Access denied. Admin role required." });
  }

  try {
    const [oldDataRows] = await db.query(
      "SELECT text, is_active FROM copyright_text WHERE id = 1"
    );

    const oldData = oldDataRows[0] || null;
    // Reset to default
    const [result] = await db.query(
      "UPDATE copyright_text SET text = ?, is_active = 1, updated_by = ?, updated_at = NOW() WHERE id = 1",
      ["© 2026 All rights reserved.", userId]
    );
    // 🔥 ACTIVITY LOG (RESET COPYRIGHT)
    logActivity({
      userId: userId,
      module: MODULES.SYSTEM || "SYSTEM",
      action: ACTIONS.DELETE,
      entityType: "copyright",
      entityId: 1,
      description: `Reset copyright to default`,
      oldValue: oldData
        ? {
          text: oldData.text,
          is_active: oldData.is_active
        }
        : null,
      newValue: {
        text: "© 2026 All rights reserved.",
        is_active: 1
      },
      req
    });

    res.json({
      message: "Copyright reset to default",
      copyright: { text: "© 2026 All rights reserved.", is_active: 1 },
    });
  } catch (err) {
    console.error("Delete copyright error:", err);
    res.status(500).json({ message: "Server error" });
  }
};
