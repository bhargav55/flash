# Flash Agent V1 — Session Handoff

Handoff context for resuming the Flash Agent build in a new session.

## Goal
Build **Flash Agent** (project dir: `flash-build`) from `flash-agent-v1-updated-implementation-doc.md`, by porting two public repos. Modeled on **Razorpay Slash** (AI engineer: raises/reviews PRs + a "Discover" knowledge layer). Skills used from `github.com/bhargav55/agent-skills`: `grill-me`, `prd-to-plan`.

## Product = two surfaces
- **Flash Build** — PR-first SDLC loop: human opens PR adding one `prds/<slug>.md` → planner commits `plans/<slug>.md` → implementer commits code (test gate) → reviewer submits SHA-pinned native review → human merges. State is *derived* from PR artifacts; `blocked` is the only authoritative label; fix loop capped at 3.
- **Flash Discover** — repo-native knowledge assistant. **Key differentiator vs. source knowledge-assistant**: must index GitHub **PRDs, plans, and source code (`.ts`)**, not just `.md`/`.txt` docs. RAG with cited, structured answers; feeds context back into planner/reviewer.

## Source repos (both public; cloned to `/tmp/mas-src` and `/tmp/ka-src`)
- `github.com/bhargav55/multi-agent-system` → Flash Build. Bun, **vitest**, 48 tests. Deps: `@anthropic-ai/claude-agent-sdk`, `octokit`.
- `github.com/bhargav55/knowledge-assistant` → Flash Discover. Bun, **vitest**, ~73 tests. Deps: `postgres`, `zod`; OpenAI/Qdrant via HTTP env (`Bun.env`). **Already deployed on Railway, project `ai-rag-quadrant`** (OPENAI key, Qdrant, Postgres provisioned). `railway` CLI at `/Users/bhargavkacharla/.railway/bin/railway`.

## Locked decisions (from grilling)
- Scope: Full V1 (M0–M4).
- Layout: **monorepo** `apps/*` + `packages/*`, `@flash/*` workspaces.
- Port style: **copy & restructure** (preserve working code + tests), not rewrite.
- Test runner: **vitest** (`bun run test` → vitest).
- Services: **Qdrant + Postgres required** (real config pulled from Railway `ai-rag-quadrant`).
- Done bar: green tests + clean typecheck + runnable build-worker/Discover CLI+API **+ one live cited `flash ask`**.
- Git: local `git init` only this session (no remote push; no `gh`).
- Domain rename: `protocol` → `repo` (`retrieve_protocol_context` → `retrieve_repo_context`, protocol-agent → repo-context agent).
- New Qdrant collection **`flash_repo`** (isolate from existing corpus).

## Environment facts
- Available: `bun`, `git`, `node`, `railway`.
- **Missing: `gh`, `docker`/`docker-compose`, `psql`.**
- No API keys in shell (`OPENAI_API_KEY`/`ANTHROPIC_API_KEY`/`DATABASE_URL`/`QDRANT_*` unset) — user supplies via Railway/env when a live run is needed.
- **vitest** (not `bun test`) is the real runner in both source repos.

## Artifacts written (under `flash-build/`)
- `prds/flash-v1.md` — full PRD (approved).
- `plans/flash-v1.md` — 6-phase tracer-bullet plan (approved):
  1. Monorepo toolchain tracer
  2. Flash Build end-to-end port
  3. Flash Discover baseline port (as-is)
  4. Discover goes repo-native (the differentiator)
  5. Knowledge-in-the-loop
  6. Live grounded answer + docs
- **Phase 1 scaffolding (written, NOT yet `bun install`-ed or tested):**
  - `package.json` (workspaces `apps/*`,`packages/*`; scripts `test`→`vitest run`, `typecheck`→`tsc --noEmit`).
  - `tsconfig.base.json` + `tsconfig.json` (paths `@flash/*` → `packages/*/src/index.ts`).
  - `vitest.config.ts` (resolve aliases `@flash/*` → `packages/*/src/index.ts`; include `{apps,packages}/**/*.test.ts`).
  - `.gitignore`.
  - `packages/shared/` — Build logger ported from mas (`src/logger.ts`, `src/index.ts`) + `tests/logger.test.ts` smoke test + `package.json` (`@flash/shared`).
  - Empty dirs created for: `apps/{build-worker,knowledge-api,cli}/src`, `packages/{agent-runner,github,runtime,build,knowledge}/src`, `docs`.

## Porting notes (carry into Phase 2+)
- Two loggers differ: `@flash/shared` hosts mas's `createLogger` (has `child`/`warn`); `packages/knowledge` keeps ka's own `createJsonLogger` (secret redaction). **Do not merge** — would break one test suite.
- mas cross-dir imports are few/clean: `services/*` → `../agent/runner`, `../github/pr-client`, `../logger`, `../runtime/derive`, `../runtime/workspace`; `runtime/derive` → `../github/pr-client` (types); `runtime/loop` → `../logger`; `github/pr-octokit` → `../config`. Rewrite cross-package ones to `@flash/*` via each package's barrel `index.ts`.
- mas tests import `../src/...`; relocate into each package's `tests/` and import via `@flash/*` (or relative within package).
- Package → source mapping:
  - `@flash/agent-runner` ← mas `src/agent/runner.ts`
  - `@flash/github` ← mas `src/github/{pr-client,pr-octokit,pr-mock}.ts`
  - `@flash/runtime` ← mas `src/runtime/{derive,loop,workspace}.ts`
  - `@flash/build` ← mas `src/services/{planner,implementer,reviewer}.ts` + `src/config.ts`
  - `apps/build-worker` ← mas `src/main.ts` (role dispatch, `--once`)
  - `@flash/knowledge` ← ka `src/*` (loader, chunker, markdown-section-chunker, index-metadata, document-registry, embeddings/openai, vector-store, stores/qdrant-vector-store, retriever, prompt, rag, structured-answer, llm/openai-chat, agent/*, http-server, readiness, logger, rag-tracing, types, evals)
  - `apps/knowledge-api` ← ka `src/http-server.ts` + `src/cli/server.ts`
  - `apps/cli` ← ka `src/cli/{ingest,ask,agent,retrieve,...}.ts` → `flash` subcommands

## Discover repo-native extension points (Phase 4)
- `loader.ts`: `SUPPORTED_EXTENSIONS = {.md,.txt}` → add `.ts/.tsx/.js/.jsx` (+ `package.json`/`tsconfig.json`); classify `prds/*.md`→`prd`, `plans/*.md`→`plan`, `src/**`→`source_code`, `tests/**`→`test`, else `repo_file`.
- `types.ts`: `Document`/`Chunk` gain `sourceType` + optional `repo`/`slug`/`prNumber`/`commitSha`/`filePath` + `functionPath` (code analogue of `headingPath`).
- New code-aware chunker (split `.ts` on top-level symbol boundaries); keep markdown-section chunking for docs.
- Additive columns/payload: document registry, Postgres schema, Qdrant payload; `SearchFilter` gains `sourceType`/`repo`/`slug`.
- Rename `retrieve_protocol_context` → `retrieve_repo_context` (+ filters); `protocol-agent` → repo-context agent.

## Build invariants to preserve (non-negotiable)
State derived not stored; idempotent crash-safe stages; SHA-pinned reviews (`commitId === headSha`); single push only after green test gate; `blocked` only authoritative label (never auto-cleared); `status:*` cosmetic; planner read-only (`Read/Grep/Glob`), implementer only executor (`bypassPermissions`), reviewer reads diffs; fix loop capped at 3; concurrency-1 poll loop; `--once` supported.

## Immediate next step (was interrupted here)
1. `bun install` at repo root.
2. `bun run test` (shared smoke test green) + `bun run typecheck` clean → completes Phase 1.
3. Proceed to Phase 2: port Flash Build package-by-package, running vitest after each.

## Memory persisted
`flash-agent-project.md`, `knowledge-assistant-railway.md` (+ `MEMORY.md` index) under the project memory dir.

## Task tracker state
- #1 Phase 1 monorepo scaffold — in_progress
- #2 Phase 2 Flash Build port — pending
- #3 Phase 3 Flash Discover baseline port — pending
- #8 Phase 4 Discover repo-native — pending
- #4 Phase 5 knowledge-in-the-loop hooks — pending
- #5 Phase 6 CLI/API + live grounded answer — pending
- #6 README + architecture docs — pending
- #7 Write PRD — completed
