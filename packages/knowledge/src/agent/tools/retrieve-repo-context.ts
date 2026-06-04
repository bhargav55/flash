import { z } from "zod";
import type { EmbeddingClient, SearchFilter, SearchResult, SourceType, VectorSearchStore } from "../../types";
import type { AgentToolDefinition } from "../tool";

export type RetrievedRepoChunk = {
  sourcePath: string;
  chunkId: string;
  score: number;
  headingPath?: string[];
  functionPath?: string[];
  sourceType?: SourceType;
  text: string;
};

export type RetrieveRepoContextResult = {
  query: string;
  chunks: RetrievedRepoChunk[];
  rawResults: SearchResult[];
};

type CreateRetrieveRepoContextToolInput = {
  embeddingClient: EmbeddingClient;
  store: VectorSearchStore;
  defaultTopK?: number;
  filter?: SearchFilter;
};

const SOURCE_TYPES = ["repo_file", "prd", "plan", "source_code", "test"] as const;

export const createRetrieveRepoContextTool = ({
  embeddingClient,
  store,
  defaultTopK = 4,
  filter,
}: CreateRetrieveRepoContextToolInput): AgentToolDefinition => {
  const inputSchema = z.object({
    query: z.string().min(1),
    topK: z.number().int().min(1).max(10).default(defaultTopK),
    sourceType: z.enum(SOURCE_TYPES).optional(),
    repo: z.string().min(1).optional(),
    slug: z.string().min(1).optional(),
  });

  return {
    name: "retrieve_repo_context",
    description:
      "Search indexed repository PRDs, plans, source code, tests, and architecture notes. " +
      "Optionally scope with sourceType/repo/slug. Use this before answering repo-specific questions.",
    inputSchema,
    async execute(input) {
      const { query, topK, sourceType, repo, slug } = inputSchema.parse(input);
      const [embedding] = await embeddingClient.embed([query]);
      const effectiveFilter: SearchFilter = {
        ...filter,
        ...(sourceType ? { sourceType } : {}),
        ...(repo ? { repo } : {}),
        ...(slug ? { slug } : {}),
      };
      const rawResults = await store.search(embedding, topK, effectiveFilter);

      return {
        query,
        rawResults,
        chunks: rawResults.map(({ chunk, score }) => ({
          sourcePath: chunk.sourcePath,
          chunkId: chunk.id,
          score,
          headingPath: chunk.headingPath,
          functionPath: chunk.functionPath,
          sourceType: chunk.sourceType,
          text: chunk.text,
        })),
      } satisfies RetrieveRepoContextResult;
    },
  };
};
