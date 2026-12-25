import type mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { externalConnectionRepository } from "./repositories/externalConnection.repository.js";
import { oauthAttemptRepository } from "./repositories/oauthAttempt.repository.js";

export async function cleanupIntegrationsForUser(
  userId: mongoose.Types.ObjectId | string,
  session?: ClientSession,
): Promise<void> {
  await externalConnectionRepository.deleteAllForUser(userId, session);
  await oauthAttemptRepository.deleteAllForUser(userId, session);
}
