import { model, Schema } from "mongoose";

const schema = new Schema(
  {
    _id: { type: String, required: true },
    ownerId: { type: Schema.Types.ObjectId, required: true },
    groupId: { type: String, required: true },
    groupStartedAt: { type: Date, required: true },
    startedAt: { type: Date, required: true, expires: 90 * 24 * 60 * 60 },
    finishedAt: { type: Date, default: null },
    feature: {
      type: String,
      required: true,
      enum: ["agent", "vision", "generate_tasks", "chat"],
    },
    model: { type: String, required: true },
    outcome: {
      type: String,
      enum: ["pending", "success", "error", "cancelled", "unknown"],
      default: "pending",
    },
    latencyMs: { type: Number, default: null },
    inputTokens: { type: Number, default: null },
    outputTokens: { type: Number, default: null },
  },
  { collection: "ai_usage_attempts", versionKey: false, bufferCommands: false },
);

schema.index({ ownerId: 1, startedAt: -1 });
schema.index(
  { startedAt: 1, outcome: 1 },
  { partialFilterExpression: { outcome: "pending" } },
);
export const Usage = model("AiUsageAttempt", schema);
