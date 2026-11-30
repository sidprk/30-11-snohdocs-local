const db = require("../db");
const fs = require("fs");
const path = require("path");
const PizZip = require("pizzip");
const Docxtemplater = require("docxtemplater");

async function submitAgreement(req, res) {
  try {
    const userId = req.user.userId;
    const { userAgent } = req.body;
    const ipAddress = req.ip || req.connection.remoteAddress;

    const [rows] = await db.query(
      "SELECT * FROM user_agreements WHERE user_id = ?",
      [userId]
    );

    const existing = rows[0];

    if (existing && existing.is_submitted === 1) {
      return res
        .status(400)
        .json({ success: false, message: "Agreement already submitted" });
    }

    if (existing) {
      await db.query(
        `UPDATE user_agreements
         SET is_submitted = 1, submitted_at = NOW(), ip_address = ?, user_agent = ?, updated_at = NOW()
         WHERE user_id = ?`,
        [ipAddress, userAgent, userId]
      );
    } else {
      await db.query(
        `INSERT INTO user_agreements (user_id, is_submitted, submitted_at, ip_address, user_agent)
         VALUES (?, 1, NOW(), ?, ?)`,
        [userId, ipAddress, userAgent]
      );
    }

    return res.json({
      success: true,
      message: "Agreement submitted successfully",
    });
  } catch (error) {
    console.error("Error submitting agreement:", error);
    return res
      .status(500)
      .json({ success: false, message: "Server error", error: error.message });
  }
}

async function checkStatus(req, res) {
  try {
    const userId = req.user.userId;

    const [rows] = await db.query(
      "SELECT * FROM user_agreements WHERE user_id = ? AND is_submitted = 1",
      [userId]
    );

    return res.json({ success: true, isSubmitted: rows.length > 0 });
  } catch (error) {
    console.error("Error checking status:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
}

async function getMssa(req, res) {
  try {
    const templatePath = path.join(__dirname, "..", "documents", "MSSA New.docx");

    if (!fs.existsSync(templatePath)) {
      return res.status(404).json({ success: false, message: "Template not found" });
    }

    const content = fs.readFileSync(templatePath, "binary");
    const zip = new PizZip(content);
    const doc = new Docxtemplater(zip, {
      delimiters: { start: "[[", end: "]]" },
      paragraphLoop: true,
      linebreaks: true,
    });

    doc.render({
      companyName: process.env.COMPANY_NAME,
      customerCompany: process.env.CUSTOMER_COMPANY_NAME,
      customerPAN: process.env.CUSTOMER_PAN,
      numberResolution: process.env.NUMBER_RESOLUTION,
      dated: process.env.DATE,
      address: process.env.CUSTOMER_ADDRESS,
      NameCustomer: process.env.DEFAULT_CUSTOMER_NAME,
      signatureCustomer: process.env.DEFAULT_CUSTOMER_NAME,
      email: process.env.Allowed_User,
      designation: process.env.DEFAULT_CUSTOMER_DESIGNATION,
      Date: new Date().toISOString().split("T")[0],
    });

    const buffer = doc.getZip().generate({ type: "nodebuffer" });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    res.setHeader("Content-Disposition", "inline; filename=MSSA.docx");

    return res.send(buffer);
  } catch (error) {
    console.error("Error generating MSSA:", error);
    return res
      .status(500)
      .json({ success: false, message: "Error generating document" });
  }
}

async function getAgreement(req, res) {
  try {
    const { type } = req.params;
    let filename;

    switch (type.toLowerCase()) {
      case "eula":
        filename = "EULA.docx";
        break;
      case "sla":
        filename = "SLA.docx";
        break;
      default:
        return res
          .status(400)
          .json({ success: false, message: "Invalid document type" });
    }

    const filePath = path.join(__dirname, "..", "documents", filename);

    if (!fs.existsSync(filePath)) {
      return res
        .status(404)
        .json({ success: false, message: "Document not found" });
    }

    const fileBuffer = fs.readFileSync(filePath);

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    res.setHeader("Content-Disposition", `inline; filename=${filename}`);
    res.setHeader("Cache-Control", "no-store");

    return res.send(fileBuffer);
  } catch (error) {
    console.error("Error serving agreement:", error);
    return res
      .status(500)
      .json({ success: false, message: "Server error serving document" });
  }
}

module.exports = {
  submitAgreement,
  checkStatus,
  getMssa,
  getAgreement,
};
