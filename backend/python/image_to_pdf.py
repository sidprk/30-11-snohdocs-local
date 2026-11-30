import img2pdf
from PIL import Image, ImageOps
import os
import sys
import traceback

def image_to_pdf(image_path, output_pdf_path):

    print("STEP 1: Opening image ->", image_path)

    if not os.path.exists(image_path):
        raise Exception("Image file does not exist")

    try:
        with Image.open(image_path) as img:

            print("STEP 2: Image opened")
            print("MODE:", img.mode)
            print("SIZE:", img.size)
            print("FORMAT:", img.format)

            img = ImageOps.exif_transpose(img)
            print("STEP 3: EXIF orientation fixed")

            # ---------- SAFE MODE HANDLING ----------
            if img.mode == "RGBA":
                print("STEP 4: RGBA detected")
                bg = Image.new("RGB", img.size, (255, 255, 255))
                bg.paste(img, mask=img.split()[3])
                img = bg

            elif img.mode == "P":
                print("STEP 4: Palette PNG detected")
                img = img.convert("RGBA")
                bg = Image.new("RGB", img.size, (255, 255, 255))
                bg.paste(img, mask=img.split()[3])
                img = bg

            elif img.mode != "RGB":
                print("STEP 4: Converting", img.mode, "→ RGB")
                img = img.convert("RGB")

            # ---------- SIZE SAFETY ----------
            img.thumbnail((3508, 4961), Image.LANCZOS)
            print("STEP 5: Image resized safely")

            # ---------- SAVE CLEAN JPEG ----------
            temp_img = image_path + "_debug.jpg"
            img.save(temp_img, "JPEG", quality=90)
            print("STEP 6: Temp JPEG saved ->", temp_img)

    except Exception as e:
        print("❌ IMAGE PROCESSING FAILED")
        traceback.print_exc()
        raise

    # ---------- PDF CONVERSION ----------
    try:
        print("STEP 7: Starting img2pdf conversion")

        with open(output_pdf_path, "wb") as f:
            f.write(img2pdf.convert(temp_img))

        print("STEP 8: PDF created ->", output_pdf_path)

        if not os.path.exists(output_pdf_path):
            raise Exception("PDF not created")

        if os.path.getsize(output_pdf_path) == 0:
            raise Exception("PDF is empty")

        print("STEP 9: PDF size OK ->", os.path.getsize(output_pdf_path))

    except Exception:
        print("❌ PDF CONVERSION FAILED")
        traceback.print_exc()
        raise

    finally:
        if os.path.exists(temp_img):
            os.remove(temp_img)
            print("STEP 10: Temp JPEG cleaned")

    print("✅ IMAGE → PDF SUCCESS")
    return output_pdf_path

