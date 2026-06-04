/**
 * Build × Discover seam. The planner and reviewer can be fed compact, grounded
 * repository context (retrieved by Flash Discover) without Build ever hard
 * depending on Discover: the default provider is a no-op, so Build runs fully
 * standalone. A local provider backed by `@flash/knowledge` lives in
 * `./knowledge-local` and is wired in only when configured.
 */

export type KnowledgeContextSource = {
  sourcePath: string;
  sourceType?: string;
  /** A short, retrieved excerpt the agent can ground on. */
  excerpt: string;
  score?: number;
};

export type KnowledgeContext = {
  sources: KnowledgeContextSource[];
};

export type KnowledgeContextProvider = {
  contextForPrd(input: { slug: string; prd: string; repoPath?: string }): Promise<KnowledgeContext>;
  contextForReview(input: { slug: string; diff: string; plan: string }): Promise<KnowledgeContext>;
};

/** The default: returns nothing, so prompts are unchanged and Build never needs Discover. */
export const noopKnowledgeProvider: KnowledgeContextProvider = {
  async contextForPrd() {
    return { sources: [] };
  },
  async contextForReview() {
    return { sources: [] };
  },
};

/**
 * Render retrieved context as a Markdown block to prepend to an agent prompt.
 * Returns "" when there are no sources, so callers can prepend unconditionally.
 */
export const renderKnowledgeContext = (context: KnowledgeContext, heading = "Retrieved repository context"): string => {
  if (context.sources.length === 0) return "";
  const blocks = context.sources.map((source, i) => {
    const label = source.sourceType ? `${source.sourcePath} (${source.sourceType})` : source.sourcePath;
    return [`## [${i + 1}] ${label}`, "", source.excerpt.trim()].join("\n");
  });
  return [`# ${heading}`, "", ...blocks, "", "---", "", ""].join("\n");
};
