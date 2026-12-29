import mongoose from "mongoose";
import {
  assertRequiredDeveloperSkills,
  buildSkillRegistry,
  loadSkillSnapshots,
  normalizeSkillSource,
} from "./registry.js";
import type { NormalizedSkill, SkillSourceDocument } from "./registry.js";
import {
  SystemSkillCatalogModel,
  SystemSkillModel,
  SystemSkillReleaseModel,
  type ISystemSkill,
  type ISystemSkillCatalog,
  type ISystemSkillRelease,
} from "./systemCatalog.model.js";
import { SkillError, type SkillRegistry } from "./types.js";

const CATALOG_HEAD_FILTER = {};
const INITIAL_GENERATION = 1;
const INITIAL_SEQUENCE = 1;
const RELEASE_PROJECTION = {
  _id: 1,
  skillId: 1,
  publicationId: 1,
  sequence: 1,
  version: 1,
  description: 1,
  activation: 1,
  entrypoint: 1,
  documents: 1,
  createdAt: 1,
} as const;

const INITIAL_SKILL_IDS = Object.freeze([
  "conversation",
  "orbit-workspace",
  "ui-composition",
]);

export interface SystemSkillImportSummary {
  applied: boolean;
  generation: number;
  skills: number;
  releases: number;
  documents: number;
}

function catalogId(generation: number): string {
  return `generation-${generation}`;
}

function releaseId(skillId: string, sequence: number): string {
  return `${skillId}:${sequence}`;
}

function publicationId(skillId: string, sequence: number): string {
  return `pub_${skillId}_${sequence}`;
}

/** Complete validated source catalog; incompatible manifests stop migration. */
function validateMigrationSource(
  skills: readonly NormalizedSkill[],
): NormalizedSkill[] {
  const byId = new Map(skills.map((skill) => [skill.id, skill]));
  if (
    byId.size !== INITIAL_SKILL_IDS.length ||
    INITIAL_SKILL_IDS.some((id) => !byId.has(id))
  ) {
    throw new SkillError(
      "SKILL_REGISTRY_INVALID",
      "Migration source must contain exactly the initial system skills.",
    );
  }
  for (const skill of byId.values()) {
    if (
      skill.documents.length !== 1 ||
      skill.documents[0]?.path !== "SKILL.md" ||
      skill.entrypoint !== "SKILL.md"
    ) {
      throw new SkillError(
        "SKILL_REGISTRY_INVALID",
        `Migration source skill ${skill.id} must contain only SKILL.md.`,
      );
    }
  }
  const registry = buildSkillRegistry([...byId.values()]);
  assertRequiredDeveloperSkills(registry);
  return INITIAL_SKILL_IDS.map((id) => byId.get(id)!);
}

function releaseSource(release: ISystemSkillRelease) {
  return normalizeSkillSource({
    id: release.skillId,
    description: release.description,
    entrypoint: release.entrypoint,
    activation: release.activation,
    documents: release.documents.map((document): SkillSourceDocument => ({
      path: document.path,
      text: document.text,
    })),
  });
}

/** Recompute a stored release's canonical version from its stored content. */
export function verifyRelease(release: ISystemSkillRelease): NormalizedSkill {
  if (
    typeof release.skillId !== "string" ||
    release.skillId.length === 0 ||
    !Number.isInteger(release.sequence) ||
    release.sequence < 1 ||
    typeof release.version !== "string" ||
    release._id !== releaseId(release.skillId, release.sequence) ||
    release.publicationId !== publicationId(release.skillId, release.sequence)
  ) {
    throw new SkillError(
      "SKILL_CATALOG_CORRUPT",
      "Stored system skill release identity does not match its sequence.",
    );
  }
  let normalized: NormalizedSkill;
  try {
    normalized = releaseSource(release);
  } catch (error) {
    throw new SkillError(
      "SKILL_CATALOG_CORRUPT",
      "Stored system skill release content is invalid.",
      { cause: error },
    );
  }
  if (normalized.version !== release.version) {
    throw new SkillError(
      "SKILL_CATALOG_CORRUPT",
      "Stored system skill release checksum mismatch.",
    );
  }
  return normalized;
}

async function resolveGeneration(generation: number): Promise<SkillRegistry> {
  const catalogs = await SystemSkillCatalogModel.find({
    generation,
  }).lean<ISystemSkillCatalog[]>();
  if (catalogs.length !== 1) {
    throw new SkillError(
      "SKILL_CATALOG_UNAVAILABLE",
      catalogs.length > 1
        ? "Duplicate system skill catalog generations."
        : `Unknown system skill catalog generation: ${generation}`,
    );
  }
  const catalog = catalogs[0]!;
  if (
    catalog._id !== catalogId(generation) ||
    catalog.generation !== generation ||
    !Array.isArray(catalog.releases)
  ) {
    throw new SkillError(
      "SKILL_CATALOG_CORRUPT",
      "System skill catalog head is malformed.",
    );
  }
  for (const ref of catalog.releases) {
    if (
      !ref ||
      typeof ref.skillId !== "string" ||
      ref.skillId.length === 0 ||
      typeof ref.releaseId !== "string" ||
      ref.releaseId.length === 0 ||
      typeof ref.version !== "string" ||
      ref.version.length === 0
    ) {
      throw new SkillError(
        "SKILL_CATALOG_CORRUPT",
        "System skill catalog contains a malformed release reference.",
      );
    }
  }
  const ids = catalog.releases.map((ref) => ref.skillId);
  if (new Set(ids).size !== ids.length) {
    throw new SkillError(
      "SKILL_CATALOG_CORRUPT",
      "System skill catalog contains duplicate skills.",
    );
  }
  const releaseIds = catalog.releases.map((ref) => ref.releaseId);
  const releases =
    releaseIds.length === 0
      ? []
      : await SystemSkillReleaseModel.find({
          _id: { $in: releaseIds },
        })
          .select(RELEASE_PROJECTION)
          .lean<ISystemSkillRelease[]>();
  const releasesById = new Map<string, ISystemSkillRelease[]>();
  for (const release of releases) {
    const existing = releasesById.get(release._id);
    if (existing) existing.push(release);
    else releasesById.set(release._id, [release]);
  }
  const skills: NormalizedSkill[] = [];
  for (const ref of catalog.releases) {
    const candidates = releasesById.get(ref.releaseId) ?? [];
    if (candidates.length !== 1 || candidates[0]?.skillId !== ref.skillId) {
      throw new SkillError(
        "SKILL_CATALOG_CORRUPT",
        `System skill catalog references a missing or duplicate release: ${ref.skillId}`,
      );
    }
    const release = candidates[0]!;
    const normalized = verifyRelease(release);
    if (
      release.skillId !== ref.skillId ||
      release.version !== ref.version ||
      normalized.version !== ref.version
    ) {
      throw new SkillError(
        "SKILL_CATALOG_CORRUPT",
        `System skill catalog release reference mismatch: ${ref.skillId}`,
      );
    }
    skills.push(normalized);
  }
  let registry: SkillRegistry;
  try {
    registry = buildSkillRegistry(skills);
    assertRequiredDeveloperSkills(registry);
  } catch (error) {
    throw new SkillError(
      "SKILL_CATALOG_CORRUPT",
      "Stored system skill catalog is invalid.",
      { cause: error },
    );
  }
  return registry;
}

async function readExistingCatalogState(): Promise<{
  initialized: boolean;
  head: number;
}> {
  const [catalogCount, releaseCount, skillCount] = await Promise.all([
    SystemSkillCatalogModel.countDocuments(CATALOG_HEAD_FILTER),
    SystemSkillReleaseModel.countDocuments({}),
    SystemSkillModel.countDocuments({}),
  ]);
  if (catalogCount === 0 && releaseCount === 0 && skillCount === 0) {
    return { initialized: false, head: 0 };
  }
  if (catalogCount === 0) {
    throw new SkillError(
      "SKILL_CATALOG_CORRUPT",
      "System skill catalog is partial: no published generation exists.",
    );
  }
  const catalogs =
    await SystemSkillCatalogModel.find(CATALOG_HEAD_FILTER).lean<
      ISystemSkillCatalog[]
    >();
  const generations = catalogs.map((catalog) => catalog.generation);
  const head = Math.max(...generations);
  if (
    generations.some(
      (generation) =>
        !Number.isInteger(generation) || generation < INITIAL_GENERATION,
    ) ||
    new Set(generations).size !== generations.length
  ) {
    throw new SkillError(
      "SKILL_CATALOG_CORRUPT",
      "System skill catalog contains duplicate or invalid generations.",
    );
  }
  for (
    let generation = INITIAL_GENERATION;
    generation <= head;
    generation += 1
  ) {
    if (!generations.includes(generation)) {
      throw new SkillError(
        "SKILL_CATALOG_CORRUPT",
        `System skill catalog is missing generation ${generation}.`,
      );
    }
    await resolveGeneration(generation);
  }
  const releases = await SystemSkillReleaseModel.find({}).lean<
    ISystemSkillRelease[]
  >();
  const releaseById = new Map<string, ISystemSkillRelease>();
  const sequenceKeys = new Set<string>();
  const publicationIds = new Set<string>();
  for (const release of releases) {
    verifyRelease(release);
    const key = `${release.skillId}:${release.sequence}`;
    if (
      sequenceKeys.has(key) ||
      publicationIds.has(release.publicationId) ||
      releaseById.has(release._id)
    ) {
      throw new SkillError(
        "SKILL_CATALOG_CORRUPT",
        `Duplicate system skill release sequence for ${release.skillId}.`,
      );
    }
    sequenceKeys.add(key);
    publicationIds.add(release.publicationId);
    releaseById.set(release._id, release);
  }
  const skills = await SystemSkillModel.find({}).lean<ISystemSkill[]>();
  const skillById = new Map<string, ISystemSkill>();
  for (const skill of skills) {
    if (
      skillById.has(skill._id) ||
      skill.slug !== skill._id ||
      typeof skill.description !== "string" ||
      (skill.activation !== "always" && skill.activation !== "on_demand") ||
      typeof skill.enabled !== "boolean" ||
      typeof skill.archived !== "boolean" ||
      !Number.isInteger(skill.revision) ||
      skill.revision < 0 ||
      (skill.currentReleaseId !== null &&
        typeof skill.currentReleaseId !== "string") ||
      (skill.currentVersion !== null &&
        typeof skill.currentVersion !== "string")
    ) {
      throw new SkillError(
        "SKILL_CATALOG_CORRUPT",
        `System skill ${skill._id} metadata is malformed.`,
      );
    }
    const currentReleaseId = skill.currentReleaseId;
    const currentVersion = skill.currentVersion;
    if ((currentReleaseId === null) !== (currentVersion === null)) {
      throw new SkillError(
        "SKILL_CATALOG_CORRUPT",
        `System skill ${skill._id} has inconsistent publication pointers.`,
      );
    }
    if (currentReleaseId !== null) {
      if (
        typeof currentReleaseId !== "string" ||
        typeof currentVersion !== "string" ||
        currentReleaseId.length === 0 ||
        currentVersion.length === 0
      ) {
        throw new SkillError(
          "SKILL_CATALOG_CORRUPT",
          `System skill ${skill._id} has malformed publication pointers.`,
        );
      }
      const release = releaseById.get(currentReleaseId);
      if (
        !release ||
        release.skillId !== skill._id ||
        release.version !== currentVersion
      ) {
        throw new SkillError(
          "SKILL_CATALOG_CORRUPT",
          `System skill ${skill._id} points to an invalid current release.`,
        );
      }
    }
    skillById.set(skill._id, skill);
  }
  for (const id of INITIAL_SKILL_IDS) {
    const skill = skillById.get(id);
    if (!skill) {
      throw new SkillError(
        "SKILL_CATALOG_CORRUPT",
        `System skill catalog is missing skill: ${id}`,
      );
    }
    if (skill.currentReleaseId === null || skill.currentVersion === null) {
      throw new SkillError(
        "SKILL_CATALOG_CORRUPT",
        `System skill ${id} points to an invalid current release.`,
      );
    }
  }
  const headCatalog = catalogs.find((catalog) => catalog.generation === head);
  if (!headCatalog) {
    throw new SkillError(
      "SKILL_CATALOG_CORRUPT",
      "System skill catalog head is missing.",
    );
  }
  const expectedHead = new Map<
    string,
    { releaseId: string; version: string }
  >();
  for (const skill of skills) {
    if (!skill.enabled || skill.archived) continue;
    const releaseId = skill.currentReleaseId;
    const version = skill.currentVersion;
    if (
      typeof releaseId !== "string" ||
      releaseId.length === 0 ||
      typeof version !== "string" ||
      version.length === 0
    ) {
      throw new SkillError(
        "SKILL_CATALOG_CORRUPT",
        `Enabled system skill ${skill._id} has no current release.`,
      );
    }
    expectedHead.set(skill._id, { releaseId, version });
  }
  if (headCatalog.releases.length !== expectedHead.size) {
    throw new SkillError(
      "SKILL_CATALOG_CORRUPT",
      "Published system skill catalogue does not match enabled skills.",
    );
  }
  for (const ref of headCatalog.releases) {
    const expected = expectedHead.get(ref.skillId);
    if (
      !expected ||
      expected.releaseId !== ref.releaseId ||
      expected.version !== ref.version
    ) {
      throw new SkillError(
        "SKILL_CATALOG_CORRUPT",
        `Published system skill catalogue does not match skill ${ref.skillId}.`,
      );
    }
  }
  return { initialized: true, head };
}

/**
 * Validate the source catalog and either report it (dry run) or install the
 * initial immutable releases, skills and generation in one transaction.
 */
export async function importSystemSkills(options: {
  apply: boolean;
}): Promise<SystemSkillImportSummary> {
  const source = await loadSkillSnapshots(
    new URL("./content/", import.meta.url),
  );
  const skills = validateMigrationSource(source);
  const existing = await readExistingCatalogState();
  const documentCount = skills.reduce(
    (total, skill) => total + skill.documents.length,
    0,
  );
  if (existing.initialized) {
    return {
      applied: false,
      generation: existing.head,
      skills: skills.length,
      releases: skills.length,
      documents: documentCount,
    };
  }
  if (!options.apply) {
    return {
      applied: false,
      generation: 0,
      skills: skills.length,
      releases: skills.length,
      documents: documentCount,
    };
  }
  const now = new Date();
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const [catalogCount, releaseCount, skillCount] = await Promise.all([
        SystemSkillCatalogModel.countDocuments(CATALOG_HEAD_FILTER).session(
          session,
        ),
        SystemSkillReleaseModel.countDocuments({}).session(session),
        SystemSkillModel.countDocuments({}).session(session),
      ]);
      if (catalogCount !== 0 || releaseCount !== 0 || skillCount !== 0) {
        throw new SkillError(
          "SKILL_CATALOG_CORRUPT",
          "System skill catalog was initialized concurrently; refusing to overwrite.",
        );
      }
      const releases: ISystemSkillRelease[] = skills.map((skill) => ({
        _id: releaseId(skill.id, INITIAL_SEQUENCE),
        skillId: skill.id,
        publicationId: publicationId(skill.id, INITIAL_SEQUENCE),
        sequence: INITIAL_SEQUENCE,
        version: skill.version,
        description: skill.description,
        activation: skill.activation,
        entrypoint: skill.entrypoint,
        documents: skill.documents.map((document) => ({
          path: document.path,
          text: document.text,
        })),
        createdAt: now,
      }));
      const skillDocs: ISystemSkill[] = skills.map((skill) => ({
        _id: skill.id,
        slug: skill.id,
        description: skill.description,
        activation: skill.activation,
        enabled: true,
        archived: false,
        revision: 0,
        currentReleaseId: releaseId(skill.id, INITIAL_SEQUENCE),
        currentVersion: skill.version,
        draft: null,
        createdAt: now,
        updatedAt: now,
      }));
      const catalog: ISystemSkillCatalog = {
        _id: catalogId(INITIAL_GENERATION),
        generation: INITIAL_GENERATION,
        releases: releases.map((release) => ({
          skillId: release.skillId,
          releaseId: release._id,
          version: release.version,
        })),
        createdAt: now,
        updatedAt: now,
      };
      await SystemSkillReleaseModel.create(releases, {
        session,
        ordered: true,
      });
      await SystemSkillModel.create(skillDocs, { session, ordered: true });
      await SystemSkillCatalogModel.create([catalog], { session });
    });
  } finally {
    await session.endSession();
  }
  return {
    applied: true,
    generation: INITIAL_GENERATION,
    skills: skills.length,
    releases: skills.length,
    documents: documentCount,
  };
}

export async function readCatalogHead(): Promise<number> {
  const catalogs = await SystemSkillCatalogModel.find(CATALOG_HEAD_FILTER)
    .sort({ generation: -1 })
    .limit(1)
    .lean<ISystemSkillCatalog[]>();
  const head = catalogs[0]?.generation;
  if (typeof head !== "number") {
    throw new SkillError(
      "SKILL_CATALOG_UNAVAILABLE",
      "System skill catalog has no published generation.",
    );
  }
  return head;
}

/** Resolve a committed generation; omitted means the current head. */
export async function getPublishedRegistry(
  generation?: number,
): Promise<SkillRegistry> {
  const target =
    generation === undefined ? await readCatalogHead() : generation;
  if (!Number.isInteger(target) || target < INITIAL_GENERATION) {
    throw new SkillError(
      "SKILL_CATALOG_UNAVAILABLE",
      `Unknown system skill catalog generation: ${target}`,
    );
  }
  return resolveGeneration(target);
}
