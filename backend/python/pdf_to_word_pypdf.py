import fitz  # PyMuPDF
from docx import Document
from docx.shared import Inches
from PIL import Image
import io
import os

def pdf_to_word_pypdf(pdf_path, output_docx):
    doc_pdf = fitz.open(pdf_path)
    doc_word = Document()
    doc_word.add_heading("Converted Document", level=1)

    total_elements = 0

    for page_no, page in enumerate(doc_pdf, start=1):
        text = page.get_text().strip()
        images = page.get_images(full=True)

        if text:
            # Page has extractable text
            doc_word.add_heading(f"Page {page_no}", level=2)
            doc_word.add_paragraph(text)
            total_elements += 1

            # If there are also images embedded on this page, extract and insert them
            if images:
                for img_idx, img_info in enumerate(images, start=1):
                    try:
                        xref = img_info[0]
                        base_image = doc_pdf.extract_image(xref)
                        if base_image:
                            image_bytes = base_image["image"]
                            image_ext = base_image["ext"]

                            # Safely convert to PNG if not standard JPEG/PNG
                            if image_ext.lower() not in ["png", "jpeg", "jpg"]:
                                try:
                                    img = Image.open(io.BytesIO(image_bytes))
                                    out_buf = io.BytesIO()
                                    img.save(out_buf, format="PNG")
                                    image_bytes = out_buf.getvalue()
                                except Exception as conv_err:
                                    print(f"Warning: Failed to convert image format {image_ext} on page {page_no}: {conv_err}")

                            doc_word.add_picture(io.BytesIO(image_bytes), width=Inches(5.5))
                            total_elements += 1
                    except Exception as img_err:
                        print(f"Warning: Failed to extract image {img_idx} on page {page_no}: {img_err}")
        else:
            # Scanned page or purely visual content - render the entire page
            try:
                pix = page.get_pixmap(dpi=150)
                image_bytes = pix.tobytes("png")
                doc_word.add_heading(f"Page {page_no}", level=2)
                doc_word.add_picture(io.BytesIO(image_bytes), width=Inches(5.5))
                total_elements += 1
            except Exception as render_err:
                doc_word.add_heading(f"Page {page_no}", level=2)
                doc_word.add_paragraph(f"[Content on page {page_no} could not be extracted or rendered]")
                print(f"Warning: Failed to render page {page_no}: {render_err}")

    doc_word.save(output_docx)

    if total_elements == 0:
        raise Exception("PDF contains no extractable text or renderable pages")
