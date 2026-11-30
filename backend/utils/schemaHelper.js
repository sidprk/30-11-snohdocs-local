const db = require('../db');

/**
 * Ensure a column exists in a table.
 * Safe version: avoids breaking PRIMARY KEY / AUTO_INCREMENT / UNIQUE
 */
async function ensureColumn(table, column, definition) {
  try {
    const upperDef = definition.toUpperCase();

    // 🚫 BLOCK dangerous schema operations
    if (
      upperDef.includes("PRIMARY KEY") ||
      upperDef.includes("AUTO_INCREMENT") ||
      upperDef.includes("UNIQUE")
    ) {
      console.log(
        `⚠️ Skipping unsafe ensureColumn for ${table}.${column} -> ${definition}`
      );
      return;
    }

    const [rows] = await db.query(
      `SHOW COLUMNS FROM \`${table}\` LIKE ?`,
      [column]
    );

    if (rows.length === 0) {
      console.log(`ℹ️ Column '${column}' not found in '${table}', adding...`);

      await db.query(
        `ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`
      );

      console.log(`✅ Column '${column}' added to '${table}'.`);
    } else {
      console.log(`✔️ Column '${column}' already exists in '${table}'.`);
    }
  } catch (err) {
    console.error(`❌ Error ensuring column ${column} in ${table}:`, err);
    throw err;
  }
}

module.exports = { ensureColumn };