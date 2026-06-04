import { runAgent, type AgentRunnerResponse } from "./agent/runner";
import { createRetrieveRepoContextTool } from "./agent/tools/retrieve-repo-context";
import { ToolRegistry } from "./agent/tool";
import type { EmbeddingClient, LlmClient, SearchFilter, VectorSearchStore } from "./types";

export type RepoKnowledgeAgentInput = {
  question: string;
  embeddingClient: EmbeddingClient;
  store: VectorSearchStore;
  llmClient: LlmClient;
  topK?: number;
  maxTurns?: number;
  filter?: SearchFilter;
};

export type RepoKnowledgeAgentResponse = AgentRunnerResponse;

export const runRepoKnowledgeAgent = async ({
  question,
  embeddingClient,
  store,
  llmClient,
  topK = 4,
  maxTurns = 6,
  filter,
}: RepoKnowledgeAgentInput): Promise<RepoKnowledgeAgentResponse> => {
  const tools = new ToolRegistry([
    createRetrieveRepoContextTool({
      embeddingClient,
      store,
      defaultTopK: topK,
      filter,
    }),
  ]);

  return runAgent({
    question,
    llmClient,
    tools,
    maxTurns,
  });
};
