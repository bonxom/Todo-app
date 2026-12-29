import type { Request } from "express";
import jwt from "jsonwebtoken";
import { assertCurrentSession, type IUserDocument } from "../users/index.js";
import { AppError, MCP_ERROR } from "../../shared/errors/index.js";
import type { ReplyPolicy } from "../../shared/libs/replyControlPort.js";
export type McpContext = Readonly<{
  user: IUserDocument;
  requestId: string;
  scopes?: readonly string[];
  replyPolicy?: ReplyPolicy;
  /** Internal system skill catalog generation pinned for this turn. */
  skillGeneration?: number;
  /** Internal runner guard; never accepted from model arguments or HTTP input. */
  beforeWrite?: () => Promise<void>;
}>;
export function isActivePersonalAccount(
  user: Pick<IUserDocument, "role" | "status">,
): boolean {
  return (
    (user.role === "USER" || user.role === "ADMIN") && user.status === "ACTIVE"
  );
}
// Only call after protect: decoding here adds an expiry requirement, not authentication.
export function createMcpContext(
  req: Request,
  scopes: readonly string[] = [],
): McpContext {
  const token = req.headers.authorization?.slice(7);
  const payload = token ? jwt.decode(token) : null;
  if (
    !req.user ||
    !payload ||
    typeof payload === "string" ||
    typeof payload.exp !== "number" ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= Date.now() / 1000
  ) {
    throw new AppError(MCP_ERROR.UNAUTHORIZED);
  }
  if (req.user.role !== "USER" && req.user.role !== "ADMIN") {
    throw new AppError(MCP_ERROR.USER_ACCOUNT_ONLY);
  }
  if (req.user.status !== "ACTIVE") {
    throw new AppError(MCP_ERROR.UNAUTHORIZED);
  }
  const actorId = String(req.user._id);
  const sessionVersion = req.user.sessionVersion;
  return Object.freeze({
    user: req.user,
    requestId: req.requestId,
    scopes: Object.freeze([...scopes]),
    beforeWrite: () => assertCurrentSession(actorId, sessionVersion),
  });
}
