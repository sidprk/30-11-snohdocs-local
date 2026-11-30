const db = require('../db');

async function inspect() {
  try {
    const [tablesRows] = await db.query("SHOW TABLES");
    const dbName = 'enterprise_management';
    const key = `Tables_in_${dbName}`;
    const tables = tablesRows.map(row => row[key] || Object.values(row)[0]);
    
    console.log(`Database: ${dbName}. Total tables: ${tables.length}`);
    console.log("=========================================\n");

    for (const table of tables) {
      const [[countRow]] = await db.query(`SELECT COUNT(*) AS cnt FROM \`${table}\``);
      console.log(`Table: \`${table}\` | Row Count: ${countRow.cnt}`);
      
      const [indexRows] = await db.query(`SHOW INDEX FROM \`${table}\``);
      if (indexRows.length === 0) {
        console.log("  ⚠️ NO INDEXES FOUND!");
      } else {
        const indexMap = {};
        for (const idx of indexRows) {
          if (!indexMap[idx.Key_name]) {
            indexMap[idx.Key_name] = {
              unique: !idx.Non_unique,
              columns: []
            };
          }
          indexMap[idx.Key_name].columns.push(idx.Column_name);
        }
        console.log("  Indexes:");
        for (const [name, info] of Object.entries(indexMap)) {
          console.log(`    - ${name} (Unique: ${info.unique}): [${info.columns.join(", ")}]`);
        }
      }
      console.log("-----------------------------------------");
    }

    process.exit(0);
  } catch (err) {
    console.error("Inspection failed:", err);
    process.exit(1);
  }
}

inspect();
