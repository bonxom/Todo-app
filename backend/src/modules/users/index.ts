export { createUserRouter, type UserRouterMiddleware } from "./user.routes.js";
export { userQueries } from "./user.queries.js";
export { normalizeAccountKey } from "./accountKeys.js";
export {
  ACCESS_GUARD_ID,
  applyAccess,
  assertCurrentSession,
  countActiveAdmins,
  deleteOwnAccount,
  lockAccess,
  migrateAdminAccess,
  readAccess,
} from "./accountAccess.js";
export {
  decodeCursor,
  encodeCursor,
  getAccount,
  listAccounts,
  registrationStats,
} from "./accountReads.js";
export type {
  AccountFilters,
  AccountSummary,
  Page,
  Paging,
  RegistrationStats,
  Role,
  Snapshot,
  Status,
} from "./accountReads.js";
export {
  clearUserCreatedHooks,
  clearUserDeletedHooks,
  registerUserCreatedHook,
  registerUserDeletedHook,
  runUserCreatedHooks,
  runUserDeletedHooks,
  type UserCreatedHook,
  type UserDeletedHook,
} from "./user.hooks.js";
export { USER_ERROR } from "./user.errors.js";
export {
  backfillAccountPlans,
  getPlanAccount,
  updateAccountPlan,
} from "./accountPlan.js";
export type { PlanAccount } from "./accountPlan.js";
export type { IUser, IUserDocument, IUserModel } from "./user.types.js";
export {
  authorizeDiagnostics,
  canSupport,
  cleanupSupportConsents,
  grantConsent,
  listOwnerConsents,
  listStaffConsents,
  migrateSupport,
  revokeConsent,
} from "./supportConsent.js";
export type { ConsentSummary, SupportActor } from "./supportConsent.js";
