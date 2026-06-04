import { describe, expect, it } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { loadDocuments } from "../src/loader";

const writeFileAt = async (root: string, relativePath: string, text: string) => {
  const fullPath = join(root, relativePath);
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, text, "utf8");
};

const tmpDir = () => join((import.meta.dirname ?? import.meta.dir), ".tmp", randomUUID());

describe("loadDocuments repo-native classification", () => {
  it("classifies prds, plans, source code, tests, and plain repo files", async () => {
    const root = tmpDir();
    await writeFileAt(root, "prds/flash-v1.md", "# PRD\nFlash.");
    await writeFileAt(root, "plans/flash-v1.md", "# Plan\nPhases.");
    await writeFileAt(root, "src/derive.ts", "export const deriveStage = () => 1;\n");
    await writeFileAt(root, "tests/derive.test.ts", "import { it } from 'vitest';\n");
    await writeFileAt(root, "README.md", "# Readme\n");
    await writeFileAt(root, "package.json", '{"name":"x"}');
    await writeFileAt(root, "notes.pdf", "ignored");

    const docs = await loadDocuments(root, { repo: "flash" });
    const byPath = new Map(docs.map((d) => [d.sourcePath, d]));

    expect(byPath.get("prds/flash-v1.md")?.sourceType).toBe("prd");
    expect(byPath.get("prds/flash-v1.md")?.slug).toBe("flash-v1");
    expect(byPath.get("plans/flash-v1.md")?.sourceType).toBe("plan");
    expect(byPath.get("plans/flash-v1.md")?.slug).toBe("flash-v1");
    expect(byPath.get("src/derive.ts")?.sourceType).toBe("source_code");
    expect(byPath.get("tests/derive.test.ts")?.sourceType).toBe("test");
    expect(byPath.get("README.md")?.sourceType).toBe("repo_file");
    expect(byPath.get("package.json")?.sourceType).toBe("repo_file");

    // .pdf is unsupported and skipped; every loaded doc carries the repo label + filePath.
    expect(byPath.has("notes.pdf")).toBe(false);
    expect(docs.every((d) => d.repo === "flash")).toBe(true);
    expect(byPath.get("src/derive.ts")?.filePath).toBe("src/derive.ts");
  });

  it("skips node_modules and other build/vcs directories", async () => {
    const root = tmpDir();
    await writeFileAt(root, "src/index.ts", "export const x = 1;\n");
    await writeFileAt(root, "node_modules/dep/index.ts", "export const y = 2;\n");
    await writeFileAt(root, ".git/config.ts", "export const z = 3;\n");

    const docs = await loadDocuments(root);
    expect(docs.map((d) => d.sourcePath)).toEqual(["src/index.ts"]);
  });
});
