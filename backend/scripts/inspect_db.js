const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const db = require("../db");

async function main() {
  try {
    const [tables] = await db.query("SHOW TABLES");
    console.log("Database Tables:", tables);

    const [docCols] = await db.query("DESCRIBE documents");
    console.log("\nDocuments Columns:");
    console.table(docCols);

    process.exit(0);
  } catch (err) {
    console.error("Error inspecting database:", err);
    process.exit(1);
  }
}

main();
