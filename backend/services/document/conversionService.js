const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

function runLibreOfficeConvert(inputPath, targetExt) {
  return new Promise((resolve, reject) => {
    const rawSofficePath = process.env.LIBREOFFICE_PATH || process.env.SOFFICE_PATH || "libreoffice";
    let sofficePath = rawSofficePath.replace(/^["']|["']$/g, "");

    // Autodiscover LibreOffice on Windows if configured path doesn't exist
    if (process.platform === "win32" && !fs.existsSync(sofficePath)) {
      const commonPaths = [
        path.join(process.env.PROGRAMFILES || "C:\\Program Files", "LibreOffice", "program", "soffice.exe"),
        path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "LibreOffice", "program", "soffice.exe"),
        "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
        "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
      ];

      try {
        const pf = process.env.PROGRAMFILES || "C:\\Program Files";
        if (fs.existsSync(pf)) {
          const dirs = fs.readdirSync(pf);
          for (const dir of dirs) {
            if (dir.toLowerCase().startsWith("libreoffice")) {
              commonPaths.push(path.join(pf, dir, "program", "soffice.exe"));
            }
          }
        }
      } catch (e) {
        console.warn("Error scanning Program Files for LibreOffice:", e);
      }

      let found = false;
      for (const p of commonPaths) {
        if (fs.existsSync(p)) {
          sofficePath = p;
          found = true;
          break;
        }
      }
      if (!found) {
        sofficePath = "soffice";
      }
    }

    const absolutePath = path.resolve(inputPath);
    const outputDir = path.dirname(absolutePath);

    const tempDir = os.tmpdir();
    const profileDirName = `libreoffice-profile-${Date.now()}-${Math.random()
      .toString(36)
      .substring(2, 9)}`;
    const profileDir = path.join(tempDir, profileDirName);

    try {
      fs.mkdirSync(profileDir, { recursive: true });
    } catch (err) {
      console.warn("Failed creating profile directory:", err);
    }

    const profilePath = "file:///" + profileDir.replace(/\\/g, "/");

    const cleanupProfile = () => {
      try {
        fs.rmSync(profileDir, { recursive: true, force: true });
      } catch (err) {
        console.warn("Failed cleaning up profile directory:", err);
      }
    };

    const conversionProcess = spawn(sofficePath, [
      `-env:UserInstallation=${profilePath}`,
      "--headless",
      "--convert-to",
      targetExt,
      "--outdir",
      outputDir,
      absolutePath,
    ]);

    let stderr = "";

    conversionProcess.on("error", (err) => {
      cleanupProfile();
      reject(new Error(`LibreOffice execution failed: ${err.message}`));
    });

    conversionProcess.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    conversionProcess.on("close", (code) => {
      if (code !== 0) {
        cleanupProfile();
        return reject(stderr || `LibreOffice exited with code ${code}`);
      }

      const baseName = path.basename(absolutePath, path.extname(absolutePath));
      const convertedPath = path.join(outputDir, `${baseName}.${targetExt}`);

      if (!fs.existsSync(convertedPath)) {
        cleanupProfile();
        return reject(`Converted file not generated at expected path: ${convertedPath}`);
      }

      try {
        const buffer = fs.readFileSync(convertedPath);
        fs.unlinkSync(convertedPath);
        cleanupProfile();
        resolve(buffer);
      } catch (err) {
        cleanupProfile();
        reject(`Failed reading converted file: ${err.message}`);
      }
    });
  });
}

function runWordComConvert(inputPath, targetExt = "pdf") {
  return new Promise((resolve, reject) => {
    if (process.platform !== "win32") {
      return reject(new Error("Word COM is only supported on Windows"));
    }
    const absolutePath = path.resolve(inputPath);
    const tempDir = os.tmpdir();
    const isDocx = (targetExt || "").toLowerCase() === "docx";
    const outExt = isDocx ? "docx" : "pdf";
    const formatCode = isDocx ? 16 : 17; // 16 = wdFormatXMLDocument (.docx), 17 = wdExportFormatPDF (.pdf)
    const tempOutput = path.join(
      tempDir,
      `word_com_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${outExt}`
    );

    const psScript = `
$ErrorActionPreference = 'Stop'
try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $doc = $word.Documents.Open('${absolutePath.replace(/\\/g, "\\\\")}', $false, $true)
  $doc.SaveAs([ref]'${tempOutput.replace(/\\/g, "\\\\")}', [ref]${formatCode})
  $doc.Close([ref]0)
  $word.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($doc) | Out-Null
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
  [System.GC]::Collect()
  [System.GC]::WaitForPendingFinalizers()
  Write-Output "SUCCESS"
} catch {
  Write-Error $_.Exception.Message
  if ($word) {
    try { $word.Quit() } catch {}
  }
  exit 1
}
`;

    const ps = spawn("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      psScript,
    ]);

    let stderr = "";
    ps.stderr.on("data", (d) => {
      stderr += d.toString();
    });

    ps.on("close", (code) => {
      if (code === 0 && fs.existsSync(tempOutput) && fs.statSync(tempOutput).size > 0) {
        try {
          const buffer = fs.readFileSync(tempOutput);
          try {
            fs.unlinkSync(tempOutput);
          } catch (e) {}
          resolve(buffer);
        } catch (readErr) {
          reject(readErr);
        }
      } else {
        try {
          if (fs.existsSync(tempOutput)) fs.unlinkSync(tempOutput);
        } catch (e) {}
        reject(new Error(stderr || `Word COM conversion exited with code ${code}`));
      }
    });
  });
}

function runPowerPointComConvert(inputPath, targetExt = "pptx") {
  return new Promise((resolve, reject) => {
    if (process.platform !== "win32") {
      return reject(new Error("PowerPoint COM is only supported on Windows"));
    }
    const absolutePath = path.resolve(inputPath);
    const tempDir = os.tmpdir();
    const isPdf = (targetExt || "").toLowerCase() === "pdf";

    if (isPdf) {
      // For PDF conversion, export slides as JPG images and assemble with pdf-lib for 100% pixel-perfect output
      const slidesSubDir = path.join(
        tempDir,
        `ppt_slides_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`
      );
      if (!fs.existsSync(slidesSubDir)) {
        fs.mkdirSync(slidesSubDir, { recursive: true });
      }

      const psScript = `
$ErrorActionPreference = 'Stop'
$ppt = $null
$pres = $null
try {
  $ppt = New-Object -ComObject PowerPoint.Application
  $pres = $ppt.Presentations.Open('${absolutePath.replace(/\\/g, "\\\\")}', -1, 0, 0)
  $pres.SaveAs('${slidesSubDir.replace(/\\/g, "\\\\")}', 17)
  $pres.Close()
  $ppt.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($pres) | Out-Null
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null
  [System.GC]::Collect()
  [System.GC]::WaitForPendingFinalizers()
  Write-Output "SUCCESS"
} catch {
  Write-Error $_.Exception.Message
  if ($pres) { try { $pres.Close() } catch {} }
  if ($ppt) { try { $ppt.Quit() } catch {} }
  exit 1
}
`;

      const ps = spawn("powershell.exe", [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        psScript,
      ]);

      let stderr = "";
      ps.stderr.on("data", (d) => {
        stderr += d.toString();
      });

      ps.on("close", async (code) => {
        try {
          if (code === 0 && fs.existsSync(slidesSubDir)) {
            const slideFiles = fs
              .readdirSync(slidesSubDir)
              .filter((f) => /\.jpe?g$/i.test(f))
              .sort((a, b) => {
                const numA = parseInt(a.match(/Slide(\d+)\.JPG/i)?.[1] || "0", 10);
                const numB = parseInt(b.match(/Slide(\d+)\.JPG/i)?.[1] || "0", 10);
                return numA - numB;
              });

            if (slideFiles.length > 0) {
              const { PDFDocument } = require("pdf-lib");
              const pdfDoc = await PDFDocument.create();

              for (const sf of slideFiles) {
                const imgPath = path.join(slidesSubDir, sf);
                const imgBytes = fs.readFileSync(imgPath);
                const img = await pdfDoc.embedJpg(imgBytes);
                const { width, height } = img.scale(1);
                const page = pdfDoc.addPage([width, height]);
                page.drawImage(img, {
                  x: 0,
                  y: 0,
                  width,
                  height,
                });
              }

              const pdfBytes = await pdfDoc.save();

              try {
                fs.rmSync(slidesSubDir, { recursive: true, force: true });
              } catch (e) {}

              return resolve(Buffer.from(pdfBytes));
            }
          }

          try {
            fs.rmSync(slidesSubDir, { recursive: true, force: true });
          } catch (e) {}

          reject(new Error(stderr || `PowerPoint COM export exited with code ${code}`));
        } catch (err) {
          try {
            fs.rmSync(slidesSubDir, { recursive: true, force: true });
          } catch (e) {}
          reject(err);
        }
      });
      return;
    }

    // For PPTX conversion (e.g. .ppt -> .pptx)
    const tempOutput = path.join(
      tempDir,
      `ppt_com_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.pptx`
    );

    const psScript = `
$ErrorActionPreference = 'Stop'
$ppt = $null
$pres = $null
try {
  $ppt = New-Object -ComObject PowerPoint.Application
  $pres = $ppt.Presentations.Open('${absolutePath.replace(/\\/g, "\\\\")}', -1, 0, 0)
  $pres.SaveAs('${tempOutput.replace(/\\/g, "\\\\")}', 24)
  $pres.Close()
  $ppt.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($pres) | Out-Null
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null
  [System.GC]::Collect()
  [System.GC]::WaitForPendingFinalizers()
  Write-Output "SUCCESS"
} catch {
  Write-Error $_.Exception.Message
  if ($pres) { try { $pres.Close() } catch {} }
  if ($ppt) { try { $ppt.Quit() } catch {} }
  exit 1
}
`;

    const ps = spawn("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      psScript,
    ]);

    let stderr = "";
    ps.stderr.on("data", (d) => {
      stderr += d.toString();
    });

    ps.on("close", (code) => {
      if (code === 0 && fs.existsSync(tempOutput) && fs.statSync(tempOutput).size > 0) {
        try {
          const buffer = fs.readFileSync(tempOutput);
          try {
            fs.unlinkSync(tempOutput);
          } catch (e) {}
          resolve(buffer);
        } catch (readErr) {
          reject(readErr);
        }
      } else {
        try {
          if (fs.existsSync(tempOutput)) fs.unlinkSync(tempOutput);
        } catch (e) {}
        reject(new Error(stderr || `PowerPoint COM conversion exited with code ${code}`));
      }
    });
  });
}

function runPythonConversion(inputPath, conversionType) {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, "..", "..", "python", "converter.py");

    let outputExt;
    if (conversionType === "word" || conversionType === "excel_to_word") {
      outputExt = "docx";
    } else if (conversionType === "excel") {
      outputExt = "xlsx";
    } else if (conversionType === "pdf" || conversionType === "excel_to_pdf" || conversionType === "word_to_pdf") {
      outputExt = "pdf";
    } else {
      return reject(`Unsupported conversionType -> ${conversionType}`);
    }

    const outputPath = inputPath.replace(/\.[^/.]+$/, "") + `_converted.${outputExt}`;

    const pythonProcess = spawn("python", [
      scriptPath,
      inputPath,
      conversionType,
      outputPath,
    ], {
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8"
      }
    });

    pythonProcess.on("error", (err) => {
      reject(new Error(`Python execution failed to start: ${err.message}`));
    });

    let stdout = "";
    let stderr = "";

    pythonProcess.stdout.on("data", (data) => {
      stdout += data.toString();
    });

    pythonProcess.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    pythonProcess.on("close", async (code) => {
      try {
        if (stderr) {
          console.warn("Python stderr:", stderr);
        }

        let parsedStdout = null;
        if (stdout.trim()) {
          try {
            parsedStdout = JSON.parse(stdout);
          } catch (e) {
            // Not JSON
          }
        }

        if (code !== 0 || !fs.existsSync(outputPath)) {
          const errorMsg = parsedStdout?.error || stderr || `Python process exited with code ${code}`;
          return reject(new Error(`Conversion failed: ${errorMsg}`));
        }

        await new Promise((resolveDelay) => setTimeout(resolveDelay, 150));
        const buffer = fs.readFileSync(outputPath);

        // Clean up temporary conversion file to prevent disk leak
        try {
          fs.unlinkSync(outputPath);
        } catch (unlinkErr) {
          console.warn("Failed to delete intermediate python conversion file:", unlinkErr);
        }

        resolve(buffer);
      } catch (err) {
        reject(err);
      }
    });
  });
}

const sharp = require("sharp");
const { PDFDocument, rgb, StandardFonts } = require("pdf-lib");
const XLSX = require("xlsx");
const mammoth = require("mammoth");

async function convertDocxToPdfNode(filePath) {
  let extractedText = "";
  try {
    const result = await mammoth.extractRawText({ path: filePath });
    extractedText = result.value || "";
  } catch (err) {
    console.warn("[Word -> PDF Node Fallback] Mammoth text extraction failed:", err.message);
    try {
      extractedText = fs.readFileSync(filePath, "utf8");
    } catch (readErr) {
      extractedText = "";
    }
  }

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedStandardFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedStandardFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 45;
  const contentWidth = pageWidth - margin * 2;
  const fontSize = 10;
  const lineHeight = 14;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const baseName = path.basename(filePath);

  page.drawRectangle({
    x: margin,
    y: y - 24,
    width: contentWidth,
    height: 28,
    color: rgb(0.93, 0.95, 0.98),
  });

  page.drawText(baseName, {
    x: margin + 8,
    y: y - 16,
    size: 12,
    font: boldFont,
    color: rgb(0.1, 0.25, 0.55),
  });

  y -= 45;

  if (!extractedText.trim()) {
    page.drawText("No text content could be extracted from this document.", {
      x: margin,
      y: y,
      size: 10,
      font: font,
      color: rgb(0.4, 0.4, 0.4),
    });
  } else {
    const paragraphs = extractedText.split(/\r?\n/);

    for (let p of paragraphs) {
      const trimmed = p.trim();
      if (!trimmed) {
        y -= lineHeight * 0.5;
        if (y < margin + lineHeight) {
          page = pdfDoc.addPage([pageWidth, pageHeight]);
          y = pageHeight - margin;
        }
        continue;
      }

      const isHeading = trimmed.length < 80 && (
        trimmed === trimmed.toUpperCase() ||
        /^(chapter|section|heading|title|\d+\.)/i.test(trimmed)
      );

      const currentFont = isHeading ? boldFont : font;
      const currentFontSize = isHeading ? 11 : fontSize;
      const currentLineHeight = isHeading ? 16 : lineHeight;
      const fontColor = isHeading ? rgb(0.15, 0.2, 0.4) : rgb(0.15, 0.15, 0.15);

      const words = trimmed.split(/\s+/);
      let currentLine = "";

      for (let word of words) {
        const testLine = currentLine ? `${currentLine} ${word}` : word;
        const cleanTestLine = testLine.replace(/[^\x00-\x7F]/g, "?");
        const width = currentFont.widthOfTextAtSize(cleanTestLine, currentFontSize);

        if (width > contentWidth && currentLine) {
          if (y < margin + currentLineHeight) {
            page = pdfDoc.addPage([pageWidth, pageHeight]);
            y = pageHeight - margin;
          }
          const cleanLine = currentLine.replace(/[^\x00-\x7F]/g, "?");
          page.drawText(cleanLine, {
            x: margin,
            y: y,
            size: currentFontSize,
            font: currentFont,
            color: fontColor,
          });
          y -= currentLineHeight;
          currentLine = word;
        } else {
          currentLine = testLine;
        }
      }

      if (currentLine) {
        if (y < margin + currentLineHeight) {
          page = pdfDoc.addPage([pageWidth, pageHeight]);
          y = pageHeight - margin;
        }
        const cleanLine = currentLine.replace(/[^\x00-\x7F]/g, "?");
        page.drawText(cleanLine, {
          x: margin,
          y: y,
          size: currentFontSize,
          font: currentFont,
          color: fontColor,
        });
        y -= currentLineHeight;
      }

      if (isHeading) y -= 4;
    }
  }

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

async function convertImageToPdfNode(filePath) {
  const imageBuffer = fs.readFileSync(filePath);

  // Normalize image format and auto-orient EXIF using sharp
  const jpegBuffer = await sharp(imageBuffer)
    .rotate()
    .jpeg({ quality: 90 })
    .toBuffer();

  const metadata = await sharp(jpegBuffer).metadata();
  const imgWidth = metadata.width || 595;
  const imgHeight = metadata.height || 842;

  const pdfDoc = await PDFDocument.create();
  const embeddedJpg = await pdfDoc.embedJpg(jpegBuffer);

  const page = pdfDoc.addPage([imgWidth, imgHeight]);
  page.drawImage(embeddedJpg, {
    x: 0,
    y: 0,
    width: imgWidth,
    height: imgHeight,
  });

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

async function convertExcelToPdfNode(filePath) {
  const workbook = XLSX.readFile(filePath);
  const sheetName = workbook.SheetNames[0] || "Sheet1";
  const worksheet = workbook.Sheets[sheetName];
  const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "" });

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedStandardFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedStandardFont(StandardFonts.HelveticaBold);

  // Landscape A4 size for table rendering
  const pageWidth = 841.89;
  const pageHeight = 595.28;
  const margin = 36;
  const contentWidth = pageWidth - margin * 2;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const baseName = path.basename(filePath);
  page.drawText(`Document Export: ${baseName}`, {
    x: margin,
    y: y - 12,
    size: 14,
    font: boldFont,
    color: rgb(0.1, 0.2, 0.5),
  });
  y -= 32;

  if (!jsonData || jsonData.length === 0) {
    page.drawText("No data available in file.", {
      x: margin,
      y: y,
      size: 10,
      font: font,
    });
  } else {
    const rawCols = Math.max(...jsonData.map(row => (Array.isArray(row) ? row.length : 0)));
    const colCount = Math.min(Math.max(rawCols, 1), 12);
    const colWidth = contentWidth / colCount;
    const rowHeight = 18;

    for (let r = 0; r < jsonData.length; r++) {
      const row = jsonData[r] || [];
      if (r > 150) break;

      if (y - rowHeight < margin) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
      }

      const isHeader = (r === 0);

      if (isHeader) {
        page.drawRectangle({
          x: margin,
          y: y - rowHeight + 4,
          width: contentWidth,
          height: rowHeight,
          color: rgb(0.9, 0.93, 0.98),
        });
      } else if (r % 2 === 0) {
        page.drawRectangle({
          x: margin,
          y: y - rowHeight + 4,
          width: contentWidth,
          height: rowHeight,
          color: rgb(0.97, 0.98, 1.0),
        });
      }

      for (let c = 0; c < colCount; c++) {
        let val = row[c];
        if (val === undefined || val === null) val = "";
        let strVal = String(val).replace(/[\r\n]+/g, " ").trim();
        const maxChars = Math.floor(colWidth / 6.5);
        if (strVal.length > maxChars) {
          strVal = strVal.substring(0, maxChars - 2) + "..";
        }

        page.drawText(strVal, {
          x: margin + c * colWidth + 4,
          y: y - rowHeight + 8,
          size: isHeader ? 9 : 8,
          font: isHeader ? boldFont : font,
          color: isHeader ? rgb(0.1, 0.2, 0.5) : rgb(0.2, 0.2, 0.2),
        });
      }

      page.drawLine({
        start: { x: margin, y: y - rowHeight + 4 },
        end: { x: margin + contentWidth, y: y - rowHeight + 4 },
        thickness: 0.5,
        color: rgb(0.85, 0.85, 0.85),
      });

      y -= rowHeight;
    }
  }

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

async function convertTextToPdfNode(filePath) {
  let content = "";
  try {
    content = fs.readFileSync(filePath, "utf8");
  } catch (e) {
    content = "";
  }

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedStandardFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedStandardFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 45;
  const contentWidth = pageWidth - margin * 2;
  const fontSize = 9.5;
  const lineHeight = 13.5;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const baseName = path.basename(filePath);

  page.drawRectangle({
    x: margin,
    y: y - 24,
    width: contentWidth,
    height: 28,
    color: rgb(0.93, 0.95, 0.98),
  });

  page.drawText(baseName, {
    x: margin + 8,
    y: y - 16,
    size: 11,
    font: boldFont,
    color: rgb(0.1, 0.25, 0.55),
  });

  y -= 45;

  const lines = content.split(/\r?\n/);
  for (let line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      y -= lineHeight * 0.5;
      if (y < margin + lineHeight) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
      }
      continue;
    }

    const words = trimmed.split(/\s+/);
    let currentLine = "";

    for (let word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      const cleanTestLine = testLine.replace(/[^\x00-\x7F]/g, "?");
      const width = font.widthOfTextAtSize(cleanTestLine, fontSize);

      if (width > contentWidth && currentLine) {
        if (y < margin + lineHeight) {
          page = pdfDoc.addPage([pageWidth, pageHeight]);
          y = pageHeight - margin;
        }
        const cleanLine = currentLine.replace(/[^\x00-\x7F]/g, "?");
        page.drawText(cleanLine, {
          x: margin,
          y,
          size: fontSize,
          font,
          color: rgb(0.15, 0.15, 0.15),
        });
        y -= lineHeight;
        currentLine = word;
      } else {
        currentLine = testLine;
      }
    }

    if (currentLine) {
      if (y < margin + lineHeight) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
      }
      const cleanLine = currentLine.replace(/[^\x00-\x7F]/g, "?");
      page.drawText(cleanLine, {
        x: margin,
        y,
        size: fontSize,
        font,
        color: rgb(0.15, 0.15, 0.15),
      });
      y -= lineHeight;
    }
  }

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

async function convertPptxToPdfNode(filePath) {
  let targetPath = filePath;
  if (filePath.toLowerCase().endsWith(".ppt")) {
    const candidatePptx = path.join(
      path.dirname(filePath),
      path.basename(filePath, path.extname(filePath)) + ".pptx"
    );
    if (fs.existsSync(candidatePptx)) {
      targetPath = candidatePptx;
    } else {
      try {
        const pptxBuf = await runPowerPointComConvert(filePath, "pptx");
        fs.writeFileSync(candidatePptx, pptxBuf);
        targetPath = candidatePptx;
      } catch (e) {}
    }
  }

  const JSZip = require("jszip");
  const fileBuffer = fs.readFileSync(targetPath);
  const zip = await JSZip.loadAsync(fileBuffer);

  const slideKeys = Object.keys(zip.files)
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/i.test(f))
    .sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)\.xml/i)[1], 10);
      const numB = parseInt(b.match(/slide(\d+)\.xml/i)[1], 10);
      return numA - numB;
    });

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedStandardFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedStandardFont(StandardFonts.HelveticaBold);

  const pageWidth = 960;
  const pageHeight = 540; // 16:9 widescreen presentation canvas
  const margin = 50;
  const contentWidth = pageWidth - margin * 2;

  if (slideKeys.length === 0) {
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    page.drawText("No slides found in presentation", { x: margin, y: pageHeight / 2, size: 16, font: boldFont });
    return Buffer.from(await pdfDoc.save());
  }

  for (let sIdx = 0; sIdx < slideKeys.length; sIdx++) {
    const slideKey = slideKeys[sIdx];
    const xml = await zip.file(slideKey).async("string");

    const page = pdfDoc.addPage([pageWidth, pageHeight]);

    // Canvas card background
    page.drawRectangle({
      x: 0,
      y: 0,
      width: pageWidth,
      height: pageHeight,
      color: rgb(0.98, 0.98, 0.99),
    });

    // Top Header Banner
    page.drawRectangle({
      x: margin,
      y: pageHeight - 65,
      width: contentWidth,
      height: 40,
      color: rgb(0.12, 0.22, 0.42),
    });

    const baseName = path.basename(filePath);
    page.drawText(`${baseName}`, {
      x: margin + 15,
      y: pageHeight - 45,
      size: 13,
      font: boldFont,
      color: rgb(1, 1, 1),
    });

    const badgeText = `Slide ${sIdx + 1} of ${slideKeys.length}`;
    const badgeW = font.widthOfTextAtSize(badgeText, 11);
    page.drawText(badgeText, {
      x: margin + contentWidth - badgeW - 15,
      y: pageHeight - 45,
      size: 11,
      font: font,
      color: rgb(0.85, 0.9, 1),
    });

    const pRegex = /<a:p(?:[\s\S]*?)<\/a:p>/gi;
    const pMatches = xml.match(pRegex) || [];

    let y = pageHeight - 105;
    let isFirstText = true;

    for (const pXml of pMatches) {
      const tMatches = [...pXml.matchAll(/<a:t(?:[\s\S]*?)>([\s\S]*?)<\/a:t>/gi)].map(m => m[1]);
      const pText = tMatches.join("").trim();
      if (!pText) continue;

      if (isFirstText) {
        isFirstText = false;
        page.drawText(pText, {
          x: margin + 10,
          y,
          size: 18,
          font: boldFont,
          color: rgb(0.08, 0.12, 0.25),
        });
        y -= 36;
      } else {
        const words = pText.split(/\s+/);
        let curLine = "• ";
        for (const w of words) {
          const testLine = `${curLine} ${w}`;
          if (font.widthOfTextAtSize(testLine, 12) > contentWidth - 30) {
            if (y < margin + 20) break;
            page.drawText(curLine, {
              x: margin + 20,
              y,
              size: 12,
              font: font,
              color: rgb(0.2, 0.2, 0.25),
            });
            y -= 22;
            curLine = "    " + w;
          } else {
            curLine = testLine;
          }
        }
        if (curLine && y >= margin + 20) {
          page.drawText(curLine, {
            x: margin + 20,
            y,
            size: 12,
            font: font,
            color: rgb(0.2, 0.2, 0.25),
          });
          y -= 24;
        }
      }

      if (y < margin + 30) break;
    }
  }

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

async function performRealConversion(filePath, conversionType) {
  const absolutePath = path.resolve(filePath);
  const fileExt = path.extname(absolutePath).toLowerCase();

  if (!fs.existsSync(absolutePath)) {
    throw new Error("Source file does not exist");
  }

  if (fileExt === ".docx" || fileExt === ".doc" || fileExt === ".rtf" || fileExt === ".odt") {
    if (conversionType === "pdf") {
      // Tier 1: Try Native MS Word COM on Windows (100% pixel-perfect native PDF with tables, colors, styling)
      if (process.platform === "win32") {
        try {
          return await runWordComConvert(absolutePath);
        } catch (wordErr) {
          console.warn("[Word -> PDF] Word COM conversion failed, trying LibreOffice:", wordErr.message);
        }
      }

      // Tier 2: Try LibreOffice
      try {
        return await runLibreOfficeConvert(absolutePath, "pdf");
      } catch (err1) {
        console.warn("[Word -> PDF] LibreOffice failed or missing, trying Python fallback:", err1.message);
        // Tier 3: Try Python
        try {
          return await runPythonConversion(absolutePath, "word_to_pdf");
        } catch (err2) {
          console.warn("[Word -> PDF] Python conversion failed, trying Node mammoth + pdf-lib fallback:", err2.message);
          // Tier 4: Native Node (mammoth + pdf-lib)
          return await convertDocxToPdfNode(absolutePath);
        }
      }
    }

    throw new Error(`Unsupported Word conversion -> ${conversionType}`);
  }

  if (fileExt === ".xlsx" || fileExt === ".xls" || fileExt === ".csv" || fileExt === ".ods") {
    if (conversionType === "pdf") {
      // Tier 1: Try LibreOffice
      try {
        return await runLibreOfficeConvert(absolutePath, "pdf");
      } catch (err1) {
        console.warn("[Excel -> PDF] LibreOffice failed or missing, trying Python fallback:", err1.message);
        // Tier 2: Try Python
        try {
          return await runPythonConversion(absolutePath, "excel_to_pdf");
        } catch (err2) {
          console.warn("[Excel -> PDF] Python conversion failed, trying Node pdf-lib fallback:", err2.message);
          // Tier 3: Native Node
          return await convertExcelToPdfNode(absolutePath);
        }
      }
    }

    if (conversionType === "word") {
      return await runPythonConversion(absolutePath, "excel_to_word");
    }

    throw new Error(`Unsupported Excel conversion -> ${conversionType}`);
  }

  if (fileExt === ".pptx" || fileExt === ".ppt") {
    if (conversionType === "pptx") {
      try {
        return await runPowerPointComConvert(absolutePath, "pptx");
      } catch (err1) {
        return await runLibreOfficeConvert(absolutePath, "pptx");
      }
    }
    if (conversionType === "pdf") {
      try {
        return await runPowerPointComConvert(absolutePath, "pdf");
      } catch (comErr) {
        try {
          return await runLibreOfficeConvert(absolutePath, "pdf");
        } catch (err1) {
          console.warn("[PPT -> PDF] LibreOffice failed, trying python:", err1.message);
          try {
            return await runPythonConversion(absolutePath, "pdf");
          } catch (err2) {
            return await convertPptxToPdfNode(absolutePath);
          }
        }
      }
    }
  }

  if ([".txt", ".log", ".json", ".md", ".xml", ".html", ".htm"].includes(fileExt)) {
    if (conversionType === "pdf") {
      try {
        return await runLibreOfficeConvert(absolutePath, "pdf");
      } catch (e) {
        return await convertTextToPdfNode(absolutePath);
      }
    }
  }

  if (fileExt === ".pdf") {
    if (conversionType === "word") {
      return await runPythonConversion(absolutePath, "word");
    }

    if (conversionType === "excel") {
      return await runPythonConversion(absolutePath, "excel");
    }

    if (conversionType === "pdf") {
      return fs.readFileSync(absolutePath);
    }

    throw new Error(`Unsupported PDF conversion -> ${conversionType}`);
  }

  if ([".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tiff", ".svg"].includes(fileExt)) {
    if (conversionType === "pdf") {
      // Tier 1: Native Node (sharp + pdf-lib)
      try {
        return await convertImageToPdfNode(absolutePath);
      } catch (err1) {
        console.warn("[Image -> PDF] Node conversion failed, trying Python fallback:", err1.message);
        // Tier 2: Python
        return await runPythonConversion(absolutePath, "pdf");
      }
    }

    throw new Error(`Unsupported Image conversion -> ${conversionType}`);
  }

  // Fallback for any other file type
  if (conversionType === "pdf") {
    try {
      return await convertTextToPdfNode(absolutePath);
    } catch (e) {
      throw new Error(`Unsupported file type -> ${fileExt}`);
    }
  }

  throw new Error(`Unsupported file type -> ${fileExt}`);
}

module.exports = {
  performRealConversion,
  runWordComConvert,
  runPowerPointComConvert,
  runLibreOfficeConvert,
  runPythonConversion,
  convertDocxToPdfNode,
  convertImageToPdfNode,
  convertExcelToPdfNode,
  convertTextToPdfNode,
  convertPptxToPdfNode,
};