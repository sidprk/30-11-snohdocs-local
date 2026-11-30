// useFolderFilters.js
import { useMemo } from "react";

// Helper 1: Flatten Nested JSON
export const flattenMetadata = (obj) => {
  let flattened = {};
  for (const key in obj) {
    if (typeof obj[key] === "object" && obj[key] !== null && !Array.isArray(obj[key])) {
      Object.assign(flattened, flattenMetadata(obj[key]));
    } else {
      flattened[key] = obj[key];
    }
  }
  return flattened;
};

// Helper 2: Robust Date Parser (Handles DD.MM.YYYY, DD/MM/YYYY, DD-MM-YYYY)
export const parseDateRobust = (dateStr) => {
  if (typeof dateStr !== "string") return NaN;
  const euRegex = /^(\d{1,2})[\.\-\/](\d{1,2})[\.\-\/](\d{4})$/;
  const match = dateStr.match(euRegex);

  if (match) {
    const day = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1; // JS months are 0-indexed
    const year = parseInt(match[3], 10);
    const d = new Date(year, month, day);
    // Check if date is valid (e.g., handles leap years correctly)
    if (d.getDate() === day && d.getMonth() === month && d.getFullYear() === year) {
      return d.getTime();
    }
  }

  // Fallback for standard formats (YYYY-MM-DD, "March 15, 2024", etc.)
  return Date.parse(dateStr);
};

export const useFolderFilters = ({
  files,
  folders,
  currentFolderId,
  searchQuery,
  globalQuery,
  selectedDocType,
  ragSearchResults,
  appliedFromDate,
  appliedToDate,
  dynamicFilters,
}) => {
  const searchText =
    typeof globalQuery === "string" ? globalQuery : globalQuery?.query || "";
  const isGlobalSearchActive = !!searchText.trim();

  // 1. Filter Files
  const filteredFiles = useMemo(() => {
    return files.filter((f) => {
      const filename = (f.filename || "").toLowerCase();
      const mt = (f.mimetype || "").toLowerCase();
      const q = (searchQuery || "").toLowerCase();

      /* Ignore folder restriction during global search or if granted file at root */
      const inCurrentFolder = isGlobalSearchActive
        ? true
        : f.is_granted_access && (currentFolderId === null || currentFolderId === undefined)
        ? true
        : String(f.folder_id) === String(currentFolderId);

      const matchesSearch = q ? filename.includes(q) : true;

      const ext = filename.includes(".") ? filename.split(".").pop() : "";

      const isPdf = () => mt.includes("pdf") || ext === "pdf";
      const isWord = () => mt.includes("word") || ext.match(/^(doc|docx)$/);
      const isCsv = () => mt.includes("csv") || ext === "csv";
      const isExcel = () => (mt.includes("excel") || mt.includes("spreadsheet") || ext.match(/^(xls|xlsx)$/)) && !isCsv();
      const isPpt = () => mt.includes("powerpoint") || mt.includes("presentation") || ext.match(/^(ppt|pptx)$/);
      const isImage = () => mt.includes("image") || ext.match(/^(jpg|jpeg|png|gif|webp|bmp|svg|tiff)$/);
      const isText = () => ext.match(/^(txt|log|md)$/);
      const isJson = () => mt.includes("json") || ext === "json";

      const isOther = () =>
        !isPdf() && !isWord() && !isExcel() && !isCsv() && !isPpt() && !isImage() && !isText() && !isJson();

      // Check File Type Match
      let matchesType = true;

      const checkMatch = () => {
        const activeTypes = Array.isArray(selectedDocType)
          ? selectedDocType.map(t => t.toLowerCase())
          : [(selectedDocType || "All").toLowerCase()];

        if (activeTypes.includes("all") || activeTypes.includes("all types")) return true;

        let hasAnyMatch = false;
        if (activeTypes.includes("pdf") && isPdf()) hasAnyMatch = true;
        if (activeTypes.includes("word") && isWord()) hasAnyMatch = true;
        if (activeTypes.includes("excel") && isExcel()) hasAnyMatch = true;
        if (activeTypes.includes("csv") && isCsv()) hasAnyMatch = true;
        if (activeTypes.includes("ppt") && isPpt()) hasAnyMatch = true;
        if (activeTypes.includes("image") && isImage()) hasAnyMatch = true;
        if (activeTypes.includes("text") && isText()) hasAnyMatch = true;
        if (activeTypes.includes("json") && isJson()) hasAnyMatch = true;
        if (activeTypes.includes("other") && isOther()) hasAnyMatch = true;

        activeTypes.forEach(t => {
          if ((f.file_type || "").toLowerCase() === t) {
            hasAnyMatch = true;
          }
        });

        return hasAnyMatch;
      };

      matchesType = checkMatch();

      // Check Deep Search (RAG) Match
      let matchesRag = true;
      if (ragSearchResults !== null) {
        matchesRag = ragSearchResults.includes(f.filename);
      }

      // Check Metadata Date Range Match
      let matchesDate = true;
      if (appliedFromDate || appliedToDate) {
        matchesDate = false;
        let parsedMeta = {};
        try {
          parsedMeta = typeof f.metadata === "string" ? JSON.parse(f.metadata) : f.metadata || {};
        } catch (e) {
          parsedMeta = {};
        }

        const extractAllStrings = (obj) => {
          let values = [];
          for (const key in obj) {
            if (typeof obj[key] === "string") {
              values.push(obj[key]);
            } else if (typeof obj[key] === "object" && obj[key] !== null) {
              values = values.concat(extractAllStrings(obj[key]));
            }
          }
          return values;
        };

        const metaValues = extractAllStrings(parsedMeta);

        for (const val of metaValues) {
          if (
            val.length >= 6 &&
            (isNaN(Number(val)) || val.includes(".") || val.includes("/") || val.includes("-"))
          ) {
            const time = parseDateRobust(val);
            if (!isNaN(time)) {
              const fromTime = appliedFromDate ? new Date(appliedFromDate).getTime() : -Infinity;
              const toTime = appliedToDate ? new Date(appliedToDate).setHours(23, 59, 59, 999) : Infinity;

              if (time >= fromTime && time <= toTime) {
                matchesDate = true;
                break;
              }
            }
          }
        }
      }

      // Check Dynamic Metadata (Text, Year, Date)
      let matchesDynamic = true;
      const dynamicKeys = Object.keys(dynamicFilters);

      if (dynamicKeys.length > 0) {
        let parsedMeta = {};
        try {
          parsedMeta = typeof f.metadata === "string" ? JSON.parse(f.metadata) : f.metadata || {};
        } catch (e) { }

        const flatMeta = flattenMetadata(parsedMeta);

        for (const key of dynamicKeys) {
          const filterDef = dynamicFilters[key];
          const docValue = flatMeta[key];

          if (filterDef.type === "text" && filterDef.value) {
            if (!docValue || !String(docValue).toLowerCase().includes(filterDef.value.toLowerCase())) {
              matchesDynamic = false;
              break;
            }
          } else if (filterDef.type === "year" && filterDef.value) {
            if (!docValue || String(docValue).trim() !== String(filterDef.value).trim()) {
              matchesDynamic = false;
              break;
            }
          } else if (filterDef.type === "date" && (filterDef.from || filterDef.to)) {
            if (!docValue) {
              matchesDynamic = false;
              break;
            }
            const docTime = parseDateRobust(String(docValue));
            if (isNaN(docTime)) {
              matchesDynamic = false;
              break;
            }

            const fromTime = filterDef.from ? new Date(filterDef.from).getTime() : -Infinity;
            const toTime = filterDef.to ? new Date(filterDef.to).setHours(23, 59, 59, 999) : Infinity;

            if (docTime < fromTime || docTime > toTime) {
              matchesDynamic = false;
              break;
            }
          }
        }
      }

      return inCurrentFolder && matchesSearch && matchesType && matchesRag && matchesDate && matchesDynamic;
    });
  }, [
    files,
    currentFolderId,
    searchQuery,
    selectedDocType,
    ragSearchResults,
    appliedFromDate,
    appliedToDate,
    dynamicFilters,
    isGlobalSearchActive,
  ]);

  // 2. Filter Folders
  const filteredFolders = useMemo(() => {
    const buildFolderParentMap = (foldersArr) => {
      const map = new Map();
      foldersArr.forEach((f) => {
        map.set(Number(f.id), f.parent_id ? Number(f.parent_id) : null);
      });
      return map;
    };

    const folderParentMap = buildFolderParentMap(folders);

    const collectAncestorFolders = (folderId, bucket) => {
      let current = folderId;
      while (current) {
        if (bucket.has(current)) break;
        bucket.add(current);
        current = folderParentMap.get(current);
      }
    };

    const isAllActive = Array.isArray(selectedDocType)
      ? selectedDocType.map(t => t.toLowerCase()).includes("all")
      : (selectedDocType || "All").toLowerCase() === "all";

    if (!isAllActive) {
      const includedFolderIds = new Set();
      filteredFiles.forEach((file) => {
        if (file.folder_id) {
          collectAncestorFolders(Number(file.folder_id), includedFolderIds);
        }
      });

      return folders.filter((folder) => {
        const inCurrentFolder = isGlobalSearchActive
          ? true
          : String(folder.parent_id) === String(currentFolderId);
        return inCurrentFolder && includedFolderIds.has(Number(folder.id));
      });
    }

    if (isGlobalSearchActive) {
      const foldersContainingFiles = new Set();
      filteredFiles.forEach((file) => {
        if (file.folder_id) {
          collectAncestorFolders(Number(file.folder_id), foldersContainingFiles);
        }
      });

      return folders.filter((folder) => {
        const matchesQuery = folder.name.toLowerCase().includes(searchText.toLowerCase());
        const hasMatchingFiles = foldersContainingFiles.has(Number(folder.id));
        return matchesQuery || hasMatchingFiles;
      });
    }

    return folders.filter((folder) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch = q ? folder.name.toLowerCase().includes(q) : true;
      const inCurrentFolder = String(folder.parent_id) === String(currentFolderId);
      return inCurrentFolder && matchesSearch;
    });
  }, [folders, files, filteredFiles, currentFolderId, searchQuery, selectedDocType, isGlobalSearchActive, searchText]);

  return {
    filteredFiles,
    filteredFolders,
  };
};
