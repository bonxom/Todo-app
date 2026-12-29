import type { ClientSession } from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "../../shared/errors/definitions/adminErrors.js";
import {
  assertRequiredDeveloperSkills,
  buildSkillRegistry,
  normalizeSkillSource,
} from "./registry.js";
import type { NormalizedSkill } from "./registry.js";
import {
  SystemSkillCatalogModel,
  SystemSkillModel,
  SystemSkillReleaseModel,
  type ICatalogReleaseRef,
  type ISystemSkill,
  type ISystemSkillCatalog,
  type ISystemSkillRelease,
} from "./systemCatalog.model.js";
import { verifyRelease } from "./systemCatalog.service.js";
import type { SkillActivation } from "./types.js";

const ENTRYPOINT = "SKILL.md";

function releaseId(skillId: string, sequence: number): string {
  return `${skillId}:${sequence}`;
}

function publicationId(skillId: string, sequence: number): string {
  return `pub_${skillId}_${sequence}`;
}

/**
 * Append one immutable release for a skill from validated source content.
 * Advances the per-skill sequence only; callers own the skill pointer update.
 */
export async function publishRelease(
  skill: ISystemSkill,
  source: {
    description: string;
    instructions: string;
    activation: SkillActivation;
  },
  session: ClientSession,
): Promise<ISystemSkillRelease> {
  let normalized: NormalizedSkill;
  try {
    normalized = normalizeSkillSource({
      id: skill._id,
      description: source.description,
      entrypoint: ENTRYPOINT,
      activation: source.activation,
      documents: [{ path: ENTRYPOINT, text: source.instructions }],
    });
  } catch (error) {
    throw new AppError(ADMIN_ERROR.INVALID, { cause: error });
  }

  const latest = await SystemSkillReleaseModel.findOne({ skillId: skill._id })
    .sort({ sequence: -1 })
    .select({ sequence: 1 })
    .session(session)
    .lean<{ sequence: number } | null>();
  const sequence =
    (latest && Number.isInteger(latest.sequence) && latest.sequence >= 1
      ? latest.sequence
      : 0) + 1;

  const release: ISystemSkillRelease = {
    _id: releaseId(normalized.id, sequence),
    skillId: normalized.id,
    publicationId: publicationId(normalized.id, sequence),
    sequence,
    version: normalized.version,
    description: normalized.description,
    activation: normalized.activation,
    entrypoint: normalized.entrypoint,
    documents: normalized.documents.map((document) => ({
      path: document.path,
      text: document.text,
    })),
    createdAt: new Date(),
  };
  try {
    verifyRelease(release);
  } catch (error) {
    throw new AppError(ADMIN_ERROR.UNAVAILABLE, { cause: error });
  }

  await SystemSkillReleaseModel.create([release], {
    session,
    ordered: true,
  });
  return release;
}

/**
 * Publish a new catalog generation from every enabled, non-archived saved
 * skill in the current transaction. Validates each referenced release and the
 * trusted conversation baseline plus always-loaded character budget.
 */
export async function commitPublishedGeneration(
  session: ClientSession,
): Promise<number> {
  const headCatalog = await SystemSkillCatalogModel.findOne({})
    .sort({ generation: -1 })
    .select({ generation: 1 })
    .session(session)
    .lean<{ generation: number } | null>();
  const head = headCatalog?.generation;
  if (typeof head !== "number" || !Number.isInteger(head) || head < 1) {
    throw new AppError(ADMIN_ERROR.UNAVAILABLE);
  }
  const generation = head + 1;

  const skills = await SystemSkillModel.find({})
    .sort({ _id: 1 })
    .session(session)
    .lean<ISystemSkill[]>();

  const normalizedSkills: NormalizedSkill[] = [];
  const releases: ICatalogReleaseRef[] = [];
  for (const skill of skills) {
    if (
      skill._id !== skill.slug ||
      typeof skill.enabled !== "boolean" ||
      typeof skill.archived !== "boolean"
    ) {
      throw new AppError(ADMIN_ERROR.UNAVAILABLE);
    }
    if (!skill.enabled || skill.archived) continue;

    const releasePointer = skill.currentReleaseId as string | null | undefined;
    const currentVersion = skill.currentVersion as string | null | undefined;
    if (
      typeof releasePointer !== "string" ||
      releasePointer.length === 0 ||
      typeof currentVersion !== "string" ||
      currentVersion.length === 0
    ) {
      throw new AppError(ADMIN_ERROR.CONFLICT);
    }

    const release = await SystemSkillReleaseModel.findOne({
      _id: releasePointer,
      skillId: skill._id,
    })
      .session(session)
      .lean<ISystemSkillRelease | null>();
    if (!release) {
      throw new AppError(ADMIN_ERROR.UNAVAILABLE);
    }

    let normalized: NormalizedSkill;
    try {
      normalized = verifyRelease(release);
    } catch (error) {
      throw new AppError(ADMIN_ERROR.UNAVAILABLE, { cause: error });
    }
    if (
      normalized.id !== skill._id ||
      release.version !== currentVersion ||
      normalized.version !== currentVersion
    ) {
      throw new AppError(ADMIN_ERROR.UNAVAILABLE);
    }

    normalizedSkills.push(normalized);
    releases.push({
      skillId: skill._id,
      releaseId: release._id,
      version: release.version,
    });
  }

  const conversation = normalizedSkills.find(
    (skill) => skill.id === "conversation",
  );
  if (!conversation || conversation.activation !== "always") {
    throw new AppError(ADMIN_ERROR.CONFLICT);
  }
  try {
    const registry = buildSkillRegistry(normalizedSkills);
    assertRequiredDeveloperSkills(registry);
  } catch (error) {
    throw new AppError(ADMIN_ERROR.CONFLICT, { cause: error });
  }

  const now = new Date();
  const catalog: ISystemSkillCatalog = {
    _id: `generation-${generation}`,
    generation,
    releases,
    createdAt: now,
    updatedAt: now,
  };
  try {
    await SystemSkillCatalogModel.create([catalog], { session });
  } catch (error) {
    throw new AppError(ADMIN_ERROR.CONFLICT, { cause: error });
  }
  return generation;
}
