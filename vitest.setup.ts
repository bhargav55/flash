/**
 * Test runtime shim. The ported Flash Discover code targets the Bun runtime and
 * reads configuration via `Bun.env`. Vitest runs its workers under Node, where
 * the `Bun` global is absent, so we provide the minimal surface the tests touch
 * (env + argv) backed by Node's `process`. Production runs under real Bun and
 * ignores this file entirely.
 */

const g = globalThis as { Bun?: { env: NodeJS.ProcessEnv; argv: string[] } };

if (typeof g.Bun === "undefined") {
  g.Bun = {
    env: process.env,
    argv: process.argv,
  };
}
