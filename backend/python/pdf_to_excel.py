import fitz  # PyMuPDF
from openpyxl import Workbook
import os
import sys
import json

def pdf_to_excel(pdf_path, output_xlsx):
    try:
        doc = fitz.open(pdf_path)
        wb = Workbook()
        ws = wb.active
        ws.title = "PDF Data"

        row_idx = 1
        has_content = False

        for page_no, page in enumerate(doc, start=1):
            # 1. Try to extract tables first
            tables = page.find_tables()
            if tables and len(tables.tables) > 0:
                for table_idx, t in enumerate(tables.tables, start=1):
                    # Add a separator header for each table
                    ws.cell(row=row_idx, column=1, value=f"--- Page {page_no} Table {table_idx} ---")
                    ws.cell(row=row_idx, column=1).font = ws.cell(row=row_idx, column=1).font.copy(bold=True)
                    row_idx += 2
                    
                    # Write table headers and cells
                    table_data = t.extract()
                    for row_data in table_data:
                        for col_idx, cell_value in enumerate(row_data, start=1):
                            ws.cell(row=row_idx, column=col_idx, value=cell_value if cell_value else "")
                        row_idx += 1
                    row_idx += 1
                    has_content = True
            else:
                # 2. Fallback: extract text blocks / lines
                text_blocks = page.get_text("blocks")
                if text_blocks:
                    ws.cell(row=row_idx, column=1, value=f"--- Page {page_no} Text Block ---")
                    ws.cell(row=row_idx, column=1).font = ws.cell(row=row_idx, column=1).font.copy(bold=True)
                    row_idx += 2
                    for block in text_blocks:
                        block_text = block[4].strip()
                        if block_text:
                            lines = block_text.split('\n')
                            for line in lines:
                                # Try splitting by tabs or multiple spaces
                                fields = [f.strip() for f in line.split('\t')]
                                if len(fields) <= 1:
                                    fields = [f.strip() for f in line.split('   ') if f.strip()]
                                
                                if not fields:
                                    fields = [line]

                                for col_idx, val in enumerate(fields, start=1):
                                    ws.cell(row=row_idx, column=col_idx, value=val)
                                row_idx += 1
                            row_idx += 1
                    has_content = True

        if not has_content:
            raise Exception("PDF contains no extractable tables or text")

        wb.save(output_xlsx)
        return True, "PDF converted to Excel successfully"
    except Exception as e:
        return False, str(e)

if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(json.dumps({"success": False, "error": "Usage: python pdf_to_excel.py <input_pdf> <output_xlsx>"}))
        sys.exit(1)
        
    input_path = sys.argv[1]
    output_path = sys.argv[2]
    
    success, message = pdf_to_excel(input_path, output_path)
    if success:
        print(json.dumps({"success": True, "message": message}))
    else:
        print(json.dumps({"success": False, "error": message}))
        sys.exit(1)
