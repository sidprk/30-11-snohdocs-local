# scripts/excel_to_pdf.py
import sys
import json
import os
from openpyxl import load_workbook
from reportlab.lib.pagesizes import A4
from reportlab.platypus import Table, TableStyle, SimpleDocTemplate, Paragraph
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib import colors


def excel_to_pdf(excel_path: str, output_pdf_path: str):
    """
    Converts Excel file to PDF with table formatting.
    Returns: (success, message, pdf_path)
    """
    try:
        # Load workbook
        wb = load_workbook(excel_path, data_only=True)
        sheet = wb.active
        
        # Create PDF document
        doc = SimpleDocTemplate(
            output_pdf_path,
            pagesize=A4,
            rightMargin=36,
            leftMargin=36,
            topMargin=36,
            bottomMargin=36
        )
        
        elements = []
        styles = getSampleStyleSheet()
        
        # Add title
        title = Paragraph(f"<b>{os.path.basename(excel_path)}</b>", styles['Title'])
        elements.append(title)
        
        elements.append(Paragraph("<br/>", styles['Normal']))
        
        # Get data from worksheet (limit to reasonable size)
        max_rows = min(sheet.max_row, 100)
        max_cols = min(sheet.max_column, 15)
        
        data = []
        
        # Add header row
        header_row = []
        for col in range(1, max_cols + 1):
            cell = sheet.cell(row=1, column=col)
            header_row.append(str(cell.value) if cell.value else f"Column {col}")
        data.append(header_row)
        
        # Add data rows
        for row in range(2, max_rows + 1):
            row_data = []
            for col in range(1, max_cols + 1):
                cell = sheet.cell(row=row, column=col)
                cell_value = cell.value
                
                if cell_value is None:
                    row_data.append("")
                else:
                    # Format dates
                    if cell.is_date:
                        try:
                            from openpyxl.utils.datetime import from_excel
                            cell_value = from_excel(cell_value)
                            if hasattr(cell_value, 'strftime'):
                                cell_value = cell_value.strftime('%Y-%m-%d')
                        except:
                            pass
                    row_data.append(str(cell_value))
            data.append(row_data)
        
        # Create table if we have data
        if data:
            table = Table(data, repeatRows=1)
            
            # Add table style
            style = TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#4472C4')),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
                ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
                ('FONTSIZE', (0, 0), (-1, 0), 10),
                ('BOTTOMPADDING', (0, 0), (-1, 0), 6),
                ('BACKGROUND', (0, 1), (-1, -1), colors.white),
                ('TEXTCOLOR', (0, 1), (-1, -1), colors.black),
                ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
                ('FONTSIZE', (0, 1), (-1, -1), 8),
                ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
            ])
            
            # Add alternating row colors
            for i in range(1, len(data)):
                if i % 2 == 0:
                    style.add('BACKGROUND', (0, i), (-1, i), colors.HexColor('#D9E1F2'))
            
            table.setStyle(style)
            elements.append(table)
        
        # Build PDF
        doc.build(elements)
        
        # Return success
        return True, "Excel converted to PDF successfully", output_pdf_path
        
    except Exception as e:
        error_msg = f"Error converting Excel to PDF: {str(e)}"
        print(error_msg, file=sys.stderr)
        return False, error_msg, None


def main():
    """Main function to handle command line arguments"""
    if len(sys.argv) < 3:
        result = {
            "success": False,
            "message": "Usage: python excel_to_pdf.py <input_excel_path> <output_pdf_path>"
        }
        print(json.dumps(result))
        sys.exit(1)
    
    input_path = sys.argv[1]
    output_path = sys.argv[2]
    
    # Validate input file
    if not os.path.exists(input_path):
        result = {
            "success": False,
            "message": f"Input file not found: {input_path}"
        }
        print(json.dumps(result))
        sys.exit(1)
    
    if not input_path.lower().endswith(('.xlsx', '.xls')):
        result = {
            "success": False,
            "message": f"Input file must be Excel (.xlsx or .xls), got: {input_path}"
        }
        print(json.dumps(result))
        sys.exit(1)
    
    # Perform conversion
    success, message, pdf_path = excel_to_pdf(input_path, output_path)
    
    # Prepare result
    result = {
        "success": success,
        "message": message,
        "pdf_path": pdf_path
    }
    
    # Print JSON result to stdout
    print(json.dumps(result, indent=2))
    
    # Exit with appropriate code
    sys.exit(0 if success else 1)


if __name__ == "__main__":
    main()