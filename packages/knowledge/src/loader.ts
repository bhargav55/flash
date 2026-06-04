import { readdir, readFile, stat } from "node:fs/promises";
import { basename, extname, join, relative } from "node:path";
import type { Document, SourceType, SupportedExtension } from "./types";

/** Allow-list of file extensions Discover ingests. Doc + code + config. */
const SUPPORTED_EXTENSIONS = new Set<string>([
  ".md",
  ".txt",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
]);

/** Config files allowed by exact basename (their extension `.json` is otherwise too broad). */
const SUPPORTED_FILENAMES = new Set<string>(["package.json", "tsconfig.json"]);

/** Directories never worth indexing when walking a repo working tree. */
const IGNORED_DIRS = new Set<string>([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".rag",
]);

export type LoadDocumentsOptions = {
  tenantId?: string;
  siteId?: string;
  /** Repo label stamped onto every loaded document (e.g. "owner/repo" or "flash"). */
  repo?: string;
};

const normalizePath = (path: string) => path.split(/[\\/]+/).join("/");

const isSupportedFile = (file: string): boolean =>
  SUPPORTED_EXTENSIONS.has(extname(file)) || SUPPORTED_FILENAMES.has(basename(file));

const CODE_EXTENSIONS = new Set<string>([".ts", ".tsx", ".js", ".jsx"]);

/**
 * Classify a repo-relative path into a source type. PRDs and plans live in
 * `prds/`/`plans/`; code under `src/`; tests under `tests/` or `*.test.*`;
 * everything else is a plain repo file.
 */
const classifySourceType = (relativePath: string): SourceType => {
  if (/^prds\/[^/]+\.md$/.test(relativePath)) return "prd";
  if (/^plans\/[^/]+\.md$/.test(relativePath)) return "plan";
  if (relativePath.startsWith("tests/") || /\.test\.[tj]sx?$/.test(relativePath)) return "test";
  if (relativePath.startsWith("src/") && CODE_EXTENSIONS.has(extname(relativePath))) return "source_code";
  if (CODE_EXTENSIONS.has(extname(relativePath))) return "source_code";
  return "repo_file";
};

/** Slug for prd/plan sources: prds/flash-v1.md -> "flash-v1"; otherwise undefined. */
const slugFor = (relativePath: string, sourceType: SourceType): string | undefined => {
  if (sourceType !== "prd" && sourceType !== "plan") return undefined;
  return basename(relativePath, ".md");
};

const inferDomain = (sourcePath: string): string => {
  const [firstPart] = sourcePath.split("/");
  return firstPart.includes(".") ? "general" : firstPart;
};

const scopedSourcePath = (sourcePath: string, { tenantId, siteId }: LoadDocumentsOptions): string => {
  if (!tenantId && !siteId) return sourcePath;
  if (!tenantId || !siteId) {
    throw new Error("tenantId and siteId must be provided together when loading scoped documents");
  }
  return normalizePath(`${tenantId}/${siteId}/${sourcePath}`);
};

const walk = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true });
  const paths = await Promise.all(
    entries.map(async (entry) => {
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) return [];
        return walk(join(dir, entry.name));
      }
      return [join(dir, entry.name)];
    }),
  );

  return paths.flat();
};

export const loadDocuments = async (docsDir: string, options: LoadDocumentsOptions = {}): Promise<Document[]> => {
  try {
    const info = await stat(docsDir);
    if (!info.isDirectory()) throw new Error("not a directory");
  } catch {
    throw new Error(`Docs directory not found: ${docsDir}`);
  }

  const files = await walk(docsDir);
  const supportedFiles = files
    .filter((file) => isSupportedFile(file))
    .sort((a, b) => normalizePath(relative(docsDir, a)).localeCompare(normalizePath(relative(docsDir, b))));

  return Promise.all(
    supportedFiles.map(async (file) => {
      const text = await readFile(file, "utf8");
      const relativePath = normalizePath(relative(docsDir, file));
      const sourcePath = scopedSourcePath(relativePath, options);
      const extension = extname(file) as SupportedExtension;
      const sourceType = classifySourceType(relativePath);
      const slug = slugFor(relativePath, sourceType);

      return {
        sourcePath,
        extension,
        sizeBytes: Buffer.byteLength(text, "utf8"),
        domain: options.siteId ?? inferDomain(sourcePath),
        text,
        sourceType,
        filePath: relativePath,
        ...(slug ? { slug } : {}),
        ...(options.repo ? { repo: options.repo } : {}),
        ...(options.tenantId ? { tenantId: options.tenantId } : {}),
        ...(options.siteId ? { siteId: options.siteId } : {}),
      };
    }),
  );
};
