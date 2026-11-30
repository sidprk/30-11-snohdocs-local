/**
 * Utility functions for PDF Section Extraction, Grouping, and Navigation
 */

/**
 * Clean watermark and repetitive header noise from candidate heading strings
 */
export function cleanSectionTitle(str) {
  if (!str) return "";
  let clean = str
    .replace(/®?\s*BM\s+Infotrade[’']?\s+Keep\s+IT\s+Simple/gi, "")
    .replace(/Confidential:\s*Downloaded\s*by[^\n\r]*/gi, "")
    .replace(/Page\s+\d+\s+of\s+\d+/gi, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  // Strip leading punctuation/bullets
  clean = clean.replace(/^[•\-\+#\*\|\s]+/, "").trim();

  if (clean.length > 80) {
    clean = clean.slice(0, 77) + "...";
  }
  return clean;
}

/**
 * Format page range label (e.g. "P. 1" or "P. 1–3")
 */
export function getSectionRangeLabel(startPage, endPage) {
  if (!startPage) return "";
  if (!endPage || startPage === endPage) {
    return `P.${startPage}`;
  }
  return `P.${startPage}–${endPage}`;
}

/**
 * Intelligent section detector:
 * Combines server sections, native PDF outline bookmarks, and client-side page text scanning.
 */
export async function detectPdfSections(pdfDoc, numPages = 0, serverSections = null) {
  const total = numPages || pdfDoc?.numPages || 1;

  // 1. If server sections are provided, normalize and return them
  if (Array.isArray(serverSections) && serverSections.length > 0) {
    return serverSections.map((sec, idx) => {
      const start = Number(sec.startPage || sec.page || 1);
      const end = Number(sec.endPage || start);
      const pages = sec.pages || [];
      if (pages.length === 0) {
        for (let p = start; p <= end; p++) pages.push(p);
      }
      return {
        id: sec.id || `sec-${idx + 1}`,
        title: cleanSectionTitle(sec.title) || `Section ${idx + 1}`,
        page: start,
        startPage: start,
        endPage: end,
        pages: pages,
        pageCount: pages.length,
        level: sec.level || 1,
        source: sec.source || "server",
      };
    });
  }

  // 2. Try native PDF Bookmarks / Outline via pdfDoc.getOutline()
  if (pdfDoc && typeof pdfDoc.getOutline === "function") {
    try {
      const rawOutline = await pdfDoc.getOutline();
      if (Array.isArray(rawOutline) && rawOutline.length > 0) {
        const resolveItem = async (item, level = 1) => {
          let targetPage = 1;
          try {
            if (typeof item.dest === "string") {
              const explicit = await pdfDoc.getDestination(item.dest);
              if (explicit && explicit[0]) {
                const pIdx = await pdfDoc.getPageIndex(explicit[0]);
                targetPage = pIdx + 1;
              }
            } else if (Array.isArray(item.dest) && item.dest[0]) {
              const pIdx = await pdfDoc.getPageIndex(item.dest[0]);
              targetPage = pIdx + 1;
            } else if (typeof item.dest === "number") {
              targetPage = item.dest;
            }
          } catch (e) {
            targetPage = 1;
          }

          let subItems = [];
          if (item.items && item.items.length > 0) {
            subItems = await Promise.all(item.items.map((sub) => resolveItem(sub, level + 1)));
          }

          return {
            title: cleanSectionTitle(item.title) || "Untitled Section",
            page: targetPage,
            level: level,
            items: subItems,
            source: "native_outline",
          };
        };

        const resolvedTree = await Promise.all(rawOutline.map((item) => resolveItem(item, 1)));

        // Flatten to compute start/end page ranges
        const flat = [];
        const flatten = (nodes) => {
          for (const n of nodes) {
            flat.push(n);
            if (n.items && n.items.length > 0) flatten(n.items);
          }
        };
        flatten(resolvedTree);

        flat.sort((a, b) => a.page - b.page);

        // Build contiguous sections
        const sections = flat.map((sec, idx) => {
          const start = sec.page;
          const nextStart = idx < flat.length - 1 ? flat[idx + 1].page : total + 1;
          const end = Math.max(start, nextStart - 1);
          const pages = [];
          for (let p = start; p <= end; p++) pages.push(p);

          return {
            id: `sec-${idx + 1}`,
            title: sec.title,
            page: start,
            startPage: start,
            endPage: end,
            pages,
            pageCount: pages.length,
            level: sec.level,
            items: sec.items,
            source: "native_outline",
          };
        });

        if (sections.length > 0) {
          return sections;
        }
      }
    } catch (e) {
      console.warn("Failed resolving PDF native outline:", e);
    }
  }

  // 3. Fallback: Scan text items on pages for headings
  if (pdfDoc && typeof pdfDoc.getPage === "function") {
    try {
      const candidates = [];
      const checkLimit = Math.min(total, 25);

      for (let p = 1; p <= checkLimit; p++) {
        try {
          const page = await pdfDoc.getPage(p);
          const textContent = await page.getTextContent();
          if (textContent?.items?.length) {
            // Filter out watermark strings
            const validItems = textContent.items.filter((it) => {
              const str = it.str ? it.str.trim() : "";
              if (!str || str.length < 3) return false;
              if (/confidential/i.test(str) && /downloaded/i.test(str)) return false;
              if (/^page\s+\d+/i.test(str)) return false;
              return true;
            });

            if (validItems.length > 0) {
              // Find prominent heading candidate
              const candidate = validItems.find((it) => {
                const s = it.str.trim();
                const isHeadingPattern = /^(\d+[\.\)]|[A-Z][\.\)]|Section|Chapter|Proposal|Scope|Overview|Part)/i.test(s);
                return (s.length >= 4 && s.length <= 80 && isHeadingPattern) || (s.length >= 6 && s.length <= 60);
              }) || validItems[0];

              if (candidate && candidate.str) {
                const clean = cleanSectionTitle(candidate.str);
                if (clean && clean.length > 3) {
                  candidates.push({
                    title: clean,
                    page: p,
                    level: 1,
                    source: "client_text",
                  });
                }
              }
            }
          }
        } catch (e) {}
      }

      if (candidates.length > 0) {
        // Deduplicate pages
        const deduped = [];
        const seen = new Set();
        for (const c of candidates) {
          if (!seen.has(c.page)) {
            seen.add(c.page);
            deduped.push(c);
          }
        }

        if (deduped[0].page > 1) {
          deduped.unshift({ title: "Cover & Title Page", page: 1, level: 1, source: "client_text" });
        }

        return deduped.map((sec, idx) => {
          const start = sec.page;
          const nextStart = idx < deduped.length - 1 ? deduped[idx + 1].page : total + 1;
          const end = Math.max(start, nextStart - 1);
          const pages = [];
          for (let p = start; p <= end; p++) pages.push(p);

          return {
            id: `sec-${idx + 1}`,
            title: sec.title,
            page: start,
            startPage: start,
            endPage: end,
            pages,
            pageCount: pages.length,
            level: sec.level || 1,
            source: sec.source,
          };
        });
      }
    } catch (e) {
      console.warn("Client text heading scan failed:", e);
    }
  }

  // 4. Structural Fallback Sections (guarantees the document is always sectioned)
  const fallback = [];
  if (total <= 1) {
    fallback.push({ title: "Document Overview", page: 1, startPage: 1, endPage: 1, pages: [1], pageCount: 1, id: "sec-1" });
  } else if (total <= 3) {
    fallback.push({ title: "Cover Page & Summary", page: 1, startPage: 1, endPage: 1, pages: [1], pageCount: 1, id: "sec-1" });
    fallback.push({ title: "Details & Specifications", page: 2, startPage: 2, endPage: total, pages: total === 2 ? [2] : [2, 3], pageCount: total - 1, id: "sec-2" });
  } else if (total <= 6) {
    fallback.push({ title: "Cover & Executive Summary", page: 1, startPage: 1, endPage: 1, pages: [1], pageCount: 1, id: "sec-1" });
    fallback.push({ title: "Scope of Work & Requirements", page: 2, startPage: 2, endPage: 3, pages: [2, 3], pageCount: 2, id: "sec-2" });
    fallback.push({ title: "Specifications & Terms", page: 4, startPage: 4, endPage: total, pages: Array.from({ length: total - 3 }, (_, i) => i + 4), pageCount: total - 3, id: "sec-3" });
  } else {
    // 3 to 4 pages per section
    const chunkSize = Math.max(2, Math.ceil(total / 4));
    let cur = 1;
    let sIdx = 1;
    const names = [
      "Title & Proposal Scope",
      "Confidentiality & Overview",
      "System Architecture & Scope",
      "Implementation & Deliverables",
      "Impact Analysis & Terms",
      "Appendix & Approvals",
    ];
    while (cur <= total) {
      const end = Math.min(cur + chunkSize - 1, total);
      const pages = [];
      for (let p = cur; p <= end; p++) pages.push(p);
      const name = names[sIdx - 1] || `Section ${sIdx}: Pages ${cur}–${end}`;
      fallback.push({
        id: `sec-${sIdx}`,
        title: name,
        page: cur,
        startPage: cur,
        endPage: end,
        pages,
        pageCount: pages.length,
        level: 1,
        source: "fallback",
      });
      cur = end + 1;
      sIdx++;
    }
  }

  return fallback;
}

/**
 * Returns the active section that encompasses the given pageNumber.
 */
export function findSectionForPage(sections, pageNumber) {
  if (!Array.isArray(sections) || sections.length === 0) return null;
  const p = Number(pageNumber || 1);
  const found = sections.find((sec) => p >= sec.startPage && p <= sec.endPage);
  return found || sections[0];
}
