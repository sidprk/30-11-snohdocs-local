import React, { useEffect, useState, useMemo } from "react";
import JSZip from "jszip";
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Monitor,
  Image as ImageIcon,
  BarChart3,
  PieChart as PieChartIcon,
  Table as TableIcon,
  Search,
  Maximize2,
  Download,
  X,
} from "lucide-react";
import PptIcon from "../../assets/icons/ppt-icon.png";

// Curated modern color palette for charts & visuals
const CHART_PALETTE = [
  "#2563EB", // Royal Blue
  "#10B981", // Emerald
  "#F59E0B", // Amber
  "#EF4444", // Rose/Red
  "#8B5CF6", // Violet
  "#EC4899", // Pink
  "#06B6D4", // Cyan
  "#84CC16", // Lime
  "#F97316", // Orange
  "#6366F1", // Indigo
];

// Helper to find a file in JSZip case-insensitively and regardless of slash direction
const findZipFile = (zip, targetPath) => { 
  if (!zip || !targetPath) return null;
  const cleanTarget = targetPath.toLowerCase().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\//, "");

  // 1. Direct lookup
  const direct = zip.file(targetPath);
  if (direct) return direct;

  // 2. Iterate keys case-insensitively
  for (const key of Object.keys(zip.files)) {
    const normKey = key.toLowerCase().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\//, "");
    if (normKey === cleanTarget && !zip.files[key].dir) {
      return zip.files[key];
    }
  }
  return null;
};

// Namespace-safe helper to extract text from OOXML slide DOM
const extractSlideText = (xmlDoc) => {
  const paragraphs = [];
  if (!xmlDoc) return paragraphs;

  try {
    const allElements = xmlDoc.getElementsByTagName("*");
    const pElements = [];

    for (let i = 0; i < allElements.length; i++) {
      const el = allElements[i];
      const local = (el.localName || el.nodeName.split(":").pop() || "").toLowerCase();
      if (local === "p") {
        // Skip paragraphs that are inside a table (<a:tbl>), chart (<c:chart>), or redaction mask shape
        let parent = el.parentNode;
        let isInsideExcluded = false;
        while (parent && parent !== xmlDoc) {
          const parentLocal = (parent.localName || parent.nodeName.split(":").pop() || "").toLowerCase();
          if (parentLocal === "tbl" || parentLocal === "chart" || parentLocal === "chartspace") {
            isInsideExcluded = true;
            break;
          }
          if (parentLocal === "sp") {
            const cNvPr = Array.from(parent.getElementsByTagName("*")).find(
              (c) => (c.localName || c.nodeName.split(":").pop() || "").toLowerCase() === "cnvpr"
            );
            const descr = cNvPr ? cNvPr.getAttribute("descr") || "" : "";
            const name = cNvPr ? cNvPr.getAttribute("name") || "" : "";
            if (descr.toUpperCase().includes("REDACTION") || name.startsWith("RedactionMask_")) {
              isInsideExcluded = true;
              break;
            }
          }
          parent = parent.parentNode;
        }

        if (!isInsideExcluded) {
          pElements.push(el);
        }
      }
    }

    // Extract text from <p> paragraphs
    for (const pEl of pElements) {
      let pText = "";
      const pChildren = pEl.getElementsByTagName("*");
      for (let j = 0; j < pChildren.length; j++) {
        const child = pChildren[j];
        const local = (child.localName || child.nodeName.split(":").pop() || "").toLowerCase();
        if (local === "t") {
          pText += child.textContent || "";
        } else if (local === "br") {
          pText += "\n";
        }
      }
      const trimmed = pText.trim();
      if (trimmed) {
        paragraphs.push(trimmed);
      }
    }

    // Fallback: if no paragraphs found via <p><t>, check all <t> tags directly
    if (paragraphs.length === 0) {
      for (let i = 0; i < allElements.length; i++) {
        const el = allElements[i];
        const local = (el.localName || el.nodeName.split(":").pop() || "").toLowerCase();
        if (local === "t") {
          const txt = (el.textContent || "").trim();
          if (txt && !txt.startsWith("<?xml") && !txt.includes("schemas.openxmlformats")) {
            paragraphs.push(txt);
          }
        }
      }
    }
  } catch (e) {
    console.warn("Error in extractSlideText:", e);
  }

  return paragraphs;
};

// Helper to extract native DrawingML redaction mask shapes (<p:sp descr="REDACTION_MASK">)
const extractSlideMasks = (xmlDoc, slideWidthEmu = 10080625, slideHeightEmu = 7559675) => {
  const masks = [];
  if (!xmlDoc) return masks;

  try {
    const allElements = xmlDoc.getElementsByTagName("*");
    for (let i = 0; i < allElements.length; i++) {
      const el = allElements[i];
      const local = (el.localName || el.nodeName.split(":").pop() || "").toLowerCase();
      if (local === "sp") {
        const cNvPr = Array.from(el.getElementsByTagName("*")).find(
          (c) => (c.localName || c.nodeName.split(":").pop() || "").toLowerCase() === "cnvpr"
        );
        if (!cNvPr) continue;

        const descr = cNvPr.getAttribute("descr") || "";
        const name = cNvPr.getAttribute("name") || "";

        if (descr.toUpperCase().includes("REDACTION") || name.startsWith("RedactionMask_")) {
          let offX = 0;
          let offY = 0;
          let extX = 0;
          let extY = 0;

          const offNode = Array.from(el.getElementsByTagName("*")).find(
            (c) => (c.localName || c.nodeName.split(":").pop() || "").toLowerCase() === "off"
          );
          const extNode = Array.from(el.getElementsByTagName("*")).find(
            (c) => (c.localName || c.nodeName.split(":").pop() || "").toLowerCase() === "ext"
          );

          if (offNode) {
            offX = parseInt(offNode.getAttribute("x") || "0", 10);
            offY = parseInt(offNode.getAttribute("y") || "0", 10);
          }
          if (extNode) {
            extX = parseInt(extNode.getAttribute("cx") || "0", 10);
            extY = parseInt(extNode.getAttribute("cy") || "0", 10);
          }

          if (extX <= 0 || extY <= 0) continue;

          const x = Math.max(0, offX / slideWidthEmu);
          const y = Math.max(0, offY / slideHeightEmu);
          const width = Math.min(1, extX / slideWidthEmu);
          const height = Math.min(1, extY / slideHeightEmu);

          let fillHex = "000000";
          const solidFillNode = Array.from(el.getElementsByTagName("*")).find(
            (c) => (c.localName || c.nodeName.split(":").pop() || "").toLowerCase() === "solidfill"
          );
          if (solidFillNode) {
            const clrNode = solidFillNode.getElementsByTagName("*")[0];
            if (clrNode && clrNode.getAttribute("val")) {
              fillHex = clrNode.getAttribute("val");
            }
          }

          let label = "";
          let textHex = fillHex.toUpperCase() === "FFFFFF" ? "000000" : "FFFFFF";

          const txBody = Array.from(el.getElementsByTagName("*")).find(
            (c) => (c.localName || c.nodeName.split(":").pop() || "").toLowerCase() === "txbody"
          );
          if (txBody) {
            const tNodes = Array.from(txBody.getElementsByTagName("*")).filter(
              (c) => (c.localName || c.nodeName.split(":").pop() || "").toLowerCase() === "t"
            );
            label = tNodes.map((t) => t.textContent || "").join(" ").trim();

            const rPrNode = Array.from(txBody.getElementsByTagName("*")).find(
              (c) => (c.localName || c.nodeName.split(":").pop() || "").toLowerCase() === "rpr"
            );
            if (rPrNode) {
              const rClrNode = rPrNode.getElementsByTagName("*")[0];
              if (rClrNode && rClrNode.getAttribute("val")) {
                textHex = rClrNode.getAttribute("val");
              }
            }
          }

          masks.push({
            x,
            y,
            width,
            height,
            fillHex,
            textHex,
            label,
          });
        }
      }
    }
  } catch (err) {
    console.warn("Error in extractSlideMasks:", err);
  }

  return masks;
};

// Helper to extract tables (<a:tbl>) from slide XML
const extractSlideTables = (xmlDoc) => {
  const tables = [];
  if (!xmlDoc) return tables;

  try {
    const allElements = xmlDoc.getElementsByTagName("*");
    for (let i = 0; i < allElements.length; i++) {
      const el = allElements[i];
      const local = (el.localName || el.nodeName.split(":").pop() || "").toLowerCase();
      if (local === "tbl") {
        const rows = [];
        const trElements = [];
        for (let j = 0; j < el.childNodes.length; j++) {
          const child = el.childNodes[j];
          const childLocal = (child.localName || child.nodeName.split(":").pop() || "").toLowerCase();
          if (childLocal === "tr") {
            trElements.push(child);
          }
        }

        for (const tr of trElements) {
          const rowCells = [];
          for (let k = 0; k < tr.childNodes.length; k++) {
            const tc = tr.childNodes[k];
            const tcLocal = (tc.localName || tc.nodeName.split(":").pop() || "").toLowerCase();
            if (tcLocal === "tc") {
              let cellText = "";
              const tElements = tc.getElementsByTagName("*");
              for (let m = 0; m < tElements.length; m++) {
                const tEl = tElements[m];
                const tLocal = (tEl.localName || tEl.nodeName.split(":").pop() || "").toLowerCase();
                if (tLocal === "t") {
                  cellText += tEl.textContent || "";
                } else if (tLocal === "br") {
                  cellText += " ";
                }
              }
              rowCells.push(cellText.trim());
            }
          }
          if (rowCells.some((c) => c.length > 0)) {
            rows.push(rowCells);
          }
        }

        if (rows.length > 0) {
          tables.push({ rows });
        }
      }
    }
  } catch (err) {
    console.warn("Error in extractSlideTables:", err);
  }

  return tables;
};

// Helper to extract embedded media images from a slide, layout, and drawing relationships
const extractSlideImages = async (zip, slidePath, parser) => {
  const images = [];
  if (!zip || !slidePath) return images;

  try {
    const normalizedSlidePath = slidePath.replace(/\\/g, "/");
    const pathParts = normalizedSlidePath.split("/");
    const slideFileName = pathParts.pop(); // e.g. "slide1.xml"
    const parentFolder = pathParts.join("/");
    const relsFilePath = `${parentFolder}/_rels/${slideFileName}.rels`;

    const relsFilesToInspect = [relsFilePath];

    // Check slide rels file for layout and drawing references
    const relsZipFile = findZipFile(zip, relsFilePath);
    if (relsZipFile) {
      const relsXmlStr = await relsZipFile.async("string");
      const relsDoc = parser.parseFromString(relsXmlStr, "application/xml");
      const relElements = relsDoc.getElementsByTagName("*");

      for (let r = 0; r < relElements.length; r++) {
        const el = relElements[r];
        const local = (el.localName || el.nodeName.split(":").pop() || "").toLowerCase();
        if (local === "relationship") {
          const target = el.getAttribute("Target") || "";
          const type = el.getAttribute("Type") || "";

          // Inspect drawings
          if (type.toLowerCase().includes("drawing") || target.includes("drawing")) {
            const drawingFileName = target.split("/").pop();
            relsFilesToInspect.push(`ppt/drawings/_rels/${drawingFileName}.rels`);
          }

          // Inspect slideLayout
          if (type.toLowerCase().includes("slidelayout") || target.includes("slideLayout")) {
            const layoutFileName = target.split("/").pop();
            relsFilesToInspect.push(`ppt/slideLayouts/_rels/${layoutFileName}.rels`);
          }
        }
      }
    }

    const seenUrls = new Set();

    // Inspect all rels files (slide, drawing, and layout)
    for (const dRelsPath of relsFilesToInspect) {
      const dZip = findZipFile(zip, dRelsPath);
      if (!dZip) continue;

      try {
        const dStr = await dZip.async("string");
        const dDoc = parser.parseFromString(dStr, "application/xml");
        const dRels = dDoc.getElementsByTagName("*");

        for (let i = 0; i < dRels.length; i++) {
          const el = dRels[i];
          const local = (el.localName || el.nodeName.split(":").pop() || "").toLowerCase();
          if (local === "relationship") {
            const target = el.getAttribute("Target") || "";
            const type = el.getAttribute("Type") || "";

            // Exclude EMF and WMF (vector metafiles unsupported in standard web <img> tags)
            const isImg =
              (type.toLowerCase().includes("image") ||
                /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(target)) &&
              !/\.(emf|wmf)$/i.test(target);

            if (isImg) {
              const possiblePaths = [
                "ppt/" + target.replace(/^\.\.\//, "").replace(/^\//, ""),
                "ppt/media/" + target.split("/").pop(),
                "ppt/slides/" + target.replace(/^\.\//, ""),
                target,
              ];

              let imgZipFile = null;
              for (const p of possiblePaths) {
                imgZipFile = findZipFile(zip, p);
                if (imgZipFile) break;
              }

              if (imgZipFile) {
                try {
                  const ext = (target.split(".").pop() || "png").toLowerCase();
                  let mimeType = "image/png";
                  if (ext === "jpg" || ext === "jpeg") mimeType = "image/jpeg";
                  else if (ext === "gif") mimeType = "image/gif";
                  else if (ext === "webp") mimeType = "image/webp";
                  else if (ext === "svg") mimeType = "image/svg+xml";
                  else if (ext === "bmp") mimeType = "image/bmp";

                  const b64 = await imgZipFile.async("base64");
                  const dataUrl = `data:${mimeType};base64,${b64}`;

                  if (!seenUrls.has(dataUrl)) {
                    seenUrls.add(dataUrl);
                    images.push(dataUrl);
                  }
                } catch (imgErr) {
                  console.warn("Could not generate image data URL:", imgErr);
                }
              }
            }
          }
        }
      } catch (e) {}
    }
  } catch (err) {
    console.warn("Could not extract images for slide:", slidePath, err);
  }
  return images;
};

// Helper to extract and parse OpenXML Chart files (<c:chartSpace>)
const extractSlideCharts = async (zip, slidePath, parser) => {
  const charts = [];
  if (!zip || !slidePath) return charts;

  try {
    const normalizedSlidePath = slidePath.replace(/\\/g, "/");
    const pathParts = normalizedSlidePath.split("/");
    const slideFileName = pathParts.pop();
    const parentFolder = pathParts.join("/");
    const relsFilePath = `${parentFolder}/_rels/${slideFileName}.rels`;

    const chartPaths = [];

    const relsZipFile = findZipFile(zip, relsFilePath);
    if (relsZipFile) {
      const relsXmlStr = await relsZipFile.async("string");
      const relsDoc = parser.parseFromString(relsXmlStr, "application/xml");
      const relElements = relsDoc.getElementsByTagName("*");

      for (let r = 0; r < relElements.length; r++) {
        const el = relElements[r];
        const local = (el.localName || el.nodeName.split(":").pop() || "").toLowerCase();
        if (local === "relationship") {
          const target = el.getAttribute("Target") || "";
          const type = el.getAttribute("Type") || "";

          if (
            type.toLowerCase().includes("chart") ||
            target.toLowerCase().includes("charts/chart")
          ) {
            let fullChartPath = target;
            if (target.startsWith("../")) {
              fullChartPath = "ppt/" + target.replace(/^\.\.\//, "");
            } else if (!target.startsWith("ppt/")) {
              fullChartPath = "ppt/charts/" + target.split("/").pop();
            }
            if (!chartPaths.includes(fullChartPath)) {
              chartPaths.push(fullChartPath);
            }
          }
        }
      }
    }

    // Fallback: If slide is slide 1 and chartPaths empty, check if ppt/charts/chart1.xml exists
    if (chartPaths.length === 0) {
      const slideMatch = slideFileName.match(/slide(\d+)\.xml/i);
      const slideNum = slideMatch ? slideMatch[1] : "1";
      const directChart = `ppt/charts/chart${slideNum}.xml`;
      if (findZipFile(zip, directChart)) {
        chartPaths.push(directChart);
      }
    }

    // Parse each chart XML file
    for (const chartPath of chartPaths) {
      const chartZipFile = findZipFile(zip, chartPath);
      if (!chartZipFile) continue;

      try {
        const chartXmlStr = await chartZipFile.async("string");
        const chartDoc = parser.parseFromString(chartXmlStr, "application/xml");
        const allNodes = chartDoc.getElementsByTagName("*");

        // 1. Extract Chart Title
        let chartTitle = "";
        for (let i = 0; i < allNodes.length; i++) {
          const node = allNodes[i];
          const local = (node.localName || node.nodeName.split(":").pop() || "").toLowerCase();
          if (local === "title") {
            const tElements = node.getElementsByTagName("*");
            for (let j = 0; j < tElements.length; j++) {
              const tEl = tElements[j];
              const tLocal = (tEl.localName || tEl.nodeName.split(":").pop() || "").toLowerCase();
              if (tLocal === "t" || tLocal === "v") {
                chartTitle += (tEl.textContent || "") + " ";
              }
            }
            chartTitle = chartTitle.trim();
            break;
          }
        }

        // 2. Identify Chart Type
        let chartType = "bar";
        let isColumn = true;
        for (let i = 0; i < allNodes.length; i++) {
          const node = allNodes[i];
          const local = (node.localName || node.nodeName.split(":").pop() || "").toLowerCase();
          if (local === "barchart" || local === "colchart") {
            chartType = "bar";
            const dirNodes = node.getElementsByTagName("*");
            for (let d = 0; d < dirNodes.length; d++) {
              const dLocal = (dirNodes[d].localName || dirNodes[d].nodeName.split(":").pop() || "").toLowerCase();
              if (dLocal === "bardir") {
                const val = dirNodes[d].getAttribute("val");
                if (val === "bar") isColumn = false;
              }
            }
            break;
          } else if (local === "linechart" || local === "line3dchart") {
            chartType = "line";
            break;
          } else if (local === "piechart" || local === "pie3dchart") {
            chartType = "pie";
            break;
          } else if (local === "doughnutchart") {
            chartType = "doughnut";
            break;
          } else if (local === "areachart" || local === "area3dchart") {
            chartType = "area";
            break;
          }
        }

        // 3. Extract Categories and Series
        let categories = [];
        const seriesList = [];

        for (let i = 0; i < allNodes.length; i++) {
          const serNode = allNodes[i];
          const local = (serNode.localName || serNode.nodeName.split(":").pop() || "").toLowerCase();
          if (local === "ser") {
            let seriesName = `Series ${seriesList.length + 1}`;
            const serCategories = [];
            const serValues = [];

            const serChildren = serNode.getElementsByTagName("*");

            // Extract Series Title (<c:tx>)
            for (let j = 0; j < serChildren.length; j++) {
              const child = serChildren[j];
              const childLocal = (child.localName || child.nodeName.split(":").pop() || "").toLowerCase();
              if (childLocal === "tx") {
                const txText = child.textContent?.trim();
                if (txText) seriesName = txText;
              }
            }

            // Extract Categories (<c:cat>)
            for (let j = 0; j < serChildren.length; j++) {
              const child = serChildren[j];
              const childLocal = (child.localName || child.nodeName.split(":").pop() || "").toLowerCase();
              if (childLocal === "cat") {
                const ptNodes = child.getElementsByTagName("*");
                const catMap = {};
                for (let k = 0; k < ptNodes.length; k++) {
                  const pt = ptNodes[k];
                  const ptLocal = (pt.localName || pt.nodeName.split(":").pop() || "").toLowerCase();
                  if (ptLocal === "pt") {
                    const idx = parseInt(pt.getAttribute("idx") || String(k), 10);
                    const vNode = pt.getElementsByTagName("*")[0];
                    const val = (vNode ? vNode.textContent : pt.textContent) || `Cat ${idx + 1}`;
                    catMap[idx] = val.trim();
                  }
                }
                const sortedIndices = Object.keys(catMap).sort((a, b) => Number(a) - Number(b));
                for (const idx of sortedIndices) {
                  serCategories.push(catMap[idx]);
                }
              }
            }

            // Extract Numerical Values (<c:val> or <c:yVal>)
            for (let j = 0; j < serChildren.length; j++) {
              const child = serChildren[j];
              const childLocal = (child.localName || child.nodeName.split(":").pop() || "").toLowerCase();
              if (childLocal === "val" || childLocal === "yval") {
                const ptNodes = child.getElementsByTagName("*");
                const valMap = {};
                for (let k = 0; k < ptNodes.length; k++) {
                  const pt = ptNodes[k];
                  const ptLocal = (pt.localName || pt.nodeName.split(":").pop() || "").toLowerCase();
                  if (ptLocal === "pt") {
                    const idx = parseInt(pt.getAttribute("idx") || String(k), 10);
                    const vNode = pt.getElementsByTagName("*")[0];
                    const valStr = (vNode ? vNode.textContent : pt.textContent) || "0";
                    const numVal = parseFloat(valStr.replace(/[^0-9.-]/g, "")) || 0;
                    valMap[idx] = numVal;
                  }
                }
                const sortedIndices = Object.keys(valMap).sort((a, b) => Number(a) - Number(b));
                for (const idx of sortedIndices) {
                  serValues.push(valMap[idx]);
                }
              }
            }

            if (serCategories.length > 0 && categories.length === 0) {
              categories = serCategories;
            }

            if (serValues.length > 0) {
              seriesList.push({
                name: seriesName,
                values: serValues,
                color: CHART_PALETTE[seriesList.length % CHART_PALETTE.length],
              });
            }
          }
        }

        const maxLen = Math.max(0, ...seriesList.map((s) => s.values.length));
        if (categories.length === 0 && maxLen > 0) {
          categories = Array.from({ length: maxLen }, (_, idx) => `Item ${idx + 1}`);
        }

        if (seriesList.length > 0) {
          charts.push({
            id: chartPath,
            title: chartTitle || "Presentation Chart",
            type: chartType,
            isColumn,
            categories,
            series: seriesList,
          });
        }
      } catch (chartErr) {
        console.warn(`Error parsing chart file ${chartPath}:`, chartErr);
      }
    }
  } catch (err) {
    console.warn("Could not extract charts for slide:", slidePath, err);
  }

  return charts;
};

// ==========================================
// BEAUTIFUL SVG CHART RENDERER COMPONENT
// ==========================================
export function SlideChartRenderer({ chart, chIdx = 0, slideIdx = 0, renderHighlightedText = null }) {
  const [showTable, setShowTable] = useState(false);
  const { title, type, isColumn, categories, series } = chart;

  const allValues = series.flatMap((s) => s.values);
  const maxVal = Math.max(1, ...allValues);
  const numCats = Math.max(1, categories.length);

  const svgWidth = 560;
  const svgHeight = 260;
  const paddingLeft = 50;
  const paddingRight = 20;
  const paddingTop = 25;
  const paddingBottom = 45;

  const plotWidth = svgWidth - paddingLeft - paddingRight;
  const plotHeight = svgHeight - paddingTop - paddingBottom;

  const renderColumnBarChart = () => {
    const numSeries = series.length;
    const catSlotWidth = plotWidth / numCats;
    const barWidth = Math.min(36, Math.max(8, (catSlotWidth * 0.75) / numSeries));
    const clusterWidth = barWidth * numSeries;

    const yTicks = [0, maxVal * 0.25, maxVal * 0.5, maxVal * 0.75, maxVal];

    return (
      <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-auto select-none overflow-visible">
        {yTicks.map((tick, idx) => {
          const yPos = paddingTop + plotHeight - (tick / maxVal) * plotHeight;
          return (
            <g key={idx}>
              <line
                x1={paddingLeft}
                y1={yPos}
                x2={svgWidth - paddingRight}
                y2={yPos}
                stroke="#E2E8F0"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={paddingLeft - 8}
                y={yPos + 3.5}
                textAnchor="end"
                fontSize="9"
                fill="#64748B"
                fontWeight="500"
              >
                {Math.round(tick * 10) / 10}
              </text>
            </g>
          );
        })}

        <line
          x1={paddingLeft}
          y1={paddingTop + plotHeight}
          x2={svgWidth - paddingRight}
          y2={paddingTop + plotHeight}
          stroke="#CBD5E1"
          strokeWidth="1.5"
        />

        {categories.map((cat, catIdx) => {
          const catCenterX = paddingLeft + catIdx * catSlotWidth + catSlotWidth / 2;
          const clusterStartX = catCenterX - clusterWidth / 2;

          return (
            <g key={catIdx}>
              <text
                x={catCenterX}
                y={paddingTop + plotHeight + 16}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                fill="#334155"
                className="truncate"
              >
                {cat.length > 10 ? cat.slice(0, 9) + "…" : cat}
              </text>

              {series.map((s, sIdx) => {
                const val = s.values[catIdx] || 0;
                const barHeight = Math.max(2, (val / maxVal) * plotHeight);
                const barX = clusterStartX + sIdx * barWidth;
                const barY = paddingTop + plotHeight - barHeight;

                return (
                  <g key={sIdx} className="group cursor-pointer">
                    <rect
                      x={barX + 1}
                      y={barY}
                      width={Math.max(2, barWidth - 2)}
                      height={barHeight}
                      fill={s.color || CHART_PALETTE[sIdx % CHART_PALETTE.length]}
                      rx="3"
                      className="transition-all duration-150 hover:brightness-110"
                    />
                    {barHeight > 14 && (
                      <text
                        x={barX + barWidth / 2}
                        y={barY - 4}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="bold"
                        fill={s.color || CHART_PALETTE[sIdx % CHART_PALETTE.length]}
                      >
                        {val}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    );
  };

  const renderLineChart = () => {
    const yTicks = [0, maxVal * 0.25, maxVal * 0.5, maxVal * 0.75, maxVal];
    const stepX = numCats > 1 ? plotWidth / (numCats - 1) : plotWidth / 2;

    return (
      <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-auto select-none overflow-visible">
        {yTicks.map((tick, idx) => {
          const yPos = paddingTop + plotHeight - (tick / maxVal) * plotHeight;
          return (
            <g key={idx}>
              <line
                x1={paddingLeft}
                y1={yPos}
                x2={svgWidth - paddingRight}
                y2={yPos}
                stroke="#E2E8F0"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={paddingLeft - 8}
                y={yPos + 3.5}
                textAnchor="end"
                fontSize="9"
                fill="#64748B"
                fontWeight="500"
              >
                {Math.round(tick * 10) / 10}
              </text>
            </g>
          );
        })}

        {categories.map((cat, catIdx) => {
          const xPos = paddingLeft + catIdx * stepX;
          return (
            <text
              key={catIdx}
              x={xPos}
              y={paddingTop + plotHeight + 16}
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="600"
              fill="#334155"
            >
              {cat.length > 10 ? cat.slice(0, 9) + "…" : cat}
            </text>
          );
        })}

        {series.map((s, sIdx) => {
          const points = s.values.map((val, catIdx) => {
            const x = paddingLeft + catIdx * stepX;
            const y = paddingTop + plotHeight - (val / maxVal) * plotHeight;
            return { x, y, val };
          });

          const pathD = points.reduce((acc, p, idx) => `${acc} ${idx === 0 ? "M" : "L"} ${p.x} ${p.y}`, "");
          const areaD = `${pathD} L ${points[points.length - 1].x} ${paddingTop + plotHeight} L ${points[0].x} ${paddingTop + plotHeight} Z`;
          const gradientId = `grad-${sIdx}-${Math.random().toString(36).substring(2, 7)}`;

          return (
            <g key={sIdx}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity="0.25" />
                  <stop offset="100%" stopColor={s.color} stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {type === "area" && <path d={areaD} fill={`url(#${gradientId})`} />}

              <path
                d={pathD}
                fill="none"
                stroke={s.color}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {points.map((p, pIdx) => (
                <g key={pIdx} className="group cursor-pointer">
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r="4"
                    fill="#FFFFFF"
                    stroke={s.color}
                    strokeWidth="2"
                    className="transition-transform duration-150 group-hover:scale-125"
                  />
                  <text
                    x={p.x}
                    y={p.y - 7}
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="bold"
                    fill={s.color}
                  >
                    {p.val}
                  </text>
                </g>
              ))}
            </g>
          );
        })}
      </svg>
    );
  };

  const renderPieDoughnutChart = () => {
    const pieSeries = series[0] || { values: [], color: CHART_PALETTE[0] };
    const values = pieSeries.values;
    const total = values.reduce((sum, v) => sum + Math.max(0, v), 0) || 1;

    const cx = 140;
    const cy = svgHeight / 2;
    const outerRadius = 85;
    const innerRadius = type === "doughnut" ? 48 : 0;

    let accumulatedAngle = -Math.PI / 2;

    const slices = values.map((val, idx) => {
      const sliceAngle = (Math.max(0, val) / total) * 2 * Math.PI;
      const startAngle = accumulatedAngle;
      const endAngle = accumulatedAngle + sliceAngle;
      accumulatedAngle = endAngle;

      const x1 = cx + outerRadius * Math.cos(startAngle);
      const y1 = cy + outerRadius * Math.sin(startAngle);
      const x2 = cx + outerRadius * Math.cos(endAngle);
      const y2 = cy + outerRadius * Math.sin(endAngle);

      const x3 = cx + innerRadius * Math.cos(endAngle);
      const y3 = cy + innerRadius * Math.sin(endAngle);
      const x4 = cx + innerRadius * Math.cos(startAngle);
      const y4 = cy + innerRadius * Math.sin(startAngle);

      const largeArcFlag = sliceAngle > Math.PI ? 1 : 0;

      let d = "";
      if (innerRadius === 0) {
        d = `M ${cx} ${cy} L ${x1} ${y1} A ${outerRadius} ${outerRadius} 0 ${largeArcFlag} 1 ${x2} ${y2} Z`;
      } else {
        d = `M ${x1} ${y1} A ${outerRadius} ${outerRadius} 0 ${largeArcFlag} 1 ${x2} ${y2} L ${x3} ${y3} A ${innerRadius} ${innerRadius} 0 ${largeArcFlag} 0 ${x4} ${y4} Z`;
      }

      const percent = Math.round((val / total) * 100);
      const sliceColor = CHART_PALETTE[idx % CHART_PALETTE.length];
      const catLabel = categories[idx] || `Item ${idx + 1}`;

      return { d, val, percent, sliceColor, catLabel };
    });

    return (
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="w-full sm:w-1/2 flex justify-center">
          <svg viewBox="0 0 280 240" className="w-52 h-52 select-none overflow-visible">
            {slices.map((slice, sIdx) => (
              <path
                key={sIdx}
                d={slice.d}
                fill={slice.sliceColor}
                stroke="#FFFFFF"
                strokeWidth="2"
                className="transition-all duration-150 hover:opacity-90 cursor-pointer"
              />
            ))}
            {type === "doughnut" && (
              <text x={cx} y={cy + 4} textAnchor="middle" fontSize="12" fontWeight="bold" fill="#334155">
                Total: {Math.round(total)}
              </text>
            )}
          </svg>
        </div>

        <div className="w-full sm:w-1/2 flex flex-col gap-1.5 max-h-48 overflow-y-auto pr-2">
          {slices.map((slice, sIdx) => (
            <div key={sIdx} className="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-slate-50 border border-slate-100">
              <div className="flex items-center gap-2 truncate">
                <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: slice.sliceColor }} />
                <span className="font-semibold text-gray-700 truncate">{slice.catLabel}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 font-medium">
                <span className="text-gray-500">{slice.val}</span>
                <span className="font-bold text-gray-900 bg-white px-1.5 py-0.5 rounded border border-gray-200 text-[10px]">
                  {slice.percent}%
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="my-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
            {type === "pie" || type === "doughnut" ? <PieChartIcon size={15} /> : <BarChart3 size={15} />}
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-800 tracking-tight">
              {renderHighlightedText
                ? renderHighlightedText(title, (m) => m.slideIndex === slideIdx && m.scope === "chart-title" && m.chIdx === chIdx)
                : title}
            </h4>
            <span className="text-[10px] font-medium text-slate-400 capitalize">
              {type === "pie" ? "Pie Chart" : type === "doughnut" ? "Doughnut Chart" : type === "line" ? "Line Chart" : type === "area" ? "Area Chart" : "Bar / Column Graph"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTable(!showTable)}
            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
          >
            <TableIcon size={12} />
            <span>{showTable ? "View Chart" : "Data Table"}</span>
          </button>
        </div>
      </div>

      {!showTable && type !== "pie" && type !== "doughnut" && series.length > 1 && (
        <div className="flex flex-wrap items-center justify-end gap-3 mb-2 px-1 text-[11px] font-medium text-slate-600">
          {series.map((s, idx) => (
            <div key={idx} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} />
              <span>{s.name}</span>
            </div>
          ))}
        </div>
      )}

      {showTable ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50/50">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/80 text-slate-700 font-bold border-b border-slate-200">
              <tr>
                <th className="py-2 px-3">Category</th>
                {series.map((s, idx) => (
                  <th key={idx} className="py-2 px-3 text-right">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 bg-white">
              {categories.map((cat, catIdx) => (
                <tr key={catIdx} className="hover:bg-blue-50/40 transition-colors">
                  <td className="py-2 px-3 font-semibold text-slate-800">{cat}</td>
                  {series.map((s, sIdx) => (
                    <td key={sIdx} className="py-2 px-3 text-right font-medium text-slate-600">
                      {s.values[catIdx] !== undefined ? s.values[catIdx] : "-"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="w-full">
          {type === "pie" || type === "doughnut"
            ? renderPieDoughnutChart()
            : type === "line" || type === "area"
            ? renderLineChart()
            : renderColumnBarChart()}
        </div>
      )}
    </div>
  );
}

// ==========================================
// BEAUTIFUL SLIDE TABLE RENDERER
// ==========================================
export function SlideTableRenderer({ table, tIdx = 0, slideIdx = 0, renderHighlightedText = null }) {
  const { rows } = table;
  if (!rows || rows.length === 0) return null;

  const headerRow = rows[0];
  const bodyRows = rows.slice(1);

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-slate-100/90 text-slate-800 font-bold border-b border-slate-200">
              {headerRow.map((cell, cIdx) => (
                <th key={cIdx} className="py-2.5 px-3.5 tracking-tight">
                  {renderHighlightedText
                    ? renderHighlightedText(
                        cell,
                        (m) =>
                          m.slideIndex === slideIdx &&
                          m.scope === "table" &&
                          m.tIdx === tIdx &&
                          m.rIdx === 0 &&
                          m.cIdx === cIdx
                      )
                    : (cell || `Col ${cIdx + 1}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
            {bodyRows.map((row, rIdx) => (
              <tr key={rIdx} className={rIdx % 2 === 0 ? "bg-white" : "bg-slate-50/50"}>
                {row.map((cell, cIdx) => (
                  <td key={cIdx} className="py-2.5 px-3.5 break-words">
                    {renderHighlightedText
                      ? renderHighlightedText(
                          cell,
                          (m) =>
                            m.slideIndex === slideIdx &&
                            m.scope === "table" &&
                            m.tIdx === tIdx &&
                            m.rIdx === rIdx + 1 &&
                            m.cIdx === cIdx
                        )
                      : cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ==========================================
// PPTX EXTRACTION HELPER (Shared across Viewer & RedactModal)
// ==========================================
export const parsePptxBuffer = async (buffer) => {
  if (!buffer) return { slides: [], allMedia: [], slideWidthEmu: 10080625, slideHeightEmu: 7559675 };

  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (zipErr) {
    console.warn("Could not load buffer as ZIP archive, checking text/HTML fallback:", zipErr);
    try {
      const text = new TextDecoder("utf-8").decode(buffer);
      if (text && (text.includes("<div") || text.includes("<p") || text.includes("<html") || text.includes("<br") || text.length > 5)) {
        let rawSlides = [];
        if (text.includes("<br")) {
          rawSlides = text
            .split(/<br\s*\/?>/i)
            .map((s) => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim())
            .filter(Boolean);
        } else {
          const cleanText = text
            .replace(/<\/div>/gi, "\n\n")
            .replace(/<\/p>/gi, "\n\n")
            .replace(/<[^>]+>/g, " ")
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&nbsp;/g, " ");

          rawSlides = cleanText
            .split(/\n\s*\n+/)
            .map((s) => s.trim())
            .filter(Boolean);
        }

        const fallbackSlides = [];
        rawSlides.forEach((content, idx) => {
          const parts = content
            .split(/\s{2,}|\t+|\n+/)
            .map((p) => p.trim())
            .filter(Boolean);
          if (parts.length === 0) return;

          let title = parts[0] || `Slide ${idx + 1}`;
          let paragraphs = parts.slice(1);
          if (title.length > 70 && paragraphs.length === 0) {
            const spaceIdx = title.indexOf(" ", 30);
            if (spaceIdx > 0 && spaceIdx < 70) {
              paragraphs = [title.slice(spaceIdx).trim()];
              title = title.slice(0, spaceIdx).trim();
            }
          }

          fallbackSlides.push({
            slideNumber: idx + 1,
            title,
            paragraphs,
            allParagraphs: parts,
            images: [],
            charts: [],
            tables: [],
            masks: [],
          });
        });

        if (fallbackSlides.length > 0) {
          return {
            slides: fallbackSlides,
            allMedia: [],
            slideWidthEmu: 10080625,
            slideHeightEmu: 7559675,
          };
        }
      }
    } catch (txtErr) {
      console.warn("Text fallback extraction failed:", txtErr);
    }
    return { slides: [], allMedia: [], slideWidthEmu: 10080625, slideHeightEmu: 7559675 };
  }

  const parser = new DOMParser();
  const slidePaths = [];

  let slideWidthEmu = 10080625;
  let slideHeightEmu = 7559675;

  // 1. Resolve slide sequence from ppt/presentation.xml and presentation.xml.rels
  const presXmlFile = findZipFile(zip, "ppt/presentation.xml");
  const presRelsFile = findZipFile(zip, "ppt/_rels/presentation.xml.rels");

  if (presXmlFile && presRelsFile) {
    try {
      const presXmlStr = await presXmlFile.async("string");
      const presRelsStr = await presRelsFile.async("string");

      const sldSzMatch =
        presXmlStr.match(/cx="(\d+)"[^>]*cy="(\d+)"/i) ||
        presXmlStr.match(/cy="(\d+)"[^>]*cx="(\d+)"/i);
      if (sldSzMatch) {
        slideWidthEmu = parseInt(sldSzMatch[1], 10);
        slideHeightEmu = parseInt(sldSzMatch[2], 10);
      }

      const presDoc = parser.parseFromString(presXmlStr, "application/xml");
      const presRelsDoc = parser.parseFromString(presRelsStr, "application/xml");

      const relMap = {};
      const relNodes = presRelsDoc.getElementsByTagName("*");
      for (let i = 0; i < relNodes.length; i++) {
        const el = relNodes[i];
        const local = (el.localName || el.nodeName.split(":").pop() || "").toLowerCase();
        if (local === "relationship") {
          const id = el.getAttribute("Id");
          const target = el.getAttribute("Target");
          if (id && target) {
            relMap[id] = target;
          }
        }
      }

      const sldNodes = presDoc.getElementsByTagName("*");
      for (let i = 0; i < sldNodes.length; i++) {
        const el = sldNodes[i];
        const local = (el.localName || el.nodeName.split(":").pop() || "").toLowerCase();
        if (local === "sldid") {
          const rId = el.getAttribute("r:id") || el.getAttribute("id");
          const target = relMap[rId];
          if (target) {
            let fullPath = target;
            if (!fullPath.startsWith("ppt/")) {
              fullPath = "ppt/" + fullPath.replace(/^\.\//, "");
            }
            slidePaths.push(fullPath);
          }
        }
      }
    } catch (presErr) {
      console.warn("Could not read presentation.xml relationship sequence:", presErr);
    }
  }

  // 2. Fallback scan: find all slide files matching ppt/slides/slide*.xml
  if (slidePaths.length === 0) {
    const scannedPaths = [];
    zip.forEach((relativePath) => {
      const norm = relativePath.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\//, "");
      if (/^ppt\/slides\/slide\d+\.xml$/i.test(norm)) {
        scannedPaths.push(relativePath);
      }
    });

    scannedPaths.sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
      const numB = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
      return numA - numB;
    });

    slidePaths.push(...scannedPaths);
  }

  if (slidePaths.length === 0) {
    return { slides: [], allMedia: [], slideWidthEmu, slideHeightEmu };
  }

  const extractedSlides = [];

  for (let i = 0; i < slidePaths.length; i++) {
    const slidePath = slidePaths[i];
    const slideZipFile = findZipFile(zip, slidePath);
    if (!slideZipFile) continue;

    try {
      const slideXmlStr = await slideZipFile.async("string");
      const xmlDoc = parser.parseFromString(slideXmlStr, "application/xml");

      const paragraphs = extractSlideText(xmlDoc);
      const images = await extractSlideImages(zip, slidePath, parser);
      const charts = await extractSlideCharts(zip, slidePath, parser);
      const tables = extractSlideTables(xmlDoc);
      const masks = extractSlideMasks(xmlDoc, slideWidthEmu, slideHeightEmu);

      const slideNum = i + 1;
      let title = "";
      let contentParagraphs = [];

      if (paragraphs.length > 0) {
        if (paragraphs.length === 1) {
          if (paragraphs[0].length <= 90) {
            title = paragraphs[0];
            contentParagraphs = [];
          } else {
            title = `Slide ${slideNum}`;
            contentParagraphs = [paragraphs[0]];
          }
        } else {
          title = paragraphs[0];
          contentParagraphs = paragraphs.slice(1);
        }
      } else {
        title = `Slide ${slideNum}`;
      }

      extractedSlides.push({
        slideNumber: slideNum,
        title,
        paragraphs: contentParagraphs,
        allParagraphs: paragraphs,
        images,
        charts,
        tables,
        masks,
      });
    } catch (slideErr) {
      console.warn(`Error parsing slide ${i + 1}:`, slideErr);
      extractedSlides.push({
        slideNumber: i + 1,
        title: `Slide ${i + 1}`,
        paragraphs: [],
        allParagraphs: [],
        images: [],
        charts: [],
        tables: [],
        masks: [],
      });
    }
  }

  // Standalone media assets
  const allMedia = [];
  const seenMediaUrls = new Set();
  for (const key of Object.keys(zip.files)) {
    const normKey = key.toLowerCase();
    if (
      normKey.startsWith("ppt/media/") &&
      /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(normKey) &&
      !/\.(emf|wmf)$/i.test(normKey)
    ) {
      const f = zip.files[key];
      if (f && !f.dir) {
        const ext = normKey.split(".").pop();
        let mimeType = "image/png";
        if (ext === "jpg" || ext === "jpeg") mimeType = "image/jpeg";
        else if (ext === "gif") mimeType = "image/gif";
        else if (ext === "webp") mimeType = "image/webp";
        else if (ext === "svg") mimeType = "image/svg+xml";
        else if (ext === "bmp") mimeType = "image/bmp";

        try {
          const b64 = await f.async("base64");
          const dataUrl = `data:${mimeType};base64,${b64}`;
          if (!seenMediaUrls.has(dataUrl)) {
            seenMediaUrls.add(dataUrl);
            allMedia.push({
              name: key.split("/").pop(),
              url: dataUrl,
            });
          }
        } catch (e) {}
      }
    }
  }

  return {
    slides: extractedSlides,
    allMedia,
    slideWidthEmu,
    slideHeightEmu,
  };
};

// ==========================================
// MAIN PPT VIEWER COMPONENT
// ==========================================
export default function PptViewer({
  buffer,
  fileName,
  zoom = 1,
  isFullscreen = false,
  searchQuery = "",
  activeMatchIndex = 0,
  onTotalMatchesChange = null,
  onSlidesLoaded = null,
  externalSlideIndex = null,
}) {
  const [slides, setSlides] = useState([]);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewMode, setViewMode] = useState("single"); // 'single' | 'grid'
  const [allPresentationImages, setAllPresentationImages] = useState([]);
  const [activeLightboxImage, setActiveLightboxImage] = useState(null);
  const [showAllImagesDrawer, setShowAllImagesDrawer] = useState(false);
  const [bodyScrollTop, setBodyScrollTop] = useState(0);

  useEffect(() => {
    setBodyScrollTop(0);
  }, [currentSlideIndex]);

  useEffect(() => {
    if (typeof externalSlideIndex === "number" && externalSlideIndex >= 0 && externalSlideIndex < slides.length) {
      setCurrentSlideIndex(externalSlideIndex);
      if (viewMode === "grid") setViewMode("single");
    }
  }, [externalSlideIndex, slides.length]);

  // Helper to extract all substring match positions
  const findOccurrences = (str, query) => {
    const result = [];
    if (!str || typeof str !== "string" || !query || !query.trim()) return result;
    const lower = str.toLowerCase();
    const qLower = query.trim().toLowerCase();
    let pos = 0;
    while ((pos = lower.indexOf(qLower, pos)) !== -1) {
      result.push({ pos, len: qLower.length });
      pos += qLower.length;
    }
    return result;
  };

  // Full-Text Presentation Search Matches across all slides
  const matches = useMemo(() => {
    if (!searchQuery || !searchQuery.trim() || !slides.length) return [];
    const query = searchQuery.trim();
    const result = [];

    slides.forEach((slide, sIdx) => {
      // 1. Slide Title
      if (slide.title) {
        const occs = findOccurrences(slide.title, query);
        occs.forEach((occ) => {
          result.push({
            id: `ppt-match-${result.length}`,
            globalIndex: result.length,
            slideIndex: sIdx,
            slideNumber: slide.slideNumber,
            scope: "title",
            pos: occ.pos,
            len: occ.len,
          });
        });
      }

      // 2. Slide Paragraphs
      if (Array.isArray(slide.paragraphs)) {
        slide.paragraphs.forEach((pText, pIdx) => {
          const occs = findOccurrences(pText, query);
          occs.forEach((occ) => {
            result.push({
              id: `ppt-match-${result.length}`,
              globalIndex: result.length,
              slideIndex: sIdx,
              slideNumber: slide.slideNumber,
              scope: "paragraph",
              pIdx,
              pos: occ.pos,
              len: occ.len,
            });
          });
        });
      }

      // 3. Slide Tables
      if (Array.isArray(slide.tables)) {
        slide.tables.forEach((table, tIdx) => {
          if (Array.isArray(table.rows)) {
            table.rows.forEach((row, rIdx) => {
              if (Array.isArray(row)) {
                row.forEach((cellText, cIdx) => {
                  const occs = findOccurrences(cellText, query);
                  occs.forEach((occ) => {
                    result.push({
                      id: `ppt-match-${result.length}`,
                      globalIndex: result.length,
                      slideIndex: sIdx,
                      slideNumber: slide.slideNumber,
                      scope: "table",
                      tIdx,
                      rIdx,
                      cIdx,
                      pos: occ.pos,
                      len: occ.len,
                    });
                  });
                });
              }
            });
          }
        });
      }

      // 4. Slide Charts
      if (Array.isArray(slide.charts)) {
        slide.charts.forEach((chart, chIdx) => {
          if (chart.title) {
            const occs = findOccurrences(chart.title, query);
            occs.forEach((occ) => {
              result.push({
                id: `ppt-match-${result.length}`,
                globalIndex: result.length,
                slideIndex: sIdx,
                slideNumber: slide.slideNumber,
                scope: "chart-title",
                chIdx,
                pos: occ.pos,
                len: occ.len,
              });
            });
          }
        });
      }
    });

    return result;
  }, [slides, searchQuery]);

  // Report matches count to parent
  useEffect(() => {
    onTotalMatchesChange?.(matches.length);
  }, [matches.length, onTotalMatchesChange]);

  // Auto-jump to the slide containing the active search match & smooth scroll
  useEffect(() => {
    if (!matches.length || activeMatchIndex < 0 || activeMatchIndex >= matches.length) return;
    const activeMatch = matches[activeMatchIndex];
    if (!activeMatch) return;

    if (currentSlideIndex !== activeMatch.slideIndex) {
      setCurrentSlideIndex(activeMatch.slideIndex);
    }

    if (viewMode === "grid") {
      setViewMode("single");
    }

    const timer = setTimeout(() => {
      const el = document.getElementById(activeMatch.id);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 120);

    return () => clearTimeout(timer);
  }, [activeMatchIndex, matches]);

  // Text Highlighting Helper
  const renderHighlightedText = (text, matchFilter) => {
    if (!text || typeof text !== "string") return text;
    if (!matches.length || !searchQuery || !searchQuery.trim()) return text;

    const applicableMatches = matches.filter(matchFilter);
    if (!applicableMatches.length) return text;

    applicableMatches.sort((a, b) => a.pos - b.pos);

    const nodes = [];
    let lastIdx = 0;

    applicableMatches.forEach((m) => {
      if (m.pos > lastIdx) {
        nodes.push(text.substring(lastIdx, m.pos));
      }
      const isActive = m.globalIndex === activeMatchIndex;
      nodes.push(
        <mark
          key={`m-${m.globalIndex}`}
          id={m.id}
          className={`transition-all rounded-xs px-0.5 ${
            isActive
              ? "bg-amber-400 font-bold text-slate-900 ring-2 ring-amber-500 shadow-xs animate-pulse"
              : "bg-yellow-300 text-slate-900"
          }`}
        >
          {text.substring(m.pos, m.pos + m.len)}
        </mark>
      );
      lastIdx = m.pos + m.len;
    });

    if (lastIdx < text.length) {
      nodes.push(text.substring(lastIdx));
    }

    return nodes;
  };

  useEffect(() => {
    if (!buffer) return;

    let mounted = true;
    setLoading(true);
    setError("");

    parsePptxBuffer(buffer)
      .then(({ slides: extractedSlides, allMedia }) => {
        if (!mounted) return;
        setAllPresentationImages(allMedia || []);
        setSlides(extractedSlides || []);
        setCurrentSlideIndex(0);
        setLoading(false);
        onSlidesLoaded?.(extractedSlides || []);
      })
      .catch((err) => {
        console.error("Error parsing PPTX presentation:", err);
        if (!mounted) return;
        setError("Failed to parse presentation slides");
        setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [buffer]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (slides.length <= 1) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
        e.preventDefault();
        setCurrentSlideIndex((prev) => Math.min(prev + 1, slides.length - 1));
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        setCurrentSlideIndex((prev) => Math.max(prev - 1, 0));
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [slides.length]);

  if (loading) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2 text-xs text-gray-500">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-amber-600 border-t-transparent" />
        <span>Loading presentation slides and graphics...</span>
      </div>
    );
  }

  // Fallback for binary .ppt files or presentations that cannot be XML-parsed
  if (slides.length === 0 || error) {
    return (
      <div className="mx-auto my-8 max-w-md rounded-2xl border border-amber-200 bg-amber-50/50 p-6 text-center shadow-xs">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white border border-amber-100 shadow-xs">
          <img src={PptIcon} alt="PowerPoint" className="w-9 h-9 object-contain" />
        </div>
        <h4 className="text-sm font-bold text-gray-800">{fileName || "PowerPoint Presentation"}</h4>
        <p className="mt-1 text-xs text-gray-500">
          {error ? error : "This PowerPoint presentation (.ppt) is ready for editing or downloading."}
        </p>
      </div>
    );
  }

  const currentSlide = slides[currentSlideIndex] || slides[0];

  return (
    <div className="flex w-full flex-col items-center py-3 px-2 sm:px-4">
      {/* PPT Toolbar */}
      <div className="sticky top-0 z-20 mb-4 flex w-full max-w-4xl items-center justify-between rounded-xl border border-gray-200 bg-white px-3 py-2 shadow-xs">
        {/* Navigation Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setCurrentSlideIndex((prev) => Math.max(prev - 1, 0))}
            disabled={currentSlideIndex === 0}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition ${
              currentSlideIndex === 0
                ? "cursor-not-allowed border-gray-100 bg-gray-50 text-gray-300"
                : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50 cursor-pointer"
            }`}
            title="Previous Slide (Left Arrow)"
            type="button"
          >
            <ChevronLeft size={14} />
          </button>

          <span className="text-xs font-bold text-gray-700">
            Slide {currentSlideIndex + 1} of {slides.length}
          </span>

          <button
            onClick={() => setCurrentSlideIndex((prev) => Math.min(prev + 1, slides.length - 1))}
            disabled={currentSlideIndex === slides.length - 1}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition ${
              currentSlideIndex === slides.length - 1
                ? "cursor-not-allowed border-gray-100 bg-gray-50 text-gray-300"
                : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50 cursor-pointer"
            }`}
            title="Next Slide (Right Arrow)"
            type="button"
          >
            <ChevronRight size={14} />
          </button>

          {/* Matches Count on Active Slide badge */}
          {matches.length > 0 && (
            <span className="ml-2 hidden sm:inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10.5px] font-bold text-amber-700">
              <Search size={10} className="text-amber-500" />
              {matches.filter((m) => m.slideIndex === currentSlideIndex).length} on this slide
            </span>
          )}
        </div>

        {/* View Mode & Media Switcher */}
        <div className="flex items-center gap-1.5">
          {allPresentationImages.length > 0 && (
            <button
              onClick={() => setShowAllImagesDrawer(!showAllImagesDrawer)}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                showAllImagesDrawer
                  ? "bg-amber-100 text-amber-800 border border-amber-300 shadow-xs"
                  : "text-gray-600 hover:bg-gray-100 border border-transparent"
              }`}
              title="View all embedded images across the presentation"
              type="button"
            >
              <ImageIcon size={13} className="text-amber-600" />
              <span>Images ({allPresentationImages.length})</span>
            </button>
          )}

          <button
            onClick={() => setViewMode("single")}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
              viewMode === "single"
                ? "bg-amber-50 text-amber-700 border border-amber-200"
                : "text-gray-600 hover:bg-gray-100"
            }`}
            type="button"
          >
            <Monitor size={13} />
            <span>Slide</span>
          </button>

          <button
            onClick={() => setViewMode("grid")}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
              viewMode === "grid"
                ? "bg-amber-50 text-amber-700 border border-amber-200"
                : "text-gray-600 hover:bg-gray-100"
            }`}
            type="button"
          >
            <LayoutGrid size={13} />
            <span>Grid ({slides.length})</span>
          </button>
        </div>
      </div>

      {/* Embedded Presentation Images Drawer */}
      {showAllImagesDrawer && allPresentationImages.length > 0 && (
        <div className="mb-4 w-full max-w-4xl rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm animate-in fade-in-50 duration-200">
          <div className="flex items-center justify-between mb-3 border-b border-amber-200/80 pb-2">
            <div className="flex items-center gap-2">
              <ImageIcon size={16} className="text-amber-600" />
              <h5 className="text-xs font-bold text-gray-800">
                All Embedded Presentation Images ({allPresentationImages.length})
              </h5>
            </div>
            <button
              onClick={() => setShowAllImagesDrawer(false)}
              className="text-gray-400 hover:text-gray-700 p-1 rounded-lg cursor-pointer"
              type="button"
            >
              <X size={14} />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-56 overflow-y-auto pr-1">
            {allPresentationImages.map((media, mIdx) => (
              <div
                key={mIdx}
                onClick={() => setActiveLightboxImage(media.url)}
                className="group relative cursor-pointer overflow-hidden rounded-xl border border-amber-100 bg-white p-1.5 shadow-xs hover:shadow-md transition"
              >
                <img
                  src={media.url}
                  alt={media.name || `Asset ${mIdx + 1}`}
                  className="h-24 w-full object-contain rounded-lg"
                />
                <span className="block mt-1 text-[9.5px] font-medium text-gray-500 truncate text-center">
                  {media.name || `Image ${mIdx + 1}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Grid Mode View */}
      {viewMode === "grid" ? (
        <div className="grid w-full max-w-5xl grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
          {slides.map((slide, idx) => {
            const slideMatches = matches.filter((m) => m.slideIndex === idx);
            const isMatchSlide = slideMatches.length > 0;
            const hasActiveMatch = slideMatches.some((m) => m.globalIndex === activeMatchIndex);

            return (
              <div
                key={idx}
                onClick={() => {
                  setCurrentSlideIndex(idx);
                  setViewMode("single");
                }}
                className={`group relative flex aspect-video flex-col justify-between overflow-hidden rounded-xl border bg-white p-3.5 shadow-sm transition hover:shadow-md cursor-pointer ${
                  hasActiveMatch
                    ? "border-amber-500 ring-2 ring-amber-500/40 bg-amber-50/20"
                    : idx === currentSlideIndex
                    ? "border-amber-500 ring-2 ring-amber-500/20"
                    : isMatchSlide
                    ? "border-amber-300 hover:border-amber-400 bg-amber-50/10"
                    : "border-gray-200 hover:border-amber-400"
                }`}
              >
                <div className="flex items-center justify-between border-b border-gray-100 pb-1.5">
                  <span className="text-[10.5px] font-bold text-amber-600">Slide {slide.slideNumber}</span>
                  <div className="flex items-center gap-1.5 text-[9.5px] text-gray-400">
                    {slideMatches.length > 0 && (
                      <span className="flex items-center gap-0.5 text-amber-700 font-bold bg-amber-100 px-1.5 py-0.2 rounded border border-amber-200">
                        <Search size={10} /> {slideMatches.length}
                      </span>
                    )}
                    {slide.charts?.length > 0 && (
                      <span className="flex items-center gap-0.5 text-blue-600 font-semibold" title="Contains Charts">
                        <BarChart3 size={11} /> {slide.charts.length}
                      </span>
                    )}
                    {slide.tables?.length > 0 && (
                      <span className="flex items-center gap-0.5 text-emerald-600 font-semibold" title="Contains Tables">
                        <TableIcon size={11} /> {slide.tables.length}
                      </span>
                    )}
                    {slide.images?.length > 0 && (
                      <span className="flex items-center gap-0.5 text-amber-600" title="Contains Images">
                        <ImageIcon size={11} /> {slide.images.length}
                      </span>
                    )}
                  </div>
                </div>

                <div className="my-auto flex-1 overflow-hidden py-1">
                  <h5 className="text-[11.5px] font-bold text-gray-800 line-clamp-2">
                    {renderHighlightedText(slide.title, (m) => m.slideIndex === idx && m.scope === "title")}
                  </h5>
                  {slide.paragraphs?.length > 0 && (
                    <p className="mt-1 text-[10px] text-gray-500 line-clamp-2">
                      {slide.paragraphs.join(" • ")}
                    </p>
                  )}
                  {slide.charts?.length > 0 && (
                    <div className="mt-1 text-[9.5px] font-medium text-blue-600">
                      📊 {slide.charts[0].title || "Chart"}
                    </div>
                  )}
                  {slide.images?.length > 0 && (
                    <div className="mt-1.5 h-16 w-full overflow-hidden rounded-lg bg-gray-50 flex items-center justify-center border border-gray-100">
                      <img
                        src={slide.images[0]}
                        alt="Slide Thumbnail"
                        className="h-full w-auto max-w-full object-contain"
                      />
                    </div>
                  )}
                </div>

                {/* Redaction Mask Overlays for Thumbnail */}
                {slide.masks?.length > 0 && (
                  <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden rounded-xl">
                    {slide.masks.map((mask, mIdx) => (
                      <div
                        key={mIdx}
                        className="absolute flex items-center justify-center rounded-xs shadow-xs border border-black/20"
                        style={{
                          left: `${mask.x * 100}%`,
                          top: `${mask.y * 100}%`,
                          width: `${Math.max(1, mask.width * 100)}%`,
                          height: `${Math.max(1, mask.height * 100)}%`,
                          backgroundColor: mask.fillHex ? `#${mask.fillHex}` : "#000000",
                          color: mask.textHex ? `#${mask.textHex}` : "#FFFFFF",
                        }}
                      >
                        {mask.label && (
                          <span className="font-bold text-[8px] truncate px-1 uppercase tracking-tight">
                            {mask.label}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="text-right text-[9px] font-medium text-gray-400">
                  Click to view
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Single Slide Mode (16:9 Presentation Canvas) */
        <div
          className="w-full max-w-4xl origin-top transition-transform duration-150"
          style={{ zoom }}
        >
          <div className="relative min-h-[460px] sm:min-h-[520px] aspect-[16/9] w-full overflow-hidden rounded-2xl border border-gray-200/90 bg-white p-5 sm:p-8 md:p-10 shadow-lg flex flex-col justify-between">
            {/* Native Redaction Masks Overlay - Scrolls in exact lockstep with slide content */}
            {currentSlide.masks?.length > 0 && (
              <div
                className="absolute inset-0 pointer-events-none z-30 overflow-hidden rounded-2xl"
                style={{
                  clipPath: "inset(52px 0 24px 0)",
                }}
              >
                <div
                  className="w-full h-full relative"
                  style={{
                    transform: `translateY(-${bodyScrollTop}px)`,
                    transition: "transform 0.05s linear",
                  }}
                >
                  {currentSlide.masks.map((mask, mIdx) => (
                    <div
                      key={mIdx}
                      className="absolute pointer-events-auto flex items-center justify-center rounded-xs shadow-md select-none border border-black/40 transition-transform"
                      style={{
                        left: `${Math.max(0, Math.min(100, mask.x * 100))}%`,
                        top: `${Math.max(0, Math.min(100, mask.y * 100))}%`,
                        width: `${Math.max(1, Math.min(100, mask.width * 100))}%`,
                        height: `${Math.max(1, Math.min(100, mask.height * 100))}%`,
                        backgroundColor: mask.fillHex ? `#${mask.fillHex}` : "#000000",
                        color: mask.textHex ? `#${mask.textHex}` : "#FFFFFF",
                      }}
                      title={`Redaction: ${mask.label || "Redacted Content"}`}
                    >
                      {mask.label && (
                        <span className="font-bold text-xs tracking-wider px-2 py-0.5 text-center truncate uppercase">
                          {mask.label}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Header Accent & Slide Number */}
            <div className="flex items-center justify-between border-b border-gray-100 pb-3 shrink-0">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500 shadow-xs" />
                <span className="text-[11px] font-bold tracking-wider uppercase text-gray-500">
                  Slide {currentSlide.slideNumber} of {slides.length}
                </span>
                {matches.length > 0 && (
                  <span className="rounded-full bg-amber-100/80 px-2 py-0.5 text-[10px] font-bold text-amber-800 ml-1">
                    {matches.filter((m) => m.slideIndex === currentSlideIndex).length} matches on slide
                  </span>
                )}
              </div>
              <span className="text-xs font-semibold text-gray-400 truncate max-w-[200px] sm:max-w-xs">{fileName || "Presentation"}</span>
            </div>

            {/* Slide Body Content */}
            <div
              onScroll={(e) => setBodyScrollTop(e.currentTarget.scrollTop)}
              className="flex-1 flex flex-col justify-start py-4 sm:py-5 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-200"
            >
              {currentSlide.title && (
                (() => {
                  const titleMask = currentSlide.masks?.find((m) => {
                    const t = String(currentSlide.title).toLowerCase().trim();
                    const lbl = (m.label || "").toLowerCase().trim();
                    const matched = (m.matchedText || "").toLowerCase().trim();
                    return (lbl && (t.includes(lbl) || lbl.includes(t))) || (matched && (t.includes(matched) || matched.includes(t))) || (m.y < 0.28 && m.height > 0.03);
                  });

                  if (titleMask) {
                    return (
                      <div className="mb-3 sm:mb-4">
                        <span className="inline-block bg-black text-white px-4 py-1.5 rounded font-bold text-sm tracking-wider uppercase shadow-md select-none border border-zinc-700">
                          {titleMask.label || "REDACTED"}
                        </span>
                      </div>
                    );
                  }

                  return (
                    <h2 className="text-base sm:text-xl md:text-2xl font-bold text-gray-900 tracking-tight mb-3 sm:mb-4 break-words leading-snug">
                      {renderHighlightedText(
                        currentSlide.title,
                        (m) => m.slideIndex === currentSlideIndex && m.scope === "title"
                      )}
                    </h2>
                  );
                })()
              )}

              {/* Text Paragraphs */}
              {currentSlide.paragraphs?.length > 0 && (
                <div className="space-y-2.5 sm:space-y-3.5 mb-4">
                  {currentSlide.paragraphs.map((p, pIdx) => {
                    const pTrim = String(p).trim();
                    const pMask = currentSlide.masks?.find((m) => {
                      const lowP = pTrim.toLowerCase();
                      const lbl = (m.label || "").toLowerCase().trim();
                      const matched = (m.matchedText || "").toLowerCase().trim();
                      return (matched && lowP.includes(matched)) || (lbl && lowP === lbl);
                    });

                    if (pMask) {
                      return (
                        <div key={pIdx} className="my-1.5 flex items-center gap-2">
                          <span className="text-amber-500 font-bold mt-0.5 text-sm shrink-0 select-none">•</span>
                          <span className="inline-block bg-black text-white px-3 py-1 rounded font-bold text-xs tracking-wider uppercase shadow-sm select-none border border-zinc-700">
                            {pMask.label || "REDACTED"}
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div key={pIdx} className="flex items-start gap-2.5 text-xs sm:text-sm text-gray-700 leading-relaxed break-words">
                        <span className="text-amber-500 font-bold mt-0.5 text-sm shrink-0 select-none">•</span>
                        <span className="flex-1 whitespace-pre-line">
                          {renderHighlightedText(
                            p,
                            (m) =>
                              m.slideIndex === currentSlideIndex &&
                              m.scope === "paragraph" &&
                              m.pIdx === pIdx
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Embedded Slide Charts / Graphs Preview */}
              {currentSlide.charts?.length > 0 && (
                <div className="my-2 space-y-4">
                  {currentSlide.charts.map((chart, cIdx) => (
                    <SlideChartRenderer
                      key={cIdx}
                      chart={chart}
                      chIdx={cIdx}
                      slideIdx={currentSlideIndex}
                      renderHighlightedText={renderHighlightedText}
                    />
                  ))}
                </div>
              )}

              {/* Embedded Slide Tables */}
              {currentSlide.tables?.length > 0 && (
                <div className="my-2 space-y-4">
                  {currentSlide.tables.map((table, tIdx) => (
                    <SlideTableRenderer
                      key={tIdx}
                      table={table}
                      tIdx={tIdx}
                      slideIdx={currentSlideIndex}
                      renderHighlightedText={renderHighlightedText}
                    />
                  ))}
                </div>
              )}

              {/* Embedded Slide Images Preview */}
              {currentSlide.images?.length > 0 && (
                <div className="mt-4 flex flex-col items-center justify-center">
                  <div className="w-full flex flex-wrap items-center justify-center gap-4">
                    {currentSlide.images.map((imgUrl, imgIdx) => (
                      <div
                        key={imgIdx}
                        onClick={() => setActiveLightboxImage(imgUrl)}
                        className="relative group cursor-pointer overflow-hidden rounded-2xl border border-gray-200/90 bg-gray-50/80 p-2 shadow-xs hover:shadow-xl transition-all duration-200 flex flex-col items-center max-w-full"
                      >
                        <img
                          src={imgUrl}
                          alt={`Slide ${currentSlide.slideNumber} graphic ${imgIdx + 1}`}
                          className="max-h-64 sm:max-h-80 md:max-h-[380px] w-auto max-w-full rounded-xl object-contain transition-transform duration-200 group-hover:scale-[1.01]"
                        />
                        <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded-2xl">
                          <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/95 text-xs font-bold text-gray-800 shadow-md">
                            <Maximize2 size={13} /> Click to expand
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Slide Footer */}
            <div className="flex items-center justify-between border-t border-gray-100 pt-3 text-[10px] text-gray-400 shrink-0">
              <span className="font-medium text-gray-400">SnohDocs Presentation Viewer</span>
              <span className="font-semibold text-gray-500">Slide {currentSlideIndex + 1} / {slides.length}</span>
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox Modal */}
      {activeLightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setActiveLightboxImage(null)}
        >
          <div
            className="relative max-h-[92vh] max-w-[92vw] overflow-hidden rounded-2xl bg-white/95 p-3 shadow-2xl flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex w-full items-center justify-between pb-2 mb-2 border-b border-gray-100">
              <span className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                <ImageIcon size={14} className="text-amber-600" /> Image Preview
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={activeLightboxImage}
                  download={`slide_image_${Date.now()}.png`}
                  className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  title="Download Image"
                >
                  <Download size={13} />
                  <span>Download</span>
                </a>
                <button
                  onClick={() => setActiveLightboxImage(null)}
                  className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer"
                  type="button"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <img
              src={activeLightboxImage}
              alt="Presentation Fullscreen Asset"
              className="max-h-[80vh] max-w-[88vw] rounded-xl object-contain shadow-xs"
            />
          </div>
        </div>
      )}
    </div>
  );
}
