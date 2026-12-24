import mongoose, { type ClientSession } from "mongoose";
import { randomUUID, createHash } from "node:crypto";
import {
  AgentDraft,
  AgentDraftRevision,
  DraftReceipt,
} from "./agentDraft.model.js";
import UserSkill from "./userSkill.model.js";
import { userSkillRepository } from "./userSkill.repository.js";
import { AppError } from "../../shared/errors/AppError.js";
import { SKILL_ERROR } from "./skill.errors.js";
import { getSkillChatPort } from "./skill.ports.js";
import {
  draftActions,
  type DraftForm,
  type DraftRef,
} from "./agentDraft.validation.js";
import { skillCreateSchema, type SkillDraft } from "./skill.validation.js";
import type { SkillAwareContext, SkillDraftResult } from "./types.js";
const day = 86400000;
const expiry = () => new Date(Date.now() + 30 * day);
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

export async function pinDraft<T extends SkillAwareContext>(
  userId: string,
  context: T | undefined,
  turnId: string,
  session: ClientSession,
  retry = false,
): Promise<T | undefined> {
  if (context?.kind !== "skill") return context;
  const { revision, name, description, instructions } = context;
  if (typeof context.draftId !== "string") {
    const ref = await snapshot(
      userId,
      randomUUID(),
      0,
      {
        name: name ?? "",
        description: description ?? "",
        instructions: instructions ?? "",
        enabled: true,
      },
      "input:" + turnId,
      "editor",
      session,
    );
    return { kind: "skill", ...ref, revision } as unknown as T;
  }
  const draftRevision = context.draftRevision!;
  const row = await readDraft(userId, context.draftId, draftRevision, session);
  if (!retry && (row.headRevision !== draftRevision || row.status !== "draft"))
    throw conflict();
  const lock = await AgentDraft.updateOne(
    live(userId, context.draftId),
    { $inc: { claimCount: 1 } },
    { session, timestamps: false },
  );
  if (!lock.matchedCount) throw missing();
  return context;
}

export async function claimDraftConversation(
  userId: string,
  draftId: string,
  expectedHeadRevision: number,
  newConversationId: string,
  conversationExists: (
    conversationId: string,
    session: ClientSession,
  ) => Promise<boolean>,
  session: ClientSession,
): Promise<{ conversationId: string; isNew: boolean }> {
  const draft = await AgentDraft.findOne({
    _id: draftId,
    userId,
    status: "draft",
    detached: { $ne: true },
    expiresAt: { $gt: new Date() },
  }).session(session);
  if (!draft) throw missing();
  if (draft.headRevision !== expectedHeadRevision) throw conflict();
  if (
    draft.authoringConversationId &&
    (await conversationExists(draft.authoringConversationId, session))
  ) {
    return { conversationId: draft.authoringConversationId, isNew: false };
  }
  // A concurrent opener retries this transaction and sees the committed link.
  draft.authoringConversationId = newConversationId;
  await draft.save({ session });
  return { conversationId: newConversationId, isNew: true };
}

export async function resolveContext<T extends SkillAwareContext>(
  userId: string,
  context?: T,
): Promise<T | undefined> {
  if (!context || typeof context.draftId !== "string") return context;
  const {
    form: { name, description, instructions },
  } = await readDraft(userId, context.draftId, context.draftRevision!);
  return {
    kind: "skill" as const,
    revision: context.revision,
    name,
    description,
    instructions,
  } as unknown as T;
}

export async function finishDraft<T extends SkillAwareContext>(
  userId: string,
  context: T | undefined,
  proposal: SkillDraft,
  turnId: string,
  session: ClientSession,
): Promise<DraftRef | undefined> {
  let enabled = true;
  const ref =
    context && typeof context.draftId === "string"
      ? {
          draftId: context.draftId,
          draftRevision: context.draftRevision!,
          revision: context.revision,
        }
      : undefined;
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
        await getSkillChatPort().hasActiveTurnPinningDraft(userId, _id, session)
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
  results: (SkillDraftResult | undefined)[],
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
