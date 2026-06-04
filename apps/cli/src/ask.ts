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

const parseFlag = (args: string[], flag: string): string | undefined => {
  const i = args.indexOf(flag);
  return i !== -1 ? args[i + 1] : undefined;
};

export const runAsk = async (args: string[]): Promise<void> => {
  const slug = parseFlag(args, "--slug");
  const repo = parseFlag(args, "--repo");
  const positional = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--slug" && args[i - 1] !== "--repo");
  const [question, topKArg] = positional;
  if (!question) {
    console.error('Usage: flash ask [--slug <slug>] [--repo <label>] "<question>" [topK]');
    process.exit(1);
  }

  const { store, close, name } = createStore();
  const filter = {
    ...(slug ? { slug } : {}),
    ...(repo ? { repo } : {}),
  };
  const response = await answerWithRag({
    question,
    embeddingClient: new OpenAIEmbeddingClient(),
    store,
    llmClient: new OpenAIChatClient(),
    topK: topKArg ? Number(topKArg) : 3,
    trace: createLoggerTracer({ model: Bun.env.CHAT_MODEL ?? "gpt-5.5" }),
    ...(slug || repo ? { filter } : {}),
  });
  await close();

  console.log(JSON.stringify({ store: name, slug, ...response }, null, 2));
};
