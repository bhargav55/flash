import { describe, expect, it } from "vitest";
import { InMemoryVectorStore } from "../src/vector-store";
import type { EmbeddedChunk } from "../src/types";

const chunk = (id: string, sourceType: EmbeddedChunk["sourceType"], slug?: string): EmbeddedChunk => ({
  id,
  sourcePath: `${id}.md`,
  domain: "flash",
  index: 0,
  text: id,
  embedding: [1, 0, 0],
  sourceType,
  repo: "flash",
  ...(slug ? { slug } : {}),
});

describe("InMemoryVectorStore repo-native filters", () => {
  const store = new InMemoryVectorStore();
  store.addMany([
    chunk("prd", "prd", "flash-v1"),
    chunk("plan", "plan", "flash-v1"),
    chunk("code", "source_code"),
    chunk("other-plan", "plan", "other"),
  ]);

  it("scopes by sourceType", () => {
    const results = store.search([1, 0, 0], 10, { sourceType: "plan" });
    expect(results.map((r) => r.chunk.id).sort()).toEqual(["other-plan", "plan"]);
  });

  it("scopes by slug", () => {
    const results = store.search([1, 0, 0], 10, { slug: "flash-v1" });
    expect(results.map((r) => r.chunk.id).sort()).toEqual(["plan", "prd"]);
  });

  it("scopes by repo", () => {
    const results = store.search([1, 0, 0], 10, { repo: "flash" });
    expect(results).toHaveLength(4);
  });

  it("combines sourceType and slug", () => {
    const results = store.search([1, 0, 0], 10, { sourceType: "plan", slug: "flash-v1" });
    expect(results.map((r) => r.chunk.id)).toEqual(["plan"]);
  });
});
