import type mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import {
  AgentDraft,
  AgentDraftRevision,
  DraftReceipt,
} from "./agentDraft.model.js";

export async function cleanupAgentDraftsForUser(
  userId: mongoose.Types.ObjectId | string,
  session?: ClientSession,
): Promise<void> {
  const owner = String(userId);
  const options = session ? { session } : undefined;
  await AgentDraft.deleteMany({ userId: owner }, options);
  await AgentDraftRevision.deleteMany({ userId: owner }, options);
  await DraftReceipt.deleteMany({ userId: owner }, options);
}
