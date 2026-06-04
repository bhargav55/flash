/**
 * Local KnowledgeContextProvider backed by @flash/knowledge: embeds the query
 * and searches the configured vector store, returning compact excerpts for the
 * planner/reviewer. This is the opt-in path; Build's default stays the no-op so
 * it never hard depends on a running Discover stack.
 */

import type { EmbeddingClient, SearchFilter, VectorSearchStore } from "@flash/knowledge";
import type { KnowledgeContext, KnowledgeContextProvider, KnowledgeContextSource } from "./knowledge";

export type LocalKnowledgeProviderOptions = {
  embeddingClient: EmbeddingClient;
  store: VectorSearchStore;
  /** Repo label to scope retrieval to (matches what `flash ingest-repo --repo` stamped). */
  repo?: string;
  topK?: number;
  /** Max characters of each excerpt included in the prompt. */
  excerptChars?: number;
};

const truncate = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, max)}…`;

export const createLocalKnowledgeProvider = ({
  embeddingClient,
  store,
  repo,
  topK = 5,
  excerptChars = 600,
}: LocalKnowledgeProviderOptions): KnowledgeContextProvider => {
  const retrieve = async (query: string, filter: SearchFilter): Promise<KnowledgeContext> => {
    const [embedding] = await embeddingClient.embed([query]);
    const results = await store.search(embedding, topK, { ...(repo ? { repo } : {}), ...filter });
    const sources: KnowledgeContextSource[] = results.map(({ chunk, score }) => ({
      sourcePath: chunk.sourcePath,
      sourceType: chunk.sourceType,
      excerpt: truncate(chunk.text, excerptChars),
      score,
    }));
    return { sources };
  };

  return {
    contextForPrd: ({ prd }) => retrieve(prd, {}),
    contextForReview: ({ slug, diff }) => retrieve(`${slug}\n\n${diff}`, {}),
  };
};
