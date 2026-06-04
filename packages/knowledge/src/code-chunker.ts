import { chunkDocument } from "./chunker";
import { repoMetadata } from "./repo-metadata";
import type { Chunk, ChunkOptions, Document } from "./types";

/**
 * Lightweight code-aware chunker for `.ts/.tsx/.js/.jsx`. It splits a source
 * file on TOP-LEVEL symbol boundaries (function/class/interface/type/enum/const
 * declarations at column 0, with or without `export`/`default`) so each chunk is
 * a coherent symbol rather than an arbitrary character window, and records a
 * `functionPath` breadcrumb (the symbol name) — the code analogue of a markdown
 * `headingPath`. Anything before the first symbol (imports/preamble) becomes its
 * own chunk. A segment larger than `maxChars` falls back to the fixed-size
 * windowing of `chunkDocument`. AST-perfect chunking is out of scope for V1.
 */

const SYMBOL_PATTERN =
  /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(function|class|interface|type|enum|const|let|var)\s+([A-Za-z0-9_$]+)/;

const slugify = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "symbol";

type CodeSegment = { name?: string; text: string };

const parseSegments = (text: string): CodeSegment[] => {
  const lines = text.split(/\r?\n/);
  const segments: CodeSegment[] = [];
  let currentName: string | undefined;
  let currentLines: string[] = [];

  const flush = () => {
    const segmentText = currentLines.join("\n").trim();
    if (segmentText) segments.push({ name: currentName, text: segmentText });
  };

  for (const line of lines) {
    const match = line.match(SYMBOL_PATTERN);
    if (match) {
      flush();
      currentName = match[2];
      currentLines = [line];
      continue;
    }
    currentLines.push(line);
  }
  flush();

  return segments;
};

export const chunkCodeDocument = (doc: Document, options: ChunkOptions): Chunk[] => {
  if (options.maxChars <= 0) throw new Error("maxChars must be greater than 0");
  if (options.overlapChars < 0) throw new Error("overlapChars must be non-negative");
  if (options.overlapChars >= options.maxChars) {
    throw new Error("overlapChars must be smaller than maxChars");
  }

  const segments = parseSegments(doc.text);
  if (segments.length === 0) return chunkDocument(doc, options);

  const chunks: Chunk[] = [];

  for (const segment of segments) {
    // Fixed-size fallback for oversized segments, preserving the symbol breadcrumb.
    const segmentDoc: Document = { ...doc, text: segment.text };
    const segmentChunks = chunkDocument(segmentDoc, options);

    for (const segmentChunk of segmentChunks) {
      const index = chunks.length;
      const id = segment.name
        ? `${doc.sourcePath}#symbol-${slugify(segment.name)}-chunk-${index}`
        : `${doc.sourcePath}#chunk-${index}`;
      chunks.push({
        ...segmentChunk,
        id,
        index,
        ...(segment.name ? { functionPath: [segment.name] } : {}),
        ...repoMetadata(doc),
      });
    }
  }

  return chunks;
};
