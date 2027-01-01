import mongoose, { Schema } from "mongoose";

export type ContextReferenceKind =
  "task" | "project" | "category" | "proposal" | "attachment";

export type EntityReference = {
  kind: ContextReferenceKind;
  id: string;
};

export type ActionReceiptOutcome =
  "succeeded" | "failed" | "partial" | "unknown";

export type ActionReceipt = {
  sourceSequence: number;
  tool: string;
  outcome: ActionReceiptOutcome;
  entity?: EntityReference;
};

export type ConversationContextSummary = {
  goals: string[];
  constraints: string[];
  decisions: string[];
  pendingQuestions: string[];
  narrative: string;
  confirmedActions: ActionReceipt[];
  uncertainActions: ActionReceipt[];
  references: EntityReference[];
  upToSequence: number;
  sourceTurnCount: number;
  estimatedTokens: number;
  updatedAt: Date;
};

const entityReferenceSchema = new Schema<EntityReference>(
  {
    kind: {
      type: String,
      enum: ["task", "project", "category", "proposal", "attachment"],
      required: true,
    },
    id: { type: String, required: true },
  },
  { _id: false },
);

const actionReceiptSchema = new Schema<ActionReceipt>(
  {
    sourceSequence: { type: Number, required: true },
    tool: { type: String, required: true },
    outcome: {
      type: String,
      enum: ["succeeded", "failed", "partial", "unknown"],
      required: true,
    },
    entity: { type: entityReferenceSchema, required: false },
  },
  { _id: false },
);

const contextSummarySchema = new Schema<ConversationContextSummary>(
  {
    goals: { type: [String], default: [] },
    constraints: { type: [String], default: [] },
    decisions: { type: [String], default: [] },
    pendingQuestions: { type: [String], default: [] },
    narrative: { type: String, default: "" },
    confirmedActions: { type: [actionReceiptSchema], default: [] },
    uncertainActions: { type: [actionReceiptSchema], default: [] },
    references: { type: [entityReferenceSchema], default: [] },
    upToSequence: { type: Number, required: true, min: 0 },
    sourceTurnCount: { type: Number, required: true, min: 0 },
    estimatedTokens: { type: Number, required: true, min: 0 },
    updatedAt: { type: Date, required: true },
  },
  { _id: false },
);

const schema = new Schema(
  {
    _id: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, default: "New conversation", maxlength: 100 },
    sequence: { type: Number, default: 0 },
    topicTaskId: Schema.Types.ObjectId,
    activeTurn: { type: String, default: null },
    busyUntil: { type: Date, default: null },
    mode: { type: String, enum: ["auto", "ask"], default: "auto" },
    executionRevision: { type: Number, default: 0 },
    contextProjectId: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      default: null,
    },
    contextSummary: {
      type: contextSummarySchema,
      default: null,
      select: false,
    },
  },
  { timestamps: true },
);
schema.index(
  { userId: 1, topicTaskId: 1 },
  {
    unique: true,
    partialFilterExpression: { topicTaskId: { $type: "objectId" } },
  },
);
schema.index({ userId: 1, updatedAt: -1 });
export default mongoose.model("Conversation", schema);
