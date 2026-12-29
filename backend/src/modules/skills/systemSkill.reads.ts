import type { ClientSession } from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "../../shared/errors/definitions/adminErrors.js";
import {
  SystemSkillCatalogModel,
  SystemSkillModel,
  SystemSkillReleaseModel,
} from "./systemCatalog.model.js";
import type { SkillActivation } from "./types.js";

export interface SystemSkillDraft {
  description: string;
  instructions: string;
  activation: SkillActivation;
  revision: number;
}

export interface SkillSummary {
  id: string;
  description: string;
  activation: SkillActivation;
  enabled: boolean;
  archived: boolean;
  revision: number;
  hasDraft: boolean;
  publishedVersion: string | null;
  publicationId: string | null;
  updatedAt: string;
}

export interface SkillVersionMetadata {
  version: string;
  publicationId: string;
  description: string;
  activation: SkillActivation;
  sequence: number;
  createdAt: string;
}

export interface SkillVersion extends SkillVersionMetadata {
  instructions: string;
}

export interface SkillDetail extends SkillSummary {
  draft: SystemSkillDraft | null;
  published: SkillVersion | null;
}

interface SkillProjection {
  _id: string;
  slug: string;
  description: string;
  activation: SkillActivation;
  enabled: boolean;
  archived: boolean;
  revision: number;
  currentReleaseId: string | null;
  currentVersion: string | null;
  draft: {
    description: string;
    instructions?: string;
    activation: SkillActivation;
    revision: number;
  } | null;
  updatedAt: Date;
}

interface ReleaseMetadataProjection {
  _id: string;
  skillId: string;
  publicationId: string;
  sequence: number;
  version: string;
  description: string;
  activation: SkillActivation;
  entrypoint: string;
  createdAt: Date;
}

interface ReleaseDetailProjection extends ReleaseMetadataProjection {
  documents: Array<{ path: string; text: string }>;
}

const SKILL_SUMMARY_PROJECTION = {
  slug: 1,
  description: 1,
  activation: 1,
  enabled: 1,
  archived: 1,
  revision: 1,
  currentReleaseId: 1,
  currentVersion: 1,
  "draft.description": 1,
  "draft.activation": 1,
  "draft.revision": 1,
  updatedAt: 1,
} as const;

const SKILL_DETAIL_PROJECTION = {
  ...SKILL_SUMMARY_PROJECTION,
  "draft.instructions": 1,
} as const;

const RELEASE_METADATA_PROJECTION = {
  _id: 1,
  skillId: 1,
  publicationId: 1,
  sequence: 1,
  version: 1,
  description: 1,
  activation: 1,
  entrypoint: 1,
  createdAt: 1,
} as const;

const RELEASE_DETAIL_PROJECTION = {
  ...RELEASE_METADATA_PROJECTION,
  documents: 1,
} as const;

function assertSkillId(id: string): void {
  if (
    typeof id !== "string" ||
    id.length === 0 ||
    id.length > 64 ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)
  ) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
}

function assertVersionHash(version: string): void {
  if (typeof version !== "string" || !/^[a-f0-9]{64}$/.test(version)) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
}

function isValidReleaseIdentity(
  release: {
    _id: string;
    skillId: string;
    publicationId: string;
    sequence: number;
  },
  skillId: string,
): boolean {
  return (
    release.skillId === skillId &&
    release._id === `${skillId}:${release.sequence}` &&
    release.publicationId === `pub_${skillId}_${release.sequence}`
  );
}

function summaryFrom(
  skill: SkillProjection,
  publicationId: string | null,
): SkillSummary {
  const publishedVersion =
    typeof skill.currentVersion === "string" &&
    skill.currentVersion.length > 0 &&
    publicationId !== null
      ? skill.currentVersion
      : null;
  return {
    id: skill._id,
    description: skill.description,
    activation: skill.activation,
    enabled: skill.enabled,
    archived: skill.archived,
    revision: skill.revision,
    hasDraft: Boolean(skill.draft),
    publishedVersion,
    publicationId,
    updatedAt: new Date(skill.updatedAt).toISOString(),
  };
}

function toMetadata(release: ReleaseMetadataProjection): SkillVersionMetadata {
  return {
    version: release.version,
    publicationId: release.publicationId,
    description: release.description,
    activation: release.activation,
    sequence: release.sequence,
    createdAt: new Date(release.createdAt).toISOString(),
  };
}

function instructionsOf(release: ReleaseDetailProjection): string {
  if (!Array.isArray(release.documents)) {
    throw new AppError(ADMIN_ERROR.UNAVAILABLE);
  }
  const entrypoint = release.documents.find(
    (document) => document.path === release.entrypoint,
  );
  if (!entrypoint || typeof entrypoint.text !== "string") {
    throw new AppError(ADMIN_ERROR.UNAVAILABLE);
  }
  return entrypoint.text;
}

function toDetail(
  skill: SkillProjection,
  currentRelease: ReleaseDetailProjection | null,
): SkillDetail {
  const published = currentRelease
    ? {
        ...toMetadata(currentRelease),
        instructions: instructionsOf(currentRelease),
      }
    : null;
  let draft: SystemSkillDraft | null = null;
  if (skill.draft) {
    if (typeof skill.draft.instructions !== "string") {
      throw new AppError(ADMIN_ERROR.UNAVAILABLE);
    }
    draft = {
      description: skill.draft.description,
      instructions: skill.draft.instructions,
      activation: skill.draft.activation,
      revision: skill.draft.revision,
    };
  }
  return {
    ...summaryFrom(skill, published?.publicationId ?? null),
    draft,
    published,
  };
}

async function readSkill(
  id: string,
  projection: Record<string, number>,
  session?: ClientSession,
): Promise<SkillProjection | null> {
  const query = SystemSkillModel.findOne({ _id: id }).select(projection);
  if (session) query.session(session);
  return query.lean<SkillProjection | null>();
}

async function readCurrentGeneration(session?: ClientSession): Promise<number> {
  const query = SystemSkillCatalogModel.find({})
    .sort({ generation: -1 })
    .limit(1)
    .select({ generation: 1 })
    .lean<Array<{ generation: number }>>();
  if (session) query.session(session);
  const head = (await query)[0]?.generation;
  if (typeof head !== "number" || !Number.isInteger(head) || head < 1) {
    throw new AppError(ADMIN_ERROR.UNAVAILABLE);
  }
  return head;
}

async function readCurrentRelease(
  skill: SkillProjection,
  session?: ClientSession,
): Promise<ReleaseDetailProjection | null> {
  if (skill.currentReleaseId === null || skill.currentReleaseId === undefined) {
    return null;
  }
  if (typeof skill.currentReleaseId !== "string") {
    throw new AppError(ADMIN_ERROR.UNAVAILABLE);
  }
  const query = SystemSkillReleaseModel.findOne({
    _id: skill.currentReleaseId,
    skillId: skill._id,
  }).select(RELEASE_DETAIL_PROJECTION);
  if (session) query.session(session);
  const release = await query.lean<ReleaseDetailProjection | null>();
  if (!release) throw new AppError(ADMIN_ERROR.UNAVAILABLE);
  if (
    !isValidReleaseIdentity(release, skill._id) ||
    release.version !== skill.currentVersion
  ) {
    throw new AppError(ADMIN_ERROR.UNAVAILABLE);
  }
  return release;
}

/**
 * Metadata-only view for the admin list. No instructions are loaded and only
 * system skill collections are read; private user skills are never touched.
 */
export async function listSystemSkills(): Promise<{
  items: SkillSummary[];
  generation: number;
  writesEnabled: boolean;
}> {
  const [skills, generation] = await Promise.all([
    SystemSkillModel.find({})
      .select(SKILL_SUMMARY_PROJECTION)
      .sort({ _id: 1 })
      .lean<SkillProjection[]>(),
    readCurrentGeneration(),
  ]);
  const releaseIds = skills
    .map((skill) => skill.currentReleaseId)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  const publicationByRelease = new Map<string, string>();
  if (releaseIds.length > 0) {
    const releases = await SystemSkillReleaseModel.find({
      _id: { $in: releaseIds },
    })
      .select({ _id: 1, skillId: 1, publicationId: 1, sequence: 1 })
      .lean<
        Array<{
          _id: string;
          skillId: string;
          publicationId: string;
          sequence: number;
        }>
      >();
    for (const release of releases) {
      if (!isValidReleaseIdentity(release, release.skillId)) {
        throw new AppError(ADMIN_ERROR.UNAVAILABLE);
      }
      publicationByRelease.set(release._id, release.publicationId);
    }
  }
  const items = skills.map((skill) => {
    if (
      skill.currentReleaseId === null ||
      skill.currentReleaseId === undefined
    ) {
      if (skill.currentVersion !== null && skill.currentVersion !== undefined) {
        throw new AppError(ADMIN_ERROR.UNAVAILABLE);
      }
      return summaryFrom(skill, null);
    }
    const publicationId = publicationByRelease.get(skill.currentReleaseId);
    if (publicationId === undefined) {
      throw new AppError(ADMIN_ERROR.UNAVAILABLE);
    }
    return summaryFrom(skill, publicationId);
  });
  return {
    items,
    generation,
    writesEnabled: process.env.ADMIN_WRITES_ENABLED === "true",
  };
}

/** Detail read; pass the command transaction session for snapshot consistency. */
export async function getSystemSkill(
  id: string,
  session?: ClientSession,
): Promise<{ skill: SkillDetail; generation: number }> {
  assertSkillId(id);
  const [skill, generation] = await Promise.all([
    readSkill(id, SKILL_DETAIL_PROJECTION, session),
    readCurrentGeneration(session),
  ]);
  if (!skill) throw new AppError(ADMIN_ERROR.NOT_FOUND);
  const currentRelease = await readCurrentRelease(skill, session);
  return { skill: toDetail(skill, currentRelease), generation };
}

/** Newest-first immutable release metadata; never loads documents. */
export async function listSkillVersions(
  id: string,
): Promise<{ items: SkillVersionMetadata[] }> {
  assertSkillId(id);
  const skill = await readSkill(id, { _id: 1 });
  if (!skill) throw new AppError(ADMIN_ERROR.NOT_FOUND);
  const releases = await SystemSkillReleaseModel.find({ skillId: id })
    .select(RELEASE_METADATA_PROJECTION)
    .sort({ sequence: -1 })
    .lean<ReleaseMetadataProjection[]>();
  return { items: releases.map(toMetadata) };
}

/** Selected immutable snapshot; a repeated content hash resolves to the latest. */
export async function getSkillVersion(
  id: string,
  version: string,
): Promise<{ version: SkillVersion }> {
  assertSkillId(id);
  assertVersionHash(version);
  const skill = await readSkill(id, { _id: 1 });
  if (!skill) throw new AppError(ADMIN_ERROR.NOT_FOUND);
  const release = await SystemSkillReleaseModel.findOne({
    skillId: id,
    version,
  })
    .select(RELEASE_DETAIL_PROJECTION)
    .sort({ sequence: -1 })
    .lean<ReleaseDetailProjection | null>();
  if (!release) throw new AppError(ADMIN_ERROR.NOT_FOUND);
  if (!isValidReleaseIdentity(release, id)) {
    throw new AppError(ADMIN_ERROR.UNAVAILABLE);
  }
  return {
    version: {
      ...toMetadata(release),
      instructions: instructionsOf(release),
    },
  };
}
