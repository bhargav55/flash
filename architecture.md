# Architecture

Flash is a PR-first autonomous engineering teammate with a built-in, product-native
knowledge assistant. It is a Bun + TypeScript monorepo with two first-class
surfaces that share one codebase:

- **Flash Build** — the PR-first SDLC runtime. A human opens a PR adding one
  `prds/<slug>.md`; specialized agents plan → implement → review; a human merges.
  Workflow state is *derived* from each PR's own artifacts, never stored.
- **Flash Discover** — a product-native RAG knowledge assistant. It indexes GitHub
  **PRDs, plans, source code, and tests** (not just hand-written docs) and answers
  questions with grounded, cited, structured answers. It can also feed compact
  retrieved context back into Build's planner and reviewer.

```
apps/
  build-worker/   role dispatch loop (planner | implementer | reviewer), --once
  knowledge-api/  HTTP: /ask /context/slug /agent/ask /healthz /readyz
  cli/            flash ask | ingest-repo | explain-plan | context-pr
packages/
  shared/         structured logger + shared types
  agent-runner/   AgentRunner over @anthropic-ai/claude-agent-sdk
  github/         PrClient interface + octokit adapter + in-memory mock
  runtime/        deriveStage / managedGate, poll loop, git workspace
  build/          planner, implementer, reviewer + KnowledgeContextProvider
  knowledge/      loader, chunkers, registry, embeddings, stores, retriever, rag, agent
```

Cross-package imports use `@flash/*` workspace names; the dependency direction is
one-way (`build → {agent-runner, github, runtime, knowledge, shared}`).

## Flash Build: PR-first runtime

The PR is the unit of work from birth to merge. There is no label state machine —
`deriveStage` computes a PR's lifecycle stage purely from its artifacts (changed
files + native reviews + head SHA), so every service is idempotent and crash-safe
and just re-derives what to do on each poll.

- **Managed gate**: a PR is managed iff it adds exactly one `prds/*.md` on a
  same-repo branch. Zero added PRDs → ignored; 2+ or a fork → blocked.
- **Derived stages** (mutually exclusive): `plan` → `implement` → `review` →
  `fix` / `merge`, with `ignore` / `block-malformed` for the rest.
- **Planner** clones read-only (`Read/Grep/Glob`; no Bash/Write/Edit, no
  permission bypass) and commits one `plans/<slug>.md`.
- **Implementer** is the only code-executing service: it runs the agent with
  bypassed permissions in a temp clone, runs the test gate, and pushes **once,
  only after the tests pass**.
- **Reviewer** captures the head SHA, fetches the diff for *that* SHA, and submits
  a native review **pinned to `commitId === headSha`** so a stale review can never
  certify unseen code. It counts only its own change requests and caps the fix
  loop at 3 rounds before escalating with the `blocked` label.

`blocked` is the only authoritative label (cleared by a human); `status:*` labels
are a cosmetic, write-only projection that no trigger ever reads.

## Flash Discover: Offline ingest path

Discover separates offline indexing from online answering so each stage can be
tested, replaced, and observed independently.

```txt
repo working tree
-> recursive loader (classify by source type)
-> chunker (markdown sections | code symbols | fixed-size)
-> index metadata annotator
-> document registry planner
-> stale vector deletion
-> OpenAI-compatible embedding client for changed chunks
-> Qdrant vector upsert
```

The loader walks a working tree (Build already clones repos locally), skipping
`node_modules`, `.git`, `dist`, `build`, `coverage`, and `.rag`. Its allow-list is
repo-native: `.md`, `.txt`, `.ts`, `.tsx`, `.js`, `.jsx`, plus `package.json` and
`tsconfig.json`. Each file is classified into a **source type**:

- `prds/*.md` → `prd` (with a `slug`), `plans/*.md` → `plan` (with a `slug`)
- `src/**` code → `source_code`, `tests/**` or `*.test.*` → `test`
- everything else → `repo_file`

Chunking is kind-aware: Markdown is split by heading sections (recording a
`headingPath`); `.ts/.tsx/.js/.jsx` is split on top-level symbol boundaries
(function/class/interface/type/enum/const) recording a `functionPath` breadcrumb —
the code analogue of `headingPath`; everything else falls back to overlapping
fixed-size chunks.

Each indexed chunk carries production debugging + repo metadata:

- `contentHash`: SHA-256 of the full source document text
- `chunkHash`: SHA-256 of the exact chunk text embedded
- `embeddingModel`, `embeddingDimension`, `indexVersion`, `indexedAt`
- `headingPath` / `functionPath` breadcrumb when available
- `sourceType`, `repo`, `slug`, `filePath`
- `sourcePath`, `domain`, `chunkIndex`, `chunkId`

This metadata makes the index auditable and drives incremental ingestion.

## Document registry

The document registry lives in Postgres table `rag_documents` (a file-backed
registry is available with `DOCUMENT_REGISTRY_STORE=file` for local runs). On each
ingest the planner groups chunks by source document; if a document's `contentHash`,
`embeddingModel`, and `embeddingDimension` match the previous record, ingest skips
it and re-embeds nothing. If a document changed, ingest computes the old chunk IDs
that no longer exist and deletes them from the vector store before upserting the
new chunks.

## Online ask path

```txt
user question (optionally --slug / --repo scoped)
-> question embedding
-> Qdrant vector search (sourceType / repo / slug filter)
-> top-k retrieved chunks
-> grounded prompt
-> OpenAI-compatible chat model
-> Zod structured answer validation
-> answer + citations + sources + traceId
-> structured JSON trace log
```

## Agent path

The repo-context agent wraps the online ask path with a typed tool registry and a
turn loop:

```txt
user question
-> model emits tool_call or final_answer
-> tool input validation
-> retrieve_repo_context execution (optional sourceType / repo / slug filter)
-> observation + numbered evidence
-> repeat until final answer or max turns
-> final answer guardrails (citation + missing-context validation)
-> structured answer, citations, missing docs, next actions
```

Readiness path:

```txt
GET /readyz
-> env var validation
-> Qdrant collection check
-> Postgres rag_documents check
-> model config check
-> 200 ready or 503 with failed checks
```

## Build × Discover: knowledge-in-the-loop

Build can be fed compact, grounded repository context via a
`KnowledgeContextProvider` (`contextForPrd`, `contextForReview`). The default
provider is a **no-op**, so Build never hard depends on Discover. A local provider
backed by `@flash/knowledge` embeds the query and searches the vector store; when
it returns sources, the planner prepends a `# Retrieved repository context` block
and the reviewer prepends architecture/plan/code context.

## Vector store and registry

Qdrant is the only vector database. It stores vectors plus source/chunk payload
metadata and performs cosine search; Flash ingests into a dedicated `flash_repo`
collection, isolated from any other corpus. Postgres is used only for operational
RAG state (the `rag_documents` registry for unchanged-document skips and
stale chunk deletion), never for vector search.

## Observability

Every CLI/API RAG answer can emit a structured JSON trace: `requestId` / API
`traceId`, question and top-k, chat model, retrieved chunk IDs / source paths /
breadcrumbs / scores, chunk metadata (`chunkHash`, `contentHash`, `embeddingModel`,
`indexVersion`), per-stage timings, and error name/message on failure. The shared
JSON logger adds timestamp, level, and message fields and redacts obvious secrets.

## Stale chunk deletion behavior

Content hashes, chunk hashes, and the document registry work together during
ingest:

1. Skip unchanged documents.
2. Re-embed changed documents.
3. Delete old chunk IDs that no longer exist after re-chunking.
4. Attribute every answer to the exact index version that served it.

The registry is Postgres-backed for shared deploys; the file-backed registry
remains a local escape hatch when running without Postgres.
