import mongoose, { Schema } from "mongoose";
import type { WorkspaceCommand } from "../../validations/workspaceValidation.js";
import type { WorkspaceView } from "../../validations/A2UI/workspaceUiValidation.js";
import type { WorkspaceBatchResult } from "../../services/workspaceCommandService.js";

type WorkspaceActionRecord = {
  _id: string;
  userId: string;
  surfaceId: string;
  fingerprint: string;
  commands: WorkspaceCommand[];
  state: "applying" | "applied" | "partial" | "cancelled";
  workspace?: WorkspaceView;
  result?: WorkspaceBatchResult;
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
      enum: ["applying", "applied", "partial", "cancelled"],
      required: true,
    },
    workspace: Schema.Types.Mixed,
    result: Schema.Types.Mixed,
  },
  { timestamps: true, versionKey: false },
);
export default mongoose.model<WorkspaceActionRecord>("WorkspaceAction", schema);
