# Private embedding storage pilot — existing EduPrompt AI project

## Isolation

The existing Supabase database now has a dedicated `rag_dev` schema for
operator-only tests. It is NOT part of the frontend, the existing study-documents
bucket, the public tables, the existing `gemini-ai` Edge Function, or the exposed
API. No public table or function has been modified by this pilot. Both pilot
tables have RLS enabled with no policies; the public, anon, authenticated, and
service_role grants have been revoked. The SQL editor/authorized database
operator can access them. Never expose this schema or put DB or Gemini secrets
in Vite, GitHub, or an exported payload.

- `rag_dev.embedding_runs`: run metadata, model ID, source fingerprint, question,
  768-dimensional query embedding.
- `rag_dev.embedding_chunks`: page/chunk indices, private text and its normalized
  768-dimensional vector; foreign key to its pilot run. Pilot run IDs are not
  student or production document IDs.
- `rag/sql/isolated_pilot.sql`: exact schema applied to the existing project.
  Do **not** rerun it in the existing project; it is a record of the migration.
- `rag/pilot_export.py`: local export and validated SQL import builder;
  does not contact Supabase or write any database directly.
- `rag/test_pilot_export.py`: ten local automated tests for schema-shaped payload
  validation, vector contracts, SQL encoding, private export and mocked API flow.

The earlier staging-only commands remain guarded against the production project.
Do not deploy or apply `rag/sql/staging.sql` to the live database. The isolated
pilot makes no changes to the current application's operation.

## Export one real PDF embedding run

From your existing repository on your Mac:

```zsh
git fetch origin
git switch feature/rag-foundation
git pull --ff-only origin feature/rag-foundation
source rag/.venv/bin/activate
export SSL_CERT_FILE="$(python -m certifi)"
```

If your Gemini key is not already set in this terminal:

```zsh
read -rs 'GEMINI_API_KEY?Gemini API key: '; echo
export GEMINI_API_KEY
```

Use a PDF that you have permission to send to Gemini and store in the private
pilot. For the DSA notes in Downloads:

```zsh
python rag/pilot_export.py "$HOME/Downloads/Unit 1 DSA Notes.pdf" \
  --question "What is a data structure?" \
  --output "$HOME/Downloads/eduprompt-rag-pilot.json"
```

If that file already exists, choose a new output name. The exporter sends
one request for each chunk and one request for the question. The 28-chunk
DSA PDF needs 29 embedding requests. The pilot is capped at 60 chunks
and a 1.2 MB JSON payload. The output contains the extracted material,
vectors, question, model ID, and a random run ID — **not** the Gemini API key.
It is created with owner-only file permissions. Keep it private and never
commit it to GitHub. The generated file is not an application configuration
file. Use only your own approved sample material (not other students' data).

Send the generated JSON file to the trusted operator to validate and import
using the connected Supabase SQL tool. The operator generates SQL via
`build_import_sql(payload)`, which rejects malformed payloads, validates
vector dimensions and norms, encodes all user content in base64, inserts a
new run and its chunks atomically, and reads back the top five matches.
A repeated run ID fails safely; verify the existing run before retrying.
The importer never updates or queries production tables.

Remove the key from the terminal when finished:

```zsh
unset GEMINI_API_KEY
```

## Verified test evidence (2026-12-29)

- Remote database connection succeeded; existing production schema confirmed.
- Migration created only the two private tables in `rag_dev`.
- SQL import of a clearly labelled fixture (`synthetic-test-v1`) stored
  3 synthetic 768-dimensional vectors. Separate transaction readback confirmed
  count 3, 768 dimensions, cosine ranking 1.0 / 0.0 / -1.0.
- Both tables are RLS enabled; all three API roles have no schema usage and
  no read/insert/update/delete privileges. The security advisor's
  RLS-with-no-policy INFO is intentional for this SQL-operator-only test.
- No new pilot performance advisor findings.
- 24 automated local tests passed (14 foundation + 10 isolated export).
- Production remains at 6 documents, 0 document chunks and 7 auth users in
  the before/after snapshots. Existing `gemini-ai` remains active at v3.
- Only synthetic vectors are persisted so far. The real PDF vectors were
  previously validated locally by the user but not saved. A new export is
  required to store real vectors. No real user data is in this repository.
- Existing public-schema security/performance advisories were not altered.
  Review separately before production rollout.

## Next release gate

Validate the user's exported real run, check stored count and dimensions,
compare the top five DB results to local cosine search, then test grounded
answers with source citations and access controls in a separate application
integration phase. Do not connect these operator-only tables to the frontend.
