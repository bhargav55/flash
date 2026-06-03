/**
 * `flash ask` — grounded, cited answer over the indexed corpus.
 * Ported from knowledge-assistant `cli/ask.ts`.
 */

import {
  OpenAIEmbeddingClient,
  OpenAIChatClient,
  QdrantVectorStore,
  answerWithRag,
  createLoggerTracer,
  type VectorSearchStore,
} from "@flash/knowledge";

type AskStore = {
  name: "qdrant";
  store: VectorSearchStore;
  close(): Promise<void>;
};

const embeddingDimension = () => Number(Bun.env.EMBEDDING_DIMENSION ?? "1536");

const createStore = (): AskStore => {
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

export const runAsk = async (args: string[]): Promise<void> => {
  const [question, topKArg] = args;
  if (!question) {
    console.error('Usage: flash ask "<question>" [topK]');
    process.exit(1);
  }

  const { store, close, name } = createStore();
  const response = await answerWithRag({
    question,
    embeddingClient: new OpenAIEmbeddingClient(),
    store,
    llmClient: new OpenAIChatClient(),
    topK: topKArg ? Number(topKArg) : 3,
    trace: createLoggerTracer({ model: Bun.env.CHAT_MODEL ?? "gpt-5.5" }),
  });
  await close();

  console.log(JSON.stringify({ store: name, ...response }, null, 2));
};
