import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const pkg = (name: string) => resolve(__dirname, `packages/${name}/src/index.ts`);

export default defineConfig({
  resolve: {
    alias: {
      "@flash/shared": pkg("shared"),
      "@flash/agent-runner": pkg("agent-runner"),
      "@flash/github": pkg("github"),
      "@flash/runtime": pkg("runtime"),
      "@flash/build": pkg("build"),
      "@flash/knowledge": pkg("knowledge"),
    },
  },
  test: {
    include: ["{apps,packages}/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", "**/.tmp/**"],
    setupFiles: ["./vitest.setup.ts"],
  },
});
