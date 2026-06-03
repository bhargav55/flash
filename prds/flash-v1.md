# PRD: Flash Agent V1

**Slug:** `flash-v1`
**Date:** 2026-06-03
**Status:** Draft (awaiting approval before implementation)
**Author:** drafted with Claude Code after exploring both source codebases

---

## 1. Summary

**Flash Agent is a PR-first autonomous engineering teammate with a built-in, repo-native knowledge assistant.**

It is modeled on Razorpay's internal **Slash** (an AI engineer on Slack that reads the codebase, raises and reviews PRs, and answers engineering questions via a "Discover" layer). Flash V1 delivers two first-class, mutually reinforcing surfaces:

- **Flash Build** — autonomous PR-first SDLC: a human opens a PR adding one PRD; specialized agents plan → implement → review; a human merges.
- **Flash Discover** — a repo-native knowledge assistant that answers questions grounded in **GitHub PRDs, plans, and source code** (not just hand-curated docs), with citations.

One-line product definition (README opener):

> Flash plans, implements, reviews, and explains your codebase from inside GitHub.

### Why both, and why now

Flash Build alone is an automation loop. Flash Discover alone is a doc chatbot. Together — Build that *writes* the artifacts (PRDs, plans, code, reviews) and Discover that *indexes and explains* those same artifacts — Flash becomes a teammate. Discover also feeds context back into Build (planner/reviewer), so the two surfaces compound.

---

## 2. Goals & Non-Goals

### 2.1 Goals (V1)

1. Port the proven PR-first runtime into Flash Build with all behavior and tests preserved.
2. Port the RAG pipeline into Flash Discover **and extend it** to ingest GitHub PRDs, plans, and `.ts` source code — the key differentiator over the source `knowledge-assistant`.
3. Let Discover feed compact repo context into Build's planner and reviewer (optional, non-blocking).
4. Ship a CLI and HTTP API for Discover (`flash ask`, `flash ingest-repo`, `/ask`, `/readyz`, …).
5. Produce a **live, grounded answer** demo: ingest the Flash repo, ask a question, get a cited answer.

### 2.2 Non-Goals (V1 — explicitly deferred)

- GitHub Issues / Projects as a source of truth (PR-first only; issues become an *adapter* later).
- Slack / Telegram surfaces, auto-merge, multi-repo orchestration, fork PRs.
- Specialized Web3/Solidity reviewer fleet (Slash-style multi-dimension reviewers) — future milestone.
- Full GitHub PR-comment / review-body ingestion into Discover (start with PRDs, plans, code; PR threads later).
- Discover web UI, billing, custom model training.

---

## 3. Source Material & Locked Decisions

Built by porting two **public** repos (copy & restructure, preserve working code + tests):

| Source repo | Becomes | Runtime/tests |
|---|---|---|
| `github.com/bhargav55/multi-agent-system` | **Flash Build** | Bun, vitest, 48 tests; deps: `@anthropic-ai/claude-agent-sdk`, `octokit` |
| `github.com/bhargav55/knowledge-assistant` | **Flash Discover** | Bun, vitest, ~73 tests; deps: `postgres`, `zod`; OpenAI/Qdrant via HTTP env |

**Locked decisions (from grilling):**

- Scope this build: Full V1 (Milestones 0–4).
- Layout: **monorepo** — `apps/*` + `packages/*` with `@flash/*` workspace packages.
- Port style: copy & restructure existing code; do not rewrite from scratch.
- Test runner: keep **vitest** (`bun run test` → vitest); preserve all ported tests green.
- Services: **Qdrant + Postgres required** (existing `VECTOR_STORE` / registry toggles retained). Real config pulled from the existing Railway deployment (`ai-rag-quadrant`).
- Done bar: green tests + clean typecheck + runnable build-worker/Discover CLI+API, **plus a live grounded `flash ask`**.
- Domain rename: `protocol` → `repo` (e.g. `retrieve_protocol_context` → `retrieve_repo_context`).
- Git: local `git init` only this session (no remote push).

---

## 4. Flash Build — Requirements

Port the PR-first runtime. The PR is the unit of work from birth to merge; **state is derived from PR artifacts, never stored.**

### 4.1 Lifecycle

```
Human opens same-repo PR adding exactly one prds/<slug>.md
  -> planner commits plans/<slug>.md into the same PR
  -> implementer commits all phases, runs test gate, single push
  -> reviewer submits native review pinned to head SHA (APPROVE / REQUEST_CHANGES)
  -> implementer fixes if CHANGES_REQUESTED (loop, capped at 3)
  -> human merges after APPROVED
```

### 4.2 Managed-PR gate (`derive.ts`)

- 0 added PRDs → **ignored** (ordinary PR).
- Exactly 1 added `prds/*.md`, same-repo branch → **managed**, slug = PRD basename.
- 2+ added PRDs → **blocked** ("exactly one prds/*.md required").
- Fork PR (headRepo ≠ baseRepo) → **blocked**.

### 4.3 Derived stages (mutually exclusive)

| Stage | Condition |
|---|---|
| `plan` | PRD exists, no `plans/<slug>.md` |
| `implement` | PRD + plan exist, no code outside `prds/`/`plans/` |
| `review` | code + plan exist, `latestReview.commitId !== headSha` |
| `fix` | latest decisive review on head = `CHANGES_REQUESTED` |
| `merge` | latest decisive review on head = `APPROVED` (human acts) |
| `ignore` / `block-malformed` | blocked label / unmanaged / malformed gate |

### 4.4 Services (preserve tool boundaries)

- **Planner** — trigger `plan`. Read-only clone. Tools: `Read, Grep, Glob` only; deny `Bash, Write, Edit, NotebookEdit`; no permission bypass. Emits JSON `{outcome, decisions[], phases[{name, whatToBuild, acceptanceCriteria[]}]}`; commits one `plans/<slug>.md`; sets cosmetic `status:*`. Blocks on un-plannable PRD.
- **Implementer** — trigger `implement` or `fix`. The **only** code-executing service: clone head, agent with `permissionMode: "bypassPermissions"`, one commit per phase. Runs the test gate; **pushes once only if tests pass.** Owns PR body (new mode). Blocks on: agent-blocked, no changes, or test failure. Retries (no block) on infra errors.
- **Reviewer** — trigger `review`. Captures head SHA, fetches diff **for that exact SHA**, runs agent once, submits native review **pinned to `commitId === headSha`**. Counts only its own `CHANGES_REQUESTED`; **caps at 3 rounds** → then `blocked` + escalation comment.

### 4.5 Labels & projection

- `blocked` — the **only** authoritative label. Set on malformed gate, agent-blocked, no-op implementation, test failure, reviewer cap. **Never auto-cleared** (human only).
- `status:*` — cosmetic, write-only, never read by logic. Drift is harmless.

### 4.6 Build invariants to preserve (non-negotiable)

1. State derived from PR artifacts, not stored. 2. Idempotent, crash-safe stages (recompute on each poll). 3. SHA-pinned reviews (stale review can never approve unseen code). 4. Single push after a green test gate. 5. Planner reads, implementer executes, reviewer reads diffs — narrow security boundary. 6. Concurrency-1 poll loop per role; `--once` supported.

### 4.7 Build acceptance criteria

- All 48 ported Build tests pass under vitest; `typecheck` clean.
- `AGENT_ROLE={planner|implementer|reviewer} … bun run apps/build-worker/src/main.ts --once` runs a cycle against mock and (with creds) real GitHub.

---

## 5. Flash Discover — Requirements (the differentiated surface)

Discover ports the RAG pipeline **and extends it** so the corpus is repo-native. The source `knowledge-assistant` only ingests local `.md`/`.txt`; Flash Discover must index GitHub **PRDs, plans, and source code**.

### 5.1 Corpus / source model (extend existing types)

Extend `Document` and `Chunk` with a source type and repo metadata:

```ts
type SourceType = "repo_file" | "prd" | "plan" | "source_code" | "test";
// extension allow-list grows: .md, .txt, .ts, .tsx, .js, .jsx, package.json, tsconfig.json
// new optional fields on Document/Chunk:
//   sourceType, repo, slug?, prNumber?, commitSha?, filePath?
//   functionPath?  (code analogue of headingPath)
```

Registry record, Qdrant payload, and Postgres schema gain `source_type` + repo metadata columns (additive; nothing removed).

### 5.2 Ingestion (extend loader + chunker)

- **Loader**: today hard-codes `SUPPORTED_EXTENSIONS = {.md,.txt}` in `loader.ts`. Introduce a source abstraction:
  - `LocalDocumentSource` — existing filesystem walk (preserved), now classifying `prds/*.md`→`prd`, `plans/*.md`→`plan`, `src/**/*.ts`→`source_code`, `tests/**`→`test`, else `repo_file`.
  - Repo ingest (`flash ingest-repo --path .`) walks a working tree (the simplest first cut — no GitHub API needed because Build already clones repos locally). A GitHub-API loader can follow.
- **Chunker**: keep markdown-section chunking for docs/PRDs/plans. For `.ts` add lightweight code-aware chunking that splits on top-level symbol boundaries (function/class/interface/type/export) and records a `functionPath` breadcrumb. Fixed-size fallback retained.
- **Index hygiene preserved**: content-hash skip-if-unchanged, stale-chunk deletion, document registry (Postgres in prod / file in dev).

### 5.3 Retrieval & answers (preserve contract)

- Keep `EmbeddingClient` / `VectorSearchStore` interfaces, OpenAI embeddings, Qdrant store, `VECTOR_STORE` selection.
- Keep the structured answer contract (zod-validated): `answer, confidence, citations[], missingContext, missingDocs[], nextActions[], sources[]`. Citation validation + missing-context guardrails preserved.
- `SearchFilter` extended with `sourceType?` / `repo?` / `slug?` so queries can scope to a PR, slug, or source kind.

### 5.4 Agent tool rename

- `retrieve_protocol_context` → `retrieve_repo_context`. Description: "Search indexed repository PRDs, plans, source code, tests, and architecture notes." Input gains optional `sourceType` / `repo` filters. `protocol-agent.ts` → repo-context agent.

### 5.5 Query modes

- General: `flash ask "How does deriveStage work?"`
- Slug-scoped: `flash ask --slug flash-v1 "What are the acceptance criteria?"` (boost `prds/<slug>.md`, `plans/<slug>.md`, related code).
- PR-scoped: `flash context-pr <n>` / `flash explain-plan <slug>`.

### 5.6 CLI & API

- CLI: `flash ingest-repo --path .`, `flash ask [--slug S] "q"`, `flash context-pr <n>`, `flash explain-plan <slug>`.
- API: `POST /ask`, `POST /context/slug`, `GET /healthz`, `GET /readyz` (+ `/agent/ask` retained). Readiness checks env + Qdrant + Postgres + model config.

### 5.7 Discover acceptance criteria

- Ported Discover tests pass under vitest; typecheck clean; new tests cover code chunking + source-type classification + extended loader.
- `flash ingest-repo --path .` indexes the Flash repo (PRDs, plans, `src/**/*.ts`).
- Live: `flash ask "Why does the reviewer pin reviews to commit IDs?"` returns a grounded answer citing `src/.../reviewer.ts` + architecture/derive sources.

---

## 6. Knowledge-in-the-loop (Build × Discover)

Minimal, optional, non-blocking interface (Build must work with a no-op provider):

```ts
type KnowledgeContextProvider = {
  contextForPrd(input: { slug: string; prd: string; repoPath?: string }): Promise<KnowledgeContext>;
  contextForReview(input: { slug: string; diff: string; plan: string }): Promise<KnowledgeContext>;
};
```

- **Planner**: prepend `# Retrieved repository context` (sources + excerpts) to the planning prompt.
- **Reviewer**: include architecture/plan/test context to check the diff against known constraints and acceptance criteria.
- Default provider is a no-op; a local provider is backed by `packages/knowledge`. Existing Build tests stay green with the no-op; new tests prove context is injected when the provider returns sources.

---

## 7. Architecture & Repo Layout

```
flash-build/
  package.json (bun workspaces), tsconfig.json (base + @flash/* paths)
  apps/
    build-worker/   # role dispatch loop (planner|implementer|reviewer), --once
    knowledge-api/  # HTTP: /ask /context/slug /healthz /readyz /agent/ask
    cli/            # flash ask | ingest-repo | context-pr | explain-plan
  packages/
    shared/         # logger, shared types
    agent-runner/   # AgentRunner over @anthropic-ai/claude-agent-sdk
    github/         # PrClient interface + octokit + mock
    runtime/        # derive, loop, workspace
    build/          # planner, implementer, reviewer (+ KnowledgeContextProvider)
    knowledge/      # loader, chunker(s), retriever, rag, vector stores, registry, agent tool
  prds/  plans/  docs/
```

Cross-package imports use `@flash/*`; ported relative imports are rewritten accordingly.

---

## 8. Milestones & Verification

| M | Deliverable | Verify |
|---|---|---|
| **0** | Scaffold monorepo, `git init`, base config, `shared` | `bun install`, `bun run typecheck` |
| **1** | Port Flash Build (runtime, github, services, runner, build-worker) | 48 tests green, `--once` runs |
| **2** | Port + extend Flash Discover (types, loader, code chunker, registry, RAG, CLI/API) | Discover tests green; `flash ingest-repo` works |
| **3** | `KnowledgeContextProvider` wired into planner + reviewer | prompts include context; Build tests green with no-op |
| **4** | CLI/API finalized; live grounded answer | pull Railway env → ingest Flash repo → cited `flash ask` |
| **+** | README + architecture docs (two surfaces, Slash framing) | docs present |

**Overall done bar:** all ported tests green (vitest) + typecheck clean + build-worker and Discover CLI/API runnable + one live cited answer from the ingested Flash repo.

---

## 9. Risks & Open Questions

1. **Workspace import rewrites** — moving to `@flash/*` packages touches every import; mechanical but broad. Mitigation: port package-by-package, run vitest after each.
2. **Code chunking quality** — AST-perfect chunking is out of scope for V1; a lightweight symbol-boundary splitter is acceptable, refined later.
3. **Embedding dimension / collection** — reusing the Railway Qdrant collection (`protocol_docs`?) vs. a fresh Flash collection. *Open: create a new `flash_repo` collection to avoid mixing corpora?*
4. **Model IDs** — Build defaults to Claude (Sonnet/Opus); Discover defaults to OpenAI chat. Keep both; both need live keys for the demo (supplied via Railway/env).
5. **GitHub-API vs working-tree ingest** — V1 ingests the local working tree (Build already clones repos); GitHub-API source ingestion is a fast-follow.

---

## 10. Acceptance Summary (definition of "V1 shipped")

- [ ] Monorepo builds; `bun run typecheck` clean.
- [ ] Flash Build: 48 tests green; planner/implementer/reviewer run via build-worker `--once`.
- [ ] Flash Discover: ported tests green; loader/chunker extended for PRDs, plans, `.ts`; new tests for code chunking + source typing.
- [ ] `retrieve_repo_context` tool + repo-context agent in place.
- [ ] Discover CLI (`ask`, `ingest-repo`) + API (`/ask`, `/readyz`) runnable.
- [ ] Planner & reviewer accept Knowledge context; no-op keeps Build tests green.
- [ ] Live: ingest Flash repo, `flash ask` returns a grounded, cited answer.
- [ ] README + architecture docs describe both surfaces.
