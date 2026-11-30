const fs = require('fs');
const path = require('path');
const mysql = require('mysql2');
const mime = require('mime-types');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');

// Direct connection banao
const connection = mysql.createConnection({
  host: 'localhost',
  user: 'root', // Your MySQL username
  password: 'root', // Your MySQL password
  database: 'dms' // Your database name
});

async function run() {
  const files = fs.readdirSync(UPLOAD_DIR);
  
  for (const filename of files) {
    const full = path.join(UPLOAD_DIR, filename);
    const stat = fs.statSync(full);
    if (!stat.isFile()) continue;
    const relPath = `/uploads/${filename}`;
    
    // MIME type detect karo
    const mimeType = mime.lookup(filename) || 'application/octet-stream';
    
    // Check if exists using promise
    const [exists] = await connection.promise().query(
      'SELECT id FROM documents WHERE filename = ?', 
      [filename]
    );
    
    if (exists.length) {
      console.log('Skipping', filename, '- already exists');
      continue;
    }
    
    // Insert new record
    await connection.promise().query(
      `INSERT INTO documents (filename, mimetype, size, filepath, user_id, folder_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [filename, mimeType, stat.size, relPath, 1, 1]
    );
    
    console.log('Inserted', filename, 'with MIME type', mimeType);
  }
  
  connection.end();
  process.exit();
}

run().catch(e => { 
  console.error('Error:', e.message);
  process.exit(1); 
});