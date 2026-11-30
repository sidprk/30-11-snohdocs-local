# from flask import Flask, request, jsonify
# import os
# import tempfile

# from excel_to_pdf import excel_to_pdf
# from image_to_pdf import image_to_pdf  # ✅ already imported
# import pytesseract
# from pdf2image import convert_from_path
# from docx import Document
# from PIL import Image

# pytesseract.pytesseract.tesseract_cmd = r"C:\Program Files\Tesseract-OCR\tesseract.exe"


# app = Flask(__name__)


# @app.route("/convert", methods=["POST"])
# def convert_file():
#     """
#     Handles conversion for all file types.
#     Excel (.xlsx, .xls) and Image handled here.
#     """

#     file_path = request.json.get("filePath")
#     conversion_type = request.json.get("conversionType", "pdf")  # Default to pdf

#     if not file_path or not os.path.exists(file_path):
#         return jsonify({"error": "Invalid file path"}), 400

#     file_ext = os.path.splitext(file_path)[1].lower()
#     base_name = os.path.splitext(os.path.basename(file_path))[0]

#     # ==================================================
#     # ✅ Excel → PDF (UNCHANGED)
#     # ==================================================
#     if file_ext in [".xlsx", ".xls"] and conversion_type.lower() == "pdf":
#         temp_dir = tempfile.mkdtemp()
#         output_pdf_path = os.path.join(temp_dir, f"{base_name}.pdf")

#         try:
#             excel_to_pdf(file_path, output_pdf_path)

#             with open(output_pdf_path, "rb") as f:
#                 pdf_content = f.read()

#             os.remove(output_pdf_path)
#             os.rmdir(temp_dir)

#             return jsonify({
#                 "success": True,
#                 "message": "Excel converted to PDF successfully",
#                 "originalFile": file_path,
#                 "convertedFileName": f"{base_name}.pdf",
#                 "convertedFile": pdf_content.hex(),
#                 "conversionType": "pdf"
#             })

#         except Exception as e:
#             print(f"Detailed conversion failed: {e}")

#             try:
#                 output_pdf_path = os.path.join(temp_dir, f"{base_name}_simple.pdf")
#                 excel_to_pdf_simple(file_path, output_pdf_path, max_rows=200)

#                 with open(output_pdf_path, "rb") as f:
#                     pdf_content = f.read()

#                 os.remove(output_pdf_path)
#                 os.rmdir(temp_dir)

#                 return jsonify({
#                     "success": True,
#                     "message": "Excel converted to PDF (simplified format)",
#                     "originalFile": file_path,
#                     "convertedFileName": f"{base_name}.pdf",
#                     "convertedFile": pdf_content.hex(),
#                     "conversionType": "pdf"
#                 })

#             except Exception as e2:
#                 return jsonify({
#                     "error": f"Failed to convert Excel to PDF: {str(e2)}"
#                 }), 500

#     # ==================================================
#     # ✅ IMAGE → PDF (NEW, Pillow based)
#     # ==================================================
#     elif file_ext in [".png", ".jpg", ".jpeg", ".webp"] and conversion_type == "pdf":

#     temp_dir = tempfile.mkdtemp()
#     output_pdf = os.path.join(temp_dir, base_name + ".pdf")

#     try:
#         image_to_pdf(file_path, output_pdf)

#         with open(output_pdf, "rb") as f:
#             pdf_bytes = f.read()

#         print("FLASK: PDF SIZE:", len(pdf_bytes))

#         if len(pdf_bytes) == 0:
#             raise Exception("Generated PDF is empty")

#         return jsonify({
#             "success": True,
#             "convertedFile": pdf_bytes.hex(),
#             "convertedFileName": base_name + ".pdf"
#         })

#     except Exception as e:
#         print("❌ FLASK ERROR:", str(e))
#         return jsonify({
#             "success": False,
#             "error": str(e)
#         }), 500

#     # ==================================================
#     # PDF → Excel (UNCHANGED PLACEHOLDER)
#     # ==================================================
#     elif file_ext == ".pdf" and conversion_type.lower() == "excel":
#         return jsonify({
#             "success": True,
#             "message": "PDF to Excel conversion logic to be implemented",
#             "conversionType": "excel"
#         })

#     # ==================================================
#     # Unsupported
#     # ==================================================
#     return jsonify({
#         "error": f"Conversion from {file_ext} to {conversion_type} is not supported yet",
#         "fileType": file_ext,
#         "conversionType": conversion_type
#     }), 400

# @app.route("/convert", methods=["POST"])
# def convert_file():
#     print('convert Api is calling')

#     file = request.files.get("file")
#     if file:
#         temp_dir = tempfile.mkdtemp()
#         file_path = os.path.join(temp_dir, file.filename)
#         file.save(file_path)
#     else:
#         file_path = request.json.get("filePath")

#     conversion_type = request.form.get("conversionType") or request.json.get("conversionType", "pdf")

#     if not file_path or not os.path.exists(file_path):
#         return jsonify({"error": "Invalid file path"}), 400

#     file_ext = os.path.splitext(file_path)[1].lower()
#     base_name = os.path.splitext(os.path.basename(file_path))[0]

#     # IMAGE → PDF
#     if file_ext in [".png", ".jpg", ".jpeg", ".webp"] and conversion_type == "pdf":
#         temp_dir = tempfile.mkdtemp()
#         output_pdf = os.path.join(temp_dir, base_name + ".pdf")

#         try:
#             image_to_pdf(file_path, output_pdf)

#             with open(output_pdf, "rb") as f:
#                 pdf_bytes = f.read()

#             return jsonify({
#                 "success": True,
#                 "convertedFile": pdf_bytes.hex(),
#                 "convertedFileName": base_name + ".pdf"
#             })

#         except Exception as e:
#             return jsonify({"error": str(e)}), 500


#     # ==================================================
#     # PDF → WORD (OCR)
#     # ==================================================
#     elif file_ext == ".pdf" and conversion_type == "word":
#         temp_dir = tempfile.mkdtemp()
#         output_docx = os.path.join(temp_dir, base_name + "_ocr.docx")

#         try:
#             images = convert_from_path(file_path, dpi=300)

#             doc = Document()
#             doc.add_heading("OCR Converted Document", level=1)

#             for idx, image in enumerate(images):
#                 text = pytesseract.image_to_string(image, lang="eng")

#                 if text.strip():
#                     doc.add_heading(f"Page {idx + 1}", level=2)
#                     doc.add_paragraph(text)
#                 else:
#                     doc.add_paragraph(f"[No text detected on page {idx + 1}]")

#             doc.save(output_docx)

#             with open(output_docx, "rb") as f:
#                 docx_bytes = f.read()

#             return jsonify({
#                 "success": True,
#                 "convertedFile": docx_bytes.hex(),
#                 "convertedFileName": base_name + ".docx"
#             })

#         except Exception as e:
#             return jsonify({"error": str(e)}), 500
        

# if __name__ == "__main__":
#     app.run(debug=True, port=5001)

# from flask import Flask, request, jsonify
# import os
# import tempfile

# from excel_to_pdf import excel_to_pdf
# from image_to_pdf import image_to_pdf
# import pytesseract
# from pdf2image import convert_from_path
# from docx import Document
# from PIL import Image
# from pdf_to_word_pypdf import pdf_to_word_pypdf


# pytesseract.pytesseract.tesseract_cmd = r"C:\Program Files\Tesseract-OCR\tesseract.exe"

# app = Flask(__name__)

# @app.route("/convert", methods=["POST"])
# def convert_file():
#     print("\n==============================")
#     print("🚀 /convert API CALLED")

#     file = request.files.get("file")
#     if file:
#         print("📁 File received via multipart:", file.filename)
#         temp_dir = tempfile.mkdtemp()
#         file_path = os.path.join(temp_dir, file.filename)
#         file.save(file_path)
#         print("📂 Saved temp file at:", file_path)
#     else:
#         file_path = request.json.get("filePath")
#         print("📄 File path received from JSON:", file_path)

#     conversion_type = request.form.get("conversionType") or request.json.get("conversionType", "pdf")
#     print("🔄 Conversion Type:", conversion_type)

#     if not file_path or not os.path.exists(file_path):
#         print("❌ ERROR: Invalid or missing file path")
#         return jsonify({"error": "Invalid file path"}), 400

#     file_ext = os.path.splitext(file_path)[1].lower()
#     base_name = os.path.splitext(os.path.basename(file_path))[0]

#     print("📌 File Extension:", file_ext)
#     print("📌 Base Name:", base_name)

#     # ==================================================
#     # IMAGE → PDF
#     # ==================================================
#     if file_ext in [".png", ".jpg", ".jpeg", ".webp"] and conversion_type == "pdf":
#         print("🖼️ IMAGE → PDF FLOW STARTED")

#         temp_dir = tempfile.mkdtemp()
#         output_pdf = os.path.join(temp_dir, base_name + ".pdf")
#         print("📤 Output PDF path:", output_pdf)

#         try:
#             image_to_pdf(file_path, output_pdf)
#             print("✅ image_to_pdf() executed")

#             with open(output_pdf, "rb") as f:
#                 pdf_bytes = f.read()

#             print("📄 Generated PDF size (bytes):", len(pdf_bytes))

#             if len(pdf_bytes) == 0:
#                 raise Exception("Generated PDF is empty")

#             print("🎉 IMAGE → PDF SUCCESS")
#             return jsonify({
#                 "success": True,
#                 "convertedFile": pdf_bytes.hex(),
#                 "convertedFileName": base_name + ".pdf"
#             })

#         except Exception as e:
#             print("❌ IMAGE → PDF ERROR:", str(e))
#             return jsonify({"error": str(e)}), 500

#     # ==================================================
#     # PDF → WORD (OCR)
#     # ==================================================
#     elif file_ext == ".pdf" and conversion_type == "word":
#         temp_dir = tempfile.mkdtemp()
#         output_docx = os.path.join(temp_dir, base_name + ".docx")

#     try:
#         pdf_to_word_pypdf(file_path, output_docx)

#         with open(output_docx, "rb") as f:
#             docx_bytes = f.read()

#         return jsonify({
#             "success": True,
#             "convertedFile": docx_bytes.hex(),
#             "convertedFileName": base_name + ".docx"
#         })

#     except Exception as e:
#         return jsonify({
#             "error": str(e),
#             "hint": "PDF may be scanned. OCR required."
#         }), 500

# if __name__ == "__main__":
#     print("🔥 Flask OCR server starting on port 5001")
#     app.run(debug=True, port=5001)

from flask import Flask, request, jsonify
import os
import tempfile

from image_to_pdf import image_to_pdf
from pdf_to_word_pypdf import pdf_to_word_pypdf

app = Flask(__name__)

@app.route("/convert", methods=["POST"])
def convert_file():
    print("\n==============================")
    print("🚀 /convert API CALLED")

    file = request.files.get("file")
    if file:
        temp_dir = tempfile.mkdtemp()
        file_path = os.path.join(temp_dir, file.filename)
        file.save(file_path)
        print("📁 Multipart file saved:", file_path)
    else:
        file_path = request.json.get("filePath")
        print("📄 File path from JSON:", file_path)

    conversion_type = request.form.get("conversionType") or request.json.get("conversionType")
    print("🔄 Conversion Type:", conversion_type)

    if not file_path or not os.path.exists(file_path):
        print("❌ Invalid file path")
        return jsonify({"error": "Invalid file path"}), 400

    file_ext = os.path.splitext(file_path)[1].lower()
    base_name = os.path.splitext(os.path.basename(file_path))[0]

    print("📌 File Extension:", file_ext)

    # ==================================================
    # IMAGE → PDF
    # ==================================================
    if file_ext in [".png", ".jpg", ".jpeg", ".webp"] and conversion_type == "pdf":
        print("🖼️ IMAGE → PDF")

        temp_dir = tempfile.mkdtemp()
        output_pdf = os.path.join(temp_dir, base_name + ".pdf")

        try:
            image_to_pdf(file_path, output_pdf)

            with open(output_pdf, "rb") as f:
                pdf_bytes = f.read()

            print("✅ IMAGE → PDF SUCCESS")
            return jsonify({
                "success": True,
                "convertedFile": pdf_bytes.hex(),
                "convertedFileName": base_name + ".pdf"
            })

        except Exception as e:
            print("❌ IMAGE → PDF ERROR:", e)
            return jsonify({"error": str(e)}), 500

    # ==================================================
    # PDF → WORD (PYPDF)
    # ==================================================
    elif file_ext == ".pdf" and conversion_type == "word":
        print("📘 PDF → WORD (pypdf)")

        temp_dir = tempfile.mkdtemp()
        output_docx = os.path.join(temp_dir, base_name + ".docx")

        try:
            pdf_to_word_pypdf(file_path, output_docx)

            with open(output_docx, "rb") as f:
                docx_bytes = f.read()

            print("✅ PDF → WORD SUCCESS")
            return jsonify({
                "success": True,
                "convertedFile": docx_bytes.hex(),
                "convertedFileName": base_name + ".docx"
            })

        except Exception as e:
            print("❌ PDF → WORD ERROR:", e)
            return jsonify({
                "error": str(e),
                "hint": "PDF may be scanned (no text layer)"
            }), 500

    # ==================================================
    # ==================================================
    # UNSUPPORTED
    # ==================================================
    else:
        print("⚠️ Unsupported conversion")
        return jsonify({
            "error": "Unsupported conversion",
            "fileExt": file_ext,
            "conversionType": conversion_type
        }), 400


if __name__ == "__main__":
    print("🔥 Flask converter server running on port 5001")
    app.run(debug=True, port=5001)
