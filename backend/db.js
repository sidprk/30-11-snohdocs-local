const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env"), override: true });
const mysql = require('mysql2');

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER, 
  password: process.env.DB_PASS, 
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 50,
  queueLimit: 200,
  acquireTimeout: 10000,
  connectTimeout: 10000,
  timeout: 30000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
});

module.exports = pool.promise();