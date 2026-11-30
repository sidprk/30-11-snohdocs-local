const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const cookieParser = require("cookie-parser");
const bodyParser = require("body-parser");
require("dotenv").config();

const idValidator = require("./middlewares/idValidator");
const routeRegistry = require("./routes/routeRegistry");

const app = express();

app.disable("x-powered-by");

const frontendUrl = process.env.FRONTEND_URL;

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (like mobile apps, curl, server-to-server) or any valid web origin
      if (!origin) return callback(null, true);
      return callback(null, true);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Cache-Control"],
    exposedHeaders: ["Content-Disposition"],
  })
);

app.use(cookieParser());
app.use(express.json());
app.use(bodyParser.json());
app.use(idValidator);

const UPLOAD_DIR = path.join(process.cwd(), "uploads");
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}
global.UPLOAD_DIR = UPLOAD_DIR;

// 🔒 COMPLIANCE (ISO 27001 A.8.3 / SOC 2 CC6.1 / DPDP Rule 6):
// Storage directory/bucket is private. Direct unauthenticated static access is blocked.
// All file downloads and previews must use short-lived signed URLs.
app.use(["/uploads", "/api/uploads"], (req, res) => {
  return res.status(403).json({
    error: "FORBIDDEN_STORAGE_ACCESS",
    message: "Direct public access to storage is forbidden. Files must be accessed via short-lived signed URLs.",
  });
});

app.use((req, res, next) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'; form-action 'none';"
  );
  next();
});

routeRegistry.forEach(({ path: routePath, router }) => {
  app.use(routePath, router);
});

// app.use(
//   helmet({
//     contentSecurityPolicy: {
//       useDefaults: true,
//       directives: {
//         defaultSrc: ["'self'"],
//         scriptSrc: ["'self'", "https://onlyoffice.snohai.com"],
//         styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
//         fontSrc: ["'self'", "https://fonts.gstatic.com"],
//         imgSrc: ["'self'", "data:", "blob:"],
//         connectSrc: ["'self'", "https://onlyoffice.snohai.com", frontendUrl],
//         frameSrc: ["'self'", "https://onlyoffice.snohai.com"],
//         // Ensure frontend or allowed domains can frame if required
//         frameAncestors: ["'self'", frontendUrl, "https://onlyoffice.snohai.com"], 
//         formAction: ["'self'"],
//         objectSrc: ["'none'"],
//         baseUri: ["'self'"]
//       }
//     },
//     frameguard: {
//       action: "sameorigin"
//     },
//     referrerPolicy: {
//       policy: "strict-origin-when-cross-origin"
//     },
//     crossOriginEmbedderPolicy: false
//   })
// );

// // ✅ 2. HSTS for Strict HTTPS enforcement
// app.use(
//   helmet.hsts({
//     maxAge: 31536000,
//     includeSubDomains: true,
//     preload: true
//   })
// );

// // ✅ 3. Permissions Policy (Limits browser feature access)
// app.use((req, res, next) => {
//   res.setHeader(
//     "Permissions-Policy",
//     "geolocation=(),camera=(),microphone=(),fullscreen=(self)"
//   );
//   next();
// });



// Global error handling middleware
app.use((err, req, res, next) => {
  console.error("Global express error:", err);
  if (err.name === "MulterError") {
    return res.status(400).json({ message: err.message });
  }
  return res.status(err.status || 500).json({
    message: err.message || "Internal server error",
  });
});

module.exports = {
  app,
  UPLOAD_DIR,
};
