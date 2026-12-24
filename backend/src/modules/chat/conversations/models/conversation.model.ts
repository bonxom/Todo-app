import mongoose, { Schema } from "mongoose";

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
