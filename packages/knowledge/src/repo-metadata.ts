import type { RepoMetadata } from "./types";

/**
 * Pick the repo-native metadata fields (source type + repo coordinates) from a
 * document or chunk, omitting any that are absent. Used by the chunkers to
 * propagate this metadata onto every chunk without writing `undefined` keys
 * (so existing fixed-shape chunk assertions stay green for doc-only inputs).
 */
export const repoMetadata = (source: RepoMetadata): RepoMetadata => ({
  ...(source.sourceType ? { sourceType: source.sourceType } : {}),
  ...(source.repo ? { repo: source.repo } : {}),
  ...(source.slug ? { slug: source.slug } : {}),
  ...(source.prNumber !== undefined ? { prNumber: source.prNumber } : {}),
  ...(source.commitSha ? { commitSha: source.commitSha } : {}),
  ...(source.filePath ? { filePath: source.filePath } : {}),
});
