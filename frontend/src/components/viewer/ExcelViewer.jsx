// ExcelViewer.jsx
import React, { useEffect } from "react";

const ExcelViewer = ({
  excelData,
  setExcelData,
  activeSheet,
  setActiveSheet,
  selectedCell,
  setSelectedCell,
  patchesMap = {},
  setPatchesMap = () => {},
  documentIdState,
  axiosInstance,
  toast,
  setLoading,
  readOnly = true,
  searchQuery = "",
  activeExcelMatch = null,
}) => {
  const sheet = excelData && excelData[activeSheet] ? excelData[activeSheet] : null;
  const rows = sheet ? sheet.data || [] : [];
  const maxColumns = sheet ? sheet.maxColumns || 0 : 0;

  useEffect(() => {
    if (activeExcelMatch && activeExcelMatch.sheetIdx === activeSheet) {
      const timer = setTimeout(() => {
        const el = document.getElementById("active-excel-search-match");
        el?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [activeExcelMatch, activeSheet]);

  const getColumnLetter = (index) => {
    let result = "";
    while (index >= 0) {
      result = String.fromCharCode(65 + (index % 26)) + result;
      index = Math.floor(index / 26) - 1;
    }
    return result;
  };

  const sanitizeText = (s) => {
    return String(s ?? "").replace(/<\/?[^>]+(>|$)/g, "");
  };

  const [resizingCol, setResizingCol] = React.useState(null);

  const handleMouseDownResize = (colIdx, e) => {
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const currentWidth = (sheet.colWidths && sheet.colWidths[colIdx]) || 100;

    const onMouseMove = (moveEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const newWidth = Math.max(45, currentWidth + deltaX);

      setExcelData((prev) => {
        if (!prev) return prev;
        const copy = JSON.parse(JSON.stringify(prev));
        const targetSheet = copy[activeSheet];
        if (!targetSheet) return prev;
        if (!targetSheet.colWidths) {
          targetSheet.colWidths = new Array(targetSheet.maxColumns || maxColumns).fill(100);
        }
        while (targetSheet.colWidths.length <= colIdx) {
          targetSheet.colWidths.push(100);
        }
        targetSheet.colWidths[colIdx] = newWidth;
        return copy;
      });
    };

    const onMouseUp = () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setResizingCol(null);
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    setResizingCol(colIdx);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  };

  const handleAutoFitColumn = (colIdx) => {
    if (!sheet || !rows) return;
    let maxLen = getColumnLetter(colIdx).length;
    rows.forEach((r) => {
      if (r && r[colIdx] !== undefined && r[colIdx] !== null) {
        const lines = String(r[colIdx]).split("\n");
        lines.forEach((l) => {
          if (l.length > maxLen) maxLen = l.length;
        });
      }
    });
    const autoWidth = Math.min(600, Math.max(65, Math.round(maxLen * 8.5 + 24)));
    setExcelData((prev) => {
      if (!prev) return prev;
      const copy = JSON.parse(JSON.stringify(prev));
      const targetSheet = copy[activeSheet];
      if (!targetSheet) return prev;
      if (!targetSheet.colWidths) {
        targetSheet.colWidths = new Array(targetSheet.maxColumns || maxColumns).fill(100);
      }
      while (targetSheet.colWidths.length <= colIdx) {
        targetSheet.colWidths.push(100);
      }
      targetSheet.colWidths[colIdx] = autoWidth;
      return copy;
    });
  };

  const addColumn = (sheetIndex) => {
    setExcelData((prev) => {
      const copy = JSON.parse(JSON.stringify(prev));
      const targetSheet = copy[sheetIndex];
      targetSheet.data.forEach((row) => row.push(""));
      targetSheet.maxColumns += 1;
      if (!targetSheet.colWidths) {
        targetSheet.colWidths = new Array(targetSheet.maxColumns - 1).fill(100);
      }
      targetSheet.colWidths.push(80);
      return copy;
    });
  };

  const commitEdit = (sheetIndex, rowIndex0, colIndex0, textContent) => {
    const cleaned = sanitizeText(textContent);
    setExcelData((prev) => {
      const copy = JSON.parse(JSON.stringify(prev));
      if (!copy[sheetIndex]) return prev;
      const targetSheet = copy[sheetIndex];
      while (targetSheet.data.length <= rowIndex0)
        targetSheet.data.push(new Array(targetSheet.maxColumns).fill(""));
      while (targetSheet.data[rowIndex0].length <= colIndex0)
        targetSheet.data[rowIndex0].push("");
      targetSheet.data[rowIndex0][colIndex0] = cleaned;
      return copy;
    });

    const key = `${sheetIndex}_${rowIndex0 + 1}_${colIndex0 + 1}`;
    setPatchesMap((prev) => {
      const next = { ...prev };
      next[key] = {
        sheetIndex,
        rowIndex: rowIndex0 + 1,
        colIndex: colIndex0 + 1,
        value: cleaned,
      };
      return next;
    });
  };

  async function applyServerPatches(documentId) {
    try {
      const resp = await axiosInstance.get(`/api/documents/patches/${documentId}`);
      const serverPatches = resp.data?.patches || [];
      if (!serverPatches.length) return;

      setExcelData((prev) => {
        if (!prev) return prev;
        const copy = JSON.parse(JSON.stringify(prev));
        for (const p of serverPatches) {
          const si = Number(p.sheetIndex) || 0;
          const rowIdx = Number(p.rowIndex) - 1;
          const colIdx = Number(p.colIndex) - 1;
          if (!copy[si]) continue;
          const targetSheet = copy[si];
          while (targetSheet.data.length <= rowIdx)
            targetSheet.data.push(new Array(targetSheet.maxColumns).fill(""));
          while (targetSheet.data[rowIdx].length <= colIdx)
            targetSheet.data[rowIdx].push("");
          targetSheet.data[rowIdx][colIdx] = p.value === null ? "" : p.value;
        }
        return copy;
      });
    } catch (e) {
      console.warn("Failed to fetch server patches:", e);
    }
  }

  const handleSave = async () => {
    if (!documentIdState) {
      toast.warn("Document ID is required to save spreadsheet changes.");
      return;
    }
    const patches = Object.values(patchesMap);
    if (!patches.length) {
      toast.info("No changes to save.");
      return;
    }

    try {
      setLoading(true);
      const resp = await axiosInstance.post(`/api/documents/${documentIdState}/save`, { patches });
      const body = resp.data;

      if (!resp.status || resp.status >= 400 || !body.ok) {
        throw new Error(body.message || "Save failed");
      }
      setPatchesMap({});
      await applyServerPatches(documentIdState);
      toast.success("Saved successfully.");
    } catch (e) {
      console.error("Save failed:", e);
      toast.error("Save failed: " + (e.message || "unknown"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!excelData || !selectedCell || !sheet) return;

      const { key } = e;
      const { row, col } = selectedCell;
      const maxRow = rows.length - 1;
      const maxCol = maxColumns - 1;

      if (key === "ArrowRight" && col < maxCol) {
        e.preventDefault();
        setSelectedCell({ row, col: col + 1 });
      } else if (key === "ArrowLeft" && col > 0) {
        e.preventDefault();
        setSelectedCell({ row, col: col - 1 });
      } else if (key === "ArrowDown" && row < maxRow) {
        e.preventDefault();
        setSelectedCell({ row: row + 1, col });
      } else if (key === "ArrowUp" && row > 0) {
        e.preventDefault();
        setSelectedCell({ row: row - 1, col });
      } else if (key === "Tab") {
        e.preventDefault();
        if (e.shiftKey && col > 0) {
          setSelectedCell({ row, col: col - 1 });
        } else if (!e.shiftKey && col < maxCol) {
          setSelectedCell({ row, col: col + 1 });
        }
      } else if (key === "Enter") {
        e.preventDefault();
        if (e.shiftKey && row > 0) {
          setSelectedCell({ row: row - 1, col });
        } else if (!e.shiftKey && row < maxRow) {
          setSelectedCell({ row: row + 1, col });
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [excelData, selectedCell, activeSheet, rows, maxColumns, sheet, setSelectedCell]);

  useEffect(() => {
    if (selectedCell && !readOnly) {
      const cellElement = document.querySelector(
        `[data-cell="${activeSheet}_${selectedCell.row + 1}_${selectedCell.col}"]`
      );
      if (cellElement) {
        cellElement.focus();
        const range = document.createRange();
        const selection = window.getSelection();
        range.selectNodeContents(cellElement);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
  }, [selectedCell, activeSheet, readOnly]);

  if (!sheet) return null;

  return (
    <div className="excel-viewer">
      <style>{`
        .excel-viewer {
          width: 100%;
          height: 100%;
          min-height: 450px;
          display: flex;
          flex-direction: column;
          background: #ffffff;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        }
        .excel-toolbar {
          display: flex;
          flex-direction: column;
          border-bottom: 1px solid #d0d7de;
          background: #f6f8fa;
          position: sticky;
          top: 0;
          z-index: 20;
        }
        .sheet-tabs {
          display: flex;
          align-items: center;
          padding: 4px 8px 0 8px;
          background: #f1f3f4;
          border-bottom: 1px solid #d0d7de;
          overflow-x: auto;
          scrollbar-width: thin;
        }
        .sheet-tab {
          padding: 6px 14px;
          margin: 0 2px;
          background: #e8eaed;
          border: 1px solid #d0d7de;
          border-bottom: none;
          border-radius: 6px 6px 0 0;
          cursor: pointer;
          font-size: 12px;
          font-weight: 500;
          color: #5f6368;
          white-space: nowrap;
          transition: all 0.15s ease;
          user-select: none;
        }
        .sheet-tab:hover {
          background: #f8f9fa;
          color: #202124;
        }
        .sheet-tab.active {
          background: #ffffff;
          color: #1a73e8;
          font-weight: 600;
          border-top: 2px solid #1a73e8;
          border-bottom: 1px solid #ffffff;
          margin-bottom: -1px;
        }
        .formula-bar {
          display: flex;
          align-items: center;
          padding: 6px 10px;
          gap: 8px;
          background: #ffffff;
        }
        .cell-address {
          min-width: 48px;
          padding: 3px 8px;
          background: #f8fafc;
          border: 1px solid #cbd5e1;
          border-radius: 4px;
          text-align: center;
          font-size: 11px;
          font-weight: 700;
          color: #334155;
          font-family: monospace;
          height: 26px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .formula-input {
          flex: 1;
          padding: 3px 8px;
          background: #ffffff;
          border: 1px solid #cbd5e1;
          border-radius: 4px;
          font-size: 12px;
          color: #1e293b;
          font-family: monospace;
          height: 26px;
          display: flex;
          align-items: center;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .excel-table-container {
          flex: 1;
          overflow: auto;
          width: 100%;
          height: 100%;
          background: #ffffff;
        }
        .excel-table {
          border-collapse: collapse;
          width: max-content;
          min-width: 100%;
          background: #ffffff;
          table-layout: fixed;
        }
        .excel-table th,
        .excel-table td {
          border: 1px solid #d0d7de;
          padding: 4px 6px;
          font-size: 12px;
          user-select: text;
          color: #1f2937;
          min-width: 45px;
          height: 24px;
          box-sizing: border-box;
        }
        .corner-header {
          background: #f1f5f9;
          width: 42px;
          min-width: 42px;
          max-width: 42px;
          position: sticky;
          top: 0;
          left: 0;
          z-index: 10;
          border-right: 1px solid #cbd5e1 !important;
          border-bottom: 1px solid #cbd5e1 !important;
        }
        .column-header {
          background: #f1f5f9;
          text-align: center;
          font-weight: 600;
          color: #475569;
          font-size: 11px;
          position: sticky;
          top: 0;
          z-index: 5;
          user-select: none;
          height: 26px;
          position: relative;
          box-sizing: border-box;
          padding: 0;
        }
        .col-header-text {
          display: block;
          padding: 4px 6px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .col-resize-handle {
          position: absolute;
          top: 0;
          right: -3px;
          width: 7px;
          bottom: 0;
          cursor: col-resize;
          z-index: 20;
          user-select: none;
        }
        .col-resize-handle:hover,
        .col-resize-handle.active {
          background-color: #2563eb;
          opacity: 0.9;
        }
        .column-header.add-col {
          background: #e2e8f0;
          color: #3b82f6;
          font-weight: bold;
          width: 32px;
          min-width: 32px;
        }
        .column-header.add-col:hover {
          background: #cbd5e1;
        }
        .row-header {
          background: #f1f5f9;
          text-align: center;
          font-weight: 600;
          color: #475569;
          font-size: 11px;
          width: 42px;
          min-width: 42px;
          max-width: 42px;
          position: sticky;
          left: 0;
          z-index: 4;
          user-select: none;
          border-right: 1px solid #cbd5e1 !important;
        }
        .row-header.add-row-btn {
          background: #e2e8f0;
          color: #3b82f6;
          font-weight: bold;
        }
        .row-header.add-row-btn:hover {
          background: #cbd5e1;
        }
        .excel-cell {
          background: #ffffff;
          transition: background 0.1s ease;
          box-sizing: border-box;
          overflow: hidden;
        }
        .excel-cell.empty-cell {
          background-color: #fafbfc;
        }
        .excel-cell.selected {
          outline: 2px solid #2563eb !important;
          outline-offset: -2px;
          background-color: #eff6ff !important;
        }
        .excel-cell > div {
          min-height: 18px;
          white-space: pre-wrap !important;
          word-break: break-word;
          overflow-wrap: anywhere;
        }
      `}</style>
      <div className="excel-toolbar">
        <div className="sheet-tabs">
          {excelData.map((s, idx) => (
            <div
              key={idx}
              className={`sheet-tab ${idx === activeSheet ? "active" : ""}`}
              onClick={() => {
                setActiveSheet(idx);
                setSelectedCell(null);
              }}
            >
              {s.name}
            </div>
          ))}
        </div>

        <div className="formula-bar">
          <div className="cell-address">
            {selectedCell ? `${getColumnLetter(selectedCell.col)}${selectedCell.row + 1}` : ""}
          </div>
          <div className="formula-input">
            {selectedCell && rows[selectedCell.row] ? rows[selectedCell.row][selectedCell.col] || "" : ""}
          </div>

          {!readOnly && (
            <div className="ml-auto flex gap-2">
              <button
                onClick={handleSave}
                disabled={!documentIdState || Object.keys(patchesMap).length === 0}
                type="button"
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold text-white transition ${
                  !documentIdState || Object.keys(patchesMap).length === 0
                    ? "cursor-not-allowed bg-[#93b4e7]"
                    : "bg-[#0d6efd] hover:bg-[#0b5ed7]"
                }`}
              >
                Save
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="excel-table-container">
        <table className="excel-table">
          <colgroup>
            <col width={40} />
            {Array.from({ length: maxColumns }).map((_, i) => (
              <col key={i} width={(sheet.colWidths && sheet.colWidths[i]) || 100} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="corner-header"></th>
              {Array.from({ length: maxColumns }).map((_, i) => (
                <th
                  key={i}
                  className="column-header"
                  style={{ width: (sheet.colWidths && sheet.colWidths[i]) || 100 }}
                >
                  <span className="col-header-text">{getColumnLetter(i)}</span>
                  <div
                    className={`col-resize-handle ${resizingCol === i ? "active" : ""}`}
                    onMouseDown={(e) => handleMouseDownResize(i, e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      handleAutoFitColumn(i);
                    }}
                    title="Drag to resize column (Double-click to auto-fit)"
                  />
                </th>
              ))}
              {!readOnly && (
                <th
                  className="column-header add-col cursor-pointer"
                  onClick={() => addColumn(activeSheet)}
                >
                  +
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rIdx) => (
              <tr key={rIdx}>
                <td className="row-header">{rIdx + 1}</td>
                {Array.from({ length: maxColumns }).map((_, cIdx) => {
                  const val = row[cIdx] ?? "";
                  const strVal = String(val);
                  const isSelected =
                    selectedCell && selectedCell.row === rIdx && selectedCell.col === cIdx;
                  const isMatch = Boolean(
                    searchQuery &&
                      searchQuery.trim() &&
                      strVal.toLowerCase().includes(searchQuery.trim().toLowerCase())
                  );
                  const isActiveMatch = Boolean(
                    activeExcelMatch &&
                      activeExcelMatch.sheetIdx === activeSheet &&
                      activeExcelMatch.row === rIdx &&
                      activeExcelMatch.col === cIdx
                  );
                  const isRedacted =
                    Boolean(val) &&
                    (strVal.includes("██████") ||
                      strVal.includes("██") ||
                      /^\s*\[\s*(CONFIDENTIAL|REDACTED|MASKED|SECRET|CARD|AADHAAR|PAN|EMAIL|PHONE|SSN|MATCH|[A-Z0-9_\-\s]+)\s*\]\s*$/i.test(strVal));

                  // Generic masks without intentional custom labels
                  const isGenericMask =
                    strVal.includes("██") ||
                    /^\s*\[\s*(CONFIDENTIAL|REDACTED|MASKED|SECRET|MATCH)\s*\]\s*$/i.test(strVal);

                  // Extract custom user label if present
                  const customRedactionLabel = isRedacted && !isGenericMask
                    ? strVal.replace(/^\[+\s*/, "").replace(/\s*\]+$/, "").trim()
                    : null;

                  return (
                    <td
                      key={cIdx}
                      id={isActiveMatch ? "active-excel-search-match" : undefined}
                      className={`excel-cell ${isSelected ? "selected" : ""} ${val === "" ? "empty-cell" : ""} ${
                        isActiveMatch
                          ? "!bg-amber-300 ring-2 ring-amber-500 font-bold z-10 text-slate-900 shadow-xs"
                          : isMatch
                          ? "!bg-yellow-200/90 text-slate-900 font-medium"
                          : isRedacted
                          ? "!bg-slate-950 !text-white"
                          : ""
                      }`}
                      onClick={() => setSelectedCell({ row: rIdx, col: cIdx })}
                    >
                      <div
                        contentEditable={!readOnly && !isRedacted}
                        suppressContentEditableWarning
                        onBlur={!readOnly && !isRedacted ? (e) => commitEdit(activeSheet, rIdx, cIdx, e.target.textContent) : undefined}
                        className={`min-h-[18px] whitespace-pre-wrap px-1 py-0.5 outline-none [overflow-wrap:anywhere] ${
                          readOnly || isRedacted ? "cursor-default select-none" : ""
                        } ${isRedacted ? "flex items-center justify-center" : ""}`}
                        onKeyDown={(e) => {
                          if (readOnly || isRedacted) return;
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            e.target.blur();
                            if (rIdx < rows.length - 1) {
                              setSelectedCell({ row: rIdx + 1, col: cIdx });
                            }
                          } else if (e.key === "Tab") {
                            e.preventDefault();
                            e.target.blur();
                            if (e.shiftKey && cIdx > 0) {
                              setSelectedCell({ row: rIdx, col: cIdx - 1 });
                            } else if (!e.shiftKey && cIdx < maxColumns - 1) {
                              setSelectedCell({ row: rIdx, col: cIdx + 1 });
                            }
                          }
                        }}
                        data-cell={`${activeSheet}_${rIdx + 1}_${cIdx}`}
                        tabIndex={0}
                      >
                        {isRedacted ? (
                          customRedactionLabel ? (
                            <span className="inline-flex items-center text-[10px] font-semibold text-slate-200 tracking-wider px-1.5 py-0.2 rounded bg-slate-800/90 border border-slate-700/80">
                              {customRedactionLabel}
                            </span>
                          ) : null
                        ) : (
                          String(val)
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
            {!readOnly && (
              <tr>
                <td
                  className="row-header add-row-btn cursor-pointer"
                  onClick={() => {
                    setExcelData((prev) => {
                      const copy = JSON.parse(JSON.stringify(prev));
                      const targetSheet = copy[activeSheet];
                      const newRow = new Array(targetSheet.maxColumns).fill("");
                      targetSheet.data.push(newRow);
                      return copy;
                    });
                  }}
                >
                  +
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default ExcelViewer;

