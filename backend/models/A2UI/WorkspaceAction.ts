import mongoose, { Schema } from "mongoose";
import type { WorkspaceCommand } from "../../validations/workspaceValidation.js";
import type { WorkspaceView } from "../../validations/A2UI/workspaceUiValidation.js";
import type { WorkspaceBatchResult } from "../../services/workspaceCommandService.js";

export type WorkspaceActionRecord = {
  _id: string;
  userId: string;
  surfaceId: string;
  fingerprint: string;
  commands: WorkspaceCommand[];
  state:
    | "applying"
    | "applied"
    | "partial"
    | "cancelled"
    | "ready"
    | "rejected"
    | "uncertain";
  workspace?: WorkspaceView;
  result?: WorkspaceBatchResult;
  contextualKind?: "claim" | "attempt";
  contextual?: Record<string, unknown>;
};
// Preview resolution and frozen UI intent, not an additional mutation receipt.
// Shared application command receipts remain the authoritative business outcomes.
const schema = new Schema<WorkspaceActionRecord>(
  {
    _id: String,
    userId: { type: String, required: true },
    surfaceId: { type: String, required: true },
    fingerprint: { type: String, required: true },
    commands: { type: Schema.Types.Mixed, required: true },
    state: {
      type: String,
      enum: [
        "applying",
        "applied",
        "partial",
        "cancelled",
        "ready",
        "rejected",
        "uncertain",
      ],
      required: true,
    },
    workspace: Schema.Types.Mixed,
    result: Schema.Types.Mixed,
    contextualKind: {
      type: String,
      enum: ["claim", "attempt"],
      required: false,
    },
    contextual: Schema.Types.Mixed,
  },
  { timestamps: true, versionKey: false },
);
schema.index({ userId: 1, contextualKind: 1, surfaceId: 1 });
export default mongoose.model<WorkspaceActionRecord>("WorkspaceAction", schema);
