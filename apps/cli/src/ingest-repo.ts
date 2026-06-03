/**
 * `flash ingest-repo` — index a docs/repo working tree into the vector store,
 * with content-hash skip-if-unchanged and stale-chunk deletion via the document
 * registry. Ported from knowledge-assistant `cli/ingest.ts`; the `--path` flag
 * replaces the positional docs-dir argument. Repo-native source typing and
 * code-aware chunking arrive in Phase 4.
 */

import postgres from "postgres";
import {
  FileDocumentRegistry,
  PostgresDocumentRegistry,
  type DocumentRegistry,
  planRegistryUpdate,
  OpenAIEmbeddingClient,
  loadDocuments,
  addIndexMetadata,
  defaultIndexVersion,
  chunkMarkdownDocument,
  QdrantVectorStore,
  type EmbeddedChunk,
} from "@flash/knowledge";

type IngestStore = {
  name: "qdrant";
  upsertMany(chunks: EmbeddedChunk[]): Promise<void>;
  deleteMany(chunkIds: string[]): Promise<void>;
  close(): Promise<void>;
};

type IngestServices = {
  store: IngestStore;
  registry: DocumentRegistry;
  registryStore: "postgres" | "file";
  registryPath?: string;
};

const embeddingDimension = () => Number(Bun.env.EMBEDDING_DIMENSION ?? "1536");
const embeddingModel = () => Bun.env.EMBEDDING_MODEL ?? "text-embedding-3-small";
const indexVersion = () => Bun.env.INDEX_VERSION ?? defaultIndexVersion();
const registryStore = () => Bun.env.DOCUMENT_REGISTRY_STORE ?? "postgres";
const registryPath = () => Bun.env.DOCUMENT_REGISTRY_PATH ?? ".rag/document-registry.json";
const tenantId = () => Bun.env.TENANT_ID;
const siteId = () => Bun.env.SITE_ID;

const createRegistry = (db?: postgres.Sql): Pick<IngestServices, "registry" | "registryStore" | "registryPath"> => {
  const store = registryStore();
  if (store === "postgres") {
    if (!db) {
      throw new Error("DATABASE_URL is required when DOCUMENT_REGISTRY_STORE=postgres");
    }
    return { registry: new PostgresDocumentRegistry(db), registryStore: "postgres" };
  }
  if (store === "file") {
    const path = registryPath();
    return { registry: new FileDocumentRegistry(path), registryStore: "file", registryPath: path };
  }
  throw new Error(`Unsupported DOCUMENT_REGISTRY_STORE: ${store}. Use postgres or file.`);
};

const createServices = async (): Promise<IngestServices> => {
  const vectorStore = Bun.env.VECTOR_STORE ?? "qdrant";
  if (vectorStore !== "qdrant") {
    throw new Error(`Unsupported VECTOR_STORE: ${vectorStore}. Use qdrant.`);
  }

  const db = registryStore() === "postgres"
    ? postgres(Bun.env.DATABASE_URL ?? (() => {
        throw new Error("DATABASE_URL is required when DOCUMENT_REGISTRY_STORE=postgres");
      })())
    : undefined;
  const registry = createRegistry(db);

  const store = new QdrantVectorStore({
    url: Bun.env.QDRANT_URL ?? "http://localhost:6333",
    collection: Bun.env.QDRANT_COLLECTION ?? "flash_repo",
    dimension: embeddingDimension(),
    apiKey: Bun.env.QDRANT_API_KEY,
  });
  await store.ensureCollection();

  return {
    store: {
      name: "qdrant",
      upsertMany: (chunks) => store.upsertMany(chunks),
      deleteMany: (chunkIds) => store.deleteMany(chunkIds),
      close: () => db?.end() ?? Promise.resolve(),
    },
    ...registry,
  };
};

/** Parse `--path <dir>` (falling back to the first positional argument). */
const parsePath = (args: string[]): string | undefined => {
  const flagIndex = args.indexOf("--path");
  if (flagIndex !== -1) return args[flagIndex + 1];
  return args.find((a) => !a.startsWith("--"));
};

export const runIngestRepo = async (args: string[]): Promise<void> => {
  const docsDir = parsePath(args);
  if (!docsDir) {
    console.error("Usage: flash ingest-repo --path <dir>");
    process.exit(1);
  }

  const embeddingClient = new OpenAIEmbeddingClient();
  const { store, registry, registryStore: activeRegistryStore, registryPath: activeRegistryPath } = await createServices();

  const currentTenantId = tenantId();
  const currentSiteId = siteId();
  const documents = await loadDocuments(docsDir, {
    tenantId: currentTenantId,
    siteId: currentSiteId,
  });
  const chunks = documents.flatMap((doc) => chunkMarkdownDocument(doc, { maxChars: 800, overlapChars: 120 }));
  const currentEmbeddingModel = embeddingModel();
  const currentEmbeddingDimension = embeddingDimension();
  const currentIndexVersion = indexVersion();
  const indexedAt = new Date().toISOString();
  const indexedChunks = addIndexMetadata({
    documents,
    chunks,
    embeddingModel: currentEmbeddingModel,
    embeddingDimension: currentEmbeddingDimension,
    indexVersion: currentIndexVersion,
    indexedAt,
  });
  const registryState = await registry.read();
  const registryPlan = planRegistryUpdate(registryState, indexedChunks);
  const embeddings = await embeddingClient.embed(registryPlan.chunksToUpsert.map((chunk) => chunk.text));
  const embeddedChunks = registryPlan.chunksToUpsert.map((chunk, index) => ({ ...chunk, embedding: embeddings[index] }));

  await store.deleteMany(registryPlan.staleChunkIds);
  await store.upsertMany(embeddedChunks);
  await registry.write(registryPlan.next);
  await store.close();

  console.log(
    JSON.stringify(
      {
        docsDir,
        tenantId: currentTenantId,
        siteId: currentSiteId,
        documents: documents.length,
        chunks: chunks.length,
        upsertedChunks: embeddedChunks.length,
        deletedStaleChunks: registryPlan.staleChunkIds.length,
        skippedDocuments: registryPlan.skippedSourcePaths.length,
        registryStore: activeRegistryStore,
        ...(activeRegistryPath ? { registryPath: activeRegistryPath } : {}),
        store: store.name,
        embeddingModel: currentEmbeddingModel,
        embeddingDimension: currentEmbeddingDimension,
        indexVersion: currentIndexVersion,
        indexedAt,
      },
      null,
      2,
    ),
  );
};
