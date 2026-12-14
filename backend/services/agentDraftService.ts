import mongoose, { type ClientSession } from "mongoose";
import { randomUUID, createHash } from "node:crypto";
import {
  AgentDraft,
  AgentDraftRevision,
  DraftReceipt,
} from "../models/AgentDraft.js";
import ChatTurn from "../models/ChatTurn.js";
import UserSkill from "../models/UserSkill.js";
import { userSkillRepository } from "../repositories/userSkillRepository.js";
import { AppError } from "../error/AppError.js";
import { SKILL_ERROR } from "../error/definitions/skillErrors.js";
import {
  draftActions,
  type DraftForm,
  type DraftRef,
} from "../validations/agentDraftValidation.js";
import {
  skillCreateSchema,
  type SkillDraft,
} from "../validations/skillValidation.js";
import type { PageContext } from "../validations/pageContext.js";
const day = 86400000;
const expiry = () => new Date(Date.now() + 30 * day);
export const draftWriter = () => process.env.AGENT_DRAFT_WRITER === "true";
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const fields = (f: DraftForm) => [
  "skill",
  f.name,
  f.description,
  f.instructions,
  f.enabled,
];
const missing = () => new AppError(SKILL_ERROR.SKILL_NOT_FOUND);
const conflict = () => new AppError(SKILL_ERROR.SKILL_VERSION_CONFLICT);
const invalid = () =>
  new AppError({
    code: "DRAFT_INVALID",
    message: "Invalid draft",
    statusCode: 400,
  });
type Result = DraftRef & { skillId?: string; version?: number };
type Action = keyof typeof draftActions;
const live = (userId: string, _id: string) => ({
  userId,
  _id,
  status: { $ne: "discarded" },
  expiresAt: { $gt: new Date() },
});

export async function readDraft(
  userId: string,
  draftId: string,
  draftRevision: number,
  session?: ClientSession,
) {
  const draft = await AgentDraft.findOne(live(userId, draftId), null, {
    session,
  }).lean();
  if (!draft) throw missing();
  const row = await AgentDraftRevision.findOne(
    { userId, draftId, revision: draftRevision },
    null,
    { session },
  ).lean();
  if (!row) throw missing();
  return {
    draftId,
    draftRevision,
    form: row.form as DraftForm,
    headRevision: draft.headRevision,
    status: draft.status,
    expiresAt: draft.expiresAt,
    targetSkillId: draft.targetSkillId,
    baseVersion: draft.baseVersion,
  };
}

async function snapshot(
  userId: string,
  draftId: string,
  head: number,
  form: DraftForm,
  operation: string,
  source: string,
  session: ClientSession,
  options: {
    targetSkillId?: string;
    baseVersion?: number;
    detached?: boolean;
  } = {},
): Promise<DraftRef> {
  const digest = hash(fields(form));
  const draftRevision = head + 1;
  if (!head) {
    await AgentDraft.create(
      [
        {
          _id: draftId,
          userId,
          headRevision: 1,
          expiresAt: expiry(),
          ...options,
        },
      ],
      { session },
    );
  } else {
    const old = await AgentDraftRevision.findOne({
      userId,
      draftId,
      revision: head,
    })
      .session(session)
      .lean();
    if (!old) throw missing();
    const same =
      source !== "restore" &&
      old.hash === digest &&
      JSON.stringify(fields(old.form as DraftForm)) ===
        JSON.stringify(fields(form));
    const result = await AgentDraft.updateOne(
      { ...live(userId, draftId), status: "draft", headRevision: head },
      {
        $set: {
          headRevision: same ? head : draftRevision,
          expiresAt: expiry(),
        },
      },
      { session },
    );
    if (!result.matchedCount) throw conflict();
    if (same) return { draftId, draftRevision: head };
  }
  await AgentDraftRevision.create(
    [
      {
        userId,
        draftId,
        revision: draftRevision,
        operation,
        source,
        hash: digest,
        form,
      },
    ],
    { session },
  );
  return { draftId, draftRevision };
}

export async function writeDraft(
  userId: string,
  action: Action,
  id: string,
  input: unknown,
): Promise<Result> {
  const body = draftActions[action].safeParse(input).data;
  if (!body) throw invalid();
  const { requestId } = body;
  const fingerprint = hash([action, id, body]);
  const execute = () =>
    mongoose.connection.transaction(async (session) => {
      const receipt = await DraftReceipt.findOne({ userId, requestId })
        .session(session)
        .lean();
      if (receipt) {
        if (receipt.fingerprint !== fingerprint) throw conflict();
        return receipt.result as Result;
      }
      let result: Result;
      if ("form" in body && !("expectedHeadRevision" in body)) {
        const { targetSkillId, baseVersion } = body;
        if (targetSkillId) {
          const target = await UserSkill.findOne({
            _id: targetSkillId,
            userId,
          }).session(session);
          if (!target) throw missing();
          if (target.version !== baseVersion) throw conflict();
        }
        result = await snapshot(
          userId,
          randomUUID(),
          0,
          body.form,
          requestId,
          "editor",
          session,
          { targetSkillId, baseVersion },
        );
      } else {
        const head = body.expectedHeadRevision;
        const draft = await AgentDraft.findOne(live(userId, id)).session(
          session,
        );
        if (!draft) throw missing();
        if (
          draft.status !== "draft" ||
          draft.headRevision !== head ||
          draft.detached
        )
          throw conflict();
        if ("form" in body || "draftRevision" in body) {
          const form =
            "form" in body
              ? body.form
              : (
                  await readDraft(
                    userId,
                    id,
                    Number(body.draftRevision),
                    session,
                  )
                ).form;
          result = await snapshot(
            userId,
            id,
            head,
            form,
            requestId,
            action === "restore" ? "restore" : "editor",
            session,
          );
        } else {
          result = { draftId: id, draftRevision: head };
          if (action === "save") {
            const form = skillCreateSchema.safeParse(
              (await readDraft(userId, id, head, session)).form,
            ).data;
            if (!form) throw invalid();
            const skill = draft.targetSkillId
              ? await userSkillRepository.update(
                  userId,
                  draft.targetSkillId,
                  draft.baseVersion!,
                  form,
                  session,
                )
              : await userSkillRepository.create(userId, form, session);
            result.skillId = skill._id;
            result.version = skill.version;
            draft.status = "saved";
            draft.expiresAt = expiry();
          } else {
            draft.status = "discarded";
            draft.expiresAt = new Date(Date.now() + day);
          }
          await draft.save({ session });
        }
      }
      await DraftReceipt.create(
        [{ userId, requestId, fingerprint, draftId: result.draftId, result }],
        { session },
      );
      return result;
    });
  try {
    return await execute();
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return execute();
    throw err;
  }
}

export async function pinDraft(
  userId: string,
  context: PageContext | undefined,
  turnId: string,
  session: ClientSession,
  retry = false,
): Promise<PageContext | undefined> {
  if (context?.kind !== "skill") return context;
  if (!("draftId" in context)) {
    if (!draftWriter()) return context;
    const { revision, name, description, instructions } = context;
    const ref = await snapshot(
      userId,
      randomUUID(),
      0,
      { name, description, instructions, enabled: true },
      "input:" + turnId,
      "editor",
      session,
    );
    return { kind: "skill", ...ref, revision };
  }
  if (!retry && !draftWriter())
    throw new AppError({
      code: "DRAFT_DISABLED",
      message: "Draft writing is unavailable",
      statusCode: 503,
    });
  const row = await readDraft(
    userId,
    context.draftId,
    context.draftRevision,
    session,
  );
  if (
    !retry &&
    (row.headRevision !== context.draftRevision || row.status !== "draft")
  )
    throw conflict();
  const lock = await AgentDraft.updateOne(
    live(userId, context.draftId),
    { $inc: { claimCount: 1 } },
    { session, timestamps: false },
  );
  if (!lock.matchedCount) throw missing();
  return context;
}

export async function resolveContext(userId: string, context?: PageContext) {
  if (!context || !("draftId" in context)) return context;
  const {
    form: { name, description, instructions },
  } = await readDraft(userId, context.draftId, context.draftRevision);
  return {
    kind: "skill" as const,
    revision: context.revision,
    name,
    description,
    instructions,
  };
}

export async function finishDraft(
  userId: string,
  context: PageContext | undefined,
  proposal: SkillDraft,
  turnId: string,
  session: ClientSession,
): Promise<DraftRef | undefined> {
  let enabled = true;
  const ref = context && "draftId" in context ? context : undefined;
  const operation = "output:" + turnId;
  const { name, description, instructions } = proposal;
  if (ref) {
    const draft = await AgentDraft.findOne(live(userId, ref.draftId)).session(
      session,
    );
    if (!draft) return;
    enabled = (await readDraft(userId, ref.draftId, ref.draftRevision, session))
      .form.enabled;
    if (
      draft.status === "draft" &&
      draft.headRevision === ref.draftRevision &&
      !draft.detached
    ) {
      const next = await snapshot(
        userId,
        ref.draftId,
        ref.draftRevision,
        { name, description, instructions, enabled },
        operation,
        "agent",
        session,
      );
      return { ...next, revision: ref.revision };
    }
  }
  return snapshot(
    userId,
    randomUUID(),
    0,
    { name, description, instructions, enabled },
    operation,
    "agent",
    session,
    { detached: Boolean(ref) },
  );
}

export async function cleanupDrafts(now: Date, dryRun = true, limit = 100) {
  const rows = await AgentDraft.find(
    { expiresAt: { $lte: now } },
    { _id: 1, userId: 1 },
  )
    .sort({ expiresAt: 1 })
    .limit(limit)
    .lean();
  let count = 0;
  for (const { _id, userId } of rows) {
    const removed = await mongoose.connection.transaction(async (session) => {
      const filter = { _id, userId, expiresAt: { $lte: now } };
      if (!(await AgentDraft.exists(filter).session(session))) return false;
      if (
        await ChatTurn.exists({
          userId,
          "pageContext.draftId": _id,
          status: { $in: ["processing", "stopping", "awaiting_user"] },
        }).session(session)
      )
        return false;
      if (!dryRun) {
        await AgentDraft.deleteOne(filter, { session });
        await AgentDraftRevision.deleteMany(
          { userId, draftId: _id },
          { session },
        );
        await DraftReceipt.deleteMany({ userId, draftId: _id }, { session });
      }
      return true;
    });
    if (removed) count++;
  }
  return count;
}

// Only mutate wire copies. Never pass hydrated results back into persistence.
export async function presentDrafts(
  userId: string,
  results: (import("../types/IChatStream.js").PublicChatResult | undefined)[],
) {
  const refs = results.flatMap((r) =>
    r?.skillDraftRef ? [r.skillDraftRef] : [],
  );
  if (!refs.length) return;
  const drafts = await AgentDraft.find({
    userId,
    _id: { $in: refs.map((r) => r.draftId) },
    status: { $ne: "discarded" },
    expiresAt: { $gt: new Date() },
  }).lean();
  const allowed = new Map(drafts.map((d) => [d._id, d.expiresAt]));
  const filter = refs
    .filter((r) => allowed.has(r.draftId))
    .map((r) => ({ draftId: r.draftId, revision: r.draftRevision }));
  const rows = filter.length
    ? await AgentDraftRevision.find({ userId, $or: filter }).lean()
    : [];
  for (const result of results) {
    const ref = result?.skillDraftRef;
    if (!ref || !result) continue;
    const row = rows.find(
      (r) => r.draftId === ref.draftId && r.revision === ref.draftRevision,
    );
    if (row)
      result.skillDraft = {
        ...(row.form as DraftForm),
        ...ref,
        expiresAt: allowed.get(ref.draftId)!.toISOString(),
      };
  }
}

export async function listDrafts(userId: string, id?: string, cursor?: string) {
  if (id) {
    const draft = await AgentDraft.findOne(live(userId, id)).lean();
    if (!draft) throw missing();
    if (cursor && !/^[1-9]\d*$/.test(cursor)) throw invalid();
    const items = await AgentDraftRevision.find(
      {
        userId,
        draftId: id,
        ...(cursor ? { revision: { $lt: Number(cursor) } } : {}),
      },
      { revision: 1, source: 1, createdAt: 1, _id: 0 },
    )
      .sort({ revision: -1 })
      .limit(21)
      .lean();
    return {
      items: items.slice(0, 20),
      next: items.length > 20 ? String(items[19].revision) : null,
    };
  }
  const [stamp, key] = cursor?.split(":") ?? [];
  if (cursor && (!/^\d{13}$/.test(stamp) || !key)) throw invalid();
  const after = cursor
    ? { updatedAt: new Date(Number(stamp)), _id: key }
    : null;
  const rows = await AgentDraft.find({
    userId,
    status: "draft",
    detached: false,
    expiresAt: { $gt: new Date() },
    ...(after
      ? {
          $or: [
            { updatedAt: { $lt: after.updatedAt } },
            { updatedAt: after.updatedAt, _id: { $gt: after._id } },
          ],
        }
      : {}),
  })
    .sort({ updatedAt: -1, _id: 1 })
    .limit(21)
    .lean();
  const heads = rows.length
    ? await AgentDraftRevision.find(
        {
          userId,
          $or: rows.map((d) => ({ draftId: d._id, revision: d.headRevision })),
        },
        { "form.name": 1, draftId: 1 },
      ).lean()
    : [];
  return {
    items: rows.slice(0, 20).map((d) => ({
      draftId: d._id,
      draftRevision: d.headRevision,
      name: heads.find((r) => r.draftId === d._id)?.form.name,
      expiresAt: d.expiresAt,
      updatedAt: d.updatedAt,
    })),
    next:
      rows.length > 20
        ? rows[19].updatedAt.getTime() + ":" + rows[19]._id
        : null,
  };
}
