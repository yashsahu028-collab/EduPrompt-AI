"""Local tests with synthetic vectors and mocked API calls; no external access."""
import base64
import json
import re
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import Mock, patch

from pipeline import Chunk, DIMENSIONS, Gemini, MODEL, PipelineError
from pilot_export import (SYNTHETIC_MODEL, build_import_sql, compact_vector,
                          encoded_payload, export_pdf, validate_payload, write_private)


def vector(i=0):
    out = [0.0] * DIMENSIONS
    out[i] = 1.0
    return out


def sample(model=MODEL):
    return {"format_version": 1, "run_id": str(uuid.uuid4()), "model": model,
            "source_sha256": "a" * 64, "page_count": 2, "chunk_count": 2,
            "question": "What is a binary tree?", "query_embedding": vector(0),
            "chunks": [{"page_number": 1, "chunk_index": 0, "content": "A binary tree.",
                        "embedding": vector(0)}, {"page_number": 2, "chunk_index": 1,
                        "content": "A queue.", "embedding": vector(1)}]}


class PilotExportTests(unittest.TestCase):
    def test_payload_validation(self):
        self.assertEqual(validate_payload(sample())["chunk_count"], 2)

    def test_invalid_model_rejected(self):
        with self.assertRaises(PipelineError):
            validate_payload(sample(SYNTHETIC_MODEL))
        self.assertEqual(validate_payload(sample(SYNTHETIC_MODEL), allow_synthetic=True)["model"],
                         SYNTHETIC_MODEL)

    def test_invalid_dimensions_rejected(self):
        p = sample()
        p["chunks"][0]["embedding"] = [1]
        with self.assertRaises(PipelineError):
            validate_payload(p)

    def test_nonunit_vector_rejected(self):
        p = sample()
        p["query_embedding"][0] = 2
        with self.assertRaises(PipelineError):
            validate_payload(p)

    def test_invalid_page_and_indices_rejected(self):
        for field, value in (("page_number", 3), ("chunk_index", 1), ("chunk_index", False)):
            p = sample()
            p["chunks"][0][field] = value
            with self.assertRaises(PipelineError):
                validate_payload(p)

    def test_extra_fields_rejected(self):
        p = sample()
        p["api_key"] = "not permitted"
        with self.assertRaises(PipelineError):
            validate_payload(p)

    def test_sql_isolation_and_encoding(self):
        p = sample()
        p["chunks"][0]["content"] = "Example ' $pilot$ ; DROP TABLE public.documents; --"
        sql = build_import_sql(p)
        self.assertNotIn("DROP TABLE public.documents", sql)
        self.assertNotIn("public.", sql)
        self.assertIn("insert into rag_dev.embedding_runs", sql)
        self.assertIn("insert into rag_dev.embedding_chunks", sql)
        raw = base64.b64decode(re.search(r"decode\('([^']+)'", sql).group(1))
        self.assertEqual(json.loads(raw), p)
        self.assertTrue(sql.startswith("begin;"))
        self.assertTrue(sql.rstrip().endswith("commit;"))

    def test_private_file_not_overwritten(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.json"
            write_private(path, encoded_payload(sample()))
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            with self.assertRaises(FileExistsError):
                write_private(path, b"other")

    def test_compact_vector(self):
        self.assertEqual(len(compact_vector([1.0] * DIMENSIONS)), DIMENSIONS)

    @patch("pilot_export.extract_pdf")
    @patch("pilot_export.read_pdf")
    def test_export_flow(self, read, extract):
        read.return_value = b"fake pdf"
        extract.return_value = (2, [Chunk(1, 0, "tree"), Chunk(2, 1, "queue")])
        replies = [json.dumps({"embedding": {"values": vector(i)}}).encode() for i in (0, 1, 0)]
        send = Mock(side_effect=replies)
        run = export_pdf(Path("notes.pdf"), "question", Gemini("test-key", send))
        self.assertEqual(run["chunk_count"], 2)
        self.assertEqual(send.call_count, 3)
        self.assertEqual(run["model"], MODEL)
        self.assertNotIn("test-key", encoded_payload(run).decode())


if __name__ == "__main__":
    unittest.main()
