import mongoose from "mongoose";
import User from "./user.model.js";

export type PlanAccount = {
  id: string;
  email: string;
  plan: "FREE" | "PRO";
  planRevision: number;
};

const PLAN_SELECT = "_id email plan planRevision";

interface RawPlanRow {
  _id: mongoose.Types.ObjectId | string;
  email?: unknown;
  plan?: unknown;
  planRevision?: unknown;
}

const toPlanAccount = (row: RawPlanRow): PlanAccount => ({
  id: String(row._id),
  email: typeof row.email === "string" ? row.email : "",
  plan: row.plan === "PRO" ? "PRO" : "FREE",
  planRevision:
    typeof row.planRevision === "number" &&
    Number.isSafeInteger(row.planRevision) &&
    row.planRevision >= 0
      ? row.planRevision
      : 0,
});

export async function getPlanAccount(
  id: string,
  session?: mongoose.ClientSession,
): Promise<PlanAccount | null> {
  if (!mongoose.isObjectIdOrHexString(id)) return null;
  const query = User.findById(id).select(PLAN_SELECT);
  if (session) query.session(session);
  const row = (await query.lean()) as unknown as RawPlanRow | null;
  return row ? toPlanAccount(row) : null;
}

export async function updateAccountPlan(
  id: string,
  plan: "FREE" | "PRO",
  expectedRevision: number,
  session: mongoose.ClientSession,
): Promise<PlanAccount | null> {
  if (
    !mongoose.isObjectIdOrHexString(id) ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    (plan !== "FREE" && plan !== "PRO")
  ) {
    return null;
  }
  const revisionConditions: Array<Record<string, unknown>> = [
    { planRevision: expectedRevision },
  ];
  if (expectedRevision === 0) {
    revisionConditions.push(
      { planRevision: { $exists: false } },
      { planRevision: null },
    );
  }
  const update: Record<string, unknown> = {
    $set: { plan },
    $inc: { planRevision: 1 },
  };
  if (expectedRevision === 0) {
    update.$set = {
      plan,
      planRevision: 1,
    };
    delete update.$inc;
  }
  const row = (await User.findOneAndUpdate(
    { _id: id, $or: revisionConditions },
    update,
    { new: true, runValidators: true, session },
  )
    .select(PLAN_SELECT)
    .lean()) as unknown as RawPlanRow | null;
  return row ? toPlanAccount(row) : null;
}

export async function backfillAccountPlans(): Promise<{
  plans: number;
  revisions: number;
  unknown: number;
}> {
  const users = User.collection;
  const plansResult = await users.updateMany(
    { plan: { $exists: false } },
    { $set: { plan: "FREE" } },
  );
  const revisionsResult = await users.updateMany(
    { planRevision: { $exists: false } },
    { $set: { planRevision: 0 } },
  );
  const unknown = await users.countDocuments({
    plan: { $exists: true, $nin: ["FREE", "PRO"] },
  });
  return {
    plans: plansResult.modifiedCount,
    revisions: revisionsResult.modifiedCount,
    unknown,
  };
}
