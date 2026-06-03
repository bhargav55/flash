#!/usr/bin/env bun
/**
 * `flash` — Flash Discover CLI. Subcommands over the @flash/knowledge library:
 *
 *   flash ingest-repo --path <dir>   index a docs/repo working tree
 *   flash ask "<question>" [topK]    grounded, cited answer
 *
 * Ported from knowledge-assistant `cli/ingest.ts` and `cli/ask.ts`; behaviour
 * preserved. Repo-native source typing and slug-scoped queries arrive in later
 * phases.
 */

import { runAsk } from "./ask";
import { runIngestRepo } from "./ingest-repo";

const usage = (): never => {
  console.error(
    [
      "Usage:",
      "  flash ingest-repo --path <dir>",
      '  flash ask "<question>" [topK]',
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
    default:
      usage();
  }
};

await main();
