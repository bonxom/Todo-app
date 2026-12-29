import mongoose, { Schema } from "mongoose";
import type { ITaskDocument, ITaskModel } from "./task.types.js";
import { getStartOfToday } from "../../shared/utils/dateTime.js";

const taskSchema = new Schema<ITaskDocument, ITaskModel>(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    status: {
      type: String,
      enum: ["pending", "in-progress", "completed", "given-up"],
      default: "pending",
    },
    priority: {
      type: String,
      enum: ["Low", "Medium", "High"],
      default: "Medium",
    },
    categoryId: { type: Schema.Types.ObjectId, ref: "Category", default: null },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", default: null },
    startDate: { type: Date, default: getStartOfToday },
    dueDate: { type: Date },
    completedAt: { type: Date },
    givenUpAt: { type: Date },
    isOverDue: { type: Boolean, default: false },
    deadlineChangedAt: { type: Date },
  },
  { timestamps: true },
);

type UpdateDocument = Record<string, unknown> & {
  $set?: Record<string, unknown>;
  $unset?: Record<string, unknown>;
};

const dueInstant = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  const ms = new Date(value as string | number | Date).getTime();
  return Number.isFinite(ms) ? ms : NaN;
};

const normalizeUpdate = (update: UpdateDocument): void => {
  if (
    update.$set &&
    typeof update.$set === "object" &&
    !Array.isArray(update.$set)
  ) {
    return;
  }
  const direct: Record<string, unknown> = {};
  for (const key of Object.keys(update)) {
    if (key.startsWith("$")) continue;
    direct[key] = update[key];
    delete update[key];
  }
  if (Object.keys(direct).length > 0) update.$set = direct;
};

taskSchema.pre("init", function () {
  (this.$locals as Record<string, unknown>).originalDueDate =
    this.dueDate ?? null;
});

taskSchema.pre("validate", function () {
  if (this.isNew) {
    if (!this.deadlineChangedAt) this.deadlineChangedAt = new Date();
    return;
  }
  const locals = this.$locals as Record<string, unknown>;
  if (
    locals.originalDueDate !== undefined &&
    dueInstant(locals.originalDueDate) !== dueInstant(this.dueDate ?? null)
  ) {
    this.deadlineChangedAt = new Date();
    locals.originalDueDate = this.dueDate ?? null;
  }
});

taskSchema.pre(["findOneAndUpdate", "updateOne"], async function () {
  const update = this.getUpdate() as UpdateDocument | null;
  if (!update || Array.isArray(update)) return;
  normalizeUpdate(update);
  const setFields =
    update.$set && typeof update.$set === "object" ? update.$set : undefined;
  const hasDueDate =
    setFields !== undefined &&
    Object.prototype.hasOwnProperty.call(setFields, "dueDate");
  const hasUnset =
    update.$unset !== undefined &&
    update.$unset !== null &&
    Object.prototype.hasOwnProperty.call(update.$unset, "dueDate");
  if (!hasDueDate && !hasUnset) return;

  const currentQuery = this.model.findOne(this.getQuery()).select("dueDate");
  const session = this.getOptions().session;
  if (session) currentQuery.session(session);
  const current = await currentQuery.lean<{ dueDate?: Date | null } | null>();
  const currentMs = dueInstant(current?.dueDate ?? null);
  const nextMs = hasDueDate
    ? dueInstant(setFields?.dueDate)
    : dueInstant(undefined);
  if (currentMs === nextMs && !Number.isNaN(currentMs)) return;

  const targetSet =
    update.$set && typeof update.$set === "object"
      ? update.$set
      : (update.$set = {});
  if (!Object.prototype.hasOwnProperty.call(targetSet, "deadlineChangedAt")) {
    targetSet.deadlineChangedAt = new Date();
  }
  this.setUpdate(update as Parameters<typeof this.setUpdate>[0]);
});

taskSchema.index({ categoryId: 1 });
taskSchema.index({ projectId: 1 });
taskSchema.index({ dueDate: 1 });

const Task = mongoose.model<ITaskDocument, ITaskModel>("Task", taskSchema);
export default Task;
