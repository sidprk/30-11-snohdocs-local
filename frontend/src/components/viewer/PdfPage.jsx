// PdfPage.jsx
import React, { useEffect, useRef } from "react";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf";

export default function PdfPage({
  page,
  viewport,
  pageNumber,
  watermark,
  matches = [],
  activeMatchId = null,
  ocrMatches = [],
  activeOcrMatchId = null,
}) {
  const canvasRef = useRef(null);
  const textLayerRef = useRef(null);
  const renderTaskRef = useRef(null);
  const textLayerTaskRef = useRef(null);

  // Render Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");

    if (renderTaskRef.current) {
      try {
        renderTaskRef.current.cancel();
      } catch (e) { }
    }

    canvas.width = viewport.width;
    canvas.height = viewport.height;

    renderTaskRef.current = page.render({
      canvasContext: ctx,
      viewport,
    });

    renderTaskRef.current.promise
      .catch((err) => {
        if (err.name !== "RenderingCancelledException") {
          console.error("❌ Render error", err);
        }
      });

    return () => {
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (e) { }
      }
    };
  }, [page, viewport, pageNumber]);

  // Render Text Layer for Text Selection and Copy
  useEffect(() => {
    const container = textLayerRef.current;
    if (!container || !page) return;

    let cancelled = false;

    if (textLayerTaskRef.current) {
      try {
        textLayerTaskRef.current.cancel();
      } catch (e) { }
    }

    container.innerHTML = "";
    container.style.width = `${viewport.width}px`;
    container.style.height = `${viewport.height}px`;
    container.style.setProperty("--scale-factor", viewport.scale);

    page.getTextContent().then((textContent) => {
      if (cancelled) return;
      try {
        textLayerTaskRef.current = pdfjsLib.renderTextLayer({
          textContentSource: textContent,
          container,
          viewport,
        });
      } catch (err) {
        // Fallback gracefully if textLayer fails
      }
    }).catch(() => { });

    return () => {
      cancelled = true;
      if (textLayerTaskRef.current) {
        try {
          textLayerTaskRef.current.cancel();
        } catch (e) { }
      }
    };
  }, [page, viewport, pageNumber]);

  // Auto-scroll active search match into view on this page
  useEffect(() => {
    if (activeMatchId && matches.some((m) => m.id === activeMatchId)) {
      const timer = setTimeout(() => {
        const el = document.getElementById("active-pdf-search-match");
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [activeMatchId, matches, pageNumber]);

  // Auto-scroll active OCR match into view on this page
  useEffect(() => {
    if (activeOcrMatchId && ocrMatches.some((m) => m.id === activeOcrMatchId)) {
      const timer = setTimeout(() => {
        const el = document.getElementById("active-pdf-search-match");
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [activeOcrMatchId, ocrMatches, pageNumber]);

  return (
    <div className="relative mx-auto w-fit select-text overflow-hidden rounded-[10px]">
      <style>{`
        .textLayer {
          position: absolute;
          text-align: initial;
          inset: 0;
          overflow: hidden;
          opacity: 1;
          line-height: 1;
          -webkit-text-size-adjust: none;
          text-size-adjust: none;
          transform-origin: 0 0;
          z-index: 2;
        }
        .textLayer :is(span, br) {
          color: transparent !important;
          position: absolute;
          white-space: pre;
          cursor: text;
          transform-origin: 0% 0%;
        }
        .textLayer ::selection {
          background: rgba(59, 130, 246, 0.3) !important;
        }
      `}</style>
      <canvas ref={canvasRef} className="block rounded-[10px]" />

      {/* Text Layer for standard mouse text selection */}
      <div
        ref={textLayerRef}
        className="textLayer rounded-[10px]"
        style={{
          width: `${viewport.width}px`,
          height: `${viewport.height}px`,
        }}
      />

      {/* Visual Search Match Highlights Overlay */}
      {matches.length > 0 && (
        <div
          className="absolute inset-0 pointer-events-none rounded-[10px] overflow-hidden"
          style={{ width: `${viewport.width}px`, height: `${viewport.height}px` }}
        >
          {matches.map((match) => {
            const isActive = match.id === activeMatchId;
            let rect = null;
            if (match.item && match.item.transform) {
              try {
                const matrix = pdfjsLib.Util.transform(viewport.transform, match.item.transform);
                const x = matrix[4];
                const y = matrix[5];
                const fontHeight =
                  Math.hypot(matrix[2], matrix[3]) ||
                  Math.abs(matrix[3]) ||
                  12 * viewport.scale;
                const fullItemWidth = (match.item.width || 0) * viewport.scale;
                const fullStr = match.item.str || "";
                const fractionStart = fullStr.length > 0 ? match.startIdx / fullStr.length : 0;
                const fractionLen = fullStr.length > 0 ? match.length / fullStr.length : 1;
                const left = x + fullItemWidth * fractionStart;
                const width = Math.max(6, fullItemWidth * fractionLen);
                const top = y - fontHeight;
                const height = Math.max(10, fontHeight);
                rect = { left, top, width, height };
              } catch (e) {
                rect = null;
              }
            }

            if (!rect) return null;

            return (
              <div
                key={match.id}
                id={isActive ? "active-pdf-search-match" : undefined}
                style={{
                  position: "absolute",
                  left: `${rect.left}px`,
                  top: `${rect.top}px`,
                  width: `${rect.width}px`,
                  height: `${rect.height}px`,
                }}
                className={`transition-all rounded-xs pointer-events-none ${isActive
                    ? "bg-amber-400/85 ring-2 ring-amber-500 shadow-[0_0_10px_rgba(245,158,11,0.65)] z-20 animate-pulse"
                    : "bg-yellow-300/60 border border-yellow-400/70 z-10"
                  }`}
              />
            );
          })}
        </div>
      )}

      {/* OCR Visual Search Match Highlights Overlay (for scanned PDFs) */}
      {ocrMatches.length > 0 && (
        <div
          className="absolute inset-0 pointer-events-none rounded-[10px] overflow-hidden z-10"
          style={{ width: `${viewport.width}px`, height: `${viewport.height}px` }}
        >
          {ocrMatches.map((match) => {
            const isActive = match.id === activeOcrMatchId;
            const left = match.norm.x * viewport.width;
            const top = match.norm.y * viewport.height;
            const width = Math.max(match.norm.w * viewport.width, 12);
            const height = Math.max(match.norm.h * viewport.height, 12);

            return (
              <div
                key={match.id}
                id={isActive ? "active-pdf-search-match" : undefined}
                style={{
                  position: "absolute",
                  left: `${left}px`,
                  top: `${top}px`,
                  width: `${width}px`,
                  height: `${height}px`,
                }}
                className={`transition-all rounded-xs pointer-events-none ${isActive
                    ? "bg-amber-400/85 ring-2 ring-amber-500 shadow-[0_0_12px_rgba(245,158,11,0.7)] z-20 animate-pulse"
                    : "bg-yellow-300/60 border border-yellow-400/70 z-10"
                  }`}
              />
            );
          })}
        </div>
      )}

      {watermark && (
        <div
          className="pointer-events-none absolute inset-0 flex select-none items-center justify-center z-30 overflow-hidden rounded-[10px]"
          style={{
            clipPath: "inset(0 round 10px)",
            WebkitClipPath: "inset(0 round 10px)",
            isolation: "isolate",
          }}
        >
          <span
            className="-rotate-[30deg] whitespace-nowrap font-bold tracking-[0.08em] uppercase select-none pointer-events-none text-center max-w-[85%]"
            style={{
              fontSize: `${Math.max(15, Math.min(22, Math.round(18 * (viewport?.scale || 1))))}px`,
              color: "rgba(15, 23, 42, 0.18)",
            }}
          >
            {watermark}
          </span>
        </div>
      )}
    </div>
  );
}
