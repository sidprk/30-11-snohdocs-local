const db = require("../db");

exports.getAllPermissions = async (req,res) => {
  try {
    const [rows] = await db.query(
      "SELECT id, code, description FROM permissions ORDER BY id ASC"
    );
    res.json(rows);
  } catch (error) {
        console.error("getAllPermissions error:", error.message);
        res.status(500).json({ message: "Server error", error });

  }
};
