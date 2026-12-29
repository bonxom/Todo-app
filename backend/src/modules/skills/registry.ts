import { createHash } from "node:crypto";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  MAX_DOCUMENT_CHARS,
  MAX_TURN_SKILL_CHARS,
  SkillError,
} from "./types.js";
import type {
  SkillActivation,
  SkillDocument,
  SkillRegistry,
  SkillSummary,
} from "./types.js";

const documentPath = z
  .string()
  .refine(
    (value) =>
      value.endsWith(".md") &&
      !isAbsolute(value) &&
      !/[\\\x00-\x1f?#%:]/.test(value) &&
      value
        .split("/")
        .every((part) => part !== "" && part !== "." && part !== ".."),
    "Expected a canonical relative Markdown path",
  );
const manifestSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9-]+$/),
    description: z.string().trim().min(1),
    entrypoint: documentPath,
    documents: z.array(documentPath).min(1),
    activation: z.enum(["always", "on_demand"]).default("on_demand"),
  })
  .refine(
    (manifest) =>
      new Set(manifest.documents).size === manifest.documents.length &&
      manifest.documents.includes(manifest.entrypoint),
    "Documents must be unique and include the entrypoint",
  );

export interface SkillSourceDocument {
  path: string;
  text: string;
}

export interface SkillSource {
  id: string;
  description: string;
  entrypoint: string;
  documents: readonly SkillSourceDocument[];
  activation?: SkillActivation;
}

export interface NormalizedSkill {
  id: string;
  description: string;
  entrypoint: string;
  activation: SkillActivation;
  version: string;
  documents: readonly SkillSourceDocument[];
}

export function contentHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Validate one complete skill manifest and its documents. Filesystem loading and
 * database release snapshots share this path so version hashes cannot drift.
 */
export function normalizeSkillSource(source: SkillSource): NormalizedSkill {
  let manifest: z.infer<typeof manifestSchema>;
  try {
    manifest = manifestSchema.parse({
      id: source.id,
      description: source.description,
      entrypoint: source.entrypoint,
      documents: source.documents.map((document) => document.path),
      activation: source.activation,
    });
  } catch (error) {
    throw new SkillError("SKILL_REGISTRY_INVALID", "Invalid skill manifest.", {
      cause: error,
    });
  }
  const documents = [...source.documents].sort((left, right) =>
    compareStrings(left.path, right.path),
  );
  if (documents.length !== manifest.documents.length) {
    throw new SkillError(
      "SKILL_REGISTRY_INVALID",
      "Skill documents must match the manifest.",
    );
  }
  for (const document of documents) {
    if (document.text.length > MAX_DOCUMENT_CHARS) {
      throw new SkillError(
        "SKILL_CONTENT_TOO_LARGE",
        `Skill document exceeds ${MAX_DOCUMENT_CHARS} characters: ${manifest.id}/${document.path}`,
      );
    }
  }
  const paths = documents.map((document) => document.path);
  const version = contentHash(
    JSON.stringify({
      manifest: {
        id: manifest.id,
        description: manifest.description,
        entrypoint: manifest.entrypoint,
        documents: paths,
        activation: manifest.activation,
      },
      documents: documents.map((document) => [document.path, document.text]),
    }),
  );
  return Object.freeze({
    id: manifest.id,
    description: manifest.description,
    entrypoint: manifest.entrypoint,
    activation: manifest.activation,
    version,
    documents: Object.freeze(
      documents.map((document) =>
        Object.freeze({ path: document.path, text: document.text }),
      ),
    ),
  });
}

/** Build the immutable read surface from already normalized skill snapshots. */
export function buildSkillRegistry(
  skills: readonly NormalizedSkill[],
): SkillRegistry {
  const summaries = new Map<string, SkillSummary>();
  const entrypoints = new Map<string, string>();
  const docs = new Map<string, Map<string, SkillDocument>>();
  const ordered = [...skills].sort((left, right) =>
    compareStrings(left.id, right.id),
  );
  for (const skill of ordered) {
    if (summaries.has(skill.id)) {
      throw new SkillError(
        "SKILL_REGISTRY_INVALID",
        `Duplicate skill ID: ${skill.id}`,
      );
    }
    summaries.set(
      skill.id,
      Object.freeze({
        id: skill.id,
        description: skill.description,
        version: skill.version,
        activation: skill.activation,
      }),
    );
    entrypoints.set(skill.id, skill.entrypoint);
    docs.set(
      skill.id,
      new Map(
        skill.documents.map((document) => [
          document.path,
          Object.freeze({
            skillId: skill.id,
            document: document.path,
            version: skill.version,
            uri: `skill://${skill.id}/${document.path
              .split("/")
              .map(encodeURIComponent)
              .join("/")}`,
            text: document.text,
          }),
        ]),
      ),
    );
  }
  return Object.freeze({
    list: () => [...summaries.values()],
    documents: () =>
      [...docs.values()].flatMap((documents) => [...documents.values()]),
    read(skillId: string, document?: string): SkillDocument {
      const documents = docs.get(skillId);
      if (!documents)
        throw new SkillError("SKILL_NOT_FOUND", `Unknown skill: ${skillId}`);
      const selected = document ?? entrypoints.get(skillId)!;
      const result = documents.get(selected);
      if (!result)
        throw new SkillError(
          "SKILL_DOCUMENT_NOT_FOUND",
          `Unknown skill document: ${skillId}/${selected}`,
        );
      return result;
    },
  });
}

function assertContained(root: string, target: string): void {
  const path = relative(root, target);
  if (
    !path ||
    isAbsolute(path) ||
    path === ".." ||
    path.startsWith(`..${sep}`)
  ) {
    throw new SkillError(
      "SKILL_REGISTRY_INVALID",
      "Skill assets must stay inside their owning directory.",
    );
  }
}

async function readAsset(root: string, path: string): Promise<string> {
  const resolved = await realpath(path);
  assertContained(root, resolved);
  if (!(await stat(resolved)).isFile()) {
    throw new SkillError(
      "SKILL_REGISTRY_INVALID",
      "Skill assets must be regular files.",
    );
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(
    await readFile(resolved),
  );
}

/** Read and validate every skill directory under one root. */
export async function loadSkillSnapshots(
  root: URL,
): Promise<NormalizedSkill[]> {
  try {
    const rootPath = await realpath(fileURLToPath(root));
    const skills: NormalizedSkill[] = [];
    const seen = new Set<string>();
    for (const entry of (await readdir(rootPath, { withFileTypes: true })).sort(
      (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    )) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const skillPath = await realpath(join(rootPath, entry.name));
      assertContained(rootPath, skillPath);
      if (!(await stat(skillPath)).isDirectory()) {
        throw new SkillError(
          "SKILL_REGISTRY_INVALID",
          "Skill entries must be directories.",
        );
      }
      const manifest = manifestSchema.parse(
        JSON.parse(
          await readAsset(skillPath, join(skillPath, "manifest.json")),
        ),
      );
      if (manifest.id !== entry.name || seen.has(manifest.id)) {
        throw new SkillError(
          "SKILL_REGISTRY_INVALID",
          "Skill IDs must be unique and match their directory.",
        );
      }
      seen.add(manifest.id);
      const paths = [...manifest.documents].sort(compareStrings);
      const documents: SkillSourceDocument[] = [];
      for (const document of paths) {
        documents.push({
          path: document,
          text: await readAsset(skillPath, join(skillPath, document)),
        });
      }
      skills.push(
        normalizeSkillSource({
          id: manifest.id,
          description: manifest.description,
          entrypoint: manifest.entrypoint,
          documents,
          activation: manifest.activation,
        }),
      );
    }
    return skills;
  } catch (error) {
    if (error instanceof SkillError) throw error;
    throw new SkillError(
      "SKILL_REGISTRY_INVALID",
      "Unable to initialize skill registry; check repository skill assets.",
      { cause: error },
    );
  }
}

/** Read once; all documents in a turn share this immutable filesystem snapshot. */
export async function loadSkillRegistry(root: URL): Promise<SkillRegistry> {
  return buildSkillRegistry(await loadSkillSnapshots(root));
}

export function assertRequiredDeveloperSkills(registry: SkillRegistry): void {
  const summaries = registry.list();
  const baseline = summaries.find((summary) => summary.id === "conversation");
  if (!baseline || baseline.activation !== "always") {
    throw new SkillError(
      "SKILL_REGISTRY_INVALID",
      "Required baseline skill 'conversation' must be enabled with activation 'always'.",
    );
  }
  let totalAlwaysChars = 0;
  for (const summary of summaries) {
    if (summary.activation !== "always") continue;
    let doc: SkillDocument;
    try {
      doc = registry.read(summary.id);
    } catch (error) {
      throw new SkillError(
        "SKILL_REGISTRY_INVALID",
        `Unable to read required always-activated skill entrypoint: ${summary.id}`,
        { cause: error },
      );
    }
    totalAlwaysChars += doc.text.length;
    if (totalAlwaysChars > MAX_TURN_SKILL_CHARS) {
      throw new SkillError(
        "SKILL_CONTENT_TOO_LARGE",
        `Always-activated skill entrypoints exceed ${MAX_TURN_SKILL_CHARS} characters.`,
      );
    }
  }
}

let cached: Promise<SkillRegistry> | undefined;
/**
 * Resolve pinned database generations when the catalog is enabled or a
 * generation is requested; otherwise keep the file-backed registry with its
 * retryable process cache.
 */
export async function getSkillRegistry(
  generation?: number,
): Promise<SkillRegistry> {
  if (
    process.env.SYSTEM_SKILLS_CATALOG_ENABLED === "true" ||
    generation !== undefined
  ) {
    // Dynamic import breaks the static cycle: systemCatalog.service.js
    // imports the registry builder and validator from this module.
    const { getPublishedRegistry } = await import("./systemCatalog.service.js");
    return await getPublishedRegistry(generation);
  }
  cached ??= loadSkillRegistry(new URL("./content/", import.meta.url))
    .then((registry) => {
      assertRequiredDeveloperSkills(registry);
      return registry;
    })
    .catch((error: unknown) => {
      cached = undefined;
      throw error;
    });
  return cached;
}
