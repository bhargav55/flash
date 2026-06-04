import { chunkCodeDocument } from "./code-chunker";
import { chunkDocument } from "./chunker";
import { chunkMarkdownDocument } from "./markdown-section-chunker";
import type { Chunk, ChunkOptions, Document } from "./types";

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx"]);

/**
 * Chunk a document by kind: markdown-section chunking for `.md`, code-aware
 * symbol chunking for `.ts/.tsx/.js/.jsx`, and the fixed-size fallback for
 * everything else (`.txt`, `.json`, …). Repo metadata propagates through each.
 */
export const chunkRepoDocument = (doc: Document, options: ChunkOptions): Chunk[] => {
  if (doc.extension === ".md") return chunkMarkdownDocument(doc, options);
  if (CODE_EXTENSIONS.has(doc.extension)) return chunkCodeDocument(doc, options);
  return chunkDocument(doc, options);
};
