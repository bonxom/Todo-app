import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AppError } from "../../shared/errors/AppError.js";
import { AUTH_ERROR } from "../../shared/errors/definitions/authErrors.js";
import { COMMON_ERROR } from "../../shared/errors/commonErrors.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import { canAdmin, readGrant, type StaffCapability } from "./staffGrants.js";

export type AdminRouteCapability = StaffCapability | null;

export type AdminRouteDeclaration = {
  readonly method: "GET" | "POST" | "PUT";
  readonly path: string;
  readonly capability: AdminRouteCapability;
};

/**
 * Canonical deny-by-default per-route matrix. Order is not significant for
 * matching; every admin endpoint must appear here with its required
 * capability (or null only for GET /capabilities, which any active ADMIN may
 * call to render the no-access shell).
 */
export const ADMIN_ROUTE_MATRIX: readonly AdminRouteDeclaration[] = [
  { method: "GET", path: "/capabilities", capability: null },
  { method: "GET", path: "/overview", capability: "overview.read" },
  { method: "GET", path: "/users", capability: "accounts.read" },
  { method: "GET", path: "/users/:id", capability: "accounts.read" },
  { method: "POST", path: "/users/:id/actions", capability: "accounts.manage" },
  { method: "GET", path: "/audit", capability: "audit.read" },
  { method: "GET", path: "/usage", capability: "usage.read" },
  { method: "GET", path: "/quota", capability: "quotas.read" },
  { method: "PUT", path: "/quota", capability: "quotas.manage" },
  { method: "GET", path: "/health", capability: "health.read" },
  { method: "GET", path: "/announcements", capability: "announcements.read" },
  {
    method: "POST",
    path: "/announcements",
    capability: "announcements.manage",
  },
  {
    method: "POST",
    path: "/announcements/:id/actions",
    capability: "announcements.manage",
  },
  { method: "GET", path: "/controls", capability: "controls.read" },
  { method: "POST", path: "/controls", capability: "controls.manage" },
  { method: "GET", path: "/system-skills", capability: "skills.read" },
  { method: "GET", path: "/system-skills/:id", capability: "skills.manage" },
  {
    method: "GET",
    path: "/system-skills/:id/versions",
    capability: "skills.manage",
  },
  {
    method: "GET",
    path: "/system-skills/:id/versions/:version",
    capability: "skills.manage",
  },
  { method: "POST", path: "/system-skills", capability: "skills.manage" },
  {
    method: "PUT",
    path: "/system-skills/:id/draft",
    capability: "skills.manage",
  },
  {
    method: "POST",
    path: "/system-skills/:id/actions",
    capability: "skills.manage",
  },
  { method: "GET", path: "/staff", capability: "staff.read" },
  { method: "GET", path: "/staff/:id", capability: "staff.read" },
  { method: "GET", path: "/staff/:id/events", capability: "staff.read" },
  { method: "POST", path: "/staff/:id/grants", capability: "staff.manage" },
  // P5 Task 25 support routes (registered when support lands).
  { method: "GET", path: "/support/consents", capability: "support.read" },
  {
    method: "GET",
    path: "/support/consents/:id/diagnostics",
    capability: "support.read",
  },
  // P5 Task 26 entitlement routes (registered when entitlements land).
  {
    method: "GET",
    path: "/users/:id/entitlements",
    capability: "accounts.readPlans",
  },
  {
    method: "PUT",
    path: "/users/:id/plan",
    capability: "accounts.managePlans",
  },
];

const templateToRegExp = (template: string): RegExp => {
  const segments = template.split("/").filter((segment) => segment.length > 0);
  const parts = segments.map((segment) =>
    segment.startsWith(":")
      ? "[^/]+"
      : segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  return new RegExp(`^/${parts.join("/")}$`, "i");
};

const MATRIX_PATTERNS = ADMIN_ROUTE_MATRIX.map((entry) => ({
  entry,
  pattern: templateToRegExp(entry.path),
}));

const normalizeRequestPath = (rawPath: string): string | null => {
  const withoutQuery = rawPath.split("?")[0] ?? "";
  let decoded: string;
  try {
    decoded = decodeURIComponent(withoutQuery);
  } catch {
    return null;
  }
  if (!decoded.startsWith("/")) return null;
  const trimmed = decoded.replace(/\/+$/, "");
  return trimmed.length === 0 ? "/" : trimmed;
};

const lookupRoute = (
  method: string,
  rawPath: string,
):
  | { readonly entry: AdminRouteDeclaration }
  | { readonly reason: "not_found" | "invalid_path" } => {
  const normalizedPath = normalizeRequestPath(rawPath);
  if (normalizedPath === null) return { reason: "invalid_path" };
  const normalizedMethod =
    method.toUpperCase() === "HEAD" ? "GET" : method.toUpperCase();
  const match = MATRIX_PATTERNS.find(
    ({ entry, pattern }) =>
      entry.method === normalizedMethod && pattern.test(normalizedPath),
  );
  if (!match) return { reason: "not_found" };
  return { entry: match.entry };
};

/**
 * Global admin capability gate. Must run before any route validation or
 * handler; unknown/unannotated requests are denied without falling through.
 * Caller must already have passed `protect` and `authorize("ADMIN")`; this
 * still rechecks active ADMIN state and reloads grants from storage per
 * request.
 */
export const capabilityGate: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const user = req.user;
  if (!user) {
    throw new AppError(AUTH_ERROR.UNAUTHORIZED);
  }
  if (user.role !== "ADMIN" || user.status !== "ACTIVE") {
    throw new AppError(AUTH_ERROR.FORBIDDEN);
  }

  const rawPath = req.originalUrl
    .split("?")[0]
    .replace(/^\/api\/admin(?=\/|$)/i, "");
  const resolved = lookupRoute(req.method, rawPath || "/");
  if ("reason" in resolved) {
    if (resolved.reason === "invalid_path") {
      throw new AppError(ADMIN_ERROR.INVALID);
    }
    throw new AppError(COMMON_ERROR.ROUTE_NOT_FOUND);
  }
  const { entry } = resolved;
  if (entry.capability === null) {
    next();
    return;
  }
  if (
    entry.method === "GET" &&
    entry.path === "/support/consents/:id/diagnostics"
  ) {
    next();
    return;
  }

  const grant = await readGrant(String(user._id));
  const allowed = canAdmin(
    {
      role: user.role,
      status: user.status,
      capabilities: grant.capabilities,
      recovery: grant.recovery,
    },
    entry.capability,
  );
  if (!allowed) {
    throw new AppError(AUTH_ERROR.FORBIDDEN);
  }
  next();
};
