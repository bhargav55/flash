#!/usr/bin/env bun
/**
 * `flash` — Flash Discover CLI. Subcommands over the @flash/knowledge library:
 *
 *   flash ingest-repo --path <dir> [--repo <label>]  index a repo working tree
 *   flash ask [--slug <slug>] "<question>" [topK]     grounded, cited answer
 *   flash explain-plan <slug>                         summarize a PRD/plan
 *
 * Built over the @flash/knowledge library. Repo-native source typing and
 * code-aware chunking land at ingest; slug scoping flows through retrieval.
 */

import { runAsk } from "./ask";
import { runExplainPlan } from "./explain-plan";
import { runIngestRepo } from "./ingest-repo";

const usage = (): never => {
  console.error(
    [
      "Usage:",
      "  flash ingest-repo --path <dir> [--repo <label>]",
      '  flash ask [--slug <slug>] "<question>" [topK]',
      "  flash explain-plan <slug>",
    ].join("\n"),
  );
  process.exit(1);
};

const main = async (): Promise<void> => {
  const [command, ...rest] = Bun.argv.slice(2);
  switch (command) {
    case "ingest-repo":
    case "ingest":
      await runIngestRepo(rest);
      return;
    case "ask":
      await runAsk(rest);
      return;
    case "explain-plan":
      await runExplainPlan(rest);
      return;
    default:
      usage();
  }
};

await main();
