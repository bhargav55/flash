# Flash Agent V1 — Session Handoff

**Status: V1 SHIPPED (2026-06-04).** All six phases implemented, verified, committed.
**136 tests green · typecheck clean · live grounded `flash ask` verified.**

## What Flash is
PR-first autonomous engineering teammate + product-native knowledge assistant. Two surfaces in one Bun + TS monorepo at
`/Users/bhargavkacharla/agents/flash/flash-build`:
- **Flash Build** — PR-first SDLC (planner → implementer → reviewer); state derived from PR artifacts.
- **Flash Discover** — product-native RAG over PRDs, plans, source code, tests; cited structured answers.

Ported from `github.com/bhargav55/multi-agent-system` (→ Build, 48 tests) and
`github.com/bhargav55/knowledge-assistant` (→ Discover, 73 tests). Sources at `/tmp/mas-src`, `/tmp/ka-src`.

## Layout
```
apps/  build-worker (planner|implementer|reviewer, --once) · knowledge-api (HTTP) · cli (flash)
packages/  shared · agent-runner · github · runtime · build · knowledge
```
Cross-package imports use `@flash/*`. Dep direction: build → {agent-runner, github, runtime, knowledge, shared}.

## Commands
```bash
bun install
bun run test        # vitest, 136 tests
bun run typecheck   # tsc --noEmit, clean
```

## Phases (all done, 1 commit each, author bhargav55)
1. Monorepo toolchain tracer (@flash/shared).
2. Flash Build port — 48 tests; PR-first invariants preserved (SHA-pinned reviews, single push after green gate, blocked-only label, fix cap 3).
3. Flash Discover baseline port — @flash/knowledge + cli + knowledge-api; 73 tests.
4. Discover repo-native — SourceType + repo metadata, code-aware chunker (functionPath), loader classification, `retrieve_repo_context` (renamed from protocol), slug/repo filters.
5. Knowledge-in-the-loop — `KnowledgeContextProvider` (no-op default + local provider); planner/reviewer prompt injection.
6. Live answer + docs — `/context/slug`, `flash context-pr`, README + architecture.md; live cited ask.

## Runtime quirks (don't re-discover these)
- vitest runs under **Node** workers → `Bun` global shimmed in `vitest.setup.ts`; `import.meta.dir` → `import.meta.dirname ?? import.meta.dir` in fixture tests; `.tmp` excluded from vitest glob.
- TS 6: `paths` need leading `./`, no `baseUrl`.
- Flash uses a dedicated Qdrant collection **`flash_repo`**.

## Live demo (Railway)
Project **`ai-rag-qdrant`** (NOT "quadrant"), service **`rag-api`** holds creds. See memory `knowledge-assistant-railway`.
```bash
railway link --project ai-rag-qdrant --environment production
# Local registry must be file (DATABASE_URL is *.railway.internal, unreachable locally):
railway run --service rag-api -- bash -c '
  DOCUMENT_REGISTRY_STORE=file DOCUMENT_REGISTRY_PATH=.rag/flash-registry.json \
  QDRANT_COLLECTION=flash_repo bun run apps/cli/src/main.ts ingest-repo --path . --repo flash'
railway run --service rag-api -- bash -c '
  QDRANT_COLLECTION=flash_repo bun run apps/cli/src/main.ts ask "Why does the reviewer pin reviews to commit IDs?" 6'
```
Verified: ingest = 126 docs / 872 chunks; ask = high-confidence answer citing `packages/github/src/pr-client.ts`, `prds/flash-v1.md`, `packages/runtime/src/derive.ts`.

## Evals
- Deterministic smoke (`evals.ts`) — expected sources + required terms; no LLM, CI-friendly.
- LLM-as-judge (`judge-evals.ts`) — faithfulness/relevance/citationCorrectness (0–1, pass ≥0.8) + rationale.
- RAGAS is **not run** — `toRagasRows`/`ragas-dataset` only export a dataset for external Python RAGAS.
- Embeddings: text-embedding-3-small (1536, cosine); sufficient for this corpus.

## Conventions
- Commits authored as **bhargav55**, NO Claude co-author trailer (memory `commit-attribution`).
- RAG answers are **concise by default** — only make them thorough if explicitly asked.

## Open / deferred (V1 non-goals)
- `flash context-pr <n>` is repo-scoped only (no PR number in working-tree ingest; GitHub-API ingest is the fast-follow).
- No remote git push; no GitHub Issues source; no Slack/Telegram; no auto-merge; no reranker/hybrid search.
