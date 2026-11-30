import os
import io
import re
import hashlib
import pickle
import threading
import logging
import time
from typing import List, Dict, Any
import pandas as pd
import numpy as np
import faiss
import torch
from PIL import Image
import fitz  # PyMuPDF
from docx import Document as DocxDocument
from pptx import Presentation
from sentence_transformers import CrossEncoder
from rank_bm25 import BM25Okapi
from llama_index.embeddings.huggingface import HuggingFaceEmbedding
from llama_index.core import Document
from doctr.io import DocumentFile
from doctr.models import ocr_predictor
 
# ---------------------------- Configuration ----------------------------
# Models
MODEL_NAME = "BAAI/bge-small-en"
CROSS_ENCODER_MODEL = "cross-encoder/ms-marco-MiniLM-L-2-v2"
 
# Paths
INDEX_DIR = "./storage/faiss_storage"
INDEX_FILE = os.path.join(INDEX_DIR, "faiss.index")
META_FILE = os.path.join(INDEX_DIR, "metadata.pkl")
BM25_FILE = os.path.join(INDEX_DIR, "bm25.pkl")
BM25_TOKENS_FILE = os.path.join(INDEX_DIR, "bm25_tokens.pkl")
 
# Tuning Parameters (Increased for Deep Search)
FAISS_TOPK = 100
BM25_TOPK = 100
RRF_K = 60
RERANK_CANDIDATES = 50
FINAL_TOPK = 10
 
# Ensure storage directory exists
os.makedirs(INDEX_DIR, exist_ok=True)
TOKEN_SPLIT_RE = re.compile(r"[^\w/\.]+", flags=re.UNICODE)

# Setup Logger
logger = logging.getLogger("RAG")
logger.setLevel(logging.INFO)

# Concurrency Locks
index_thread_lock = threading.Lock()
LOCK_DIR = os.path.join(INDEX_DIR, "index_write.lock")

class CrossProcessLock:
    """An atomic directory-creation based cross-process lock."""
    def __init__(self, lock_dir_path, timeout=60.0, delay=0.05):
        self.lock_dir_path = lock_dir_path
        self.timeout = timeout
        self.delay = delay
        self.acquired = False

    def acquire(self):
        start_time = time.time()
        while time.time() - start_time < self.timeout:
            try:
                os.mkdir(self.lock_dir_path)
                self.acquired = True
                return True
            except FileExistsError:
                # Handle potential stale lock (older than 120s)
                try:
                    mtime = os.path.getmtime(self.lock_dir_path)
                    if time.time() - mtime > 120.0:
                        logger.warning(f"⚠️ [LOCK] Found stale cross-process lock at {self.lock_dir_path}. Cleaning it.")
                        try:
                            os.rmdir(self.lock_dir_path)
                        except Exception as e:
                            logger.error(f"❌ [LOCK] Failed to remove stale lock: {e}")
                        try:
                            os.mkdir(self.lock_dir_path)
                            self.acquired = True
                            return True
                        except FileExistsError:
                            pass
                except Exception as e:
                    logger.debug(f"Error checking stale lock: {e}")
                time.sleep(self.delay)
        return False

    def release(self):
        if self.acquired:
            try:
                os.rmdir(self.lock_dir_path)
            except FileNotFoundError:
                pass
            except Exception as e:
                logger.error(f"❌ [LOCK] Failed to release lock at {self.lock_dir_path}: {e}")
            self.acquired = False

    def __enter__(self):
        if not self.acquire():
            raise TimeoutError(f"Could not acquire cross-process lock on {self.lock_dir_path} within {self.timeout} seconds")
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self.release()

 
# ---------------------------- CPU Model Initialization ----------------------------
print("[INFO] Initializing models on CPU...")
 
# 1. Embedding Model
hf_embeddings = HuggingFaceEmbedding(model_name=MODEL_NAME, device="cpu")
 
# 2. Reranker Model
RERANKER = CrossEncoder(CROSS_ENCODER_MODEL, device="cpu")
 
 
 
 
 
 
 
# def extract_with_azure(file_content: bytes) -> str:
#     try:
#         client = DocumentAnalysisClient(
#             endpoint=AZURE_ENDPOINT,
#             credential=AzureKeyCredential(AZURE_KEY)
#         )
 
#         poller = client.begin_analyze_document(
#             "prebuilt-read", file_content
#         )
#         result = poller.result()
 
#         text = ""
#         for page in result.pages:
#             for line in page.lines:
#                 text += line.content + "\n"
 
#         return clean_extracted_text(text)
 
#     except Exception as e:
#         print("Azure extraction failed:", e)
#         return ""
 
import time
import fitz  # PyMuPDF
from io import BytesIO
from concurrent.futures import ThreadPoolExecutor
from azure.ai.formrecognizer import DocumentAnalysisClient
from azure.core.credentials import AzureKeyCredential
from azure.core.pipeline.transport import RequestsTransport
import striprtf
 
# ================= CONFIG =================
MAX_DIRECT_SIZE = 10 * 1024 * 1024  # 10MB
CHUNK_SIZE = 10  # pages per chunk
MAX_WORKERS = 3  # parallel threads
 
# Azure config
AZURE_ENDPOINT = "https://snohdi.cognitiveservices.azure.com/"
AZURE_KEY = "EUhlcbnZFDEUfrGJakMWhaElLvfiTyBOoCNXvw54PVVRR2QdGeNIJQQJ99CAACYeBjFXJ3w3AAALACOGfs5C"
 
 
# ================= AZURE CLIENT =================
def get_azure_client():
    transport = RequestsTransport(
        connection_timeout=60,
        read_timeout=300
    )
 
    return DocumentAnalysisClient(
        endpoint=AZURE_ENDPOINT,
        credential=AzureKeyCredential(AZURE_KEY),
        transport=transport
    )
 
 
# ================= TEXT CLEANER =================
def clean_extracted_text(text: str) -> str:
    return "\n".join([line.strip() for line in text.split("\n") if line.strip()])
 
 
# ================= AZURE OCR =================
def extract_with_azure(file_content: bytes) -> str:
    for attempt in range(3):
        try:
            logger.info(f"☁️ [RAG OCR] Azure OCR Attempt {attempt+1} starting...")

            client = get_azure_client()

            poller = client.begin_analyze_document(
                "prebuilt-read",
                file_content   # ✅ Direct bytes (better than BytesIO)
            )

            result = poller.result(timeout=300)

            text = ""

            for i, page in enumerate(result.pages):
                logger.info(f"📄 [RAG OCR] Processing Page {i+1}...")

                # Prefer lines
                if page.lines:
                    for line in page.lines:
                        text += line.content + "\n"

                # Fallback to words
                elif page.words:
                    for word in page.words:
                        text += word.content + " "

            logger.info("✅ [RAG OCR] Extraction complete. Raw length: %d characters", len(text))

            if text.strip():
                return clean_extracted_text(text)

        except Exception as e:
            logger.error(f"❌ [RAG OCR] Azure Retry {attempt+1} Error: {e}")
            time.sleep(3)

    return ""
 
 
# ================= PDF SPLIT =================
def split_pdf_chunks(file_content, chunk_size=CHUNK_SIZE):
    doc = fitz.open(stream=file_content, filetype="pdf")
    chunks = []
 
    for i in range(0, len(doc), chunk_size):
        new_doc = fitz.open()
        new_doc.insert_pdf(
            doc,
            from_page=i,
            to_page=min(i + chunk_size - 1, len(doc) - 1)
        )
        chunks.append(new_doc.tobytes())
 
    return chunks
 
 
# ================= LARGE PDF HANDLER =================
def extract_large_pdf(file_content: bytes) -> str:
    chunks = split_pdf_chunks(file_content)
 
    print(f"📦 Total chunks: {len(chunks)}")
 
    def process_chunk(chunk):
        return extract_with_azure(chunk)
 
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
        results = list(executor.map(process_chunk, chunks))
 
    final_text = "\n".join(results).strip()
 
    if not final_text:
        return "❌ No valid text extracted from Azure OCR"
 
    return final_text
 
 
# ================= PDF OCR =================
def extract_text_pdf(file_content: bytes, filename: str = "Unknown") -> str:
    file_size = len(file_content)
 
    logger.info(f"📄 [RAG PDF] Starting extraction for PDF file: '{filename}' (Size: {file_size / (1024*1024):.2f} MB)")
 
    # 1. Try local native PDF text extraction using PyMuPDF (fitz)
    native_text = ""
    try:
        doc = fitz.open(stream=file_content, filetype="pdf")
        for page in doc:
            page_text = page.get_text()
            if page_text.strip():
                native_text += page_text + "\n"
    except Exception as e:
        logger.warning(f"⚠️ [RAG PDF] Native PDF extraction failed/errored for '{filename}': {e}")
        
    cleaned_native = clean_extracted_text(native_text)
    if len(cleaned_native.strip()) > 30:
        logger.info(f"✅ [RAG PDF] [METHOD: LOCAL FUNCTIONS] Native PyMuPDF parser successfully extracted {len(cleaned_native)} characters for '{filename}'. Skipping Azure DI OCR.")
        return cleaned_native
        
    logger.info(f"ℹ️ [RAG PDF] Native PDF text extraction yielded insufficient text for '{filename}'. Falling back to Azure Document Intelligence (DI) OCR.")

    # 🚀 Large PDF
    if file_size > MAX_DIRECT_SIZE:
        logger.info(f"📦 [RAG PDF] [METHOD: AZURE DI - CHUNKED] Large PDF detected. Processing chunks via Azure Document Intelligence (DI) for '{filename}'.")
        return extract_large_pdf(file_content)
 
    # 🚀 Small PDF → Direct Azure
    logger.info(f"⚡ [RAG PDF] [METHOD: AZURE DI] Processing via Azure Document Intelligence (DI) OCR for '{filename}'...")
    text = extract_with_azure(file_content)
 
    if not text:
        logger.error(f"❌ [RAG PDF] [METHOD: AZURE DI] No valid text extracted from Azure Document Intelligence (DI) OCR for '{filename}'.")
        return "❌ No valid text extracted from Azure OCR"
 
    logger.info(f"✅ [RAG PDF] [METHOD: AZURE DI] Successfully extracted {len(text)} characters using Azure DI OCR for '{filename}'.")
    return text
 
 
# ================= IMAGE OCR =================
def extract_text_image(file_content: bytes, filename: str = "Unknown") -> str:
    logger.info(f"🖼️ [RAG Image] [METHOD: AZURE DI] Processing image file '{filename}' via Azure Document Intelligence (DI) OCR...")
 
    text = extract_with_azure(file_content)
 
    if not text:
        logger.error(f"❌ [RAG Image] [METHOD: AZURE DI] No valid text extracted from Azure Document Intelligence (DI) OCR for '{filename}'.")
        return "❌ No valid text extracted from Azure OCR"
 
    logger.info(f"✅ [RAG Image] [METHOD: AZURE DI] Successfully extracted {len(text)} characters using Azure DI OCR for '{filename}'.")
    return text
 
 
 
# ---------------------------- Global State ----------------------------
faiss_index = None
all_metadata = []
 
# ---------------------------- Helper Functions ----------------------------
 
def clean_extracted_text(text: str) -> str:
    """Normalize whitespace and remove empty lines."""
    lines = text.splitlines()
    return "\n".join([line.strip() for line in lines if line.strip()])
 
def tokenize_text(text: str) -> List[str]:
    """Tokenize text for BM25."""
    return [t for t in TOKEN_SPLIT_RE.split((text or "").lower()) if t]
 
def _load_index_from_disk_nolock():
    """Forces a reload of the index and metadata from disk to memory (internal lock-free)."""
    global faiss_index, all_metadata
    if os.path.exists(INDEX_FILE) and os.path.exists(META_FILE):
        try:
            logger.info("💾 [RAG] Loading FAISS index and metadata from disk...")
            faiss_index = faiss.read_index(INDEX_FILE)
            with open(META_FILE, "rb") as f:
                all_metadata = pickle.load(f)
            logger.info("✅ [RAG] Load successful. Vectors: %d, Chunks: %d", faiss_index.ntotal, len(all_metadata))
            return True
        except Exception as e:
            logger.error("❌ [RAG] Failed to load index/metadata from disk: %s", e)
            logger.warning("⚠️ [RAG] Index or metadata files may be corrupted. Re-initializing empty index to restore functionality.")
            # Self-healing: delete corrupted files
            for f in [INDEX_FILE, META_FILE, BM25_FILE, BM25_TOKENS_FILE]:
                if os.path.exists(f):
                    try:
                        os.remove(f)
                        logger.info("🗑️ [RAG] Deleted corrupted file: %s", f)
                    except Exception as err:
                        logger.error("❌ [RAG] Failed to delete file %s: %s", f, err)
            # Initialize empty index
            dummy_emb = hf_embeddings._model.encode(["test"], show_progress_bar=False)
            faiss_index = faiss.IndexFlatL2(len(dummy_emb[0]))
            all_metadata = []
            return False
    else:
        logger.info("ℹ️ [RAG] Index files do not exist yet. Initializing empty index.")
        # Initialize empty if files don't exist
        if faiss_index is None:
            dummy_emb = hf_embeddings._model.encode(["test"], show_progress_bar=False)
            faiss_index = faiss.IndexFlatL2(len(dummy_emb[0]))
            all_metadata = []
        return True

def load_index_from_disk():
    """Forces a reload of the index and metadata from disk to memory (safe version)."""
    with index_thread_lock:
        with CrossProcessLock(LOCK_DIR):
            return _load_index_from_disk_nolock()

# Initial load on startup
load_index_from_disk()

 
# ---------------------------- File Extractors ----------------------------
 
# def extract_text_pdf(file_content: bytes) -> str:
#     try:
#         # Try native extraction first
#         doc = fitz.open(stream=file_content, filetype="pdf")
#         text = "".join([page.get_text() for page in doc])
#         if text.strip(): return clean_extracted_text(text)
#     except: pass
   
#     # Fallback to OCR if native fails
#     try:
#         model = get_ocr_model()
#         doc = DocumentFile.from_pdf(file_content)
#         return clean_extracted_text(model(doc).render())
#     except: return ""
 
# def extract_text_image(file_content: bytes) -> str:
#     # 1. Try Doctr OCR
#     # try:
#     #     model = get_ocr_model()
#     #     doc = DocumentFile.from_images(file_content)
#     #     text = model(doc).render()
 
#     #     if text.strip():
#     #         return clean_extracted_text(text)
#     # except Exception as e:
#     #     print("Doctr image OCR failed:", e)
 
#     # 2. Fallback to Azure
#     azure_di=extract_with_azure(file_content)
#     print(azure_di)
#     return azure_di
 
 
# def extract_text_pdf(file_content: bytes) -> str:
#     # 1. Try native PDF extraction
#     # try:
#     #     doc = fitz.open(stream=file_content, filetype="pdf")
#     #     text = "".join([page.get_text() for page in doc])
 
#     #     if text.strip():
#     #         return clean_extracted_text(text)
#     # except Exception as e:
#     #     print("PDF native extraction failed:", e)
 
#     # 2. Try Doctr OCR
#     # try:
#     #     model = get_ocr_model()
#     #     doc = DocumentFile.from_pdf(file_content)
#     #     text = model(doc).render()
 
#     #     if text.strip():
#     #         return clean_extracted_text(text)
#     # except Exception as e:
#     #     print("Doctr PDF OCR failed:", e)
 
#     # 3. Final fallback → Azure Document Intelligence
#     azure_di=extract_with_azure(file_content)
#     print(azure_di)
#     return azure_di
 
def extract_text_docx(file_content: bytes, filename: str = "Unknown") -> str:
    logger.info(f"📂 [RAG DOCX] [METHOD: LOCAL FUNCTIONS] Parsing DOCX file '{filename}' using python-docx...")
    try:
        doc = DocxDocument(io.BytesIO(file_content))
        text = clean_extracted_text("\n".join([p.text for p in doc.paragraphs if p.text.strip()]))
        logger.info(f"✅ [RAG DOCX] [METHOD: LOCAL FUNCTIONS] Successfully parsed {len(text)} characters from '{filename}'.")
        return text
    except Exception as e:
        logger.error(f"❌ [RAG DOCX] [METHOD: LOCAL FUNCTIONS] Failed to parse DOCX '{filename}': {e}")
        return ""

# ---------------------------- Updated Extractors ----------------------------
 
def extract_text_doc_legacy(file_content: bytes, filename: str = "Unknown") -> str:
    """Extracts text from old .doc files using a fallback mechanism."""
    logger.info(f"📂 [RAG DOC] Starting extraction for legacy DOC file: '{filename}'")
    try:
        # Step 1: Try using strings extraction (Basic but works for most legacy docs)
        import re
        text = file_content.decode('latin-1')
        clean_text = re.sub(r'[^\x20-\x7E\n\t]', ' ', text)
        clean_text = re.sub(r'\s+', ' ', clean_text)
        if len(clean_text.strip()) > 50: # Agar valid text mila
            cleaned = clean_extracted_text(clean_text)
            logger.info(f"✅ [RAG DOC] [METHOD: LOCAL FUNCTIONS] Successfully extracted {len(cleaned)} characters using local Latin-1 strings parser for '{filename}'. Skipping Azure DI.")
            return cleaned
    except Exception as e:
        logger.warning(f"⚠️ [RAG DOC] Legacy DOC basic text extraction failed for '{filename}': {e}")
 
    # Step 2: Fallback to Azure (Best Option for .doc)
    logger.info(f"ℹ️ [RAG DOC] [METHOD: AZURE DI] Falling back to Azure Document Intelligence (DI) OCR for legacy doc '{filename}'...")
    text = extract_with_azure(file_content)
    if not text:
        logger.error(f"❌ [RAG DOC] [METHOD: AZURE DI] No valid text extracted from Azure Document Intelligence (DI) OCR for '{filename}'.")
    else:
        logger.info(f"✅ [RAG DOC] [METHOD: AZURE DI] Successfully extracted {len(text)} characters using Azure DI OCR for '{filename}'.")
    return text
   
 
def extract_text_pptx(file_content: bytes, filename: str = "Unknown") -> str:
    logger.info(f"📊 [RAG PPTX] [METHOD: LOCAL FUNCTIONS] Parsing PPTX file '{filename}' using python-pptx...")
    try:
        prs = Presentation(io.BytesIO(file_content))
        texts = []
        for slide in prs.slides:
            for shape in slide.shapes:
                if hasattr(shape, "text") and shape.has_text_frame:
                    for para in shape.text_frame.paragraphs:
                        if para.text.strip(): texts.append(para.text.strip())
        text = clean_extracted_text("\n\n".join(texts))
        logger.info(f"✅ [RAG PPTX] [METHOD: LOCAL FUNCTIONS] Successfully parsed {len(text)} characters from '{filename}'.")
        return text
    except Exception as e:
        logger.error(f"❌ [RAG PPTX] [METHOD: LOCAL FUNCTIONS] Failed to parse PPTX '{filename}': {e}")
        return ""
 
def extract_text_txt(file_content: bytes, filename: str = "Unknown") -> str:
    logger.info(f"📝 [RAG TXT] [METHOD: LOCAL FUNCTIONS] Reading plain text file '{filename}'...")
    try: 
        text = clean_extracted_text(file_content.decode("utf-8"))
        logger.info(f"✅ [RAG TXT] [METHOD: LOCAL FUNCTIONS] Successfully read {len(text)} UTF-8 characters from '{filename}'.")
        return text
    except:
        try:
            text = clean_extracted_text(file_content.decode("latin1"))
            logger.info(f"✅ [RAG TXT] [METHOD: LOCAL FUNCTIONS] Successfully read {len(text)} Latin1 characters from '{filename}'.")
            return text
        except Exception as e:
            logger.error(f"❌ [RAG TXT] [METHOD: LOCAL FUNCTIONS] Failed to read TXT '{filename}': {e}")
            return ""
 
def extract_text_csv(file_content: bytes, filename: str = "Unknown") -> str:
    logger.info(f"📊 [RAG CSV] [METHOD: LOCAL FUNCTIONS] Parsing CSV file '{filename}' using pandas...")
    try:
        df = pd.read_csv(io.BytesIO(file_content))
        text = clean_extracted_text(df.to_string(index=False))
        logger.info(f"✅ [RAG CSV] [METHOD: LOCAL FUNCTIONS] Successfully parsed {len(text)} characters from '{filename}'.")
        return text
    except Exception as e:
        logger.error(f"❌ [RAG CSV] [METHOD: LOCAL FUNCTIONS] Failed to parse CSV '{filename}': {e}")
        return ""
 
def extract_text_excel(file_content: bytes, filename: str = "Unknown") -> str:
    logger.info(f"📊 [RAG EXCEL] [METHOD: LOCAL FUNCTIONS] Parsing EXCEL file '{filename}' using pandas...")
    try:
        df_dict = pd.read_excel(io.BytesIO(file_content), sheet_name=None)
        texts = [f"--- Sheet: {s} ---\n{d.to_string(index=False)}" for s, d in df_dict.items() if not d.empty]
        text = clean_extracted_text("\n\n".join(texts))
        logger.info(f"✅ [RAG EXCEL] [METHOD: LOCAL FUNCTIONS] Successfully parsed {len(text)} characters from '{filename}'.")
        return text
    except Exception as e:
        logger.error(f"❌ [RAG EXCEL] [METHOD: LOCAL FUNCTIONS] Failed to parse EXCEL '{filename}': {e}")
        return ""
 
# def extract_text_image(file_content: bytes) -> str:
#     try:
#         model = get_ocr_model()
#         doc = DocumentFile.from_images(file_content)
#         return clean_extracted_text(model(doc).render())
#     except: return ""
 
EXTRACTORS = {
    "pdf": extract_text_pdf, "docx": extract_text_docx, "pptx": extract_text_pptx,
    "txt": extract_text_txt, "csv": extract_text_csv,  "doc": extract_text_doc_legacy,
    "xls": extract_text_excel, "xlsx": extract_text_excel,
    "jpg": extract_text_image, "jpeg": extract_text_image, "png": extract_text_image
}
 
# ---------------------------- Core Processing Logic ----------------------------===========
 

# def semantic_chunk_unstructured(document: Document, max_chunk_lines=20) -> List[Document]:
#     """Chunks text but aggressively filters out garbage (<10 words)."""
#     lines = document.text.split("\n")
#     chunks, current_chunk = [], []
#     current_type, line_count = None, 0
 
#     def flush_chunk():
#         nonlocal current_chunk, current_type, line_count
#         if current_chunk:
#             chunk_text = "\n".join(current_chunk).strip()
#             # CRITICAL FIX: Ignore chunks with fewer than 10 words
#             if chunk_text and len(chunk_text.split()) >= 10:
#                 chunks.append(Document(
#                     text=chunk_text,
#                     metadata={**document.metadata, "chunk_type": current_type, "text": chunk_text}
#                 ))
#         current_chunk, current_type, line_count = [], None, 0
 
#     for line in lines:
#         line = line.strip()
#         if not line: continue
#         line_type = "heading" if (line.isupper() or line.endswith(":")) else "paragraph"
#         if line_type != current_type or line_count >= max_chunk_lines:
#             flush_chunk()
#             current_type = line_type
#         current_chunk.append(line)
#         line_count += 1
#     flush_chunk()
#     return chunks 

def semantic_chunk_unstructured(document: Document, max_chunk_lines=25, overlap_lines=8) -> List[Document]:
    """
    Splits document text into overlapping line-based chunks and prepends
    the document's global header context (first 10 lines) to subsequent chunks
    to preserve global document metadata (Invoice No, GSTIN, column headers, etc.).
    """
    lines = [line.strip() for line in document.text.split("\n")]
    # Filter out consecutive empty lines to keep it clean
    cleaned_lines = []
    for line in lines:
        if line:
            cleaned_lines.append(line)
        elif cleaned_lines and cleaned_lines[-1] != "":
            cleaned_lines.append("") # Keep single empty lines for structure

    # Remove trailing empty line if any
    if cleaned_lines and cleaned_lines[-1] == "":
        cleaned_lines.pop()

    if not cleaned_lines:
        # Fallback for empty document
        return [Document(
            text="[Empty Document]", 
            metadata={**document.metadata, "chunk_type": "fallback", "text": "[Empty Document]"}
        )]

    # Extract global header (first 10 non-empty lines, max 800 chars)
    header_lines = []
    non_empty_count = 0
    for line in cleaned_lines:
        if line:
            header_lines.append(line)
            non_empty_count += 1
            if non_empty_count >= 10:
                break
        else:
            if non_empty_count > 0: # Avoid leading blank lines in header
                header_lines.append(line)

    global_header = "\n".join(header_lines).strip()
    if len(global_header) > 800:
        global_header = global_header[:800] + "..."

    # Chunking using sliding window
    chunks = []
    num_lines = len(cleaned_lines)
    
    i = 0
    while i < num_lines:
        # Take a window of lines
        window_lines = cleaned_lines[i : i + max_chunk_lines]
        chunk_text = "\n".join(window_lines).strip()
        
        if chunk_text:
            # If it's not the first chunk, prepend the global header context
            if i > 0 and global_header:
                full_text = f"--- Document Header Context (File: {document.metadata.get('filename', 'Unknown')}) ---\n{global_header}\n---------------------------------------\n\n{chunk_text}"
            else:
                full_text = chunk_text

            chunks.append(Document(
                text=full_text,
                metadata={**document.metadata, "chunk_type": "sliding_window", "text": full_text}
            ))
            
        i += (max_chunk_lines - overlap_lines)
        # Prevent infinite loop if max_chunk_lines <= overlap_lines
        if max_chunk_lines <= overlap_lines:
            break
            
    # If no chunks were created, fallback
    if not chunks:
        chunks.append(Document(
            text="[Empty Document Content]",
            metadata={**document.metadata, "chunk_type": "fallback", "text": "[Empty Document Content]"}
        ))
        
    return chunks

 

def _build_bm25_index_nolock():
    """Rebuilds the BM25 index from current metadata (internal lock-free)."""
    logger.info("⚡ [RAG] Rebuilding BM25 index...")
    tokenized = [tokenize_text(m.get("text", "")) for m in all_metadata]
    if not tokenized:
        logger.warning("⚠️ [RAG] No tokens to build BM25 index.")
        return None
    bm25 = BM25Okapi(tokenized)
    with open(BM25_FILE, "wb") as f:
        pickle.dump(bm25, f)
    with open(BM25_TOKENS_FILE, "wb") as f:
        pickle.dump(tokenized, f)
    logger.info("✅ [RAG] BM25 index rebuilt successfully.")
    return bm25

def build_bm25_index():
    """Rebuilds the BM25 index from current metadata (safe version)."""
    with index_thread_lock:
        with CrossProcessLock(LOCK_DIR):
            return _build_bm25_index_nolock()

 
# def process_documents(filename, file_bytes, file_id):
#     """Handles file upload, chunking, and saving to disk."""
#     global faiss_index, all_metadata
   
#     # 1. Sync: Reload latest data from disk before adding new files
#     load_index_from_disk()
   
#     # 2. Extract Text
#     ext = filename.rsplit(".", 1)[-1].lower()
#     extractor = EXTRACTORS.get(ext)
#     if not extractor:
#         print(f"[WARNING] No extractor for {ext}")
#         return 0
   
#     text = extractor(file_bytes)
#     if not text.strip():
#         print(f"[WARNING] Empty text extracted from {filename}")
#         return 0
   
#     doc_id = hashlib.md5(text.encode()).hexdigest()[:12]
#     doc = Document(text=text, metadata={"id": doc_id, "filename": filename, "file_id": str(file_id)})
   
#     # 3. Chunk
#     nodes = semantic_chunk_unstructured(doc)
#     if not nodes: return 0
 
#     # 4. Embed
#     embeddings = np.array(hf_embeddings._model.encode([n.get_content() for n in nodes])).astype("float32")
   
#     if faiss_index is None or faiss_index.d == 0:
#         faiss_index = faiss.IndexFlatL2(embeddings.shape[1])
   
#     # 5. Update Index & Metadata
#     faiss_index.add(embeddings)
#     all_metadata.extend([{**n.metadata, "text": n.text} for n in nodes])
   
#     # 6. Save to Disk
#     faiss.write_index(faiss_index, INDEX_FILE)
#     with open(META_FILE, "wb") as f: pickle.dump(all_metadata, f)
#     build_bm25_index()
   
#     print(f"[SUCCESS] Indexed {len(nodes)} chunks for {filename}")
#     return len(nodes)
 
def process_documents(filename, file_bytes, file_id, rag_status):
    global faiss_index, all_metadata

    logger.info("📥 [RAG] process_documents started for file: '%s' (file_id: %s)", filename, file_id)
    try:
        # Sync with locks (external load method handles locks)
        load_index_from_disk()

        # 1. Extract
        ext = filename.rsplit(".", 1)[-1].lower()
        extractor = EXTRACTORS.get(ext)

        if not extractor:
            logger.error("❌ [RAG] No extractor found for extension: %s", ext)
            rag_status[file_id]["status"] = "failed"
            rag_status[file_id]["error"] = f"No extractor for {ext}"
            return 0

        logger.info("🔄 [RAG] Processing extraction using %s...", extractor.__name__)
        text = extractor(file_bytes, filename=filename)
        if text is None: text = "" # Ensure it's at least a string        

        # Print/log the extracted text to console as requested by the user
        print(f"\n==========================================")
        print(f"📝 [RAG_code.py] Extracted Text from '{filename}' (length: {len(text)} characters):")
        print(f"------------------------------------------")
        if text.strip():
            print(text[:1000])
            if len(text) > 1000:
                print(f"\n... [Truncated {len(text) - 1000} more characters] ...")
        else:
            print("[WARNING] Extracted text is empty or whitespace only!")
        print(f"==========================================\n")

        doc_id = hashlib.md5(text.encode() if text else b"empty").hexdigest()[:12]
        doc = Document(
            text=text,
            metadata={"id": doc_id, "filename": filename, "file_id": str(file_id)}
        )

        # 2. Chunk
        logger.info("✂️ [RAG] Running semantic chunking...")
        nodes = semantic_chunk_unstructured(doc)

        total_chunks = len(nodes)
        rag_status[file_id]["total_chunks"] += total_chunks

        if total_chunks == 0:
            logger.error("❌ [RAG] No chunks created for file: %s", filename)
            rag_status[file_id]["status"] = "failed"
            rag_status[file_id]["error"] = "No chunks created"
            return 0

        # 3. Embed + Save (chunk-wise tracking)
        logger.info("🧠 [RAG] Generating embeddings for %d chunks...", total_chunks)
        embeddings = []
        valid_nodes = []

        for node in nodes:
            try:
                emb = hf_embeddings._model.encode([node.get_content()], show_progress_bar=False)[0]
                embeddings.append(emb)
                valid_nodes.append(node)

                rag_status[file_id]["processed_chunks"] += 1

            except Exception as e:
                logger.error("❌ [RAG] Embedding failed for a chunk: %s", e)
                rag_status[file_id]["failed_chunks"] += 1

        if not embeddings:
            logger.error("❌ [RAG] All chunk embeddings failed for file: %s", filename)
            rag_status[file_id]["status"] = "failed"
            rag_status[file_id]["error"] = "All chunks failed"
            return 0

        embeddings = np.array(embeddings).astype("float32")

        # Normalize embeddings to unit L2 norm
        norms = np.linalg.norm(embeddings, axis=1, keepdims=True) + 1e-12
        embeddings = embeddings / norms

        logger.info("🔒 [RAG] Acquiring save lock for FAISS write...")
        with index_thread_lock:
            with CrossProcessLock(LOCK_DIR):
                # Reload latest state from disk under lock
                _load_index_from_disk_nolock()

                if faiss_index is None or faiss_index.d == 0:
                    faiss_index = faiss.IndexFlatL2(embeddings.shape[1])

                faiss_index.add(embeddings)

                all_metadata.extend([
                    {**n.metadata, "text": n.text}
                    for n in valid_nodes
                ])

                # Save
                faiss.write_index(faiss_index, INDEX_FILE)
                with open(META_FILE, "wb") as f:
                    pickle.dump(all_metadata, f)

                _build_bm25_index_nolock()

        logger.info("🔓 [RAG] Index updated and lock released.")
        if rag_status[file_id]["status"] != "failed":
            rag_status[file_id]["status"] = "completed"
        logger.info("✅ [RAG] SUCCESS: Indexed %s -> %d chunks (Total vectors: %d)", filename, total_chunks, faiss_index.ntotal)

        return total_chunks

    except Exception as e:
        rag_status[file_id]["status"] = "failed"
        rag_status[file_id]["error"] = str(e)
        logger.error("❌ [RAG] process_documents error: %s", e, exc_info=True)
        return 0
def rrf_fuse(rankings: dict, k: int = 60):
    fused = {}
    for ranked_list in rankings.values():
        for rank, (idx, _) in enumerate(ranked_list, start=1):
            fused[idx] = fused.get(idx, 0.0) + 1.0 / (k + rank)
    return fused
 
def query_documents(query_text, allowed_file_ids=None):
    """
    Retrieves documents with Automatic Sync to ensure workers see fresh data.
    """
    global faiss_index, all_metadata
   
    logger.info("🔎 [RAG] query_documents started for query: '%s' (allowed_file_ids: %s)", query_text, allowed_file_ids)
    start_time = time.time()

    # -----------------------------------------------------------
    # CRITICAL: SYNC WORKERS BY RELOADING FROM DISK WITH LOCKS
    # -----------------------------------------------------------
    with index_thread_lock:
        with CrossProcessLock(LOCK_DIR):
            if os.path.exists(INDEX_FILE) and os.path.exists(META_FILE):
                try:
                    disk_index = faiss.read_index(INDEX_FILE)
                    if faiss_index is None or disk_index.ntotal != faiss_index.ntotal:
                        logger.info(f"[SYNC] Updating Memory. Mem: {faiss_index.ntotal if faiss_index else 0} -> Disk: {disk_index.ntotal}")
                        faiss_index = disk_index
                        with open(META_FILE, "rb") as f:
                            all_metadata = pickle.load(f)
                except Exception as e:
                    logger.error(f"[SYNC ERROR] Could not reload index: {e}. Triggering self-healing recovery.")
                    _load_index_from_disk_nolock()
  
    # Safety check: If index is still empty, return nothing
    if not all_metadata or faiss_index is None or faiss_index.ntotal == 0:
        logger.warning("⚠️ [RAG] query_documents failed: RAG Index is empty.")
        return []
   
    query_text_clean = query_text.lower().strip()
    allowed_ids = set(map(str, allowed_file_ids)) if allowed_file_ids else None
 
    # 1. Deep FAISS Search
    query_vec = hf_embeddings._model.encode([query_text_clean], show_progress_bar=False).astype("float32")
    query_vec /= (np.linalg.norm(query_vec, axis=1, keepdims=True) + 1e-12)
   
    search_k = min(FAISS_TOPK, faiss_index.ntotal)
    D, I = faiss_index.search(query_vec, search_k)
   
    faiss_ranked = []
    for idx, score in zip(I[0], D[0]):
        if idx == -1 or idx >= len(all_metadata): continue
        if not allowed_ids or str(all_metadata[idx]["file_id"]) in allowed_ids:
            faiss_ranked.append((int(idx), float(score)))
    logger.info("🎯 [RAG] FAISS search retrieved %d matches (top score: %s)", len(faiss_ranked), faiss_ranked[0][1] if faiss_ranked else "None")
 
    # 2. Deep BM25 Search
    bm25_ranked = []
    if os.path.exists(BM25_FILE):
        try:
            with open(BM25_FILE, "rb") as f: bm25 = pickle.load(f)
            scores = bm25.get_scores(tokenize_text(query_text_clean))
            top_indices = np.argsort(scores)[::-1][:BM25_TOPK]
            for i in top_indices:
                if i < len(all_metadata) and (not allowed_ids or str(all_metadata[i]["file_id"]) in allowed_ids):
                    bm25_ranked.append((int(i), float(scores[i])))
            logger.info("📝 [RAG] BM25 search retrieved %d matches", len(bm25_ranked))
        except Exception as e:
            logger.error(f"[BM25 ERROR] {e}")
 
    # 3. Hybrid Fusion
    fused_scores = rrf_fuse({"faiss": faiss_ranked, "bm25": bm25_ranked}, k=RRF_K)
    top_indices = sorted(fused_scores.items(), key=lambda x: x[1], reverse=True)[:RERANK_CANDIDATES]
   
    candidates = [all_metadata[idx] for idx, _ in top_indices if idx < len(all_metadata)]
    if not candidates:
        logger.warning("⚠️ [RAG] No candidates found after fusion.")
        return []
    logger.info("🔀 [RAG] Hybrid fusion yielded %d candidates for reranking.", len(candidates))
 
    # 4. Reranking
    pairs = [(query_text_clean, c["text"]) for c in candidates]
    scores = RERANKER.predict(pairs)
    ranked_candidates = sorted(zip(candidates, scores), key=lambda x: x[1], reverse=True)
   
    results = [r[0] for r in ranked_candidates[:FINAL_TOPK]]
    logger.info("📊 [RAG] Reranking complete. Top matches:")
    for idx, (c, score) in enumerate(ranked_candidates[:3]):
        logger.info(f"   Match #{idx+1}: File: {c.get('filename')} (ID: {c.get('file_id')}) | Rerank Score: {score:.4f} | Snippet: {c.get('text')[:120]}...")

    duration = time.time() - start_time
    logger.info("✨ [RAG] Query finished in %.3f seconds, returning %d results.", duration, len(results))
    return results

 
def delete_file_data(filename=None, file_id=None):
    global all_metadata, faiss_index
    logger.info(f"🗑️ [RAG] delete_file_data called for filename: {filename}, file_id: {file_id}")
    with index_thread_lock:
        with CrossProcessLock(LOCK_DIR):
            # Sync first (internal load)
            _load_index_from_disk_nolock()
           
            if not all_metadata:
                logger.warning("⚠️ [RAG] Delete failed: No metadata found.")
                return False, "No metadata found."
           
            keep_indices = [i for i, m in enumerate(all_metadata) if not ( (filename and m.get("filename") == filename) or (file_id and str(m.get("file_id")) == str(file_id)) )]
           
            if len(keep_indices) == len(all_metadata):
                logger.warning("⚠️ [RAG] Delete failed: No matching items found in index.")
                return False, "No match found for deletion."
         
            new_index = faiss.IndexFlatL2(faiss_index.d)
            if keep_indices:
                vectors = np.array([faiss_index.reconstruct(i) for i in keep_indices]).astype("float32")
                new_index.add(vectors)
           
            faiss_index = new_index
            all_metadata = [all_metadata[i] for i in keep_indices]
           
            faiss.write_index(faiss_index, INDEX_FILE)
            with open(META_FILE, "wb") as f:
                pickle.dump(all_metadata, f)
            _build_bm25_index_nolock()
            logger.info("✅ [RAG] Successfully deleted file from RAG index. Remaining vectors: %d", faiss_index.ntotal)
            return True, "Successfully deleted data."
 
def reset_index():
    global faiss_index, all_metadata
    logger.info("🗑️ [RAG] Resetting index requested. Purging all files.")
    with index_thread_lock:
        with CrossProcessLock(LOCK_DIR):
            for f in [INDEX_FILE, META_FILE, BM25_FILE, BM25_TOKENS_FILE]:
                if os.path.exists(f):
                    try:
                        os.remove(f)
                    except Exception as e:
                        logger.error(f"❌ [RAG] Failed to delete file {f}: {e}")
            _load_index_from_disk_nolock()
            logger.info("✅ [RAG] RAG index reset successfully.")
