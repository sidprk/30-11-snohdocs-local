// fileIconHelper.jsx
import React from "react";
import { FiFile } from "react-icons/fi";
import WordIcon from "../../assets/icons/word-icon.png";
import ExcelIcon from "../../assets/icons/excel-icon.png";
import PdfIcon from "../../assets/icons/pdf-icon.png";
import PptIcon from "../../assets/icons/ppt-icon.png";
import TxtIcon from "../../assets/icons/txt-icon.png";
import CsvIcon from "../../assets/icons/csv-icon.png";
import ImgIcon from "../../assets/icons/img-icon.png";

const fileColors = {
  pdf: "#E53935",
  word: "#2A56C6",
  excel: "#2E7D32",
  ppt: "#D84315",
  image: "#8E24AA",
  text: "#6D4C41",
  csv: "#388E3C",
  default: "#5f6368",
};

export const CsvSvgIcon = ({ size = 28, opacity = 1 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ opacity }}>
    <rect x="2" y="2" width="24" height="24" rx="4" fill="#D1FAE5" stroke="#10B981" strokeWidth="1.5" />
    <text x="14" y="18" fontSize="8.5" fontWeight="900" fill="#047857" textAnchor="middle" fontFamily="system-ui, sans-serif">CSV</text>
  </svg>
);

export const JsonSvgIcon = ({ size = 28, opacity = 1 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ opacity }}>
    <rect x="2" y="2" width="24" height="24" rx="4" fill="#FEF08A" stroke="#EAB308" strokeWidth="1.5" />
    <text x="14" y="18" fontSize="8.5" fontWeight="900" fill="#A16207" textAnchor="middle" fontFamily="system-ui, sans-serif">JSON</text>
  </svg>
);

export const getFileIcon = (mimetype, filename) => {
  const mime = (mimetype || "").toLowerCase();
  const lowerName = (filename || "").toLowerCase();

  if (mime.includes("csv") || lowerName.endsWith(".csv"))
    return <CsvSvgIcon size={28} />;

  if (mime.includes("json") || lowerName.endsWith(".json"))
    return <JsonSvgIcon size={28} />;

  if (mime.includes("pdf") || lowerName.endsWith(".pdf"))
    return (
      <img
        src={PdfIcon}
        alt="PDF file"
        style={{
          width: "28px",
          height: "28px",
          objectFit: "contain",
          borderRadius: "4px",
        }}
      />
    );

  if (mime.includes("word") || lowerName.endsWith(".doc") || lowerName.endsWith(".docx"))
    return (
      <img
        src={WordIcon}
        alt="Word file"
        style={{
          width: "28px",
          height: "28px",
          objectFit: "contain",
          borderRadius: "4px",
        }}
      />
    );

  if (mime.includes("excel") || lowerName.endsWith(".xls") || lowerName.endsWith(".xlsx"))
    return (
      <img
        src={ExcelIcon}
        alt="Excel file"
        style={{
          width: "28px",
          height: "28px",
          objectFit: "contain",
          borderRadius: "4px",
        }}
      />
    );

  if (mime.includes("powerpoint") || lowerName.endsWith(".ppt") || lowerName.endsWith(".pptx"))
    return (
      <img
        src={PptIcon}
        alt="PPT file"
        style={{
          width: "28px",
          height: "28px",
          objectFit: "contain",
          borderRadius: "4px",
        }}
      />
    );

  if (mime.includes("image"))
    return (
      <img
        src={ImgIcon}
        alt="Image file"
        style={{
          width: "28px",
          height: "28px",
          objectFit: "contain",
          borderRadius: "4px",
        }}
      />
    );

  if (mime.includes("text") || lowerName.endsWith(".txt"))
    return (
      <img
        src={TxtIcon}
        alt="Text file"
        style={{
          width: "28px",
          height: "28px",
          objectFit: "contain",
          borderRadius: "4px",
        }}
      />
    );

  return (
    <FiFile
      style={{
        fontSize: "28px",
        color: fileColors.default,
        marginBottom: "0px",
      }}
    />
  );
};

export default getFileIcon;

