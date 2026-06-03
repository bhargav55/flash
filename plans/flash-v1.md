# Plan: Flash Agent V1

> Source PRD: `prds/flash-v1.md`
> Built with the `prd-to-plan` skill: tracer-bullet vertical slices, all phases ship toward one product.

## Architectural decisions

Durable decisions that apply across all phases:

- **Repo shape**: monorepo with `apps/*` (build-worker, knowledge-api, cli) and `packages/*` (shared, agent-runner, github, runtime, build, knowledge). Cross-package imports use `@flash/*` workspace names; intra-package imports stay relative.
- **Toolchain**: Bun + TypeScript. Test runner is **vitest** (`bun run test` → vitest). One root vitest config (`include: {apps,packages}/**/*.test.ts`) with `@flash/*` resolve aliases mirroring `tsconfig` paths. `typecheck` = `tsc --noEmit`.
- **Build state model (preserve)**: workflow state is DERIVED from each PR's artifacts — never stored. `blocked` is the only authoritative label; `status:*` is cosmetic/write-only. Reviews are pinned to `commitId === headSha`. Implementer is the only code-executing service; single push only after a green test gate. Fix loop capped at 3.
- **Build interfaces (preserve)**: `PrClient` (github seam), `AgentRunner` (over `@anthropic-ai/claude-agent-sdk`), `Workspace`, `deriveStage`/`managedGate` (derive). Octokit + in-memory mock implementations both retained.
- **Discover corpus model (extend)**: `Document`/`Chunk` gain `sourceType: "repo_file"|"prd"|"plan"|"source_code"|"test"` plus optional `repo`/`slug`/`prNumber`/`commitSha`/`filePath` and a code `functionPath` analogue to `headingPath`. Additive only — nothing removed; existing RAG/answer/citation contracts preserved.
- **Discover infra**: OpenAI embeddings + Qdrant store (`VECTOR_STORE` selection retained) + Postgres registry. Flash ingests into a dedicated Qdrant collection **`flash_repo`** (isolated from the existing knowledge-assistant corpus). Real config pulled from the Railway deployment `ai-rag-quadrant`.
- **Build↔Discover seam**: `KnowledgeContextProvider` interface; default no-op (Build never hard-depends on Discover); local provider backed by `packages/knowledge`.
- **Domain rename**: `protocol` → `repo` (`retrieve_protocol_context` → `retrieve_repo_context`, protocol-agent → repo-context agent).

---

## Phase 1: Monorepo toolchain tracer

**User stories**: PRD §3 (locked decisions), §7 (architecture & layout).

### What to build

A minimal but complete monorepo skeleton that proves the toolchain end-to-end before any port. `git init`; root `package.json` with Bun workspaces; base `tsconfig` with `@flash/*` path aliases; root vitest config with matching aliases; `.gitignore`. One real package — `@flash/shared` — containing the structured `Logger` (ported from the source `logger.ts`) and shared types, with one smoke test so `bun run test` exercises the alias resolution and `tsc --noEmit` passes.

### Acceptance criteria

- [ ] `git init` done; sensible `.gitignore` (node_modules, dist, .rag, .env).
- [ ] `bun install` succeeds at root with workspaces resolving.
- [ ] `@flash/shared` exports `createLogger`/`Logger`; resolvable as `@flash/shared` from another workspace.
- [ ] `bun run test` runs vitest and the shared smoke test passes.
- [ ] `bun run typecheck` (`tsc --noEmit`) is clean.

---

## Phase 2: Flash Build — end-to-end port

**User stories**: PRD §4 (Flash Build requirements + all invariants), §4.7 (Build acceptance).

### What to build

Port the entire PR-first runtime from `multi-agent-system` into Flash packages and one app, preserving behavior and tests. `packages/agent-runner` (AgentRunner + SDK runner), `packages/github` (PrClient interface + octokit + mock), `packages/runtime` (derive, loop, workspace), `packages/build` (planner, implementer, reviewer + config), `apps/build-worker` (role-dispatch entrypoint with `--once`). Cross-package imports rewritten to `@flash/*`; all 48 tests ported and green. Product language renamed to Flash (bot identity, comments) without altering logic.

### Acceptance criteria

- [ ] All 48 ported Build tests pass under vitest.
- [ ] `bun run typecheck` clean across Build packages.
- [ ] Managed gate, derived stages, SHA-pinned review, single-push-after-green-tests, 3-round cap, and `blocked`-only authority all preserved (verified by the ported tests).
- [ ] `AGENT_ROLE={planner|implementer|reviewer} … bun run apps/build-worker/src/main.ts --once` dispatches the right service (runs a cycle against mock; against real GitHub with creds).

---

## Phase 3: Flash Discover — baseline port (as-is)

**User stories**: PRD §5.3 (retrieval/answer contract), §5.6 (CLI & API).

### What to build

Port the `knowledge-assistant` RAG system into `packages/knowledge` plus `apps/knowledge-api` (HTTP) and `apps/cli` (flash commands), unchanged in behavior first — loader/chunker/index-metadata/registry, embeddings, in-memory + Qdrant stores, retriever/prompt/rag, structured-answer (zod), agent runner + tool, http-server, readiness, tracing. Wire `flash ask` and `flash ingest-repo` CLI entrypoints and the `/ask` `/agent/ask` `/healthz` `/readyz` API. Port the ~73 tests green. (Domain rename happens in Phase 4; here it is a faithful port.)

### Acceptance criteria

- [ ] All ported Discover tests pass under vitest.
- [ ] `bun run typecheck` clean across `packages/knowledge` + Discover apps.
- [ ] `flash ingest-repo --path <docs>` ingests local docs; `flash ask "…"` returns a structured, cited answer (against configured Qdrant/Postgres/OpenAI).
- [ ] `/healthz` and `/readyz` respond; readiness checks env + Qdrant + Postgres + models.

---

## Phase 4: Discover goes repo-native (the differentiator)

**User stories**: PRD §5.1 (corpus model), §5.2 (ingestion), §5.4 (tool rename), §5.5 (query modes), §5.7 (Discover acceptance).

### What to build

Extend Discover so the corpus is repo-native rather than doc-only. Add `SourceType` + repo metadata to `Document`/`Chunk`/registry/Qdrant payload (additive). Extend the loader allow-list beyond `.md`/`.txt` to `.ts/.tsx/.js/.jsx` + `package.json`/`tsconfig.json`, classifying `prds/*.md`→`prd`, `plans/*.md`→`plan`, `src/**`→`source_code`, `tests/**`→`test`, else `repo_file`. Add a lightweight code-aware chunker (splits `.ts` on top-level symbol boundaries, records `functionPath`); markdown-section chunking retained for docs. Rename `retrieve_protocol_context`→`retrieve_repo_context` with optional `sourceType`/`repo`/`slug` filters and repo-context agent. Add slug/PR-scoped query modes and `flash context-pr` / `flash explain-plan`.

### Acceptance criteria

- [ ] `Document`/`Chunk` carry `sourceType` (+ repo metadata) end-to-end through chunk→embed→store→retrieve→answer.
- [ ] Loader classifies and ingests `prds/*.md`, `plans/*.md`, and `src/**/*.ts`; new tests cover classification + the code chunker + `functionPath`.
- [ ] `retrieve_repo_context` tool + repo-context agent in place; existing agent/citation tests still green after rename.
- [ ] `flash ask --slug flash-v1 "…"` and `flash ingest-repo --path .` work against the Flash repo; `SearchFilter` supports `sourceType`/`repo`/`slug`.
- [ ] Full vitest suite (Build + Discover) green; typecheck clean.

---

## Phase 5: Knowledge-in-the-loop

**User stories**: PRD §6 (Build × Discover).

### What to build

Define `KnowledgeContextProvider` (`contextForPrd`, `contextForReview`) in `packages/build`. Provide a default no-op provider and a local provider backed by `packages/knowledge`. Inject retrieved repo context into the planner prompt under a `# Retrieved repository context` heading and into the reviewer prompt as architecture/plan/test context. Build must remain fully functional with the no-op provider (no hard dependency on Discover).

### Acceptance criteria

- [ ] `KnowledgeContextProvider` interface + no-op + local provider implemented.
- [ ] Planner prompt contains `# Retrieved repository context` (with sources/excerpts) when the provider returns results; reviewer prompt includes context summary/sources.
- [ ] New tests prove context injection when the provider returns sources.
- [ ] All existing Build tests still pass with the no-op provider (no behavior change by default).

---

## Phase 6: Live grounded answer + docs

**User stories**: PRD §2 goal 5, §8 (M4), §9 (open questions), §10 (acceptance summary).

### What to build

Finalize the Discover CLI (`ask`, `ingest-repo`, `context-pr`, `explain-plan`) and API (`/ask`, `/context/slug`, `/healthz`, `/readyz`). Pull real config from the Railway deployment (`ai-rag-quadrant`), ingest the Flash repo into the `flash_repo` Qdrant collection, and run a live `flash ask` that returns a grounded, cited answer about Flash's own code. Write the README around the two surfaces (Slash framing) and port/rename `architecture.md`.

### Acceptance criteria

- [ ] Railway env retrieved; ingest of the Flash repo into `flash_repo` succeeds (PRDs, plans, `src/**/*.ts`).
- [ ] Live `flash ask "Why does the reviewer pin reviews to commit IDs?"` returns a grounded answer citing the reviewer/derive/architecture sources.
- [ ] README documents Flash Build + Flash Discover (one-line product definition); `architecture.md` present and de-protocol-ized.
- [ ] Full repo: `bun run test` green, `bun run typecheck` clean, build-worker and Discover CLI/API runnable.
