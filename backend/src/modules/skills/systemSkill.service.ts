import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "../../shared/errors/definitions/adminErrors.js";
import { AUTH_ERROR } from "../../shared/errors/definitions/authErrors.js";
import { hasErrorCode } from "../../shared/errors/errorGuards.js";
import { assertStaffAccess } from "../../shared/libs/staffPort.js";
import { lockAccess, readAccess } from "../users/index.js";
import {
  SystemSkillAuditModel,
  SystemSkillModel,
  SystemSkillReleaseModel,
  type ISystemSkill,
  type ISystemSkillRelease,
} from "./systemCatalog.model.js";
import { verifyRelease } from "./systemCatalog.service.js";
import type { NormalizedSkill } from "./registry.js";
import {
  commitPublishedGeneration,
  publishRelease,
} from "./systemSkill.publication.js";
import { getSystemSkill, type SkillDetail } from "./systemSkill.reads.js";
import {
  isReservedSystemSkillId,
  type CreateSkillInput,
  type SaveSkillDraftInput,
  type SkillActionInput,
} from "./systemSkill.validation.js";

type SkillActor = {
  actorId: string;
  sessionVersion: number;
  requestId: string;
};

type AuditEntry = {
  skillId: string;
  operation: string;
  previousRevision: number | null;
  newRevision: number | null;
  previousPublicationId: string | null;
  newPublicationId: string | null;
};

type SkillDetailResult = { skill: SkillDetail; generation: number };

const SKILL_ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function assertCatalogEnabled(): void {
  if (process.env.SYSTEM_SKILLS_CATALOG_ENABLED !== "true") {
    throw new AppError({
      ...ADMIN_ERROR.NOT_FOUND,
      message: "System skills are unavailable",
    });
  }
}

function assertWritesEnabled(): void {
  if (process.env.ADMIN_WRITES_ENABLED !== "true") {
    throw new AppError(ADMIN_ERROR.WRITES_DISABLED);
  }
}

function assertSkillId(id: string): void {
  if (
    typeof id !== "string" ||
    id.length === 0 ||
    id.length > 64 ||
    !SKILL_ID_PATTERN.test(id)
  ) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
}

async function readLiveSkill(
  id: string,
  session: ClientSession,
): Promise<ISystemSkill | null> {
  return SystemSkillModel.findOne({ _id: id })
    .session(session)
    .lean<ISystemSkill | null>();
}

async function currentPublicationId(
  skill: ISystemSkill,
  session: ClientSession,
): Promise<string | null> {
  if (
    typeof skill.currentReleaseId !== "string" ||
    skill.currentReleaseId.length === 0
  ) {
    return null;
  }
  const release = await SystemSkillReleaseModel.findOne({
    _id: skill.currentReleaseId,
    skillId: skill._id,
  })
    .select({ publicationId: 1 })
    .session(session)
    .lean<{ publicationId: string } | null>();
  if (!release || typeof release.publicationId !== "string") {
    throw new AppError(ADMIN_ERROR.UNAVAILABLE);
  }
  return release.publicationId;
}

async function appendAudit(
  actor: SkillActor,
  entry: AuditEntry,
  session: ClientSession,
): Promise<void> {
  await SystemSkillAuditModel.create(
    [
      {
        actorId: new mongoose.Types.ObjectId(actor.actorId),
        skillId: entry.skillId,
        operation: entry.operation,
        previousRevision: entry.previousRevision,
        newRevision: entry.newRevision,
        previousPublicationId: entry.previousPublicationId,
        newPublicationId: entry.newPublicationId,
        requestId: actor.requestId,
        occurredAt: new Date(),
      },
    ],
    { session },
  );
}

async function updateLiveSkill(
  id: string,
  expectedRevision: number,
  set: Record<string, unknown>,
  session: ClientSession,
): Promise<void> {
  const result = await SystemSkillModel.updateOne(
    { _id: id, revision: expectedRevision },
    { $set: set },
    { session, runValidators: true },
  );
  if (result.matchedCount !== 1) throw new AppError(ADMIN_ERROR.CONFLICT);
}

async function withSkillWrite<T>(
  actor: SkillActor,
  work: (session: ClientSession) => Promise<T>,
): Promise<T> {
  return mongoose.connection.transaction(async (session) => {
    await lockAccess(session);
    const current = await readAccess(actor.actorId, session);
    if (
      !current ||
      current.sessionVersion !== actor.sessionVersion ||
      current.status !== "ACTIVE" ||
      current.role !== "ADMIN"
    ) {
      throw new AppError(AUTH_ERROR.SESSION_REVOKED);
    }
    await assertStaffAccess(actor.actorId, "skills.manage", session);
    return work(session);
  });
}

export async function createSystemSkill(
  actor: SkillActor,
  input: CreateSkillInput,
): Promise<SkillDetailResult> {
  assertCatalogEnabled();
  assertWritesEnabled();
  assertSkillId(input.id);

  return withSkillWrite(actor, async (session) => {
    if (isReservedSystemSkillId(input.id)) {
      throw new AppError(ADMIN_ERROR.CONFLICT);
    }
    const existing = await SystemSkillModel.exists({
      $or: [{ _id: input.id }, { slug: input.id }],
    }).session(session);
    if (existing) throw new AppError(ADMIN_ERROR.CONFLICT);

    const now = new Date();
    const skill: ISystemSkill = {
      _id: input.id,
      slug: input.id,
      description: input.description,
      activation: input.activation,
      enabled: false,
      archived: false,
      revision: 1,
      currentReleaseId: null,
      currentVersion: null,
      draft: {
        description: input.description,
        instructions: input.instructions,
        activation: input.activation,
        revision: 1,
      },
      createdAt: now,
      updatedAt: now,
    };
    try {
      await SystemSkillModel.create([skill], { session, ordered: true });
    } catch (error) {
      if (hasErrorCode(error, 11000)) {
        throw new AppError(ADMIN_ERROR.CONFLICT);
      }
      throw error;
    }

    await appendAudit(
      actor,
      {
        skillId: input.id,
        operation: "CREATE",
        previousRevision: null,
        newRevision: 1,
        previousPublicationId: null,
        newPublicationId: null,
      },
      session,
    );
    return getSystemSkill(input.id, session);
  });
}

export async function saveSystemSkillDraft(
  actor: SkillActor,
  id: string,
  input: SaveSkillDraftInput,
): Promise<SkillDetailResult> {
  assertCatalogEnabled();
  assertWritesEnabled();
  assertSkillId(id);

  return withSkillWrite(actor, async (session) => {
    const skill = await readLiveSkill(id, session);
    if (!skill) throw new AppError(ADMIN_ERROR.NOT_FOUND);
    if (skill.revision !== input.expectedRevision) {
      throw new AppError(ADMIN_ERROR.CONFLICT);
    }

    const publicationId = await currentPublicationId(skill, session);
    const nextRevision = skill.revision + 1;
    const now = new Date();
    const draft = {
      description: input.description,
      instructions: input.instructions,
      activation: input.activation,
      revision: nextRevision,
    };
    const set: Record<string, unknown> = {
      draft,
      revision: nextRevision,
      updatedAt: now,
    };
    if (
      skill.currentReleaseId === null ||
      skill.currentReleaseId === undefined
    ) {
      set.description = input.description;
      set.activation = input.activation;
    }
    await updateLiveSkill(id, input.expectedRevision, set, session);
    await appendAudit(
      actor,
      {
        skillId: id,
        operation: "SAVE_DRAFT",
        previousRevision: skill.revision,
        newRevision: nextRevision,
        previousPublicationId: publicationId,
        newPublicationId: publicationId,
      },
      session,
    );
    return getSystemSkill(id, session);
  });
}

export async function applySystemSkillAction(
  actor: SkillActor,
  id: string,
  input: SkillActionInput,
): Promise<SkillDetailResult> {
  assertCatalogEnabled();
  assertWritesEnabled();
  assertSkillId(id);

  return withSkillWrite(actor, async (session) => {
    const skill = await readLiveSkill(id, session);
    if (!skill) throw new AppError(ADMIN_ERROR.NOT_FOUND);
    if (skill.revision !== input.expectedRevision) {
      throw new AppError(ADMIN_ERROR.CONFLICT);
    }

    const previousPublicationId = await currentPublicationId(skill, session);
    const nextRevision = skill.revision + 1;
    const now = new Date();

    if (input.action === "PUBLISH") {
      if (skill.archived || !skill.draft) {
        throw new AppError(ADMIN_ERROR.CONFLICT);
      }
      const release = await publishRelease(
        skill,
        {
          description: skill.draft.description,
          instructions: skill.draft.instructions,
          activation: skill.draft.activation,
        },
        session,
      );
      const hasPreviousRelease =
        typeof skill.currentReleaseId === "string" &&
        skill.currentReleaseId.length > 0;
      const nextEnabled = hasPreviousRelease ? skill.enabled : true;
      await updateLiveSkill(
        id,
        input.expectedRevision,
        {
          description: release.description,
          activation: release.activation,
          enabled: nextEnabled,
          draft: null,
          currentReleaseId: release._id,
          currentVersion: release.version,
          revision: nextRevision,
          updatedAt: now,
        },
        session,
      );
      await commitPublishedGeneration(session);
      await appendAudit(
        actor,
        {
          skillId: id,
          operation: "PUBLISH",
          previousRevision: skill.revision,
          newRevision: nextRevision,
          previousPublicationId,
          newPublicationId: release.publicationId,
        },
        session,
      );
      return getSystemSkill(id, session);
    }

    if (input.action === "ROLLBACK") {
      if (
        typeof input.version !== "string" ||
        !/^[a-f0-9]{64}$/.test(input.version)
      ) {
        throw new AppError(ADMIN_ERROR.INVALID);
      }
      if (skill.archived || skill.draft) {
        throw new AppError(ADMIN_ERROR.CONFLICT);
      }
      const target = await SystemSkillReleaseModel.findOne({
        skillId: id,
        version: input.version,
      })
        .sort({ sequence: -1 })
        .session(session)
        .lean<ISystemSkillRelease | null>();
      if (!target) throw new AppError(ADMIN_ERROR.NOT_FOUND);
      let normalized: NormalizedSkill;
      try {
        normalized = verifyRelease(target);
      } catch (error) {
        throw new AppError(ADMIN_ERROR.UNAVAILABLE, { cause: error });
      }
      const entrypoint = normalized.documents.find(
        (document) => document.path === normalized.entrypoint,
      );
      if (!entrypoint) {
        throw new AppError(ADMIN_ERROR.UNAVAILABLE);
      }
      const release = await publishRelease(
        skill,
        {
          description: normalized.description,
          instructions: entrypoint.text,
          activation: normalized.activation,
        },
        session,
      );
      await updateLiveSkill(
        id,
        input.expectedRevision,
        {
          description: release.description,
          activation: release.activation,
          currentReleaseId: release._id,
          currentVersion: release.version,
          revision: nextRevision,
          updatedAt: now,
        },
        session,
      );
      await commitPublishedGeneration(session);
      await appendAudit(
        actor,
        {
          skillId: id,
          operation: "ROLLBACK",
          previousRevision: skill.revision,
          newRevision: nextRevision,
          previousPublicationId,
          newPublicationId: release.publicationId,
        },
        session,
      );
      return getSystemSkill(id, session);
    }

    if (input.action === "ENABLE") {
      if (skill.archived || skill.enabled || !skill.currentReleaseId) {
        throw new AppError(ADMIN_ERROR.CONFLICT);
      }
      await updateLiveSkill(
        id,
        input.expectedRevision,
        {
          enabled: true,
          revision: nextRevision,
          updatedAt: now,
        },
        session,
      );
      await commitPublishedGeneration(session);
      await appendAudit(
        actor,
        {
          skillId: id,
          operation: "ENABLE",
          previousRevision: skill.revision,
          newRevision: nextRevision,
          previousPublicationId,
          newPublicationId: previousPublicationId,
        },
        session,
      );
      return getSystemSkill(id, session);
    }

    if (input.action === "DISABLE") {
      if (
        id === "conversation" ||
        skill.archived ||
        !skill.enabled ||
        !skill.currentReleaseId
      ) {
        throw new AppError(ADMIN_ERROR.CONFLICT);
      }
      await updateLiveSkill(
        id,
        input.expectedRevision,
        {
          enabled: false,
          revision: nextRevision,
          updatedAt: now,
        },
        session,
      );
      await commitPublishedGeneration(session);
      await appendAudit(
        actor,
        {
          skillId: id,
          operation: "DISABLE",
          previousRevision: skill.revision,
          newRevision: nextRevision,
          previousPublicationId,
          newPublicationId: previousPublicationId,
        },
        session,
      );
      return getSystemSkill(id, session);
    }

    if (input.action === "ARCHIVE") {
      if (id === "conversation" || skill.archived) {
        throw new AppError(ADMIN_ERROR.CONFLICT);
      }
      await updateLiveSkill(
        id,
        input.expectedRevision,
        {
          archived: true,
          enabled: false,
          revision: nextRevision,
          updatedAt: now,
        },
        session,
      );
      await commitPublishedGeneration(session);
      await appendAudit(
        actor,
        {
          skillId: id,
          operation: "ARCHIVE",
          previousRevision: skill.revision,
          newRevision: nextRevision,
          previousPublicationId,
          newPublicationId: previousPublicationId,
        },
        session,
      );
      return getSystemSkill(id, session);
    }

    if (input.action === "RESTORE") {
      if (!skill.archived) throw new AppError(ADMIN_ERROR.CONFLICT);
      await updateLiveSkill(
        id,
        input.expectedRevision,
        {
          archived: false,
          enabled: false,
          revision: nextRevision,
          updatedAt: now,
        },
        session,
      );
      await commitPublishedGeneration(session);
      await appendAudit(
        actor,
        {
          skillId: id,
          operation: "RESTORE",
          previousRevision: skill.revision,
          newRevision: nextRevision,
          previousPublicationId,
          newPublicationId: previousPublicationId,
        },
        session,
      );
      return getSystemSkill(id, session);
    }

    if (input.action === "DISCARD_DRAFT") {
      if (!skill.draft) throw new AppError(ADMIN_ERROR.CONFLICT);
      await updateLiveSkill(
        id,
        input.expectedRevision,
        {
          draft: null,
          revision: nextRevision,
          updatedAt: now,
        },
        session,
      );
      await appendAudit(
        actor,
        {
          skillId: id,
          operation: "DISCARD_DRAFT",
          previousRevision: skill.revision,
          newRevision: nextRevision,
          previousPublicationId,
          newPublicationId: previousPublicationId,
        },
        session,
      );
      return getSystemSkill(id, session);
    }

    throw new AppError(ADMIN_ERROR.INVALID);
  });
}
