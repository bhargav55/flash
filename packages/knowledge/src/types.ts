export type SupportedExtension =
  | ".md"
  | ".txt"
  | ".ts"
  | ".tsx"
  | ".js"
  | ".jsx"
  | ".json";

/**
 * What kind of repository artifact a document/chunk came from. This is the
 * repo-native extension over the original doc-only corpus: it lets Discover
 * scope retrieval to PRDs, plans, source code, or tests.
 */
export type SourceType = "repo_file" | "prd" | "plan" | "source_code" | "test";

/** Repo-native metadata shared by documents and chunks (all optional, additive). */
export type RepoMetadata = {
  sourceType?: SourceType;
  /** "owner/repo" or a local repo label the artifact belongs to. */
  repo?: string;
  /** PRD/plan slug (basename without extension) for prd/plan sources. */
  slug?: string;
  prNumber?: number;
  commitSha?: string;
  /** Path of the file within its repo working tree. */
  filePath?: string;
};

export type Document = {
  sourcePath: string;
  extension: SupportedExtension;
  sizeBytes: number;
  domain: string;
  text: string;
  tenantId?: string;
  siteId?: string;
} & RepoMetadata;

export type Chunk = {
  id: string;
  sourcePath: string;
  domain: string;
  index: number;
  text: string;
  headingPath?: string[];
  /** Code analogue of headingPath: the top-level symbol breadcrumb for code chunks. */
  functionPath?: string[];
  tenantId?: string;
  siteId?: string;
} & RepoMetadata;

export type ChunkOptions = {
  maxChars: number;
  overlapChars: number;
};

export type IndexMetadata = {
  contentHash?: string;
  chunkHash?: string;
  embeddingModel?: string;
  embeddingDimension?: number;
  indexVersion?: string;
  indexedAt?: string;
};

export type IndexedChunk = Chunk & Required<IndexMetadata>;

export type EmbeddedChunk = Chunk & IndexMetadata & {
  embedding: number[];
};

export type SearchResult = {
  chunk: EmbeddedChunk;
  score: number;
};

export type SearchFilter = {
  tenantId?: string;
  siteId?: string;
  sourceType?: SourceType;
  repo?: string;
  slug?: string;
};

export type EmbeddingClient = {
  embed(input: string[]): Promise<number[][]>;
};

export type VectorSearchStore = {
  search(queryEmbedding: number[], topK: number, filter?: SearchFilter): Promise<SearchResult[]> | SearchResult[];
};

export type LlmPrompt = {
  system: string;
  user: string;
};

export type LlmClient = {
  answer(prompt: LlmPrompt): Promise<string>;
};

export type RagRetrievedChunkTrace = {
  chunkId: string;
  sourcePath: string;
  headingPath?: string[];
  score: number;
  contentHash?: string;
  chunkHash?: string;
  embeddingModel?: string;
  embeddingDimension?: number;
  indexVersion?: string;
  indexedAt?: string;
};

export type RagTraceTimings = {
  embedding: number;
  vectorSearch: number;
  promptBuild: number;
  llm: number;
  validation: number;
  total: number;
};

export type RagTraceEvent = {
  event: "rag.answer.completed" | "rag.answer.failed";
  requestId: string;
  question: string;
  topK: number;
  model?: string;
  retrievedChunks: RagRetrievedChunkTrace[];
  timingsMs: RagTraceTimings;
  error?: {
    name: string;
    message: string;
  };
};

export type RagTracer = {
  requestId?: string;
  model?: string;
  nowMs?: () => number;
  log(event: RagTraceEvent): void;
};
