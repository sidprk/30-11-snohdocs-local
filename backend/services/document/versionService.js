const db = require("../../db");

async function getNextVersionNumber(documentId) {
  const [versionRows] = await db.query(
    "SELECT MAX(version_number) AS max_version FROM versions WHERE document_id = ?",
    [documentId]
  );

  return (versionRows[0].max_version || 0) + 1;
}

module.exports = {
  getNextVersionNumber,
};
