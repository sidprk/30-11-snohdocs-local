import sys
import json
import os


def fail(message):
    print(json.dumps({
        "success": False,
        "error": message
    }))
    sys.stdout.flush()
    sys.exit(1)


# ✅ EXCEL → PDF
def excel_to_pdf(input_xlsx, output_pdf):
    from openpyxl import load_workbook
    from reportlab.lib.pagesizes import A4
    from reportlab.platypus import SimpleDocTemplate, Table

    wb = load_workbook(input_xlsx, data_only=True)
    ws = wb.active

    data = []

    for row in ws.iter_rows(values_only=True):
        data.append([str(cell) if cell else "" for cell in row])

    if not data:
        fail("Excel file is empty")

    pdf = SimpleDocTemplate(output_pdf, pagesize=A4)
    table = Table(data)
    pdf.build([table])


# ✅ EXCEL → WORD
def excel_to_word(input_xlsx, output_docx):
    from openpyxl import load_workbook
    from docx import Document

    wb = load_workbook(input_xlsx, data_only=True)
    ws = wb.active

    rows = []

    for row in ws.iter_rows(values_only=True):
        rows.append([str(cell) if cell else "" for cell in row])

    doc = Document()
    doc.add_heading("Excel Data", level=1)

    if rows:
        table = doc.add_table(rows=len(rows), cols=len(rows[0]))

        for i, row in enumerate(rows):
            for j, value in enumerate(row):
                table.rows[i].cells[j].text = value
    else:
        doc.add_paragraph("No data found")

    doc.save(output_docx)


def main():

    if len(sys.argv) < 4:
        fail("Missing arguments. Expected: input_path conversion_type output_path")

    input_path = sys.argv[1]
    conversion_type = sys.argv[2]
    output_path = sys.argv[3]

    if not os.path.exists(input_path):
        fail(f"Input file not found: {input_path}")

    ext = os.path.splitext(input_path)[1].lower()

    try:

        # ✅ IMAGE → PDF
        if ext in [".png", ".jpg", ".jpeg", ".webp"] and conversion_type == "pdf":
            from image_to_pdf import image_to_pdf
            image_to_pdf(input_path, output_path)

        # ✅ PDF → WORD
        elif ext == ".pdf" and conversion_type == "word":
            from pdf_to_word_pypdf import pdf_to_word_pypdf
            pdf_to_word_pypdf(input_path, output_path)

        # ✅ PDF → EXCEL
        elif ext == ".pdf" and conversion_type == "excel":
            from pdf_to_excel import pdf_to_excel
            pdf_to_excel(input_path, output_path)

        # ✅ EXCEL → PDF
        elif ext in [".xlsx", ".xls"] and conversion_type == "excel_to_pdf":
            from excel_to_pdf import excel_to_pdf as premium_excel_to_pdf
            premium_excel_to_pdf(input_path, output_path)

        # ✅ EXCEL → WORD
        elif ext in [".xlsx", ".xls"] and conversion_type == "excel_to_word":
            excel_to_word(input_path, output_path)

        # ✅ WORD → PDF
        elif ext in [".docx", ".doc"] and conversion_type in ["pdf", "word_to_pdf"]:
            try:
                from docx2pdf import convert
                convert(input_path, output_path)
            except Exception as e1:
                try:
                    from docx import Document
                    from reportlab.lib.pagesizes import A4
                    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
                    from reportlab.lib.styles import getSampleStyleSheet

                    doc = Document(input_path)
                    pdf_doc = SimpleDocTemplate(output_path, pagesize=A4)
                    styles = getSampleStyleSheet()
                    story = []
                    for p in doc.paragraphs:
                        if p.text.strip():
                            story.append(Paragraph(p.text, styles['Normal']))
                            story.append(Spacer(1, 6))
                    if not story:
                        story.append(Paragraph("Empty Document", styles['Normal']))
                    pdf_doc.build(story)
                except Exception as e2:
                    fail(f"Word to PDF python conversion failed: {e1} / {e2}")

        else:
            fail(f"Unsupported conversion: {ext} → {conversion_type}")

        # ✅ OUTPUT CHECK
        if not os.path.exists(output_path):
            fail("Conversion failed: Output file not generated")

        print(json.dumps({
            "success": True,
            "output": output_path
        }))
        sys.stdout.flush()

    except Exception as e:
        fail(str(e))


if __name__ == "__main__":
    main()