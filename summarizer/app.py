from flask import Flask, request, jsonify
from flask_cors import CORS
from werkzeug.utils import secure_filename
import traceback
import os
import pickle
import json
import re
import logging
from collections import defaultdict

from RAG_code import process_documents, query_documents, delete_file_data, META_FILE
from azure_openai import get_completion_from_messages
from prompt import SYSTEM_MESSAGE
app = Flask(__name__)

# --- Configuration & CORS -----
origins = os.getenv("Frontend_port", "*")
Backend_port = os.getenv("Backend_port", 5000)
Host = os.getenv("Backend_Host", "0.0.0.0") 

CORS(app,
     resources={r"/*": {"origins": origins}},
     supports_credentials=True,
     allow_headers=["Authorization", "Content-Type", "x-access-tokens"],
     methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"]
    )

app.config['SECRET_KEY'] = 'JMZO$1VST7321MPOH@'
UPLOAD_DIR = "./storage/RAG"
os.makedirs(UPLOAD_DIR, exist_ok=True)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(message)s"
)

# ---------------------------- Routes ----------------------------njdvnjvnjk
chunk_buffers = defaultdict(lambda: {
    "chunks": {},
    "total": None,
    "filename": None
})
rag_status = {}

@app.route("/rag/upload", methods=["POST"])
def upload_and_index_files():
    logging.info("📥 /rag/upload API HIT")
    
    if "document" not in request.files:
        logging.error("❌ No file in request")
        return jsonify({"error": "No files provided"}), 400
    
    file_id = request.form.get("file_id")
    chunk_index_val = request.form.get("chunkIndex")
    
    try:
        chunk_index = int(chunk_index_val) if chunk_index_val is not None else 0
    except ValueError:
        chunk_index = 0

    logging.info(f"📄 file_id: {file_id}, chunkIndex: {chunk_index}")

    files = request.files.getlist("document")

    # 🔥 INIT STATUS OBJECT ONLY ON FIRST CHUNK OR IF NOT YET PRESENT
    if chunk_index == 0 or file_id not in rag_status:
        rag_status[file_id] = {
            "status": "processing",
            "total_chunks": 0,
            "processed_chunks": 0,
            "failed_chunks": 0,
            "error": None
        }

    try:
        for uploaded_file in files:
            filename = uploaded_file.filename
            logging.info(f"📤 Processing file: {filename}")

            file_bytes = uploaded_file.read()

            # 🔥 DIRECT PROCESS (NO THREAD)
            process_documents(filename, file_bytes, str(file_id), rag_status)

        # 🔥 FINAL STATUS SET (Preserve failure if already failed in any chunk)
        if rag_status[file_id]["status"] != "failed":
            rag_status[file_id]["status"] = "completed"

        logging.info(f"✅ RAG completed for file_id: {file_id}. Status: {rag_status[file_id]['status']}")

        return jsonify({
            "status": rag_status[file_id]["status"],
            "total_chunks": rag_status[file_id]["total_chunks"],
            "processed_chunks": rag_status[file_id]["processed_chunks"],
            "failed_chunks": rag_status[file_id]["failed_chunks"],
            "error": rag_status[file_id]["error"]
        }), 200

    except Exception as e:
        logging.error(f"❌ RAG failed: {str(e)}")

        rag_status[file_id]["status"] = "failed"
        rag_status[file_id]["error"] = str(e)

        return jsonify({
            "status": "failed",
            "error": str(e)
        }), 500

STOPWORDS = {"a", "an", "the", "in", "on", "of", "to", "for", "by", "is", "at", "and", "or"}

def clean_text_simple(text: str) -> str:
    """Normalize text for basic keyword matching."""
    if not text:
        return ""
    text = text.lower()
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text

def normalize_filename_simple(name: str) -> str:
    if not name:
        return ""
    # Strip extension (e.g. .pdf, .docx)
    name = re.sub(r"\.[a-zA-Z0-9]+$", "", name)
    # Lowercase and clean special chars/spaces
    name = name.lower().strip()
    name = re.sub(r"[_\-\s]+", " ", name)
    return name.strip()

# @app.route("/rag/search", methods=["POST"])
# def search():
#     """
#     Search endpoint to find filenames based on keyword matches.
#     This helps identify which files are available before querying the RAG.
#     """
#     data = request.get_json()

#     if not data or "question" not in data:
#         return jsonify({"error": "Missing 'question' in request"}), 400

#     query = clean_text_simple(data["question"])
#     if not query:
#         return jsonify({"document": []})

#     keywords = [kw for kw in query.split() if kw not in STOPWORDS and len(kw) > 1]
#     file_set = set()

#     try:
#         # Load the same metadata used by the RAG
#         if not os.path.exists(META_FILE):
#              return jsonify({"document": []})
             
#         with open(META_FILE, "rb") as f:
#             metadata_list = pickle.load(f)

#         for item in metadata_list:
#             filename = clean_text_simple(item.get("filename", ""))
#             content = clean_text_simple(item.get("text", ""))

#             # Direct match check
#             if query in filename or query in content:
#                 file_set.add(item.get("filename"))
#                 continue

#             # Keyword-based check
#             for kw in keywords:
#                 pattern = r"\b" + re.escape(kw) + r"\b"
#                 if re.search(pattern, filename) or re.search(pattern, content):
#                     file_set.add(item.get("filename"))
#                     break

#         return jsonify({"document": list(file_set)})

#     except Exception as e:
#         print(f"[SEARCH ERROR]: {str(e)}")
#         return jsonify({"error": str(e)}), 500

@app.route("/rag/search", methods=["POST"])
def search():
    data = request.get_json()
    if not data or "question" not in data:
        return jsonify({"error": "Missing 'question'"}), 400
 
    # User se 'filter' mangte hain, default 'and' rakhte hain
    search_logic = data.get("filter", "and").lower()
    query_text = data["question"].lower().strip()
   
    # Keywords nikalna
    keywords = [kw for kw in query_text.split() if kw not in STOPWORDS and len(kw) > 1]
 
    if not keywords:
        return jsonify({"document": []})
 
    try:
        if not os.path.exists(META_FILE):
             return jsonify({"document": [], "error": "Metadata file missing"})
             
        with open(META_FILE, "rb") as f:
            metadata_list = pickle.load(f)
 
        # 1. Chunks ko file_id ke hisab se group karna (Full context ke liye)
        document_map = {}
        for item in metadata_list:
            f_id = str(item.get("file_id", "unknown"))
            f_name = item.get("filename", "unknown")
            text_content = str(item.get("text", "")).lower()
 
            if f_id not in document_map:
                document_map[f_id] = {"filename": f_name, "full_text": ""}
           
            document_map[f_id]["full_text"] += " " + text_content
 
        # 2. Match Logic apply karna
        matched_filenames = []
        for f_id, doc_data in document_map.items():
            combined_text = doc_data["full_text"]
           
            if search_logic == "and":
                # AND: Saare keywords hone chahiye
                is_match = all(kw in combined_text for kw in keywords)
            else:
                # OR: Koi bhi ek keyword mil jaye
                is_match = any(kw in combined_text for kw in keywords)
           
            if is_match:
                matched_filenames.append(doc_data["filename"])
 
        return jsonify({
            "document": list(set(matched_filenames)),
            "applied_filter": search_logic,
            "search_terms": keywords,
            "stats": {
                "total_chunks": len(metadata_list),
                "total_unique_files": len(document_map)
            }
        })
 
    except Exception as e:
        return jsonify({"error": str(e)}), 500
 
@app.route('/rag/generate-query', methods=['POST'])
def generate_query():
    """Generates AI response using the robust hybrid search results."""
    data = request.get_json()
    user_message = data.get('question')
    file_ids = data.get("file_ids")  # List of IDs or None

    if not user_message:
        return jsonify({"error": "User message is empty"}), 400

    try:
        # 1. Retrieve context using the new query_documents
        # This now includes deeper Top-K search and Reranking
        rag_results = query_documents(user_message, allowed_file_ids=file_ids)
        
        # 2. Handle empty RAG results defensively
        if not rag_results:
            return jsonify({
                "message": "I couldn't find any relevant information in the selected documents. Please try a different query or check your file selection.",
                "document": [],
                "RAG Response": []
            }), 200

        # 3. Format context for the LLM
        # We combine chunks while keeping track of source filenames
        context_text = "\n---\n".join([f"[Source: {res['filename']}] {res['text']}" for res in rag_results])
        
        # 4. Prepare System Prompt
        formatted_system_message = SYSTEM_MESSAGE.format(
            rag=context_text
        )

        # 5. Call LLM
        ai_response = get_completion_from_messages(formatted_system_message, user_message)

        if not ai_response:
            return jsonify({"error": "The AI service returned an empty response."}), 500

        # 6. Parse JSON from AI response
        try:
            start_idx = ai_response.find("{")
            end_idx = ai_response.rfind("}")
            
            if start_idx != -1 and end_idx != -1:
                json_str = ai_response[start_idx:end_idx + 1]
                parsed_json = json.loads(json_str)
                message = parsed_json.get("message", ai_response)
                files_from_ai = parsed_json.get("File", [])
            else:
                # Fallback if AI didn't return valid JSON
                message = ai_response.strip()
                files_from_ai = list(set([res['filename'] for res in rag_results]))

            # Map files_from_ai to exact database filenames from rag_results
            resolved_files = set()
            rag_filenames = {res['filename'] for res in rag_results}
            
            for f_ai in files_from_ai:
                f_ai_norm = normalize_filename_simple(f_ai)
                matched = False
                for r_fn in rag_filenames:
                    if normalize_filename_simple(r_fn) == f_ai_norm:
                        resolved_files.add(r_fn)
                        matched = True
                        break
                if not matched:
                    # Try substring matching as a secondary fallback
                    for r_fn in rag_filenames:
                        r_fn_norm = normalize_filename_simple(r_fn)
                        if f_ai_norm in r_fn_norm or r_fn_norm in f_ai_norm:
                            resolved_files.add(r_fn)
                            break
            
            # If resolved_files is empty but we have RAG results, fallback to all RAG source files
            if not resolved_files and rag_results:
                resolved_files = {res['filename'] for res in rag_results}

            return jsonify({
                "message": message,
                "document": list(resolved_files),
                "RAG Response": rag_results, # Useful for debugging in your logs
                "used_file_ids": file_ids or "ALL"
            })

        except json.JSONDecodeError:
            fallback_files = list(set([res['filename'] for res in rag_results]))
            return jsonify({
                "message": ai_response.strip(),
                "document": fallback_files,
                "warning": "Non-JSON response from AI"
            })

    except Exception as e:
        print(f"[CRITICAL ERROR]: {str(e)}")
        print(traceback.format_exc())
        return jsonify({"error": "An unexpected error occurred during query generation.", "details": str(e)}), 500


@app.route("/rag/delete", methods=["POST"])
def delete_file():
    """Removes file data from FAISS, metadata, and disk."""
    data = request.get_json()
    filename = data.get("filename")
    file_id = data.get("file_id")

    if not filename and not file_id:
        return jsonify({"error": "Missing filename or file_id"}), 400

    try:
        success, msg = delete_file_data(filename=filename, file_id=file_id)
        if success:
            # Also clean up disk if filename was provided
            if filename:
                file_path = os.path.join(UPLOAD_DIR, secure_filename(filename))
                if os.path.exists(file_path):
                    os.remove(file_path)
            return jsonify({"message": f"Success: {msg}"}), 200
        else:
            return jsonify({"error": f"Failed: {msg}"}), 404
    except Exception as e:
        return jsonify({"error": str(e)}), 500

if __name__ == '__main__':
    # Use environment variable for port to match your config
    app.run(debug=True, use_reloader=False, port=int(Backend_port), host=Host)
 