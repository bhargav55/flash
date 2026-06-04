import { describe, expect, it } from "vitest";
import { chunkCodeDocument } from "../src/code-chunker";
import { chunkRepoDocument } from "../src/repo-chunker";
import type { Document } from "../src/types";

const codeDoc = (text: string): Document => ({
  sourcePath: "src/derive.ts",
  extension: ".ts",
  sizeBytes: Buffer.byteLength(text, "utf8"),
  domain: "src",
  text,
  sourceType: "source_code",
  repo: "flash",
  filePath: "src/derive.ts",
});

describe("chunkCodeDocument", () => {
  it("splits on top-level symbol boundaries and records a functionPath breadcrumb", () => {
    const text = [
      'import { x } from "./x";',
      "",
      "export const planPath = (slug: string): string => `plans/${slug}.md`;",
      "",
      "export function deriveStage(pr: number): number {",
      "  return pr;",
      "}",
      "",
      "interface Stage {",
      "  stage: string;",
      "}",
    ].join("\n");

    const chunks = chunkCodeDocument(codeDoc(text), { maxChars: 800, overlapChars: 100 });

    // One preamble chunk (imports) + one per top-level symbol.
    const functionPaths = chunks.map((c) => c.functionPath?.[0]);
    expect(functionPaths).toContain("planPath");
    expect(functionPaths).toContain("deriveStage");
    expect(functionPaths).toContain("Stage");

    const derive = chunks.find((c) => c.functionPath?.[0] === "deriveStage");
    expect(derive?.text).toContain("export function deriveStage");
    expect(derive?.id).toBe("src/derive.ts#symbol-derivestage-chunk-2");

    // Repo metadata propagates onto every code chunk.
    expect(chunks.every((c) => c.sourceType === "source_code" && c.repo === "flash")).toBe(true);
  });

  it("falls back to fixed-size chunking when there are no top-level symbols", () => {
    const text = "just some prose with no declarations at all\nsecond line\n";
    const chunks = chunkCodeDocument(codeDoc(text), { maxChars: 800, overlapChars: 100 });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].functionPath).toBeUndefined();
    expect(chunks[0].id).toBe("src/derive.ts#chunk-0");
  });

  it("routes .ts through the code chunker via chunkRepoDocument", () => {
    const text = "export const answer = 42;\n";
    const chunks = chunkRepoDocument(codeDoc(text), { maxChars: 800, overlapChars: 100 });
    expect(chunks[0].functionPath).toEqual(["answer"]);
  });
});
