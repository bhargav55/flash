#!/usr/bin/env bun
/**
 * Flash Discover HTTP API. Serves the RAG (`/ask`), agent (`/agent/ask`), and
 * health (`/healthz`, `/readyz`) endpoints over the @flash/knowledge library.
 * Ported from knowledge-assistant `cli/server.ts`; behaviour preserved.
 */

import {
  OpenAIEmbeddingClient,
  OpenAIChatClient,
  QdrantVectorStore,
  answerWithRag,
  createLoggerTracer,
  checkReadiness,
  handleHttpRequest,
  runRepoKnowledgeAgent,
  type VectorSearchStore,
} from "@flash/knowledge";

type ServerStore = {
  name: "qdrant";
  store: VectorSearchStore;
  close(): Promise<void>;
};

const embeddingDimension = () => Number(Bun.env.EMBEDDING_DIMENSION ?? "1536");
const defaultTenantId = () => Bun.env.DEFAULT_TENANT_ID;
const defaultSiteId = () => Bun.env.DEFAULT_SITE_ID;

const createStore = (): ServerStore => {
  const vectorStore = Bun.env.VECTOR_STORE ?? "qdrant";
  if (vectorStore !== "qdrant") {
    throw new Error(`Unsupported VECTOR_STORE: ${vectorStore}. Use qdrant.`);
  }

  return {
    name: "qdrant",
    store: new QdrantVectorStore({
      url: Bun.env.QDRANT_URL ?? "http://localhost:6333",
      collection: Bun.env.QDRANT_COLLECTION ?? "flash_repo",
      dimension: embeddingDimension(),
      apiKey: Bun.env.QDRANT_API_KEY,
    }),
    close: async () => {},
  };
};

const port = Number(Bun.env.PORT ?? "3000");

Bun.serve({
  port,
  async fetch(request) {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    return handleHttpRequest(request, {
      async answer({ question, topK }) {
        const { store, close, name } = createStore();
        try {
          const response = await answerWithRag({
            question,
            embeddingClient: new OpenAIEmbeddingClient(),
            store,
            llmClient: new OpenAIChatClient(),
            topK,
            trace: createLoggerTracer({ requestId, model: Bun.env.CHAT_MODEL ?? "gpt-5.5" }),
          });

          return { store: name, ...response };
        } finally {
          await close();
        }
      },
      async contextForSlug({ question, topK, slug }) {
        const { store, close, name } = createStore();
        try {
          const response = await answerWithRag({
            question,
            embeddingClient: new OpenAIEmbeddingClient(),
            store,
            llmClient: new OpenAIChatClient(),
            topK,
            trace: createLoggerTracer({ requestId, model: Bun.env.CHAT_MODEL ?? "gpt-5.5" }),
            filter: { slug },
          });
          return { store: name, slug, ...response };
        } finally {
          await close();
        }
      },
      async agentAnswer({ question, topK, maxTurns, tenantId, siteId }) {
        const { store, close, name } = createStore();
        const resolvedTenantId = tenantId ?? defaultTenantId();
        const resolvedSiteId = siteId ?? defaultSiteId();
        try {
          const response = await runRepoKnowledgeAgent({
            question,
            embeddingClient: new OpenAIEmbeddingClient(),
            store,
            llmClient: new OpenAIChatClient(),
            topK,
            maxTurns,
            filter: {
              tenantId: resolvedTenantId,
              siteId: resolvedSiteId,
            },
          });

          return { store: name, tenantId: resolvedTenantId, siteId: resolvedSiteId, ...response };
        } finally {
          await close();
        }
      },
      readiness: () => checkReadiness(),
    });
  },
});

console.log(`Flash Discover API listening on http://localhost:${port}`);
