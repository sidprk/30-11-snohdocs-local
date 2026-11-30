function buildBulkInsertSQL(documentId, patches, userId) {
  const placeholders = [];
  const values = [];

  for (const patch of patches) {
    placeholders.push("(?, ?, ?, ?, ?, ?)");
    values.push(
      documentId,
      patch.sheetIndex,
      patch.rowIndex,
      patch.colIndex,
      patch.value,
      userId || null
    );
  }

  const sql =
    "INSERT INTO excel_cell_edits (document_id, sheet_index, row_index, col_index, value, user_id) VALUES " +
    placeholders.join(",") +
    " ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = CURRENT_TIMESTAMP, user_id = VALUES(user_id)";

  return { sql, values };
}

module.exports = {
  buildBulkInsertSQL,
};
