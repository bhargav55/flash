# Flash Agent

> Flash plans, implements, reviews, and explains your codebase from inside GitHub.

Flash is a **PR-first autonomous engineering teammate with a built-in, repo-native
knowledge assistant**. It is modeled on Razorpay's internal **Slash** — an AI
engineer that reads the codebase, raises and reviews PRs, and answers engineering
questions through a "Discover" layer — and delivers two mutually reinforcing
surfaces:

- **Flash Build** — autonomous PR-first SDLC. A human opens a PR adding one
  `prds/<slug>.md`; specialized agents plan → implement → review; a human merges.
- **Flash Discover** — a repo-native knowledge assistant that answers questions
  grounded in **GitHub PRDs, plans, and source code** (not just hand-curated
  docs), with citations.

Build *writes* the artifacts (PRDs, plans, code, reviews); Discover *indexes and
explains* those same artifacts and can feed context back into Build's planner and
reviewer — so the two surfaces compound into a teammate rather than two tools.

## Monorepo layout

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

See [`architecture.md`](./architecture.md) for the full design.

## Toolchain

- Runtime: **Bun** + TypeScript, `@flash/*` workspace packages.
- Tests: **vitest** — `bun run test` (ported Build + Discover suites plus Flash's
  repo-native and knowledge-in-the-loop tests).
- Typecheck: `bun run typecheck` (`tsc --noEmit`).

```bash
bun install
bun run test
bun run typecheck
```

## Flash Build

```bash
AGENT_ROLE=planner     GITHUB_REPO=owner/repo GITHUB_TOKEN=… bun run apps/build-worker/src/main.ts --once
AGENT_ROLE=implementer GITHUB_REPO=owner/repo GITHUB_TOKEN=… bun run apps/build-worker/src/main.ts --once
AGENT_ROLE=reviewer    GITHUB_REPO=owner/repo GITHUB_TOKEN=… bun run apps/build-worker/src/main.ts --once
```

Workflow state is derived from each PR's artifacts, never stored. `blocked` is the
only authoritative label; reviews are pinned to `commitId === headSha`; the
implementer pushes once, only after a green test gate; the fix loop caps at 3.

## Flash Discover

Discover ingests a repo working tree (classifying `prds/` → `prd`, `plans/` →
`plan`, `src/**` → `source_code`, `tests/**` → `test`), chunks Markdown by section
and `.ts/.js` by top-level symbol, embeds with OpenAI, and stores vectors in a
dedicated **Qdrant** `flash_repo` collection. **Postgres** holds the document
registry (incremental ingest + stale chunk deletion); a file-backed registry is
available for local runs.

```bash
# Index a repo working tree
flash ingest-repo --path . --repo flash

# Ask a grounded, cited question (optionally scope to a slug or repo)
flash ask "Why does the reviewer pin reviews to commit IDs?"
flash ask --slug flash-v1 "What are the Flash Build acceptance criteria?"

# Summarize a PRD/plan, or get repo context for a PR
flash explain-plan flash-v1
flash context-pr 42 "Does this change preserve SHA-pinned reviews?"
```

Required environment (pulled from the Railway `ai-rag-qdrant` deployment for the
live demo): `OPENAI_API_KEY`, `QDRANT_URL`, `QDRANT_API_KEY`, `QDRANT_COLLECTION`,
`EMBEDDING_MODEL`, `EMBEDDING_DIMENSION`, `VECTOR_STORE=qdrant`, and either
`DATABASE_URL` (for the Postgres registry) or `DOCUMENT_REGISTRY_STORE=file`.

### HTTP API

```bash
bun run apps/knowledge-api/src/main.ts   # listens on $PORT (default 3000)
```

- `GET /healthz` — liveness
- `GET /readyz` — env + Qdrant + Postgres + model-config readiness
- `POST /ask` — grounded structured answer
- `POST /context/slug` — slug-scoped answer
- `POST /agent/ask` — repo-context agent (tool loop)

## Knowledge-in-the-loop

Build can consume Discover's retrieved context through a
`KnowledgeContextProvider`. The default is a no-op (Build runs standalone); the
local provider, backed by `@flash/knowledge`, lets the planner ground its plan and
the reviewer check a diff against known architecture, plan, and acceptance
criteria.

## Status

V1 ships both surfaces: the ported PR-first runtime (48 Build tests), the ported +
repo-native Discover RAG, the `retrieve_repo_context` tool and repo-context agent,
the Build × Discover seam, the `flash` CLI, the Discover HTTP API, and a verified
live grounded answer over Flash's own ingested repository.
