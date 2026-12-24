import { Schema, model } from "mongoose";
const requiredString = { type: String, required: true } as const;
const owner = { userId: requiredString };
const draft = new Schema(
  {
    _id: requiredString,
    ...owner,
    kind: { type: String, default: "skill" },
    status: {
      type: String,
      enum: ["draft", "discarded", "saved"],
      default: "draft",
    },
    headRevision: { type: Number, required: true },
    authoringConversationId: String,
    targetSkillId: String,
    baseVersion: Number,
    detached: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true },
    claimCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);
draft.index({ userId: 1, status: 1, updatedAt: -1, _id: 1 });
draft.index({ expiresAt: 1 });
const revision = new Schema(
  {
    ...owner,
    draftId: requiredString,
    revision: { type: Number, required: true },
    hash: requiredString,
    operation: requiredString,
    source: requiredString,
    form: {
      type: new Schema(
        {
          name: String,
          description: String,
          instructions: String,
          enabled: Boolean,
        },
        { _id: false },
      ),
      required: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
revision.index({ userId: 1, draftId: 1, revision: 1 }, { unique: true });
revision.index({ userId: 1, draftId: 1, operation: 1 }, { unique: true });
const receipt = new Schema({
  ...owner,
  draftId: requiredString,
  requestId: requiredString,
  fingerprint: requiredString,
  result: Schema.Types.Mixed,
});
receipt.index({ userId: 1, requestId: 1 }, { unique: true });
receipt.index({ draftId: 1 });
export const AgentDraft = model("AgentDraft", draft);
export const AgentDraftRevision = model("AgentDraftRevision", revision);
export const DraftReceipt = model("AgentDraftReceipt", receipt);
