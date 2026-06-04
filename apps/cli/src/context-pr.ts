/**
 * `flash context-pr <n> "<question>"` — retrieve repo context for a question
 * related to PR #n. V1 ingests the local working tree, which carries no PR
 * number, so this scopes by repo and threads the PR number into the query;
 * true prNumber-scoped filtering arrives with GitHub-API ingestion (a
 * fast-follow). See PRD §9.5.
 */

import { runAsk } from "./ask";

export const runContextPr = async (args: string[]): Promise<void> => {
  const positional = args.filter((a) => !a.startsWith("--"));
  const [prNumber, question] = positional;
  if (!prNumber || !question) {
    console.error('Usage: flash context-pr <n> "<question>"');
    process.exit(1);
  }
  const repo = args.includes("--repo") ? args[args.indexOf("--repo") + 1] : undefined;
  await runAsk([
    ...(repo ? ["--repo", repo] : []),
    `Regarding PR #${prNumber}: ${question}`,
  ]);
};
