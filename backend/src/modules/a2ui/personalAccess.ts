import { AppError } from "../../shared/errors/AppError.js";
import { UI_ACTION_ERROR } from "../../shared/errors/definitions/A2UI/uiActionErrors.js";
import { assertCurrentSession, type IUserDocument } from "../users/index.js";

export function assertPersonalUiAccount(user: IUserDocument): void {
  if (
    (user.role !== "USER" && user.role !== "ADMIN") ||
    user.status !== "ACTIVE"
  ) {
    throw new AppError(UI_ACTION_ERROR.USER_ACCOUNT_ONLY);
  }
}

export function personalUiBeforeWrite(
  user: IUserDocument,
): () => Promise<void> {
  const actorId = String(user._id);
  const sessionVersion = user.sessionVersion;
  return () => assertCurrentSession(actorId, sessionVersion);
}
