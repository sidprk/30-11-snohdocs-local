import sys
try:
    import pymupdf as fitz
except ImportError:
    import fitz
import base64
import json

sys.stdout.reconfigure(line_buffering=True)

pdf_path = sys.argv[1]
doc = fitz.open(pdf_path)

BATCH_SIZE = 3

for i in range(0, len(doc), BATCH_SIZE):
    batch = []

    for j in range(i, min(i + BATCH_SIZE, len(doc))):
        page = doc.load_page(j)
        pix = page.get_pixmap(dpi=80)

        img_bytes = pix.tobytes("jpeg")
        base64_str = base64.b64encode(img_bytes).decode('utf-8')

        batch.append(base64_str)

    print(json.dumps(batch), flush=True) 