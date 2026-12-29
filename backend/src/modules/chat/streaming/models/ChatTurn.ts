import mongoose, { Schema } from "mongoose";
import type { ChatTurn } from "../../types/IChatTurn.js";

// One turn contains the user message, assistant/tool exchanges and final response.
// Checkpoints are durable before tool execution, so retries cannot rerun the turn.
const schema = new Schema<ChatTurn>(
  {
    _id: String,
    conversationId: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    requestId: { type: String, required: true },
    sequence: { type: Number, required: true },
    sessionVersion: { type: Number, default: 0, min: 0 },
    skillGeneration: { type: Number, min: 1 },
    contextFingerprint: String,
    taskOpening: { type: String, enum: ["vi", "en"] },
    skillOpening: { type: String, enum: ["vi", "en"] },
    pageContext: { type: Schema.Types.Mixed },
    skillContext: { type: Schema.Types.Mixed },
    userInput: { type: String, required: true, maxlength: 2000 },
    attachments: {
      type: [
        {
          _id: false,
          id: String,
          name: String,
          mimeType: String,
          size: Number,
        },
      ],
      default: [],
    },
    selection: { type: Schema.Types.Mixed },
    status: {
      type: String,
      enum: [
        "processing",
        "stopping",
        "awaiting_user",
        "completed",
        "failed",
        "cancelled",
        "timed_out",
        "interrupted",
      ],
      default: "processing",
    },
    mode: { type: String, enum: ["auto", "ask"], default: "auto" },
    intent: { type: String, enum: ["task_proposal"] },
    requestIntent: { type: String, enum: ["task_proposal", null] },
    proposalId: { type: String },
    proposalResolution: { type: Schema.Types.Mixed },
    uiSurface: { type: Schema.Types.Mixed, default: null },
    reply: { type: Schema.Types.Mixed, default: null },
    replyEmissions: { type: Schema.Types.Mixed, default: {} },
    replyTransferBytes: { type: Number, default: 0 },
    replyRevision: { type: Number, default: 0 },
    replyUpdateReceipts: { type: Schema.Types.Mixed, default: {} },
    replyTransfers: { type: Schema.Types.Mixed, default: {} },
    contextProjectId: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      default: null,
    },
    executionToken: { type: String, default: "" },
    interactions: { type: Schema.Types.Mixed, default: [] },
    response: { type: String, default: "" },
    finalResult: { type: Schema.Types.Mixed },
    partialResponse: { type: String, default: "" },
    lastEventSeq: { type: Number, default: 0 },
    deadlineAt: { type: Date },
    stopRequestedAt: { type: Date },
    stopReason: { type: String, enum: ["user", "deadline"] },
    terminalReason: { type: String },
    runnerInstanceId: { type: String },
    toolProgress: { type: Schema.Types.Mixed, default: [] },
    reasoningBlocks: { type: Schema.Types.Mixed, default: [] },
    finishedAt: { type: Date },
    messages: { type: Schema.Types.Mixed, default: [] },
    activities: { type: Schema.Types.Mixed, default: [] },
    skillsRead: {
      type: [
        {
          _id: false,
          id: String,
          name: String,
          version: Number,
        },
      ],
      default: [],
    },
    developerSkillsUsed: {
      type: [
        {
          _id: false,
          id: { type: String, required: true },
          document: { type: String, required: true },
          version: { type: String, required: true },
          activation: {
            type: String,
            enum: ["always", "on_demand"],
            required: true,
          },
        },
      ],
      default: [],
    },
    suggestedReplies: {
      type: {
        _id: false,
        version: { type: Number, enum: [1] },
        replies: [
          {
            _id: false,
            text: { type: String, maxlength: 200 },
          },
        ],
      },
      default: null,
    },
    replyPolicy: {
      type: {
        _id: false,
        enabled: { type: Boolean },
        maxCount: { type: Number },
        revision: { type: Number },
      },
      default: undefined,
    },
    timeContext: { type: Schema.Types.Mixed },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, minimize: false },
);
schema.index({ userId: 1, conversationId: 1, sequence: -1 });
schema.index(
  { userId: 1, "pageContext.draftId": 1, status: 1 },
  { partialFilterExpression: { "pageContext.draftId": { $exists: true } } },
);
export default mongoose.model<ChatTurn>("ChatTurn", schema);
