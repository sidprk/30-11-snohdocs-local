import docIcon from '../../assets/icons/word-icon.png';
import pdfIcon from '../../assets/icons/pdf-icon.png';
import xlsIcon from '../../assets/icons/excel-icon.png';
import pptIcon from '../../assets/icons/ppt-icon.png';
import txtIcon from '../../assets/icons/txt-icon.png';
import csvIcon from '../../assets/icons/csv-icon.png';
import imgIcon from '../../assets/icons/img-icon.png';

const fileIcons = {
  doc: docIcon,
  docx: docIcon,
  pdf: pdfIcon,
  xls: xlsIcon,
  xlsx: xlsIcon,
  jpg: imgIcon,
  jpeg: imgIcon,
  png: imgIcon,
  zip: docIcon, // fallback
  rar: docIcon, // fallback
  txt: txtIcon,
  ppt: pptIcon,
  pptx: pptIcon,
  csv: csvIcon,
};

export default fileIcons;
