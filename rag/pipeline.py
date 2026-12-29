"""EduPrompt AI 2.0 offline/staging RAG pilot. No production access."""
from __future__ import annotations

import argparse
import io
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass
from pathlib import Path

MODEL = "gemini-embedding-2"
DIMENSIONS = 768
MAX_BYTES = 15 * 1024 * 1024
MAX_PAGES = 150
MAX_CHUNKS = 300
PRODUCTION_REF = "uywwyycftsklxmncognu"
GEMINI_URL = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:embedContent"


class PipelineError(Exception):
    """An error safe to show without disclosing upstream bodies or secrets."""


@dataclass(frozen=True)
class Chunk:
    page_number: int
    chunk_index: int
    content: str


def chunk_pages(pages: list[str], size: int = 1000, overlap: int = 150) -> list[Chunk]:
    if not 0 <= overlap < size or size > 2000:
        raise PipelineError("Invalid chunk size or overlap.")
    chunks = []
    for page, raw in enumerate(pages, 1):
        text = " ".join(raw.split())
        start = 0
        while start < len(text):
            end = min(start + size, len(text))
            if end < len(text):
                boundary = text.rfind(" ", start + size // 2, end)
                if boundary > start + overlap:
                    end = boundary
            content = text[start:end].strip()
            if content:
                chunks.append(Chunk(page, len(chunks), content))
                if len(chunks) > MAX_CHUNKS:
                    raise PipelineError("Too many chunks for the pilot.")
            if end == len(text):
                break
            start = end - overlap
    if not chunks:
        raise PipelineError("No extractable text; OCR is not implemented.")
    return chunks


def extract_pdf(pdf: bytes) -> tuple[int, list[Chunk]]:
    from pypdf import PdfReader
    if not pdf.startswith(b"%PDF-") or len(pdf) > MAX_BYTES:
        raise PipelineError("Expected a PDF at most 15 MiB.")
    try:
        reader = PdfReader(io.BytesIO(pdf), strict=False)
        if reader.is_encrypted:
            raise PipelineError("Encrypted PDFs are not supported.")
        if not 1 <= len(reader.pages) <= MAX_PAGES:
            raise PipelineError("PDF page count is outside the pilot limit.")
        pages = [p.extract_text() or "" for p in reader.pages]
    except PipelineError:
        raise
    except Exception:
        raise PipelineError("PDF extraction failed.") from None
    return len(pages), chunk_pages(pages)


def read_pdf(path: Path) -> bytes:
    with path.open("rb") as file:
        return file.read(MAX_BYTES + 1)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request(url: str, *, headers: dict, body: dict | None = None,
            max_bytes: int = 2 * 1024 * 1024, retries: int = 0) -> bytes:
    data = json.dumps(body, allow_nan=False).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers)
    opener = urllib.request.build_opener(NoRedirect())
    for attempt in range(retries + 1):
        try:
            with opener.open(req, timeout=30) as response:
                value = response.read(max_bytes + 1)
                if len(value) > max_bytes:
                    raise PipelineError("Upstream response exceeded the pilot limit.")
                return value
        except urllib.error.HTTPError as exc:
            code = exc.code
            exc.close()
            if code not in (429, 500, 502, 503, 504) or attempt == retries:
                raise PipelineError(f"Upstream HTTP {code}; check credentials, quota or availability.") from None
        except (urllib.error.URLError, TimeoutError, OSError):
            if attempt == retries:
                raise PipelineError("Upstream connection failed; check network access.") from None
        time.sleep(2 ** attempt)
    raise AssertionError("unreachable")


def json_response(raw: bytes):
    try:
        return json.loads(raw)
    except (ValueError, UnicodeError):
        raise PipelineError("Upstream returned invalid JSON.") from None


def checked_vector(values) -> list[float]:
    if not isinstance(values, list) or len(values) != DIMENSIONS:
        raise PipelineError(f"Expected exactly {DIMENSIONS} embedding values.")
    try:
        if any(type(x) not in (int, float) or not math.isfinite(x) for x in values):
            raise PipelineError("Embedding contains a non-finite or non-numeric value.")
        norm = math.hypot(*values)
    except OverflowError:
        raise PipelineError("Embedding contains an out-of-range number.") from None
    if not math.isfinite(norm) or norm <= 0:
        raise PipelineError("Embedding has invalid norm.")
    return [float(x / norm) for x in values]


class Gemini:
    def __init__(self, api_key: str, transport=request):
        if not api_key.strip():
            raise PipelineError("Set GEMINI_API_KEY in your local environment.")
        self.api_key = api_key
        self.transport = transport

    def embed(self, text: str) -> list[float]:
        if not text.strip():
            raise PipelineError("Cannot embed empty text.")
        raw = self.transport(
            GEMINI_URL,
            headers={"Content-Type": "application/json", "x-goog-api-key": self.api_key},
            body={"model": f"models/{MODEL}", "content": {"parts": [{"text": text}]},
                  "outputDimensionality": DIMENSIONS},
            retries=2,
        )
        response = json_response(raw)
        try:
            values = response["embedding"]["values"]
        except (KeyError, TypeError):
            raise PipelineError("Gemini returned no embedding.") from None
        return checked_vector(values)

    def document(self, chunk: Chunk, title: str) -> list[float]:
        return self.embed(f"title: {title[:200] or 'none'} | text: {chunk.content}")

    def query(self, question: str) -> list[float]:
        if not question.strip() or len(question) > 2000:
            raise PipelineError("Question must contain 1–2000 characters.")
        return self.embed(f"task: question answering | query: {question.strip()}")


def embed_chunks(chunks: list[Chunk], title: str, gemini: Gemini) -> list[dict]:
    # Separate request per chunk: Embedding 2 aggregates parts within one input.
    return [{"page_number": c.page_number, "chunk_index": c.chunk_index,
             "content": c.content, "embedding": gemini.document(c, title)}
            for c in chunks]


def local_search(rows: list[dict], vector: list[float], count: int = 5) -> list[dict]:
    q = checked_vector(vector)
    scored = [{"page_number": row["page_number"], "chunk_index": row["chunk_index"],
               "similarity": math.fsum(a * b for a, b in zip(q, checked_vector(row["embedding"])))}
              for row in rows]
    return sorted(scored, key=lambda r: (-r["similarity"], r["chunk_index"]))[:count]


def staging_url(project_ref: str, url: str) -> str:
    if project_ref == "local-eduprompt":
        if url != "http://127.0.0.1:54321":
            raise PipelineError("Local preview must use the exact loopback API URL.")
        return url
    if not re.fullmatch(r"[a-z0-9]{20}", project_ref) or project_ref == PRODUCTION_REF:
        raise PipelineError("Set a separate staging project ref; production is forbidden.")
    expected = f"https://{project_ref}.supabase.co"
    if url.rstrip("/") != expected:
        raise PipelineError("Staging URL must exactly match the separate project ref.")
    return expected


def valid_uuid(value: str) -> str:
    try:
        return str(uuid.UUID(value))
    except (ValueError, AttributeError, TypeError):
        raise PipelineError("Document and owner IDs must be UUIDs.") from None


class Staging:
    """Trusted operator only; never expose this service role key to a browser."""
    def __init__(self, ref: str, url: str, service_key: str, transport=request):
        self.url = staging_url(ref, url)
        if not service_key.strip():
            raise PipelineError("Set RAG_STAGING_SERVICE_ROLE_KEY locally.")
        # Legacy service_role JWT uses Bearer; use only a staging project key.
        self.headers = {"apikey": service_key, "Authorization": f"Bearer {service_key}",
                        "Content-Type": "application/json"}
        self.transport = transport

    def get_pdf(self, document_id: str, owner_id: str) -> tuple[dict, bytes]:
        document_id, owner_id = valid_uuid(document_id), valid_uuid(owner_id)
        params = urllib.parse.urlencode({
            "id": f"eq.{document_id}", "user_id": f"eq.{owner_id}",
            "select": "id,user_id,file_name,storage_path,mime_type,size_bytes",
        })
        docs = json_response(self.transport(self.url + "/rest/v1/documents?" + params,
                                            headers=self.headers))
        if not isinstance(docs, list) or len(docs) != 1:
            raise PipelineError("Staging document not found for that owner.")
        doc = docs[0]
        if doc.get("id") != document_id or doc.get("user_id") != owner_id:
            raise PipelineError("Document ownership check failed.")
        path = doc.get("storage_path") or ""
        if not path.startswith(owner_id + "/") or any(p in ("", ".", "..") for p in path.split("/")):
            raise PipelineError("Unexpected storage path.")
        if doc.get("mime_type") != "application/pdf" or (doc.get("size_bytes") or 0) > MAX_BYTES:
            raise PipelineError("Staging document is not a supported PDF.")
        encoded_path = urllib.parse.quote(path, safe="/")
        pdf = self.transport(self.url + "/storage/v1/object/authenticated/study-documents/" + encoded_path,
                             headers=self.headers, max_bytes=MAX_BYTES)
        return doc, pdf

    def replace(self, doc: dict, rows: list[dict]) -> int:
        result = json_response(self.transport(self.url + "/rest/v1/rpc/rag_replace_chunks_v1",
            headers=self.headers, body={"p_document_id": doc["id"], "p_owner_id": doc["user_id"],
            "p_storage_path": doc["storage_path"], "p_chunks": rows}))
        if type(result) is not int or result != len(rows):
            raise PipelineError("Database did not acknowledge all chunks.")
        return result

    def search(self, document_id: str, owner_id: str, vector: list[float]) -> list[dict]:
        # PostgREST accepts pgvector input as its bracketed text form.
        result = json_response(self.transport(self.url + "/rest/v1/rpc/rag_match_chunks_v1",
            headers=self.headers, body={"p_document_id": valid_uuid(document_id),
            "p_owner_id": valid_uuid(owner_id),
            "p_query": json.dumps(checked_vector(vector)), "p_limit": 5}))
        if not isinstance(result, list):
            raise PipelineError("Unexpected search response.")
        return result


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    inspect = sub.add_parser("inspect", help="Extract and count local PDF chunks; no network")
    inspect.add_argument("pdf", type=Path)
    sub.add_parser("probe", help="One real Gemini API embedding request using synthetic text")
    local = sub.add_parser("local-search", help="Embed local PDF and search in memory (sends text to Gemini)")
    local.add_argument("pdf", type=Path)
    local.add_argument("--question", required=True)
    for name in ("stage-index", "stage-search"):
        cmd = sub.add_parser(name, help="Separate staging project only")
        cmd.add_argument("--document-id", required=True)
        cmd.add_argument("--owner-id", required=True)
        if name == "stage-search":
            cmd.add_argument("--question", required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "inspect":
            pages, chunks = extract_pdf(read_pdf(args.pdf))
            result = {"pages": pages, "text_pages": len({c.page_number for c in chunks}),
                      "chunks": len(chunks), "max_chunk_chars": max(len(c.content) for c in chunks)}
        else:
            gemini = Gemini(os.getenv("GEMINI_API_KEY", ""))
            if args.command == "probe":
                vector = gemini.query("What is a binary tree?")
                result = {"model": MODEL, "dimensions": len(vector), "norm": math.hypot(*vector)}
            elif args.command == "local-search":
                pages, chunks = extract_pdf(read_pdf(args.pdf))
                rows = embed_chunks(chunks, args.pdf.stem, gemini)
                result = {"model": MODEL, "dimensions": DIMENSIONS, "pages": pages,
                          "chunks": len(rows), "matches": local_search(rows, gemini.query(args.question))}
            else:
                stage = Staging(os.getenv("RAG_STAGING_PROJECT_REF", ""),
                                os.getenv("RAG_STAGING_SUPABASE_URL", ""),
                                os.getenv("RAG_STAGING_SERVICE_ROLE_KEY", ""))
                if args.command == "stage-index":
                    doc, pdf = stage.get_pdf(args.document_id, args.owner_id)
                    pages, chunks = extract_pdf(pdf)
                    rows = embed_chunks(chunks, doc["file_name"], gemini)
                    result = {"model": MODEL, "dimensions": DIMENSIONS, "pages": pages,
                              "stored_chunks": stage.replace(doc, rows)}
                else:
                    matches = stage.search(args.document_id, args.owner_id, gemini.query(args.question))
                    result = {"matches": matches}
        print(json.dumps(result, indent=2, allow_nan=False))
        return 0
    except (PipelineError, OSError) as exc:
        # Avoid printing potentially sensitive paths or upstream payloads.
        print(str(exc) if isinstance(exc, PipelineError) else "Local file access failed.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
