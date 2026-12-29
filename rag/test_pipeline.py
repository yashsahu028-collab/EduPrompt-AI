"""Deterministic tests: no Gemini quota use, no external database access."""
import json
import math
import unittest
import uuid
from unittest.mock import Mock, patch

import pipeline as p

A = str(uuid.uuid4())
D = str(uuid.uuid4())
REF = "a" * 20
URL = "https://" + REF + ".supabase.co"


def response(values):
    return json.dumps({"embedding": {"values": values}}).encode()


def vector(index=0):
    v = [0.0] * p.DIMENSIONS
    v[index] = 1.0
    return v


class TestPipeline(unittest.TestCase):
    def test_local_preview_url_is_explicit_and_loopback_only(self):
        self.assertEqual(p.staging_url("local-eduprompt", "http://127.0.0.1:54321"), "http://127.0.0.1:54321")
        for url in ("https://uywwyycftsklxmncognu.supabase.co", "http://localhost:54321", "http://127.0.0.1:8000", URL):
            with self.assertRaises(p.PipelineError):
                p.staging_url("local-eduprompt", url)

    def test_page_aware_chunks(self):
        chunks = p.chunk_pages(["alpha " * 400, "", "beta " * 250])
        self.assertEqual([c.chunk_index for c in chunks], list(range(len(chunks))))
        self.assertEqual({c.page_number for c in chunks}, {1, 3})
        self.assertTrue(all(0 < len(c.content) <= 1000 for c in chunks))
        self.assertTrue(all("beta" not in c.content for c in chunks if c.page_number == 1))

    def test_empty_and_bad_pdf(self):
        with self.assertRaises(p.PipelineError):
            p.chunk_pages([" ", ""])
        with self.assertRaises(p.PipelineError):
            p.extract_pdf(b"not a pdf")

    def test_chunk_limits(self):
        with self.assertRaises(p.PipelineError):
            p.chunk_pages(["x" * 4000], size=10, overlap=9)
        with self.assertRaises(p.PipelineError):
            p.chunk_pages(["x"], size=10, overlap=10)

    def test_overlap_and_hard_split(self):
        chunks = p.chunk_pages(["0123456789ABCDEFGHIJ"], size=10, overlap=3)
        self.assertEqual(chunks[0].content, "0123456789")
        self.assertEqual(chunks[1].content[:3], "789")

    def test_exact_api_contract(self):
        send = Mock(return_value=response([2.0] * 768))
        g = p.Gemini("test-key", send)
        v = g.document(p.Chunk(1, 0, "queue operations"), "DSA")
        self.assertEqual(len(v), 768)
        self.assertAlmostEqual(math.hypot(*v), 1)
        args, kw = send.call_args
        self.assertEqual(args[0], p.GEMINI_URL)
        self.assertEqual(kw["body"]["outputDimensionality"], 768)
        self.assertEqual(kw["body"]["content"]["parts"], [{"text": "title: DSA | text: queue operations"}])
        self.assertNotIn("taskType", kw["body"])
        self.assertEqual(kw["headers"]["x-goog-api-key"], "test-key")
        self.assertNotIn("test-key", args[0])
        g.query("How does a queue work?")
        self.assertEqual(send.call_args.kwargs["body"]["content"]["parts"],
                         [{"text": "task: question answering | query: How does a queue work?"}])

    def test_wrong_vector_shapes(self):
        for values in ([1.0], [0.0]*768, [float("nan")]*768, ["1"]*768, [True]*768,
                       [float("inf")]*768, [10**400]*768):
            with self.subTest(values=str(values[:1])):
                with self.assertRaises(p.PipelineError):
                    p.checked_vector(values)

    def test_missing_response_and_key(self):
        with self.assertRaises(p.PipelineError):
            p.Gemini("")
        with self.assertRaises(p.PipelineError):
            p.Gemini("mock", Mock(return_value=b"{}")).query("question")
        with self.assertRaises(p.PipelineError):
            p.Gemini("mock", Mock()).query(" ")

    def test_separate_calls_and_cosine_order(self):
        send = Mock(side_effect=[response(vector(0)), response(vector(1)), response(vector(1))])
        g = p.Gemini("mock", send)
        chunks = [p.Chunk(1, 0, "stack"), p.Chunk(2, 1, "tree")]
        rows = p.embed_chunks(chunks, "DSA", g)
        matches = p.local_search(rows, g.query("tree"))
        self.assertEqual(send.call_count, 3)
        self.assertEqual(matches[0]["page_number"], 2)
        self.assertAlmostEqual(matches[0]["similarity"], 1)
        self.assertAlmostEqual(matches[1]["similarity"], 0)

    def test_no_persist_on_partial_embedding_failure(self):
        g = p.Gemini("mock", Mock(side_effect=[response(vector()), p.PipelineError("quota")]))
        stage = Mock()
        with self.assertRaises(p.PipelineError):
            rows = p.embed_chunks([p.Chunk(1, 0, "a"), p.Chunk(2, 1, "b")], "DSA", g)
            stage.replace({}, rows)
        stage.replace.assert_not_called()

    def test_staging_guards(self):
        with self.assertRaises(p.PipelineError):
            p.Staging(p.PRODUCTION_REF, f"https://{p.PRODUCTION_REF}.supabase.co", "mock")
        with self.assertRaises(p.PipelineError):
            p.Staging(REF, f"https://{p.PRODUCTION_REF}.supabase.co", "mock")
        with self.assertRaises(p.PipelineError):
            p.Staging(REF, URL + ".evil.example", "mock")
        with self.assertRaises(p.PipelineError):
            p.Staging(REF, "http://" + REF + ".supabase.co", "mock")
        with self.assertRaises(p.PipelineError):
            p.Staging(REF, URL, "")

    def test_staging_owned_pdf_and_rpc(self):
        doc = {"id": D, "user_id": A, "storage_path": A + "/lecture notes.pdf",
               "mime_type": "application/pdf", "file_name": "lecture notes.pdf", "size_bytes": 10}
        send = Mock(side_effect=[json.dumps([doc]).encode(), b"%PDF-test", b"1", b"[]"])
        db = p.Staging(REF, URL, "mock", send)
        returned, raw = db.get_pdf(D, A)
        self.assertEqual(raw, b"%PDF-test")
        self.assertIn("lecture%20notes.pdf", send.call_args.args[0])
        self.assertIn("user_id=eq.", send.call_args_list[0].args[0])
        rows = [{"chunk_index": 0, "page_number": 1, "content": "stack", "embedding": vector()}]
        self.assertEqual(db.replace(returned, rows), 1)
        self.assertEqual(send.call_args.kwargs["body"]["p_owner_id"], A)
        self.assertEqual(send.call_args.kwargs["body"]["p_storage_path"], doc["storage_path"])
        self.assertEqual(db.search(D, A, vector()), [])
        self.assertEqual(len(json.loads(send.call_args.kwargs["body"]["p_query"])), 768)

    def test_staging_denies_wrong_owner_and_path(self):
        for doc in [{"id": D, "user_id": str(uuid.uuid4())},
                    {"id": D, "user_id": A, "storage_path": A + "/../x.pdf"}]:
            send = Mock(return_value=json.dumps([doc]).encode())
            with self.assertRaises(p.PipelineError):
                p.Staging(REF, URL, "mock", send).get_pdf(D, A)
            self.assertEqual(send.call_count, 1)

    def test_wrong_database_acknowledgment(self):
        send = Mock(return_value=b"0")
        with self.assertRaises(p.PipelineError):
            p.Staging(REF, URL, "mock", send).replace(
                {"id": D, "user_id": A, "storage_path": A + "/x.pdf"}, [{}])

    @patch.dict("os.environ", {"GEMINI_API_KEY": ""})
    def test_probe_missing_key_does_not_call_network(self):
        self.assertEqual(p.main(["probe"]), 1)


if __name__ == "__main__":
    unittest.main()
