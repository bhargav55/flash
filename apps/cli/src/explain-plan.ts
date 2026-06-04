/**
 * `flash explain-plan <slug>` — a slug-scoped query that summarizes a PRD/plan
 * and its acceptance criteria, boosting `prds/<slug>.md` and `plans/<slug>.md`
 * (and related code) via a slug filter. Thin wrapper over `flash ask --slug`.
 */

import { runAsk } from "./ask";

export const runExplainPlan = async (args: string[]): Promise<void> => {
  const slug = args.find((a) => !a.startsWith("--"));
  if (!slug) {
    console.error("Usage: flash explain-plan <slug>");
    process.exit(1);
  }
  await runAsk([
    "--slug",
    slug,
    `Summarize the plan for "${slug}": its architectural decisions, phases, and acceptance criteria.`,
  ]);
};
