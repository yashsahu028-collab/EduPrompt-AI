"""Export a real local Gemini embedding run for private Supabase pilot import."""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import math
import os
import re
import sys
import uuid
from pathlib import Path

from pipeline import (DIMENSIONS, MODEL, Gemini, PipelineError, checked_vector,
                      embed_chunks, extract_pdf, read_pdf)

VERSION = 1
SYNTHETIC_MODEL = "synthetic-test-v1"
MAX_PILOT_CHUNKS = 60
MAX_PAYLOAD_BYTES = 1_200_000


def require(condition, message):
    if not condition:
        raise PipelineError(message)


def finite_unit_vector(values):
    # Reuse the pipeline's dimension, finite-number and nonzero checks;
    # separately require the submitted vector to be near unit length.
    checked_vector(values)
    require(abs(math.hypot(*values) - 1) < 0.001, "Vector is not normalized.")
    return values


def validate_payload(payload, *, allow_synthetic=False):
    expected = {"format_version", "run_id", "model", "source_sha256", "page_count",
                "chunk_count", "question", "query_embedding", "chunks"}
    require(isinstance(payload, dict) and set(payload) == expected, "Invalid payload fields.")
    require(type(payload["format_version"]) is int and payload["format_version"] == VERSION,
            "Unsupported payload version.")
    try:
        run_id = str(uuid.UUID(payload["run_id"]))
    except (ValueError, TypeError, AttributeError):
        raise PipelineError("Invalid run ID.") from None
    require(run_id == payload["run_id"], "Run ID must be a canonical UUID.")
    models = {MODEL, SYNTHETIC_MODEL} if allow_synthetic else {MODEL}
    require(isinstance(payload["model"], str) and payload["model"] in models,
            "Unexpected model.")
    require(isinstance(payload["source_sha256"], str) and
            re.fullmatch(r"[0-9a-f]{64}", payload["source_sha256"]), "Invalid PDF fingerprint.")
    pages = payload["page_count"]
    count = payload["chunk_count"]
    question = payload["question"]
    chunks = payload["chunks"]
    require(type(pages) is int and 1 <= pages <= 150, "Invalid page count.")
    require(type(count) is int and 1 <= count <= MAX_PILOT_CHUNKS, "Invalid chunk count.")
    require(isinstance(question, str) and 1 <= len(question.strip()) <= 2000
            and "\x00" not in question, "Invalid question.")
    require(isinstance(chunks, list) and len(chunks) == count, "Incorrect chunk count.")
    finite_unit_vector(payload["query_embedding"])
    for i, chunk in enumerate(chunks):
        require(isinstance(chunk, dict) and set(chunk) ==
                {"chunk_index", "page_number", "content", "embedding"}, "Invalid chunk fields.")
        require(type(chunk["chunk_index"]) is int and chunk["chunk_index"] == i,
                "Chunk indices must be consecutive and unique.")
        require(type(chunk["page_number"]) is int and 1 <= chunk["page_number"] <= pages,
                "Chunk page number is outside the document.")
        require(isinstance(chunk["content"], str) and 1 <= len(chunk["content"].strip()) <= 2000
                and "\x00" not in chunk["content"], "Invalid chunk text.")
        finite_unit_vector(chunk["embedding"])
    return payload


def encoded_payload(payload, *, allow_synthetic=False):
    validate_payload(payload, allow_synthetic=allow_synthetic)
    raw = json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")
    require(len(raw) <= MAX_PAYLOAD_BYTES, "Payload exceeds the pilot size limit.")
    return raw


def compact_vector(values):
    # pgvector stores float32. Nine significant digits preserve float32 precision.
    return finite_unit_vector([float(format(x, ".9g")) for x in checked_vector(values)])


def export_pdf(pdf: Path, question: str, gemini: Gemini):
    question = question.strip()
    require(1 <= len(question) <= 2000 and "\x00" not in question, "Invalid question.")
    raw = read_pdf(pdf)
    pages, chunks = extract_pdf(raw)
    require(len(chunks) <= MAX_PILOT_CHUNKS, "Pilot supports up to 60 chunks per run.")
    require(all("\x00" not in c.content for c in chunks), "PDF has invalid text characters.")
    rows = embed_chunks(chunks, pdf.stem, gemini)
    for row in rows:
        row["embedding"] = compact_vector(row["embedding"])
    return validate_payload({
        "format_version": VERSION,
        "run_id": str(uuid.uuid4()),
        "model": MODEL,
        "source_sha256": hashlib.sha256(raw).hexdigest(),
        "page_count": pages,
        "chunk_count": len(rows),
        "question": question,
        "query_embedding": compact_vector(gemini.query(question)),
        "chunks": rows,
    })


def build_import_sql(payload, *, allow_synthetic=False):
    # All user-provided strings/vectors are encoded, never interpolated as SQL text.
    # This script only writes to the private rag_dev schema. No production table,
    # API token, function, service key, or document owner ID is needed.
    encoded = base64.b64encode(encoded_payload(payload, allow_synthetic=allow_synthetic)).decode("ascii")
    run_id = payload["run_id"]  # validated canonical UUID
    return f"""begin;
do $pilot$
declare
    p jsonb := convert_from(decode('{encoded}', 'base64'), 'UTF8')::jsonb;
    inserted integer;
begin
    insert into rag_dev.embedding_runs
      (run_id, model, source_sha256, page_count, chunk_count, question, query_embedding)
    values ((p->>'run_id')::uuid, p->>'model', p->>'source_sha256',
      (p->>'page_count')::integer, (p->>'chunk_count')::integer, p->>'question',
      (p->'query_embedding')::text::extensions.vector(768));
    insert into rag_dev.embedding_chunks
      (run_id, chunk_index, page_number, content, embedding)
    select (p->>'run_id')::uuid, (c->>'chunk_index')::integer, (c->>'page_number')::integer,
      c->>'content', (c->'embedding')::text::extensions.vector(768)
    from jsonb_array_elements(p->'chunks') as t(c);
    get diagnostics inserted = row_count;
    if inserted <> (p->>'chunk_count')::integer then
      raise exception 'Incomplete isolated pilot import';
    end if;
end;
$pilot$;
select r.run_id, r.model, r.page_count, r.chunk_count as expected_chunks,
       (select count(*) from rag_dev.embedding_chunks c where c.run_id=r.run_id) as stored_chunks,
       (select min(extensions.vector_dims(c.embedding)) from rag_dev.embedding_chunks c where c.run_id=r.run_id) as dimensions,
       (select jsonb_agg(to_jsonb(m) order by m.similarity desc, m.chunk_index)
        from (select c.page_number, c.chunk_index,
                     1-(c.embedding operator(extensions.<=>) r.query_embedding) as similarity
              from rag_dev.embedding_chunks c where c.run_id=r.run_id
              order by c.embedding operator(extensions.<=>) r.query_embedding, c.chunk_index
              limit 5) m) as matches
from rag_dev.embedding_runs r where r.run_id='{run_id}'::uuid;
commit;
"""


def write_private(path: Path, raw: bytes):
    # Exclusive create, no accidental overwrite; owner-only mode on Unix.
    fd = os.open(path.expanduser(), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(raw)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--question", required=True)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args(argv)
    try:
        target = args.output.expanduser()
        require(target.suffix.lower() == ".json", "Output must be a JSON file.")
        require(not target.exists(), "Output exists; choose a new filename.")
        payload = export_pdf(args.pdf, args.question, Gemini(os.getenv("GEMINI_API_KEY", "")))
        write_private(target, encoded_payload(payload))
        print(json.dumps({"run_id": payload["run_id"], "model": MODEL, "dimensions": DIMENSIONS,
                          "pages": payload["page_count"], "chunks": payload["chunk_count"],
                          "file": str(target)}, indent=2))
        return 0
    except (PipelineError, OSError) as exc:
        print(str(exc) if isinstance(exc, PipelineError) else "File access failed.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
