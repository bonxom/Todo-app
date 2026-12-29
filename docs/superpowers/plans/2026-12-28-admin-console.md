# Orbit Admin Console Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Orbit operators account, AI, health, configuration and delegation controls without turning platform access into access to personal workspaces.

**Architecture:** Preserve one identity and personal workspace. Add an isolated, lazy React console backed by a new Express module; domain owners expose narrow queries and transactional commands through their public barrels. Deliver account safety first, then independently reviewed extensions backed by real data.

**Tech Stack:** Node 22, pnpm@11.21.0, TypeScript, Express 5, Zod, Mongoose on a MongoDB replica set, React 19, React Router, TanStack Query, Zustand, i18next, Tailwind 4, Vitest, Supertest, Playwright Chromium.

**Specs (all approved 2026-12-29):** [Orbit Admin Console](../specs/2026-12-28-admin-console-design.md) (P1 §§1–7; §9 system skills), [AI operations](../specs/2026-12-29-admin-ai-operations-design.md) (P2a T16 + P2b T17–18), [Monitoring](../specs/2026-12-29-admin-monitoring-design.md) (P3 T19–20), [Platform controls](../specs/2026-12-29-admin-platform-controls-design.md) (P4 T21–23), [Delegation](../specs/2026-12-29-admin-delegation-design.md) (T24), [Support consent](../specs/2026-12-29-admin-support-design.md) (T25), [Account entitlements](../specs/2026-12-29-account-entitlements-design.md) (T26). Read the applicable contract before each phase. No production deployment, provider call or environment change is part of this plan.

## Global Constraints

- **Decision gate:** P1 §§1–7, the decisions below and the six 2026-12-29 phase contracts are approved. P1 implements §§1–7. P2–P5 remain separately released work packages with their own design, test and release gates; phase contracts may tighten earlier active-ADMIN gates with P5 capabilities, and P2a collection (T16) is explicitly approved ahead of P1 as a backend-only exception with no reader, privilege or account change. Do not create future fields, dependencies, links, flags or routes before their task. No production changes, real deployments, live providers or invented deployment facts are part of implementation or evidence.
- `USER | ADMIN` is single-valued. Sign-in still opens Orbit. No impersonation, mode bit, workspace switcher, assistant dock, chat/MCP admin actions or privileges from a subscription. No staff CRUD, email edits, password resets, permanent deletion, checkout or quotas in P1. First admin stays out of band.
- Both roles own only their personal data. Admin reads allowlisted metadata, counts and audit fields, never other people's content or credentials. Preserve self-service registration/profile/password. ADMIN cannot self-delete; USER self-delete must atomically recheck ACTIVE USER role and current session version. Reject foreign parents and forged identity, including indirect and bulk paths.
- Follow [workflow](../../workflow.md), [conventions](../../conventions.md), [backend](../../architecture/backend.md), [frontend](../../architecture/frontend.md) and [UI guide](../../design/ui-ux.md). NodeNext `.js` imports through `index.js` across modules; no exported repositories/models, shared-to-module imports or reverse feature imports. Keep real credentials, dumps, logs and environment files out of Git.
- HTTP dates are ISO 8601 UTC, IDs strings, intervals `[from, before)`. Query `q` is trimmed literal text up to 100 characters. Default page 25, maximum 100. Private, no-store admin responses. Never log names, usernames, emails, login identifiers, raw queries, bodies, tokens or private strings; keep account records out of URLs in browser history, analytics, persistent caches and evidence.
- V2 tokens and semantic Tailwind utilities, EN/VI, both themes, keyboard, 44px targets, 320–390px, 768px and 1440px. No extra mobile tab below 1024px. No optimistic access changes.

---

## Delivery map

| Release                 | Tasks | Start condition                                                                                     | Evidence required to enable                                                              |
| ----------------------- | ----- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| P1 Accounts             | 1–15  | Approved P1 spec and decisions below; P1 migration and rollout gates                                | Isolation, revocation, transaction races, real API browser pass, rollback drill          |
| P2 AI operations        | 16–18 | T16 approved P2a ahead of P1; T17–18 after P1 and P2b approval                                      | Reconciled ledger, versioned estimates, concurrent group-limit tests, report-mode parity |
| P3 Monitoring           | 19–20 | P1 + approved monitoring contract; independent of P2; probes default off                            | 60s/180s/7d evidence, stopped-worker and dependency-failure drills                       |
| P4 Platform controls    | 21–23 | P1 + approved platform-controls and §9 skill contracts                                              | Audience, rollback, cache, import/cutover and policy checks                              |
| P5 Delegation and plans | 24–26 | P1–P4 route inventory; approved delegation, support and entitlements contracts; explicit migrations | Deny-by-default capability matrix, diagnostics consent decision, role/plan parity        |

**File map.** `B/` = `backend/`, `M/` = `backend/src/modules/`, `F/` = `frontend/`, `A/` = `frontend/src/features/admin/`. Brace lists expand to individual files. Paths under `docs/` and `.github/` are repository-relative. New file paths are deliberate. Run package commands inside the indicated package, not at root.

| Owner                                                              | Responsibility                                                                                                                   |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `M/users/`, `M/auth/`                                              | Stored access state, normalized search fields, safe account projections, session verification, serialization guard and lifecycle |
| `M/{categories,projects,tasks,stats}/`                             | Enforce ownership and return scalar counts, not documents, to admin                                                              |
| `M/{mcp,chat,a2ui,skills,integrations,attachments,notifications}/` | Reuse personal policy at every entry and checkpoint                                                                              |
| `M/admin/` (new), `B/src/app.ts`                                   | HTTP validation, read orchestration, access commands and immutable audit; no dependency back from users                          |
| `F/src/{app,shared,stores}/`, `A/` (new)                           | Identity boundary, transport and isolated console; personal links owned by V2 and Settings                                       |
| `B/test/`, `F/e2e/`, `.github/workflows/ci.yml`                    | Cross-domain Mongo, live browser and CI contracts                                                                                |

**Execution rule for each task:** first add the named failing test with the illustrated assertion and matrix. Run the task's **RED → GREEN** command before changing production code; require a behavior failure, not a broken import, missing DB or skipped suite. For new endpoints test through the existing app first. Implement the listed steps, rerun the identical command, review the diff and commit only that task after green. Run the release checks at the end of **each** phase. Examples below are focused assertions inside the stated fixtures, not standalone programs. Tests are bounded to the approved API, status codes, exact response keys and documented limits in the phase contracts; do not assert or record unknown real deployment configuration, provider accounts or production state.

**Test setup:** mirror the replica-set job in `.github/workflows/ci.yml`. Use a dedicated free port and disposable local database, never development or production data. Record these executable commands; this plan edit did not run them. The `--ulimit nofile=65536:65536` flag is required because a prior disposable Mongo 7 replica set exhausted file descriptors, and the plain loopback URI without query parameters is required by the MCP test guards. In each backend test shell (choose a free port, 27017 shown):

```bash
docker run -d --name orbit-admin-test --ulimit nofile=65536:65536 -p 127.0.0.1:27017:27017 mongo:7 --replSet rs0 --bind_ip_all
timeout 60 bash -c 'until docker exec orbit-admin-test mongosh --quiet --eval "db.adminCommand({ping:1})"; do sleep 1; done'
docker exec orbit-admin-test mongosh --quiet --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'
timeout 60 bash -c 'until docker exec orbit-admin-test mongosh --quiet --eval "quit(db.hello().isWritablePrimary ? 0 : 1)"; do sleep 1; done'
export ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27017/
export CHAT_TEST_MONGO_URI="$ORBIT_MCP_TEST_MONGO_URI"
```

Start the container only once; reuse the exports in other shells. Remove only this container after testing with `docker rm -f orbit-admin-test`.

## P1 — Account access and personal isolation

**Before Task 1 (approved; do not reopen):** These decisions implement §§1–7 and replace the earlier draft questions:

- **Self-service and deletion:** self-registration and self-service profile/password changes remain. Staff account creation, arbitrary profile edits, password resets and permanent deletion stay deferred. ADMIN cannot self-delete; USER self-delete must atomically recheck ACTIVE USER role and captured session version inside the delete transaction. There is no console delete action.
- **Legacy `/api/users`:** retire every former CRUD method with uniform 410 for authenticated active ADMIN after `protect` and `authorize("ADMIN")`, with no validation detail or account data; missing/invalid sessions 401, non-admins 403. Actual repository clients are `frontend/src/shared/services/userService.ts` and its barrel export in `frontend/src/shared/services/index.ts` (no page/component callers); the users route factory/controller/service/repository and `backend/src/app.ts` mount; `README.md`; `docs/architecture/backend.md`; and the Users folder in `backend/Orbit_API.postman_collection.json` (including obsolete `/users/:id/change-password`; collection paths currently omit `/api`). No other source or test calls them. External clients cannot be enumerated from source: the platform operator inventories known external callers and records migration or explicit acceptance before rollout; unlisted callers get only 401/403/410 and no fallback. Update docs/Postman to §6 and remove the frontend service/barrel.
- **Audit and logs:** audit records contain metadata only; the named platform operator owns deletion after 365 days, configured before production rollout. Names, usernames, emails, login identifiers, raw searches and private content never appear in audit or operational/HTTP/access/error logs. Operational logs use route templates, request ID, HTTP status and error code; redacted internal IDs only when correlation is essential.
- **Legacy cutoff and terminal session error:** `LEGACY_SESSION_CUTOFF` is unset by default and then denies every unversioned token. If explicitly configured with one UTC ISO-8601 instant, a missing version is accepted as zero only while server UTC time is strictly before it and stored version is zero; never coerce strings/null/negative malformed values or upgrade a stale refresh token. Tokens minted from a legacy refresh token expire no later than the cutoff. Terminal session invalidation uses HTTP 401 error code `AUTH_SESSION_REVOKED`; access expiry remains refreshable and suspended login stays generic.
- **Deploy preconditions, not evidence:** before enforcing these rules, record the actual maximum pre-release access and refresh lifetime from deployment config and the last old issuer time; repository examples/tests are not evidence. Set the explicit cutoff at or after their sum, or leave it unset. Before enabling the console, verify a usable active first admin can complete a fresh login in the deployment; an existing row, migration count or fixture is not proof. Record external `/api/users` inventory and operator retention ownership.
- **Rollout settings:** `ADMIN_WRITES_ENABLED=true` is required server-side to mutate; default/off returns 403 for actions. `VITE_ADMIN_CONSOLE_ENABLED=true` is required to build navigation; default/off exposes no entry, route or admin queries. Both are deployment settings, not product flags, require rebuild/restart, and never authorize a request. Navigation and mutations disable independently; identity, ownership, status, role and revocation checks are never switchable.
- **Overview and response:** `asOf` is the inclusive millisecond snapshot; `registrations7d` covers 00:00 UTC six days before through `asOf`; seven UTC daily buckets ending on `asOf`'s date zero-fill only a successful aggregate and sum to `registrations7d` (each bucket capped to the intersection of its day and the snapshot window); links use exclusive `createdBefore = asOf + 1 ms`; `active + suspended = total`. Overview `recentEvents` is `AuditEvent[] | null`: `null` only when its audit lookup fails (successful empty is `[]`), with independent retry via `/audit?limit=5`; totals failure returns an error and never zeros. Action success envelope is `{ account, eventId }`; duplicate original revision returns 409.
- **Reminder watermark:** add private nullable `restoredAt`, never returned by APIs and set transactionally on `RESTORE`. For an unsent reminder, eligibility is the later of the instant the current deadline was set (task creation or an actual deadline change) and `dueAt - 10h` for due soon or `dueAt` for overdue. Suppress eligibility strictly before `restoredAt`; allow at or after. Unrelated edits and generic `updatedAt` do not reset the deadline-set instant. Keep existing recipient/task/type/deadline deduplication; no replayed occurrences, late deadlines remain eligible.
- **Composable contracts and P5:** all phases use the existing `/api/admin` prefix and add independent resources/fields without changing P1 `AccountSummary`/`AuditEvent` snapshots or mixing audit histories. P5 scoped capabilities layer over the active-ADMIN gate; permissions and any emergency recovery capability exist only through explicit audited migration, never implicit bootstrap. P1 ships no P5 fields or routes.

### Task 1: Account storage, safe projections and repeatable migration

**Files:** modify `M/users/{user.model,user.types,user.repository,user.queries,index}.ts`, `M/auth/auth.controller.ts`; create `M/users/accountAccess.ts`, `B/scripts/migrate-admin-access.ts`, `B/test/helpers/adminFixture.ts`, `B/test/adminMigration.integration.test.ts`.

- [ ] Seed two USERs and two ADMINs using `B/test/helpers/chatMongo.ts` with an `orbit_admin_test` prefix, a unique DB per suite, app readiness pointed at that DB and teardown restricted to it. Create `seedAccounts()` returning `{ admin, peer, user, other }`, each `{ id: string, token: string, email: string }`. Use real registration/login where relevant; insert one legacy row via the raw collection. Add distinct private sentinel strings per owner. Expose `api(token: string)` as a Supertest agent with Bearer authorization; `app` is the real Express app. Test raw stored defaults (not hydrated Mongoose defaults), existing suspended rows, name/email edits and repeat runs.

```ts
await migrateAdminAccess();
const first = await User.collection.findOne({ _id: legacyId });
expect(first).toMatchObject({
  status: "ACTIVE",
  sessionVersion: 0,
  accessRevision: 0,
});
await migrateAdminAccess();
expect(await User.collection.findOne({ _id: legacyId })).toEqual(first);
```

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminMigration.integration.test.ts`. Start with an HTTP assertion that login never returns `password` or internal fields, even when the query explicitly selected the password.
- [ ] Store `status: 'ACTIVE' | 'SUSPENDED'`, nonnegative integer `sessionVersion` and `accessRevision`, and indexed normalized `nameKey`/`emailKey`. Compute `normalizeAccountKey(value: string): string` with the same trim, Unicode normalization and lowercase on create, profile update and search. Derive from validated input, never accept keys from clients. Explicitly shape register/login/me/update responses, preserving the existing personal profile contract and matching populated categories to the actor.
- [ ] Export `migrateAdminAccess(): Promise<void>` from the users module. Batch missing fields only, preserve nonzero counters, status and timestamps, protect normalized writes against concurrent edits. Initialize one guard keyed `account-access` with `$setOnInsert`, build indexes without dropping unrelated indexes. Report only counts of missing/ambiguous ownership and active admins. No automatic repair, category reseeding or privilege grants. CLI exits nonzero without an active admin or transactional support; run twice on a disposable snapshot. Commit `feat(users): prepare account access state`.

### Task 2: Close legacy account paths and self-service bypasses

**Files:** `M/users/{user.routes,user.controller,user.service,user.validation,user.repository,user.model,index}.ts`, `M/auth/{auth.validation,auth.service}.ts`, `F/src/shared/services/{userService,index}.ts`, `README.md`, `B/Orbit_API.postman_collection.json`, `docs/architecture/backend.md`, new `B/test/adminLegacy.integration.test.ts`.

- [ ] Exercise `GET/POST /api/users` and `GET/PUT/DELETE /api/users/:id` with anonymous, USER and ADMIN agents. Assert no read, mutation or validation detail escapes. Submit `role`, `status`, both counters and normalized keys via registration/profile; retain legitimate profile/password changes. Race self-delete with promotion in Task 9.

```ts
await api(admin.token).delete(`/api/users/${user.id}`).expect(410);
await api(user.token).get("/api/users").expect(403);
await api(user.token)
  .put("/api/auth/update-info")
  .send({ name: "Sam", role: "ADMIN" })
  .expect(400);
await api(admin.token).delete("/api/auth/self-delete").expect(403);
```

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminLegacy.integration.test.ts test/app.test.ts`. Inventory from root with `git grep -nE '/api/users|userService' -- backend frontend README.md`; retire only obsolete code and test expectations. Remove the frontend CRUD service and barrel export, migrate any actual admin reader to Task 10 in this release. Preserve `authService` self-service. The confirmed repository client list is in the approved Before Task 1 section; unknown external clients are accepted as broken only under the documented generic 401/403/410 contract.
- [ ] Keep the router factory, `protect` and `authorize('ADMIN')` before a uniform 410. Reject unknown fields using strict Zod bodies and keep service allowlists. Conditional USER deletion must include role, current version and active status **in the transaction**. Pass its session into all `findOneAndDelete` hook reads and cascading writes; a failed predicate must never cascade. Keep cleanup hooks and audit independence. Publish a breaking-change note and Postman replacement mapping to §6; no silent substitute for removed destructive actions. Commit `fix(users): retire unrestricted account CRUD`.

### Task 3: One personal ownership rule for REST, aggregates and lifecycle

**Files:** new `M/tasks/taskOwnership.ts`, `B/test/adminOwnership.integration.test.ts`; modify `M/tasks/{task.service,task.queries,task.repository,taskCommand.repository,workspaceCommand.service}.ts`, `M/categories/{category.service,category.model,category.queries,defaultCategories,index}.ts`, `M/projects/{project.service,project.model,project.ports,project.queries,index}.ts`, `M/users/user.model.ts`, `M/stats/stat.service.ts`, `M/tasks/index.ts`.

- [ ] Seed category-only, project-only, both-owned, mixed owners in both directions, dangling and parentless tasks. Test both roles as owner and outsider in list, search, calendar, nested populations, detail, count, stats, project summaries/completion, create, update, move, bulk, delete and cascades. Compare foreign and missing errors. Assert a user named `Admin` gets all four defaults once; later saves never resurrect deleted categories.

```ts
expect(await countOwnedTasks(user.id)).toBe(3);
expect(await countOwnedTasks(other.id)).toBe(0);
expect(await countOwnedTasks(admin.id)).toBe(0);
```

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminOwnership.integration.test.ts taskService.getAll.integration.test.ts statistics.integration.test.ts taskCommand.integration.test.ts workspaceCommand.integration.test.ts`.
- [ ] Build `ownedTaskFilter(ownerId: string)` from `categoryQueries.findOwnedCategoryIds` and `projectQueries.findOwnedProjectIds`. For BSON IDs `categories` and `projects` use the filter below, not a loose OR; combine with user search using `$and`. Check raw references before population can turn dangling IDs into null.

```ts
const filter = {
  $or: [
    {
      categoryId: { $in: categories },
      $or: [{ projectId: null }, { projectId: { $in: projects } }],
    },
    { categoryId: null, projectId: { $in: projects } },
  ],
};
```

- [ ] Remove ADMIN bypasses; never trust an owner from input. Validate both resultant parents, completed-project rules, default category and existing access before changes. Pass owner into `ProjectTaskReadPort` methods and their task adapter. Reject destructive parent operations touching inconsistent rows until reconciled; do not silently make a mixed task readable by unlinking one parent. Remove the display-name exception in creation hooks. Expose `countOwnedTasks`, `countOwnedProjects`, `countOwnedCategories`, each `(ownerId: string) => Promise<number>`, from the respective barrels; count each task once. Commit `fix(workspace): enforce actor ownership across personal queries`.

### Task 4: Versioned access and refresh, including races

**Files:** `M/auth/{auth.service,auth.middleware,invalidatedToken.repository,index}.ts`, new `M/auth/sessionAccess.ts`, `M/users/user.queries.ts`, `B/src/shared/config/env.ts`, `B/src/types/orbit/index.d.ts`, `B/test/adminSession.integration.test.ts` (new).

- [ ] Cover register/login, protected REST and `/mcp`, expired/malformed claims, legacy missing version with `LEGACY_SESSION_CUTOFF` unset (denied), before and after an explicit UTC cutoff, legacy refresh minting no token beyond cutoff, suspended generic login failure, deleted account, blacklist, logout and simultaneous refresh. Change the stored version between lookup and signing; no stale token may become current.

```ts
const refresh = () =>
  request(app).post("/api/auth/refresh").send({ refreshToken });
expect(
  (await Promise.all([refresh(), refresh()])).map((r) => r.status).sort(),
).toEqual([200, 401]);
await api(oldToken).get("/api/auth/me").expect(401);
```

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminSession.integration.test.ts src/modules/auth`.
- [ ] Include `sessionVersion` on both signed tokens, keep `token` alias, independent secrets, expiry and refresh `jti`. For missing claim only, accept as zero while server UTC is strictly before an explicitly configured `LEGACY_SESSION_CUTOFF` and only for stored zero; unset or invalid config denies unversioned tokens. Never coerce strings/null/negative/malformed values. Tokens minted from a legacy refresh token expire no later than the cutoff. `protect` loads current role/status/version from DB. Export `assertCurrentSession(actor: { id: string; sessionVersion: number }): Promise<void>` for later checkpoints. Use terminal HTTP 401 code `AUTH_SESSION_REVOKED`, distinct from refreshable expired access.
- [ ] Consume refresh exactly once via the existing unique invalidation insert; duplicate means revoked for rotation (`AUTH_SESSION_REVOKED`, no refresh loop), idempotent success only for logout. Sign from the verified version, never a newer lookup. Test restore and all five action paths again after Task 9. Commit `feat(auth): invalidate sessions by account version`.

### Task 5: Personal MCP, Agent and A2UI parity after isolation

**Files:** `M/mcp/{context,tools,router,services/taskWriteService,tools/workspace/applyWorkspace}.ts`, `M/tasks/{taskCommand.service,workspaceCommand.service}.ts`, `M/a2ui/services/{contextualActionService,contextualUiService,uiActionService,workspaceActionService}.ts`, `M/chat/conversations/services/conversationTurnService.ts`, `M/attachments/attachmentService.ts`, `M/integrations/hub/mcpConnectorHub.ts`, new `B/test/adminPersonalTools.integration.test.ts`, existing role-denial tests under `M/{mcp,tasks,a2ui,chat}/__tests__/`.

- [ ] Exercise real tool discovery and execution for both roles, same-owner success and foreign denial for tasks, nested resources, proposals, workspace batches, attachments, personal skills, conversations and connectors. Verify expired tokens and missing scopes still fail. Inspect the names listed by public MCP and internal Agent separately.

```ts
expect(adminToolNames.sort()).toEqual(userToolNames.sort());
expect(adminToolNames.some((name) => name.startsWith("admin_"))).toBe(false);
expect(
  publicToolNames.some((name) => /^(gmail|teams|outlook)_/.test(name)),
).toBe(false);
```

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminPersonalTools.integration.test.ts src/modules/mcp src/modules/a2ui test/taskCommand.test.ts test/workspaceCommand.integration.test.ts`.
- [ ] Permit exactly active USER and ADMIN in `createMcpContext` and downstream role checks; preserve `exp`, scope `tasks:write`, preview/confirmation, ownership, receipts, cancellation and tool budgets. Do not grant write scope to public clients by default. Compose existing `beforeWrite?: () => Promise<void>` with `assertCurrentSession` using the request's captured actor/version, not model arguments. Check every branch including A2UI direct writes. Commit `fix(agent): give active admins only personal tool access`.

### Task 6: Stop revoked streams and suppress suspended deliveries

**Files:** `M/chat/controllers/chatStreamController.ts`, `M/chat/streaming/{models/ChatTurn,services/chatRunService,services/chatEventStreamService,services/chatRunRecoveryService,repositories/chatTurnRepository}.ts`, `M/notifications/{notificationTaskRepository,notificationGenerationService,notificationService,pushDispatchService}.ts`, `M/tasks/{task.queries,task.model,task.types,task.service}.ts`, `M/users/{accountAccess,user.model,user.types}.ts`, new `B/test/adminOngoingWork.integration.test.ts`.

- [ ] Pause a write and a delivery, invalidate on another connection, resume, reconnect SSE and restart recovery. Assert no next tool effect, stream chunk, reminder or agent reply push, previous committed work survives, and mixed-parent tasks have no recipients. Test suspension spanning a missed worker scan, restore during the same due-soon window and a genuinely new deadline.

```ts
expect(writeSpy).not.toHaveBeenCalled();
expect(sendSpy).not.toHaveBeenCalled();
expect((await generateNotifications(afterRestore)).inserted).toBe(0);
```

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminOngoingWork.integration.test.ts notificationGeneration.integration.test.ts chatStreamingLifecycle.integration.test.ts chatStreamingHttp.integration.test.ts chatRunRecovery.integration.test.ts`.
- [ ] Bind the initiating session version to a run and each subscriber. Recheck authoritative state at the next write, resume, reconnect and delivery checkpoint across instances, including replay buffers. Stop further work without reassigning a stale run to the new session. Do not promise recall of sent external requests. Fail closed if verification fails.
- [ ] Resolve one canonical recipient, check enabled status before generation and again before dispatch. Add a private nullable `restoredAt` (seed it here; Task 9 sets it transactionally on RESTORE), never returned by admin or personal APIs. For each unsent reminder, eligibility is the later of the instant the current deadline was set (task creation or an actual deadline change) and `dueAt − 10h` for due-soon or `dueAt` for overdue; suppress eligibility strictly before `restoredAt`, allow at or after. Unrelated edits and generic `updatedAt` do not reset the deadline-set instant. Track actual deadline changes across task write paths. Preserve recipient/task/type/deadline deduplication; no replayed missed occurrences, new late deadlines remain eligible. Test notification actions under the requesting owner. Commit `fix(runtime): enforce access changes on ongoing work`.

### Task 7: Admin module boundary, validation and safe HTTP transport

**Files:** create `M/admin/{index,admin.routes,admin.validation,admin.types,admin.errors}.ts`, `B/src/shared/errors/definitions/adminErrors.ts`, `B/test/adminHttp.integration.test.ts`; modify `B/{eslint.config.js,test/moduleBoundaries.test.ts,src/app.ts,src/shared/errors/errorCodes.ts,src/shared/errors/errorHandler.ts}`.

- [ ] Test anonymous, forged local role, authenticated USER, revoked and ADMIN requests. Assert no-store even on malformed input/errors. Capture Morgan and error sinks with a sentinel in query, body and unknown field names. Verify imports from `admin` to lower barrels pass; reverse imports and deep paths fail. Register a dedicated boundary element allowing shared, users, auth, categories, projects and tasks only, plus self. Permit app composition to import the barrel.

```ts
await request(app).get("/api/admin/users").expect(401);
await api(user.token)
  .get("/api/admin/users")
  .expect("Cache-Control", /no-store/)
  .expect(403);
expect(accountFiltersSchema.safeParse({ limit: "101" }).success).toBe(false);
```

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminHttp.integration.test.ts test/moduleBoundaries.test.ts`. Define `accountFiltersSchema` in `admin.validation.ts`; test it directly until Task 8 mounts the collection handler, then assert HTTP 400 for `?limit=101`. Do not ship dummy successful endpoints. Assert `/api/admin` malformed/error responses still carry `Cache-Control: private, no-store`; invalidated sessions use terminal 401 `AUTH_SESSION_REVOKED` distinct from refreshable access expiry, and admin mutations with `ADMIN_WRITES_ENABLED` unset/false return 403 after authentication/authorization.
- [ ] Mount `app.use('/api/admin', protect, authorize('ADMIN'), adminRouter)` with an earlier `private, no-store` middleware before JSON parsing. Replace raw Morgan `dev` URL logging on this prefix with route templates, status and request ID only. Sanitize validation, cause and rejected-action logs, including infra access logs. Register typed AppError definitions. Read validated params/query/body only. HTTP errors: malformed 400, invalid session 401 (terminal `AUTH_SESSION_REVOKED` for invalidated sessions, distinct from refreshable expiry), authority/self 403, writes disabled 403, missing 404, conflict 409; never echo private input or log names/usernames/emails/login identifiers/raw searches/bodies/tokens.
- [ ] Freeze the following wire contract in backend types and exact-key tests; mirror it in Task 10. Do not include `sessionVersion`, populated refs or internal Mongo fields. Commit `feat(admin): isolate and protect the admin API`.

```ts
type Role = "USER" | "ADMIN";
type Status = "ACTIVE" | "SUSPENDED";
type AccountSummary = {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: Status;
  createdAt: string;
  accessRevision: number;
};
type Snapshot = Pick<AccountSummary, "role" | "status" | "accessRevision">;
type Action = "SUSPEND" | "RESTORE" | "REVOKE_SESSIONS" | "PROMOTE" | "DEMOTE";
type Reason =
  "SUPPORT_REQUEST" | "SECURITY" | "POLICY" | "STAFF_CHANGE" | "CORRECTION";
type ActionInput = {
  action: Action;
  reasonCode: Reason;
  expectedRevision: number;
};
type AuditEvent = {
  id: string;
  occurredAt: string;
  actorId: string;
  targetId: string;
  requestId: string;
  action: Action;
  reasonCode: Reason;
  before: Snapshot;
  after: Snapshot;
};
type Page<T> = { items: T[]; nextCursor: string | null };
type Paging = { cursor?: string; limit?: number };
type AccountFilters = Paging & {
  q?: string;
  role?: Role;
  status?: Status;
  createdFrom?: string;
  createdBefore?: string;
};
type AuditFilters = Paging & {
  actorId?: string;
  targetId?: string;
  action?: Action;
  from?: string;
  before?: string;
};
type Detail = AccountSummary & {
  counts: Record<"tasks" | "projects" | "categories", number | null>;
  recentEvents: AuditEvent[];
};
type RegistrationStats = {
  asOf: string;
  total: number;
  active: number;
  suspended: number;
  registrations7d: number;
  dailyRegistrations: { date: string; count: number }[];
};
type Overview = RegistrationStats & { recentEvents: AuditEvent[] | null };
type ActionResult = { account: AccountSummary; eventId: string };
```

### Task 8: Account lookup, overview, audit and pagination

**Files:** create `M/admin/{admin.controller,admin.service,cursor,audit.model,audit.repository}.ts`, `M/users/accountReads.ts`, `B/test/adminReads.integration.test.ts`; modify `M/admin/{admin.routes,admin.validation}.ts`, `M/users/{index,user.model}.ts` and `B/scripts/migrate-admin-access.ts`.

- [ ] Freeze the server clock around UTC midnight/month rollover. Seed same-millisecond rows, seven buckets including gaps, suspended admins, deleted event references, unavailable counts, mixed-parent tasks and prefix metacharacters. Check `Object.keys` recursively on every result and error, no per-row counts or sentinel data. Try malformed, tampered and mismatched filter cursors, empty system and no matches.

```ts
const { body: overview } = await api(admin.token)
  .get("/api/admin/overview")
  .expect(200);
expect(overview.active + overview.suspended).toBe(overview.total);
expect(overview.dailyRegistrations).toHaveLength(7);
expect(
  overview.dailyRegistrations.reduce(
    (n: number, d: { count: number }) => n + d.count,
    0,
  ),
).toBe(overview.registrations7d);
```

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminReads.integration.test.ts test/adminHttp.integration.test.ts`. Export `listAccounts(filters: AccountFilters): Promise<Page<AccountSummary>>`, `getAccount(id: string): Promise<AccountSummary | null>` and `registrationStats(asOf: Date): Promise<RegistrationStats>` from users. Put account-only types in users and re-export from admin, never import admin into users. Use indexed, explicit lean projections, not the existing populated `findAll`.
- [ ] `GET /users`: exact ObjectId or escaped anchored normalized prefix on `nameKey`/`emailKey`, combined filters and valid increasing bounds. `GET /audit`: ID, action and time predicates; retain raw IDs after deletion. Sort descending by `createdAt` or `occurredAt`, then `_id`. Use `limit + 1`, next cursor from last returned row, seek strictly below the pair. Encode a validated opaque token bound to endpoint and normalized filters, never embed raw search text. Add creation, role/status, normalized prefix and time/actor/target audit indexes. Capture `explain('executionStats')` on representative distributions and review examined rows and blocking sorts before release.
- [ ] `GET /users/:id` returns `Detail`, 404 if missing, independent nullable scalar counts with recent target events. `GET /overview` returns `Overview` from one server snapshot, including admins; active means enabled. Compute the inclusive `asOf` snapshot, 00:00 UTC six days before through `asOf`, fill zero **only** for absent dates in a successful aggregate, and cap each daily bucket to the snapshot window. `active + suspended = total`; registrations links use `createdBefore = asOf + 1 ms`. Latest five events, newest first. Confirmed partial failure: `recentEvents: null` only when the audit lookup fails while totals succeed (a successful empty query returns `[]`), with independent retry via `/audit?limit=5`; totals failure returns an error and never zeros. Commit `feat(admin): add projected account and audit reads`.

### Task 9: Serialize access changes and immutable audit insertion

**Files:** create `M/admin/accessActions.ts`, `B/test/adminActions.integration.test.ts`; modify `M/admin/{admin.routes,admin.validation,admin.controller,audit.repository}.ts`, `M/users/{accountAccess,user.model,user.types,index}.ts`, `B/src/shared/config/env.ts`.

- [ ] Drive `POST /api/admin/users/:id/actions` through every cell below including self, stale revision, invalid reason/extra fields, untrusted actor/version, deleted target, lost response and duplicate retry. Force an insert failure and assert no state/counter change. Race peer suspensions, demotions, mixed actions, refresh, self-delete and revoked actor via independent connections. Test that retry re-reads the actor. Use a replica set, not mock transactions.

| Action          | Required target | Result in addition to revoking all sessions           |
| --------------- | --------------- | ----------------------------------------------------- |
| SUSPEND         | ACTIVE          | SUSPENDED; preserve role                              |
| RESTORE         | SUSPENDED       | ACTIVE; preserve role, set private reminder watermark |
| REVOKE_SESSIONS | ACTIVE          | Same role and status                                  |
| PROMOTE         | ACTIVE USER     | ADMIN                                                 |
| DEMOTE          | ACTIVE ADMIN    | USER                                                  |

```ts
const change = (actor: typeof admin, target: typeof admin) =>
  api(actor.token).post(`/api/admin/users/${target.id}/actions`).send({
    action: "DEMOTE",
    reasonCode: "STAFF_CHANGE",
    expectedRevision: 0,
  });
const results = await Promise.all([change(admin, peer), change(peer, admin)]);
expect(results.filter((r) => r.status === 200)).toHaveLength(1);
expect(await User.countDocuments({ role: "ADMIN", status: "ACTIVE" })).toBe(1);
expect(await Audit.countDocuments()).toBe(1);
```

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminActions.integration.test.ts test/adminSession.integration.test.ts test/adminLegacy.integration.test.ts test/adminOngoingWork.integration.test.ts`.
- [ ] Validate strict `ActionInput` and nonnegative integer revision. Gate writes server-side; when `ADMIN_WRITES_ENABLED` is not exactly `true`, return 403 after authentication and authorization without writing. In `mongoose.connection.transaction` perform **sequential** operations with the same `ClientSession`: first `$inc` the existing singleton guard (abort if absent), reread actor by `req.user._id` matching the authenticated session version, ACTIVE and ADMIN; reject any self-action. Reload target, compare revision/state and count active admins before removal. Fail 409 for invalid transition, stale revision or last admin; duplicate original revision returns 409. Retry transient write conflicts via the driver with fresh checks; no external side effects inside the callback.
- [ ] Expose users-owned `lockAccess(session)`, `readAccess(id, session)` and `applyAccess(id, expectedRevision, next, session)` using string IDs, `next: Pick<Snapshot,'role'|'status'>` plus optional internal restoration time for `RESTORE`. Return only the safe account projection from the conditional update; increment **both** counters once. Insert one immutable AuditEvent with bounded snapshots and server request ID, return `{ account, eventId }` only after commit. Enforce read/insert-only audit access, no deletion hook, and 365-day operator retention. Confirm every previously issued token fails after every action including suspend → restore, and that `restoredAt` is never returned and suppresses reminders per the approved watermark rule. Commit `feat(admin): commit access changes and audit atomically`.

### Task 10: Frontend transport, session expiry and cache isolation

**Files:** new `F/src/shared/{types/admin,services/adminService}.ts`, `A/api/{adminKeys,adminQueries}.ts`, `A/test/adminSession.test.tsx`; modify `F/src/shared/services/{httpClient,authSession,chatStreamService,sessionCache}.ts`, `F/src/app/{AuthBootstrap,AuthCacheBoundary}.tsx`, `F/src/stores/useAuthStore.ts` where session identity changes.

- [ ] Preview `pnpm create-feature admin --dry-run` in F. Test terminal 401 versus refreshable expiry, same-ID new session, normal rotation, late success/error after switching actors and `syncUser` role loss without a revision bump. Assert queries, mutation results, pending dialogs and selection are removed, no storage or API debug output contains the sentinel.

```ts
const oldKey = adminKeys.actor("a", 1);
expect(oldKey).not.toEqual(adminKeys.actor("a", 2));
expect(queryClient.getQueriesData({ queryKey: oldKey })).toHaveLength(0);
```

- [ ] **RED → GREEN (F):** `pnpm exec vitest run src/features/admin/test/adminSession.test.tsx src/app/test/AuthCacheBoundary.test.tsx src/shared/services`.
- [ ] Use `pnpm create-feature admin` before adding files inside the generated tree if absent; discard unused generated examples. Mirror Task 7 types. Wrap Axios with `overview(signal)`, `users(filters, signal)`, `detail(id, signal)`, `audit(filters, signal)` and `act(id, input, signal)` returning promises of the corresponding DTOs. `signal: AbortSignal`; mutation retries off. Skip raw request/response debug logging on admin paths. Keep search only in memory and request params, not browser navigation.
- [ ] Centralize `adminKeys.actor(id: string, revision: number) => ['admin', id, revision] as const` and append resource, filters/ID and page. Use current `_id ?? id`, not supplied target. Abort in-flight requests on loss/change, remove admin entries and prevent stale callbacks from mutating the new session. Recheck auth generation after awaiting HTTP/refresh. On terminal invalidation clear state once and return to login, including SSE, without a refresh loop. Do not clear personal caches merely for entering/leaving. Commit `feat(admin): isolate client data by authenticated session`.

### Task 11: Guarded shell, personal entry and safe return

**Files:** `F/src/app/{router,routeGuards}.tsx`, `F/src/app/guardDecisions.ts`, `F/src/features/v2/components/V2Sidebar.tsx`, `F/src/features/settings/{SettingsWorkspace,components/ProfileSettingsSection}.tsx`, `F/src/shared/i18n/index.ts`, `F/src/shared/i18n/locales/{en,vi}/admin.json`, `F/src/config/env.ts`, `A/{index.ts,routes.tsx,AdminLayout.tsx,returnPath.ts,test/adminRoutes.test.tsx}`.

- [ ] Assert no admin requests before identity, guest login, USER 403 with return link, verified admin route entry, focus revalidation, matching direct reloads and privilege loss. Test collapsed tooltip, one link above Settings, V1 profile, V2 mobile profile, five tabs and safe fallback.

```ts
for (const path of [
  "//example.test",
  "https://example.test",
  "/admin/users",
  "/login",
  "/\\evil",
]) {
  expect(safePersonalPath(path)).toBe("/v2/dashboard");
}
expect(safePersonalPath("/v2/calendar")).toBe("/v2/calendar");
```

- [ ] **RED → GREEN (F):** `pnpm exec vitest run src/features/admin/test/adminRoutes.test.tsx src/features/v2/test/V2Layout.test.tsx src/features/settings/test/SettingsPage.test.tsx`.
- [ ] Mount lazy `/admin` under `ProtectedGuard` alongside V1/V2, not inside either layout. Fresh `/api/auth/me` at entry/focus, not a persisted role or five-minute cached identity. Neutral pending, fail closed with retry on network failure. No data loaders before authorization. Provide `Admin Console` / `Quản trị`, `Back to Orbit`, Overview, Users and Audit logs only as pages land; hide behind rollout setting until complete. Small screens use a compact section menu. Register EN/VI namespace for all pages/errors.
- [ ] `safePersonalPath(value: string): string` accepts only recognized internal personal routes, never arbitrary URL or redirect params. Track the last safe path per session, clear on account change. Reuse V2 theme scope and accessible primitives via public exports, no assistant/personal shortcuts. Keep auth landing unchanged. Commit `feat(admin): add guarded navigation and return to Orbit`.

### Task 12: Overview and read-only audit history

**Files:** `A/{OverviewPage,AuditPage,routes,components/AuditRows,test/adminReporting.test}.tsx`, `A/api/adminQueries.ts`, both admin locale files.

- [ ] Verify 7 UTC dates, zero registrations, active vs total, exact bounds, independent panel retry, five latest events, filter reset, stable pagination and deleted IDs. No telemetry guesses, edit, delete or export buttons.

```ts
expect(registrationBounds("2026-12-28T23:59:59.999Z")).toEqual({
  createdFrom: "2026-12-22T00:00:00.000Z",
  createdBefore: "2026-12-29T00:00:00.000Z",
});
```

- [ ] **RED → GREEN (F):** `pnpm exec vitest run src/features/admin/test/adminReporting.test.tsx`.
- [ ] Compute `registrationBounds(asOf: string)` in UTC, never client now. Link total, enabled, suspended and registration cards to the matching Users filters. Render daily counts with visible UTC and accessible text. Reuse the snapshot's recent events when present; use `/audit?limit=5` for independent fallback/retry. Keep successful panels mounted.
- [ ] `/admin/audit`: actor, target, action, UTC interval, newest-first cursor navigation. Show time, both IDs, action, reason, bounded field diffs and request ID. Link targets to detail, gracefully retain IDs on missing targets; no per-row lookups. Handle `recentEvents: null` with independent retry via `/audit?limit=5` and keep successful panels mounted; a successful empty history is not a failure. Commit `feat(admin): show account overview and access history`.

### Task 13: User search and deep-linked detail

**Files:** `A/{UsersPage,AccountDetail,routes,test/adminUsers.test}.tsx`, `A/api/adminQueries.ts`, both admin locale files.

- [ ] Use fake timers to test prefix debounce, exact ID, combined filters, date windows, resetting cursor and real empty vs filtered empty. Exercise open/close, back, direct `/admin/users/:id` reload, failure and retry of one count, missing account and safe links from audit.

```ts
expect(window.location.href).not.toContain("private-search");
expect(screen.getByText("Unavailable")).toBeVisible();
expect(screen.getByRole("button", { name: /retry/i })).toBeEnabled();
```

- [ ] **RED → GREEN (F):** `pnpm exec vitest run src/features/admin/test/adminUsers.test.tsx`.
- [ ] Keep `/admin/users` list mounted as parent of `:id`. Store search, cursors, selection and scroll in actor-local memory; cancel stale searches. Show name/email/role/status/created date only. Desktop drawer and mobile full page show the same fields plus scalar counts, recent changes and eligible controls. Null is unavailable, not zero. Restore focus/scroll and filter context on close; direct entry has a return-to-list fallback. Commit `feat(admin): add account lookup and responsive details`.

### Task 14: Confirmation and reconciliation for all actions

**Files:** `A/{AccountDetail,components/AccessDialog,test/adminActions.test}.tsx`, `A/api/adminMutations.ts`, both admin locale files.

- [ ] Mirror Task 9 matrix, including hiding self-actions, disabled submit without bounded reason, pending double-click, Cancel focus, dismissal focus restoration, 409 refresh, lost response after commit, localized failure and privilege loss while open.

```ts
expect(submit).toHaveBeenCalledTimes(1);
expect(submit.mock.calls[0][1]).toEqual({
  action: "RESTORE",
  reasonCode: "CORRECTION",
  expectedRevision: 4,
});
expect(screen.getByRole("dialog")).toHaveTextContent(/admin/i);
```

- [ ] **RED → GREEN (F):** `pnpm exec vitest run src/features/admin/test/adminActions.test.tsx`.
- [ ] Present email, current state, consequence, required reason list and fresh-login implication. Explicitly warn restoring a suspended ADMIN restores admin privileges. Default focus Cancel, trap/restore focus and announce results. Never send free text, actor, next state or guessed revision. No optimistic change, automatic resubmit or duplicate submission.
- [ ] On success invalidate actor-scoped detail, lists, overview and audit; on 409 refresh and require renewed confirmation. On uncertain outcome load detail and events before enabling another attempt. On other failures preserve the dialog and show localized feedback unless identity was lost. Commit `feat(admin): confirm and reconcile access changes`.

### Task 15: Live release rehearsal and operational fallback

**Files:** create `B/test/helpers/adminBrowserHarness.ts`, `F/e2e/admin-console.spec.ts`, `F/e2e/admin-console-live.spec.ts`; update `.github/workflows/ci.yml`, `docs/{architecture/backend,architecture/frontend,development,deployment,agent-chat-architecture}.md`, `docs/deployment/notifications.md`, `README.md` and `B/Orbit_API.postman_collection.json`.

- [ ] Pattern the harness on `B/test/helpers/agentTaskCreationBrowserHarness.ts`, bind loopback port 3012, seed Task 1 data and app settings before import. Dedicated disposable DB and random test credentials, no live providers, no test routes on the production app. Use separate browser contexts to log in as actor and target. Keep deterministic fault/viewport tests separate from unmocked application requests. Start with the disabled-console fallback test, then enable the complete build for live flows.

```ts
await page.getByRole("link", { name: "Admin Console" }).click();
await expect(page).toHaveURL(/\/admin\/?$/);
await page.reload();
await expect(page.getByRole("link", { name: "Back to Orbit" })).toBeVisible();
```

- [ ] **RED → GREEN:** use the live commands below. Exercise anonymous/USER/admin direct links, login landing, overview → filtered users → detail → all five actions → audit → back, target suspension/restore, forced login, role change in an open tab, stale responses, foreign access denial and logout. Verify 320, 390, 768, 1023, 1024 and 1440px, EN/VI, both themes, keyboard, collapsed sidebar, five tabs, wrapping, contrast and focus. Inspect screenshots without real personal data. Add new Mongo suites to CI's explicit list and deterministic browser coverage to Chromium.
- [ ] Rehearse migration twice and inspect indexes, transaction support, ownership exceptions and active admin. Ship compatible auth readers and issuers to **all** instances, workers and stream handlers; drain old handlers. Cut legacy clients over and verify isolation **before** MCP parity and navigation. Verify no old tokens survive actions; leave `LEGACY_SESSION_CUTOFF` unset to deny unversioned tokens unless an explicit UTC window was configured, and remove optional-claim compatibility only after it expires. Keep launch flags default off; enable reads/navigation, then mutations only with 365-day audit retention, client migration, measured prerequisites and sign-off. No production changes are part of delivery.
- [ ] Drill disabling mutations and navigation; confirm cross-owner requests, stale sessions and suspended logins remain blocked and legacy CRUD stays gone. Never roll back to old auth handlers; leave cutoff unset to deny unversioned tokens. Run the release checks below, publish exact results, warnings and gaps. Do not claim real production rollout or unknown deployment facts. Commit `test(admin): verify console rollout and recovery`.

## P2–P5 — Approved phase contracts, separately released from P1

All six phase contracts below were approved by the user on 2026-12-29: [admin-ai-operations](../specs/2026-12-29-admin-ai-operations-design.md), [admin-monitoring](../specs/2026-12-29-admin-monitoring-design.md), [admin-platform-controls](../specs/2026-12-29-admin-platform-controls-design.md) plus [admin-console §9](../specs/2026-12-28-admin-console-design.md#9-p4--admin-managed-system-skills), [admin-delegation](../specs/2026-12-29-admin-delegation-design.md), [admin-support](../specs/2026-12-29-admin-support-design.md), and [account-entitlements](../specs/2026-12-29-account-entitlements-design.md). Each phase records its decisions, API and storage schemas, authorization matrix, UI states, limits, retention, rollout and reversal in those files; update its tasks with any later contract change before running RED. Test seams below are bounded to those approved contracts. Each web slice includes its own typed service, actor-scoped keys, EN/VI copy, role/capability guards, direct-route tests and live browser pass, as in P1. New modules require DAG rules and boundary tests. Do not expand P1 account snapshots to hold unrelated changes. P5 capabilities layer over P1–P4 active-ADMIN gates once T24 lands; P2a T16 collection was approved ahead of P1 as a backend-only exception with no reader, privilege or account change. No production changes, real deployments, live provider accounts or invented deployment facts are part of implementation or evidence.

## P2 — AI operations

**Approved contract (2026-12-29) — [admin-ai-operations-design](../specs/2026-12-29-admin-ai-operations-design.md):** P2a covers T16 (turn groups + provider attempts in the 90-day `ai_usage_attempts` ledger, fail-open, no reader/quota). P2b covers T17–T18: content-free usage reports with immutable price versions and estimated USD, and daily atomic logical-group quotas (`PLAN_FREE_AI_OPERATIONS_PER_DAY` 50 / `PLAN_PRO_AI_OPERATIONS_PER_DAY` 500, override ?? plan default, independent of role; shared `ENTITLEMENTS_ENFORCEMENT` default `report_only`, opt-in `enforce`; disabled admin writes return 403 and enforcement failures fail closed with 503; `GET/PUT /api/admin/quota` under `ADMIN_WRITES_ENABLED`, P5 capabilities when they land). No prompt, reasoning, tool arguments/results, response content, provider payload or secret in events. No pricing/billing editor, invoices or payment flow. No real deployment or provider call is part of delivery.

### Task 16: Record durable, deduplicated usage

**Files:** new `M/usage/{index,usage.model,usage.service}.ts`, `B/src/shared/libs/usagePort.ts`, `B/test/adminUsage.integration.test.ts`; wire `B/src/bootstrap.ts`, `B/src/shared/libs/{aiStream,visionClient}.ts`, `M/chat/agent/services/{agentService,aiService}.ts`. Inventory every provider call with `git grep -n 'completions.create' -- backend/src`.

- [x] **Completed (2026-12-29) per [2026-12-29-admin-ai-operations.md](../plans/2026-12-29-admin-ai-operations.md).** Test streamed and non-streamed completion, vision, aborted stream, recovered run, retry and concurrent duplicate finalization. `start(event)` and `finish(result)` accept only the approved P2a allowlist: server-generated `groupId`/`attemptId`, authenticated owner, approved feature (`agent | vision | chat | generate_tasks`) and configured model alias, UTC timestamps, latency, outcome and nullable token counts. Capture the event in the fixture, not provider data.

```ts
await usageWriter.start(event);
await Promise.all([usageWriter.finish(result), usageWriter.finish(result)]);
expect(await Usage.countDocuments({ _id: event.attemptId })).toBe(1);
expect((await Usage.findOne({ _id: event.attemptId }))?.inputTokens).toBeNull();
```

- [x] **Completed (2026-12-29, verification record in [2026-12-29-admin-ai-operations.md](../plans/2026-12-29-admin-ai-operations.md)).** `pnpm exec vitest run test/adminUsage.integration.test.ts agentStreaming.test.ts`. The approved P2a contract: one server-generated group UUID per turn and a fresh attempt UUID per model dispatch (including SDK retries, fallbacks and nested vision); `start`/`finish` writes to `ai_usage_attempts` with `_id = attemptId`, conditional terminal update only from `pending`, nullable independently known integer prompt/completion counts, missing/truncated as unknown never zero, 90-day TTL on `startedAt`, pending older than one hour recovered to `unknown`, owner deletion cleanup with no late resurrection, and `AI_STREAM_INCLUDE_USAGE=true` opt-in only. No retries added and provider errors, permissions and results unchanged; storage failure leaves chat available. Mock providers and assert personal results are unchanged. Commits `feat(usage): record content-free provider attempts` and the three P2a follow-up commits.

### Task 17: Reconcile usage and display estimated cost

**Files:** new `M/usage/{pricing,usage.queries}.ts`, `M/admin/usage.routes.ts`, `A/UsagePage.tsx`, `B/test/adminUsageReport.integration.test.ts`, `F/e2e/admin-usage.spec.ts`. P2b contract: [admin-ai-operations §2–3](../specs/2026-12-29-admin-ai-operations-design.md).

- [ ] Define `estimateCost(attempt, prices)` using the latest immutable `PriceVersion` with `effectiveFrom <= startedAt`, integer fixed-point math in micro-USD rounded half up once per attempt (USD precision 6), missing version/rate/token count → `null`, zero token count valid; no pricing API or mutable table and no pricing editor. Test historical repricing, absent rates, missing counts, nonnegative latency and grouping by owner/account, model, feature and UTC interval. Example: `expect(estimateCost(event, [])).toBeNull()`. Implement `GET /api/admin/usage` with strict `from`/`before` (both or neither, `[from,before)`, ≤ 90 days, default UTC midnight six days before `asOf` through `asOf`), `ownerId`, `feature`, `model`, `groupBy`, opaque filter-bound cursor, default 25/max 100; exact `UsageReport`/`UsageMetrics` keys; `days` zero-filled only on success; `operations` distinct `(ownerId, groupId)` by `groupStartedAt`, attempts by `startedAt`; unknown token counts separate; `estimatedCost.microUsd` null when no priceable attempt; active ADMIN with P5 `usage.read` when P5 lands; private no-store; no write flag.
- [ ] **RED → GREEN:** B `pnpm exec vitest run test/adminUsageReport.integration.test.ts`; F `pnpm exec playwright test e2e/admin-usage.spec.ts`. Reconcile aggregate totals with seeded attempts, show failures, latency, known totals and explicit unknown counts and overlapping feature/model subtotals; mark estimates and USD, never silently sum unknowns as zero or render null as `$0.00`. Verify no personal content in JSON or chart labels and no prompt/body text. Commit `feat(admin): report measured AI usage and estimates`.

### Task 18: Enforce daily atomic logical group quotas

**Files:** new `M/usage/quota.service.ts`, `M/admin/quota.routes.ts`, `A/components/QuotaDialog.tsx`, `B/test/adminQuota.integration.test.ts`; extend `F/e2e/admin-usage.spec.ts` and provider port from Task 16. P2b contract: [admin-ai-operations §4](../specs/2026-12-29-admin-ai-operations-design.md).

- [ ] Counting unit is one **logical operation per `(ownerId, groupId)` per UTC day derived from server `groupStartedAt`**, reusing the P2a group; never mint a second group, accept owner/group input or derive caps from the fail-open `ai_usage_attempts` ledger. Multiple attempts, SDK retries, explicit fallbacks and nested vision consume once; local/retrieval/pre-dispatch cancel consumes nothing. Implement `reserveOperation({ ownerId, groupId, groupStartedAt })` in a MongoDB transaction with bounded timeout and fresh-snapshot retries: `$inc` the owner `ai_quota_guards` serial, then read/update `ai_quota_policies`, `ai_quota_daily` (`_id` owner/day) and `ai_quota_reservations` (`_id` owner/groupId). Existing `reserved`/`consumed` idempotently allow without increment; `denied` denies in enforce, while report-only reopens it as counted once; `released` is a new reservation. New/released claim resolves `effectiveDailyLimit = override ?? planDefault` inside the transaction; report mode increments `used` unconditionally, enforce increments only `used < limit`, else writes `denied` without increment and returns denied. `settleOperation` transitions `reserved → consumed` exactly once before first provider dispatch; `releaseOperation` only `reserved → released`, decrementing once only when no dispatch began; `consumed` never releases; crash leaves `reserved` counted; resumed group reuses claim. When shared `ENTITLEMENTS_ENFORCEMENT=enforce`: any quota read/transaction/timeout/missing-claim failure before dispatch → no provider call, no usage attempt, HTTP 503 `AI_QUOTA_UNAVAILABLE`; denial → HTTP 429 `AI_QUOTA_EXCEEDED` before dispatch; no ledger/report/model fallback or nested attempt bypass. Report-only failure allows dispatch with sanitized warning; enforcement uses the shared `ENTITLEMENTS_ENFORCEMENT` setting (`report_only` default, `enforce` opt-in). No extra SSE shape.
- [ ] Daily defaults are configured server-side: `PLAN_FREE_AI_OPERATIONS_PER_DAY` default 50, `PLAN_PRO_AI_OPERATIONS_PER_DAY` default 500 (positive safe integers, FREE ≤ PRO, invalid config fails readiness), effective limit override ?? plan default. Plan/limits are independent of role: USER and ADMIN on the same plan get identical limits; USER on Pro still 403 for console; unknown/missing plan resolves FREE via the entitlements resolver seam until P5 wires it. Manual entitlements are configured, not role-based: Free 50 AI operations/day and 100,000,000 bytes storage (`PLAN_FREE_STORAGE_BYTES` default 100000000 bytes (100 MB)), Pro 500 AI operations/day and 5,000,000,000 bytes storage (`PLAN_PRO_STORAGE_BYTES` default 5000000000 bytes (5 GB)); both storage limits are enforced by T26's report-only-default manual entitlement admission, not by role. `GET /api/admin/quota` (list overrides or exact `ownerId` detail, 404 missing, opaque cursor, default 25/max 100, `today.used/remaining/overLimit`) and `PUT /api/admin/quota` (strict `ownerId`, `dailyLimit` 0..1_000_000 or null, `expectedRevision`, bounded `reasonCode`; requires `ADMIN_WRITES_ENABLED=true` → disabled writes return 403; enforcement failures fail closed with 503; P5 `quotas.read`/`quotas.manage` when P5 lands) use `ai_quota_policies`, `ai_quota_audit_events` (separate from P1 audit, 365d TTL), shared P1 access lock, fresh actor/session/ACTIVE/ADMIN/capability recheck in transaction, revision 409, audit failure rollback and no external side effects. `GET` reads need no write flag. Enforcement uses the shared `ENTITLEMENTS_ENFORCEMENT` setting (`report_only` default, `enforce` opt-in).
- [ ] Test one remaining unit with two concurrent distinct groups → `expect(results.filter(r => r.allowed)).toHaveLength(1)`; same group with many attempts/nested vision consumes once; duplicate reserve/settle/release; settle prevents release; release prevents charge; stale/crash claim never over-releases; UTC midnight rollover by `groupStartedAt`; report allows and counts over-limit with `overLimit`; enforce denies with 429; enforcement failure fails closed with 503 in `ENTITLEMENTS_ENFORCEMENT=enforce` and report-only dispatch continues; unknown usage/ledger unavailable does not alter caps; identical USER/ADMIN limits on the same plan; explicit `PUT` audit/revision/self-independent target rules and missing/writes-off/capability statuses. Compare report-mode `today.used/overLimit` against `/usage` operations before enabling enforcement. Preserve existing agent budgets.
- [ ] **RED → GREEN:** B `pnpm exec vitest run test/adminQuota.integration.test.ts`; F `pnpm exec playwright test e2e/admin-usage.spec.ts`. Reserve atomically before provider dispatch, settle/release exactly once, audit policy changes with revision checks. Compare report-only decisions against actual usage before enabling. Roll back enforcement separately from collection (shared `ENTITLEMENTS_ENFORCEMENT=report_only`, `ADMIN_WRITES_ENABLED=false`, navigation flag off; leave collections/TTLs); preserve existing agent budgets. No production changes. Commit `feat(usage): enforce audited account quotas`.

## P3 — Monitoring

**Approved contract (2026-12-29) — [admin-monitoring-design](../specs/2026-12-29-admin-monitoring-design.md):** cadence 60s per source, stale after 180s (three missed cycles), sample TTL and read cutoff 7 days; bounded probes (one attempt per cycle, 2s per dependency, 10s total budget, no retries, fixed buffers); aggregation window 15 min/5 min rules; closed redacted failure taxonomy and connector outcomes where `AUTH` is user action, not platform failure; `ADMIN_HEALTH_PROBES_ENABLED=true` enables probes (default off), `GET /api/admin/health` returns 200 with all components `unknown`/`PROBES_DISABLED` while off; no external account probes, no health-triggered writes, `/healthz` unchanged. Health samples `health_samples` unique + TTL 604800s. Time remains UTC. P5 `health.read` capability applies when T24 lands.

### Task 19: Collect bounded health signals

**Files:** `B/src/{app,bootstrap,workers/notificationWorker}.ts`, `B/src/shared/{config/db,libs/objectStorage}.ts`, `M/notifications/{notificationWorkerLoop,notificationGenerationService,pushDispatchService}.ts`, `M/integrations/drivers/upstreamHttp.ts`, new `M/monitoring/{index,healthSamples}.ts`, `B/test/adminSignals.integration.test.ts`.

- [ ] With fake time test a stopped worker, fresh heartbeat with failed scan, empty successful scan, duplicate instance sample (unique key + `$max`, no double count), two fresh workers → `DUPLICATE_INSTANCES`, stale instance within 15 minutes → `INSTANCE_STALE`, dependency timeout within 2s check/10s cycle budgets, missing storage config → `unknown`/`NOT_CONFIGURED`, 7-day TTL/read cutoff and credential-bearing upstream errors with closed outcome classes (connector `AUTH` counted separately as `reauthRequired`). `classify(sample, now, maxAgeMs)` must satisfy `expect(classify(null, now, 60000)).toBe('unknown')` and `expect(classify(oldSample, now, 180000)).toBe('stale')`; age strictly greater than `maxAgeMs` (180000ms at cadence 60s) is stale before status; a timestamp more than 60s ahead is `unknown`. Missing data is always `unknown`, never zero or healthy.
- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminSignals.integration.test.ts notificationWorkerLoop.test.ts test/appReadiness.test.ts`. Add the `monitoring` module write-only sample sink (`health_samples` deterministic `_id`, allowlisted component IDs/fields/metrics, `$setOnInsert` first close and `$max` monotonic counters, unique key and TTL 604800s, best-effort index without dropping others), bootstrapped with `ADMIN_HEALTH_PROBES_ENABLED` default off. Collect API heartbeat each 60s cycle, MongoDB `ping` `maxTimeMS` 2000/timeout 2000, storage configured `headBucket` timeout 2000 only (no list/read/write; missing config is `unknown` with `NOT_CONFIGURED`), notification worker heartbeat every loop tick including failed scans with `lastSuccessAt` only after completed scan, push dispatch delta counters, and passive Gmail/Outlook/Teams outcome classes via injected narrow sinks that cannot fail domain work. Fixed buffers with `samplesDropped`; sanitized warnings; no external account probes, no object keys, emails, payloads, tokens, URLs, per-account rows or custom metadata in samples; preserve `/healthz` semantics. Commit `feat(monitoring): collect redacted platform signals`.

### Task 20: Show health with freshness and rehearse outages

**Files:** new `M/admin/health.routes.ts`, `A/HealthPage.tsx`, `B/test/adminHealth.integration.test.ts`, `F/e2e/admin-health.spec.ts`; update `docs/deployment.md` and `docs/deployment/notifications.md`. Contract: [admin-monitoring-design](../specs/2026-12-29-admin-monitoring-design.md).

- [ ] Simulate fresh, stale, unknown, degraded and recovered sources at 60s cadence, 180s stale threshold and 7-day retention/read cutoff. Assert `await expect(page.getByText('Last successful scan')).toBeVisible()` and verify an old heartbeat cannot render healthy (old `ok` sample is stale). Distinguish complete API outage from a failing panel. Test exact `Health`/`HealthComponent` keys for all eight fixed IDs in order, null/unknown counters never fabricated as zero, `overall` precedence, probes-off HTTP 200 with all `unknown`/`PROBES_DISABLED`, partial failures isolated, connector passive state windows (no samples → `NO_RECENT_TRAFFIC`; auth-only → `unknown`/`AUTH_ONLY` with reauth count; ≥3 platform failures in 5 min with no success → `unavailable`; recent failure or 15-min failure ratio >20% with ≥3 → `degraded`; otherwise `ok`), push idle vs failing, and active ADMIN + P5 `health.read` when T24 lands, with `Cache-Control: private, no-store`, 401/403 errors.
- [ ] **RED → GREEN:** B `pnpm exec vitest run test/adminHealth.integration.test.ts`; F `pnpm exec playwright test e2e/admin-health.spec.ts`. Implement `GET /api/admin/health` (active ADMIN, no write flag; `GET` with probes off still 200 `unknown`/`PROBES_DISABLED`). Show source timestamps, age, sample windows, per-card independent retry and last-known labels; error state keeps last successful snapshot labelled with timestamp. Poll every 60s only while visible and authorized active admin; stop on hidden, route leave, logout, account change or privilege loss with `visibilitychange`/focus checks and abort. Stop a disposable worker, fail storage, simulate connector throttling, restore each and inspect recovery. Disable probes (`ADMIN_HEALTH_PROBES_ENABLED=false`) and navigation independently without interrupting work. No real deploy or external account probe. Commit `feat(admin): display platform health and freshness`.

## P4 — Platform controls

**Approved contract (2026-12-29) — [admin-platform-controls-design](../specs/2026-12-29-admin-platform-controls-design.md):** two narrow admin-managed platform controls in a new `platform` module: plain-text announcements (`DRAFT/PUBLISHED/WITHDRAWN`, audience `ALL | FREE | PRO` resolved server-side with injected plan resolver defaulting FREE until P5, personal `GET /api/announcements`, admin `GET/POST /api/admin/announcements` + `/:id/actions`, 365-day metadata-only events, no member lists) and allowlisted typed controls for suggested replies (`suggestedReplies.enabled` boolean against existing env default and safe fallback false; `suggestedReplies.maxCount` 1..4 default 4; deterministic group rollout; 5s cache; fail closed disabled/4; turn-pinned; `GET/POST /api/admin/controls` with SET/ROLLBACK creating new revisions). Task 23 is governed verbatim by [admin-console §9](../specs/2026-12-28-admin-console-design.md#9-p4--admin-managed-system-skills) with the P4 gate: deploy-only `SYSTEM_SKILLS_CATALOG_ENABLED` default off; verified one-time import before cutover; DB-only fail-closed catalog afterward; no file fallback once enabled; recovery disables writes and restores a verified generation. Separate immutable events from P1 audit; no arbitrary environment editor, code execution, privilege broadening or personal skill management; all admin mutations require `ADMIN_WRITES_ENABLED` (default off), P5 capabilities when they land. No production changes.

### Task 21: Publish targeted announcements

**Files:** new `M/platform/{index,announcements,controlAudit}.ts`, `M/admin/announcement.routes.ts`, `A/AnnouncementsPage.tsx`, `F/src/shared/components/PlatformAnnouncement.tsx`, `B/test/adminAnnouncement.integration.test.ts`, `F/e2e/admin-announcements.spec.ts`. Contract: [admin-platform-controls-design §2–3](../specs/2026-12-29-admin-platform-controls-design.md).

- [ ] Test preview vs draft/published/withdrawn states, ALL/FREE/PRO audience with injected plan resolver (default FREE until T26), out-of-audience exclusion, UTC inclusive start/exclusive end (`visibleTo(item, account, item.endsAt)` is false), expired-draft publish 409, withdrawal terminal and immediate, competing edits/stale revision, rejected `<`/`>` markup and control characters, title 1–120/body 1–2000 trimmed plain text, exact keys, 365-day metadata-only events, audit failure rollback, pagination ties, personal endpoint no-store and suspended/inactive denial. `visibleTo(announcement, account, now)` must satisfy `expect(visibleTo(item, account, item.endsAt)).toBe(false)`. Plan-resolution failure skips only FREE/PRO items while ALL remains available.
- [ ] **RED → GREEN:** B `pnpm exec vitest run test/adminAnnouncement.integration.test.ts`; F `pnpm exec playwright test e2e/admin-announcements.spec.ts`. Implement `platform` module collections (`platform_announcements`, immutable `platform_announcement_revisions`, `platform_events`, `platform_guard`) through its public barrel; admin composes; no reverse import. Personal `GET /api/announcements` returns only currently visible `PublicAnnouncement`s (`id`, `revision`, `title`, `body`, `startsAt`, `endsAt`, `publishedAt`), newest `publishedAt` then descending ID, max 20, no drafts/withdrawn/audience/plan data; mount `PlatformAnnouncement` in both V1/V2 personal shells, plain text only, in-memory dismissal, refetch focus/60s, no storage/logs/URLs. Admin `GET /api/admin/announcements` returns newest-first cursor page default 25/max 100; `POST /api/admin/announcements` creates or replaces a draft only; `POST /api/admin/announcements/:id/actions` handles `PUBLISH`/`WITHDRAW` only, success `{ announcement, eventId }`. Require active ADMIN (and P5 `announcements.read`/`announcements.manage` once T24 lands), `ADMIN_WRITES_ENABLED=true` for mutations, strict Zod bodies, exact keys, private no-store, transactions serialized on `platform_guard` (abort if absent), fresh actor/session/role/status/capability recheck, expected revision 409, audit insert rollback, sanitized logs. Personal banner shows disappearance after withdrawal on next refetch in another session. No production changes. Commit `feat(platform): publish scoped announcements`.

### Task 22: Version limited settings and feature flags

**Files:** new `M/platform/{controlRegistry,controlRevisions}.ts`, `M/admin/controls.routes.ts`, `A/ControlsPage.tsx`, `B/test/adminControls.integration.test.ts`, `F/e2e/admin-controls.spec.ts`; wire approved consumers in `B/src/bootstrap.ts`. Contract: [admin-platform-controls-design §4](../specs/2026-12-29-admin-platform-controls-design.md).

- [ ] Define a finite typed registry containing only `suggestedReplies.enabled` (boolean, unconfigured default: existing `CHAT_SUGGESTED_REPLIES_ENABLED` exact `"true"` with current unset default true; safe fallback false) and `suggestedReplies.maxCount` (integer 1..4, current validation/tool/UI hard limit 4; unconfigured default 4, safe fallback 4). `parseControl(key, raw)` throws for unknown keys (e.g. `JWT_SECRET`), wrong types, out-of-range values and malformed rollouts. Test `expect(() => parseControl('JWT_SECRET', 'x')).toThrow()`. `Rollout` is `{ mode: "ALL" }` or `GROUP` with `groupCount` 2..20 and unique `activeGroups` in `0..groupCount-1`; cohorts are deterministic server-side first 32 bits of SHA-256 of `orbit-platform-v1:${key}:${ownerId}` modulo `groupCount`, stable across instances and independent per key. Unconfigured values behave as `rollout: { mode: "ALL" }`. No arbitrary key registration, environment editor, or mutable auth/privacy/token flags.
- [ ] **RED → GREEN:** B `pnpm exec vitest run test/adminControls.integration.test.ts`; F `pnpm exec playwright test e2e/admin-controls.spec.ts`. Implement `GET /api/admin/controls` (registry order, unconfigured `revision: 0`, `source: "DEFAULT"`, env-compatible `enabled` and `maxCount: 4`, latest 20 revisions newest-first) and `POST /api/admin/controls` with strict `SET`/`ROLLBACK` (`expectedRevision` 0 only unconfigured; `ROLLBACK` copies the chosen prior value/rollout into a new immutable revision; missing target 404, stale 409, invalid 400; success `{ control, eventId }`). Require active ADMIN (P5 `controls.read`/`controls.manage` when T24 lands), `ADMIN_WRITES_ENABLED=true` for mutations, private no-store, exact keys, `platform_guard` transaction with fresh actor/session check and metadata-only 365-day events (no arbitrary values/bodies in events). Once a DB revision exists it is authoritative; env is only the unconfigured default, with no env-to-DB migration; values/history never deleted. Resolver caches per key ≤5s, invalidates immediately on committed local write and converges across two instances; failure/corrupt revision fails closed to `{ enabled: false, maxCount: 4 }`. Apply the resolver to server consumers: conversation capabilities return effective `suggestedReplies` + `suggestedRepliesMaxCount` (1–4); expose `suggest_replies` to the Agent only when the turn-pinned value is enabled, with `maxItems` = pinned max; enforce in `parseSuggestRepliesInput`/`suggestedRepliesSchema`; `suggestedReplyPublication` publishes nothing when disabled; frontend hides buttons and parses historical suggestions up to 4 regardless of later lower max. Verify two instances converge and personal settings remain personal. No production changes. Commit `feat(platform): version allowlisted settings and flags`.

### Task 23: Transfer system skill configuration to admins

**Files:** use [spec §9](../specs/2026-12-28-admin-console-design.md#9-p4--admin-managed-system-skills) verbatim as the P4 skill contract and [admin-platform-controls §5](../specs/2026-12-29-admin-platform-controls-design.md) for the P4 delivery gate. Keep the other P4 controls separate. Run these four slices in order; each has a RED → GREEN gate. Deploy-only setting `SYSTEM_SKILLS_CATALOG_ENABLED` default `false` is not an admin-editable control and is never accepted by `/controls`. While false, keep the existing file-backed registry path and hide `/admin/system-skills`/reject its mutations; after verified import and shipping generation-aware readers, enable on every instance; afterward the DB is the only live catalog with no file fallback for missing/corrupt generations and readiness blocks as §9 requires. Recovery disables admin writes first and restores a verified generation with an audit record; never flip back to the file catalog as a live source. The [interactive prototype](../../../design-options/orbit-admin-console.html) uses in-memory samples only, never as migration input. No production changes.

#### 23a. Import the existing catalog once

**Files:** `M/skills/{registry,types,index}.ts`, new `M/skills/{systemCatalog.model,systemSkill.model,systemRelease.model,systemCatalog.service}.ts`, `B/scripts/import-system-skills.ts`, `B/test/adminSkillMigration.integration.test.ts`.

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminSkillMigration.integration.test.ts src/modules/skills`. Compare each original `SkillRegistry.read(id)` with its imported snapshot including the canonical version. Repeat import after a publish and archive: `expect(await readCatalogHead()).toEqual(headAfterAdminChanges)`. Reject missing `conversation`, invalid activation, unsupported documents, duplicate IDs and a partial import.
- [ ] Extract the registry builder from filesystem loading; use the same validation, canonical manifest ordering and version calculation for both sources. Implement `readCatalogHead(): Promise<number>` and `getPublishedRegistry(generation?: number): Promise<SkillRegistry>` in skills. Store the catalog generation with immutable release references, separate from mutable draft/activation state. Keep each release's sequence number separate from its content hash. Permanently reserve existing and policy-bound IDs. Keep `UserSkill`, personal templates and their quotas untouched.
- [ ] Implement `pnpm exec tsx scripts/import-system-skills.ts` as a dry run; `--apply` installs the three validated versions and initial generation atomically on an uninitialized replica set only. Record counts, not text. Repeat against a disposable DB and compare results. Commit `feat(skills): bootstrap versioned system guidance`.

#### 23b. Author drafts and publish atomically

**Files:** new `M/skills/{systemSkill.service,systemSkill.validation,systemSkillAudit.model}.ts`, `M/admin/{systemSkills.routes,systemSkills.controller}.ts`, `B/test/adminSystemSkills.integration.test.ts`; modify `M/{admin/admin.routes,skills/index}.ts`, `B/{eslint.config.js,test/moduleBoundaries.test.ts}`.

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminSystemSkills.integration.test.ts test/moduleBoundaries.test.ts`. Exercise all §9 requests as guest, USER, authorized and revoked administrators. Assert `expect((await getPublishedRegistry()).read(id).version).toBe(originalVersion)` after draft save. Verify 400/401/403/404/409, audit failure rollback, duplicate publish, stale editor, hidden draft, reserved slug, immutable ID, no policy/permission inputs and explicit rollback as a new release.
- [ ] Extend the admin DAG only to the skills public barrel. Implement strict draft create/update and version reads, plus the seven §9 actions. Within one transaction serialize on the catalog head, recheck authority, compare expected revision, validate the resulting catalog and append a metadata-only audit event. Draft saves never advance the published generation. Reject disabling/archiving `conversation` and always-load totals above 30,000 even when concurrent changes touch different skills. Preserve disabled status on republish and rollback; restoration does not reactivate. Commit `feat(admin): author and release system skills`.

#### 23c. Pin live guidance per turn, not per server process

**Files:** `B/src/app.ts`, `M/skills/{registry,agentSkillService,policy}.ts`, `M/chat/{agent/services/agentService,conversations/services/conversationTurnService,streaming/models/ChatTurn,streaming/repositories/chatTurnRepository}.ts`, `M/mcp/{routes/mcpRoute,resources/skills}.ts`, `M/a2ui/config/composition.ts`, new `B/test/adminSkillRuntime.integration.test.ts`.

- [ ] **RED → GREEN (B):** `pnpm exec vitest run test/adminSkillRuntime.integration.test.ts src/modules/skills src/modules/mcp agentService.test.ts chatRunRecovery.integration.test.ts`. Pause a turn on A, publish on B, then resume and retry on A. Assert `expect(activeTurnRegistry.read('conversation').version).toBe(previousVersion)` and a fresh turn on each instance reads the new version without restart. Disable UI guidance and prove its dependent capability fails closed; test personal name collisions, attempted new tool bindings, on-demand reads, 10,000/30,000 boundaries and emergency rollback.
- [ ] Connect Mongo before validating the initial generation in readiness. Capture the generation at turn claim and reuse that exact snapshot on resume, provider checkpoints, A2UI requirement resolution and internal MCP. Cache immutable generations only, not a forever-current promise. Update loader descriptions to reflect admin ownership. Check public MCP separately: `registerSkillResources` currently enumerates every document. Pass a filtered registry for the explicitly compatible resource set, never the full new catalog. Keep `developerSkillsUsed` internal and the server tool policy authoritative. Verify stale/missing generations do not cause an implicit fall back to bundled files. Commit `feat(agent): resolve published guidance for each turn`.

#### 23d. Build and rehearse the full admin editor

**Files:** new `A/{SystemSkillsPage,components/SystemSkillEditor,components/SystemSkillHistory,test/systemSkills.test}.tsx`, `A/api/systemSkills.ts`, `F/src/shared/services/systemSkillsService.ts`, `F/e2e/admin-system-skills.spec.ts`; modify `A/{routes,AdminLayout}.tsx`, both admin locales and `docs/{agent-chat-architecture,ai/personal-skills,development,deployment}.md`.

- [ ] **RED → GREEN (F):** `pnpm exec vitest run src/features/admin/test/systemSkills.test.tsx` and `pnpm exec playwright test e2e/admin-system-skills.spec.ts --workers=1`. Test list → create → edit Markdown → preview → save draft → confirm publish → history → rollback, plus enable/disable, archive/restore and required-skill protections. Assert `await expect(page.getByRole('button', { name: 'Xuất bản' })).toBeDisabled()` for unsaved edits. Test long content, HTML injection, keyboard, narrow layouts, actor changes and a 409 preserving the draft.
- [ ] Implement `/admin/system-skills` with separate published and draft states, activation, character counter, preview, confirmation audience and version history. No editing of personal skills here. Reuse session-scoped cancellation and mutation reconciliation. Validate against the live API in two browser contexts. Verify optional skills can be created without new code and a new chat uses published guidance, not a draft.
- [ ] Roll out import → verify original versions → move all readers to generation-aware code → enable `SYSTEM_SKILLS_CATALOG_ENABLED=true` on every serving instance only after the verified import and valid initial generation (no admin skill changes accepted before cutover); keep `ADMIN_WRITES_ENABLED` and navigation default off until evidence. Disable writes first during recovery; restore a known-good generation, not an old code-owned registry or file fallback. Update operator instructions for startup, migration, publication, private audit and rollback. No production changes. Commit `feat(admin): manage the system skill catalog`.

## P5 — Delegation, optional support and plans

**Approved contracts (2026-12-29):** [admin-delegation-design](../specs/2026-12-29-admin-delegation-design.md) (T24: closed 19-capability catalog, deny-by-default scoped capabilities layered over active ADMIN, explicit `--recovery-account` migration only—never implicit/backfilled—no self/peer escalation, no loss of last active recovery admin, shared `account-access` guard transaction, 365-day `staff_events`, route-inventory test requires capability on every admin route, `ADMIN_WRITES_ENABLED` for mutations, rollback must not return to capability-blind code while delegated grants exist); [admin-support-design](../specs/2026-12-29-admin-support-design.md) (T25: explicit owner-granted, 15-minute, revocable `SYNC_DIAGNOSTICS` consent naming one active ADMIN with live `support.read`, diagnostic-only allowlist of connection status/timestamps/closed error codes—no content, no impersonation, no session minting; deny-all default and `SUPPORT_DIAGNOSTICS_ENABLED=true` default off; owner revocation always available; 365-day metadata events; live recheck every use); and [account-entitlements-design](../specs/2026-12-29-account-entitlements-design.md) (T26: `FREE`/`PRO` plan on User independent of role, `planRevision`, manual admin assignment only through `PUT /api/admin/users/:id/plan` with `ADMIN_WRITES_ENABLED` and P5 `plans.manage`, `GET /api/entitlements/me` owner read, configured server limits `PLAN_FREE_AI_OPERATIONS_PER_DAY` 50 / `PLAN_PRO_AI_OPERATIONS_PER_DAY` 500 and `PLAN_FREE_STORAGE_BYTES` 100000000 bytes (100 MB) / `PLAN_PRO_STORAGE_BYTES` 5000000000 bytes (5 GB), `ENTITLEMENTS_ENFORCEMENT=report_only` default with `enforce` opt-in; no self-service upgrade, billing, checkout, invoices or payment data; plan changes preserve all work/files and never alter role/status/session counters). Neither plan nor support implies impersonation or payment processing. No production changes.

### Task 24: Apply permissions at every administrative entry point

**Files:** new `M/admin/{permissions,staffGrants}.ts`, `A/StaffPage.tsx`, `B/test/adminPermissions.integration.test.ts`, `F/e2e/admin-staff.spec.ts`; modify `M/admin/admin.routes.ts`, all enabled admin route modules, `A/{routes,AdminLayout}.tsx`, `M/users/accountAccess.ts`, new `B/scripts/migrate-staff-access.ts`, and the enabled route modules for P2–P4/P5 capabilities. Contract: [admin-delegation-design](../specs/2026-12-29-admin-delegation-design.md).

- [ ] Closed catalog of 19 exact capabilities in stable order: `overview.read`, `accounts.read`, `accounts.manage`, `audit.read`, `usage.read`, `quotas.read`, `quotas.manage`, `health.read`, `announcements.read`, `announcements.manage`, `controls.read`, `controls.manage`, `skills.read`, `skills.manage`, `staff.read`, `staff.manage`, `plans.read`, `plans.manage`, `support.read`. `ADMIN` alone grants zero capabilities; no implicit grants from plans, support consent, UI, JWT claims, migration presence or legacy behavior. Storage `admin_staff_access` (unique `accountId`, `recovery`, sorted unique `capabilities`, `revision`, timestamps; missing = zero) and immutable `staff_events` (365-day TTL, capability names only; separate from P1 audit). Recovery only via explicit audited `migrate-staff-access.ts --recovery-account <id>` dry-run/`--apply` (never implicit/backfill; validate active ADMIN; abort on no explicit accounts/invalid/partial; idempotent; `actorId: "system:migration"`). Recovery admins hold all capabilities; demotion clears record; suspension retains grants but yields zero effective capabilities. Invalid stored capability fails closed. Effective capabilities recomputed every request (no JWT/process caching); suspended/USER deny. `canAdmin(actor, capability)` must satisfy `expect(canAdmin(actor, 'unknown')).toBe(false)`, require active ADMIN (role/status/session verified by caller), closed catalog member and recovery or grant. Every `/api/admin` route declares one capability (route-inventory test fails unannotated; `GET /api/admin/capabilities` is the sole active-ADMIN-only exception; unknown operation denies 403). `GET /api/admin/capabilities` returns `{ capabilities, recovery }`.
- [ ] Staff management contracts: `GET /api/admin/staff` (`staff.read`, normalized `q`, `status`, cursor default 25/max 100, newest-first ID tie-break, ADMIN accounts including suspended), `GET /api/admin/staff/:id` (summary + latest 5 `StaffEvent`s, 404 missing/USER), `GET /api/admin/staff/:id/events` (`staff.read`, filters, cursor, 365-day metadata), `POST /api/admin/staff/:id/grants` (`staff.manage` + `ADMIN_WRITES_ENABLED=true`; strict `{ capabilities, expectedRevision, reasonCode }`; target existing ADMIN; no self-edit; target must not be `recovery`; target capabilities subset of actor's; requested capabilities subset of actor's; `staff.manage` grant/revoke only by recovery; `recovery` never accepted; duplicates 400; revision 0 when missing; replace/increment `revision` and target `accessRevision` only, not `sessionVersion`/role; one `GRANTS_SET` event). No endpoint accepts actor ID, next recovery, role/status/session changes or free text; no populated refs or internal fields; private no-store; exact keys; 400/401/403/404/409; 403 disabled admin writes when writes off.
- [ ] Extend P1 account actions: require `accounts.manage`; any action on a `recovery` target requires actor recovery; any action on an ADMIN target requires actor effective capabilities superset of target's stored capabilities (403 otherwise). `SUSPEND`/`DEMOTE` on recovery requires actor recovery and must leave ≥1 ACTIVE recovery admin (409 `LAST_RECOVERY_ADMIN`); `DEMOTE` of any ADMIN clears staff record (`capabilities: []`, `recovery: false`, revision increment, `GRANTS_CLEARED` event) in the same transaction; `PROMOTE` of USER creates no capabilities/recovery; `RESTORE` retains grants/recovery under target coverage rules. All account actions and staff mutations serialize on the shared `account-access` guard: `$inc` guard (abort if absent) → reload actor by `req.user._id` matching authenticated session version, ACTIVE, ADMIN and recompute capabilities → reload target/grant → validate revision/capability/recovery rules → write → append one event → commit; retry transient conflicts with fresh checks; audit failure rolls back; no external side effects. P1 last-active-admin invariant remains.
- [ ] Test full capability × endpoint × grant-state matrix for anonymous, USER, zero-capability ADMIN, each capability grant, recovery ADMIN, suspended/revoked session, writes off; forged UI grants, peer escalation, self-grants, disabled/revoked staff, stale tabs, direct requests, migration explicit-only/idempotent/abort, forged body `recovery`/`capabilities`/`actorId`, duplicates/unknown field, `staff.manage` only by recovery, concurrent grant edits (one 200, one 409), demote clears/re-promote zero, last-recovery-admin and suspend/demote race, immediate next-request 403 after grant/revoke, and `canAdmin` unknown false. `GET /api/admin/capabilities` remains reachable for zero-capability shell. P2–P4 routes keep their DTOs/persistence but add their listed P5 capability; unknown route declaration fails the route-inventory test.
- [ ] **RED → GREEN:** B `pnpm exec vitest run test/adminPermissions.integration.test.ts test/adminActions.integration.test.ts`; F `pnpm exec playwright test e2e/admin-staff.spec.ts`. Implement capability middleware on every enabled admin route (including T8/T9/T17/T18/T20/T21/T22/T23/T25/T26), `canAdmin`, staff endpoints and transaction rules, `GET /api/admin/capabilities`, explicit recovery migration, nav/guard hiding and localized no-access shell, staff UI at `/admin/staff` (list/detail/history, recovery badge, read-only when writes off or lacking `staff.manage`, no self/recovery edit, capability diff dialog, 409/focus/keyboard/EN/VI/themes/responsive). Recheck authority inside writes, invalidate affected sessions/caches, audit metadata only. Backfill ONLY explicit recovery migration before enforcement; all other admins start zero capabilities and receive grants only by explicit audited operation. Rollback: set writes off and never roll back to capability-blind code while delegated grants exist (first revoke all non-recovery grants/remove delegated admins via audited flow). No production changes. Commit `feat(admin): enforce scoped staff permissions`.

### Task 25: Optional, independently reviewed support grants

**Files:** approved 2026-12-29; create `M/admin/supportGrants.ts`, `M/users/supportConsent.ts`, `F/src/features/settings/components/SupportConsent.tsx`, `A/SupportPage.tsx`, `B/test/adminSupport.integration.test.ts`, `F/e2e/admin-support.spec.ts`. Contract: [admin-support-design](../specs/2026-12-29-admin-support-design.md).

- [ ] Start with deny-all and the default-off gate. Test consent only by the actual account owner for one named active ADMIN staff member with live `support.read`; unrelated actor, wrong staff/role/capability, self-consent, scope/target mismatch, replay, exact 15-minute server expiration (`createdAt + 900000ms`), replacement of an existing active grant, revocation during an open panel, revocation after feature disable, suspended participants, audit failure and delete cleanup. `canSupport(grant, staffId, targetId, now)` must satisfy `expect(canSupport(grant, staffId, targetId, grant.expiresAt)).toBe(false)` and accept only scope `SYNC_DIAGNOSTICS`, matching owner/staff and `createdAt <= now < expiresAt` with `revokedAt === null`. Verify diagnostics are diagnostic-only: allowlisted per-service connection status, bounded timestamps and closed-set error codes; never task text, files, chat, memory, skills, emails, OAuth tokens, scopes, external account IDs/emails, URLs, IPs, raw errors or any personal content. Never mint a target session/token, change target state or call personal APIs.
- [ ] **RED → GREEN:** B `pnpm exec vitest run test/adminSupport.integration.test.ts test/adminOwnership.integration.test.ts`; F `pnpm exec playwright test e2e/admin-support.spec.ts`. Implement owner routes `GET/POST /api/support/consents` and `POST /api/support/consents/:id/revoke` (revoke always available), staff routes `GET /api/admin/support/consents` and `GET /api/admin/support/consents/:id/diagnostics` under `/api/admin` with existing `protect`/authorize plus live `support.read`. Gate new grants and staff reads behind `SUPPORT_DIAGNOSTICS_ENABLED=true` (default off), owner UI behind `VITE_SUPPORT_DIAGNOSTICS_ENABLED=true` (default off) and admin navigation behind `VITE_ADMIN_CONSOLE_ENABLED=true`; `ADMIN_WRITES_ENABLED` does not gate this read-only feature. Store `support_consents`/`support_events`/`support_guard`; recheck the actor, owner status, capability and consent inside the serialized transaction for each use, clear diagnostics on 403 in an open panel and never cache them in storage. Audit metadata only with 365-day retention; payload/sentinel content never appears in responses, logs, audit or caches. Demonstrate denial after withdrawal in a second context and global disablement without any production changes. Commit `feat(support): enforce revocable scoped consent`.

### Task 26: Free/Pro entitlements independent of role

**Files:** new `M/entitlements/{index,policy,accountPlan}.ts`, `M/entitlements/{events,guard}.ts` as needed, `M/admin/plan.routes.ts` or composed admin route module, `B/test/adminEntitlements.integration.test.ts`, `F/e2e/admin-entitlements.spec.ts`, migrate helper; wire `B/src/bootstrap.ts`, `M/usage/quota.service.ts` if enabled, attachment storage admission and `F/src/features/settings/components/ProfileSettingsSection.tsx`. Contract: [account-entitlements-design](../specs/2026-12-29-account-entitlements-design.md).

- [ ] Plan is a server-owned manual entitlement, independent of role/status/permissions: `FREE` | `PRO` on User (`plan`, optional; missing/unrecognized resolves `FREE`, never `PRO`; new accounts `FREE`) and independent nonnegative `planRevision` (missing 0). No self-service upgrade, checkout, payment, subscription billing, invoice, tax, trial, promo, expiration, team or payment data. Plan is read from MongoDB on each admission/read, never trusted from client/JWT/query/body and never accepted by registration/profile/auth payloads; plan changes do not revoke sessions or touch role/status/access counters and preserve all personal work/files/credentials/skills/conversations/history. Config validated at startup (invalid fails readiness): `ENTITLEMENTS_ENFORCEMENT` exact `report_only` default (unset report_only) or `enforce`; `PLAN_FREE_AI_OPERATIONS_PER_DAY` default 50, `PLAN_PRO_AI_OPERATIONS_PER_DAY` default 500 (positive safe integers, FREE ≤ PRO); `PLAN_FREE_STORAGE_BYTES` default 100000000 bytes (100 MB in this contract) and `PLAN_PRO_STORAGE_BYTES` default 5000000000 bytes (5 GB in this contract; positive safe integers, FREE ≤ PRO). Limits are server config, not admin-editable/P4 controls, and the browser receives them from the API. Existing per-file 10 MB attachment limit and existing agent budgets remain.
- [ ] Tests across USER/ADMIN × FREE/PRO, missing/unknown plan, request/field injection, role changes, config boundaries/invalid values, owner read `GET /api/entitlements/me` (`EntitlementSummary` + `planRevision`, current UTC day `used`/`storageBytes`/`dayStart`/`resetsAt`, no-store, 503 on DB/read failure never Free, `enforced` informational only), admin `GET /api/admin/users/:id/entitlements` (active ADMIN + P5 `plans.read` when T24 lands; `{ account: { id, email, plan, planRevision }, limits, usage, enforced, recentPlanEvents ≤10 newest-first }`; no write flag; 404/400), and `PUT /api/admin/users/:id/plan` (strict `{ plan, expectedPlanRevision, reasonCode }` with `PlanReason` `SUPPORT_REQUEST | PILOT | POLICY | CORRECTION`; active ADMIN + `ADMIN_WRITES_ENABLED=true` + P5 `plans.manage`; 403 self-assignment; target ACTIVE or SUSPENDED; 400/401/403/404/409; 200 `{ account: { id, email, plan, planRevision }, eventId }`; lost response reconciled via GET, old revision retry 409). In one transaction lock shared `account-access` guard then target `account_entitlements_guards` guard in that order, reload actor with current session/role/status/capabilities, reload target and require `target.planRevision === expectedPlanRevision`, require requested plan differs, update plan/increment `planRevision`, and insert exactly one metadata-only `PlanEvent` (`account_entitlement_events`, 365-day TTL, survives deletion, separate from P1 audit and skill history; no email/name/usage/billing/content). Retry transient conflicts with fresh plan/revision reads; audit failure rolls back. Statuses never 429/413 for plan assignment. Assert `expect(resolveLimits(freeAdmin)).toEqual(resolveLimits(freeUser))` and Pro USER still 403 for console/admin routes.
- [ ] Enforce report-only default and without bypassing role independence: AI admission counts one logical operation per `(ownerId, groupId)` at first dispatch on UTC day of `groupStartedAt` using `groupId` from P2a reusing the same `ai_quota_guards`, `ai_quota_daily` and `ai_quota_reservations` collections/TTLs (90 days; no `account_ai_*` collections or second quota store), lock `ai_quota_guards` in one transaction, duplicate group idempotent, concurrent distinct groups cannot exceed in `enforce`), `report_only` allows/counts including over-limit with `wouldDeny`, `enforce` blocks when `used >= limit` with HTTP 429 + `Retry-After` seconds to next UTC midnight (or sanitized terminal SSE error only if stream committed), failed/timeout/cancelled after admission counts, pre-dispatch local/validation/cancel does not, UTC reset, downgrade preserves used and immediately blocks until reset, upgrade raises immediately; failures in enforce fail closed 503 generic before side effects, report_only failures never block existing behavior. Attachment storage admission counts sum of all owned Attachment `size` bytes including `staging`/`uploaded`/`attached`/`deleting` in a transaction locked on the account entitlements guard after existing auth/MIME/per-file checks and before object write: equality allowed, `enforce` over-limit rejects 413 with bounded `{ plan, limitBytes, usedBytes, incomingBytes }` and no row/object, concurrent uploads cannot both pass, object/ready failure leaves bytes until existing compensation removes row, downgrade keeps files readable/downloadable/deletable, cleanup frees only after object+row removed, report_only inserts staging and continues with sanitized rate-limited would-deny logging. No auto-deletion of personal data on downgrade/rollback. `resolvePlan(ownerId)`/plan seam default FREE until wired; attachments/usage call entitlements public API; neither imports admin or each other's models reversely.
- [ ] **RED → GREEN:** B `pnpm exec vitest run test/adminEntitlements.integration.test.ts test/adminPermissions.integration.test.ts`; F `pnpm exec playwright test e2e/admin-entitlements.spec.ts`. Add idempotent `migrateAccountEntitlements`: missing `plan` → `FREE`, missing `planRevision` → `0`, preserve valid values, report unknown counts without repair, indexes/TTLs/guards and existing `ai_quota_daily`/`ai_quota_reservations` reuse, never touch role/status/session/data/grants; rerun no-op. Owner Settings Profile Plan card (plan, UTC AI used/limit/reset, storage used/limit, loading/error/retry/unavailable never zero, informational note when `enforced=false`, no upgrade/payment), Admin Account detail Plan section + change dialog (target email, current/new plan, bounded reason select, consequence copy, Cancel focus, pending double-click, 409 refresh/reconfirm, lost-response reload, writes/capability-off read-only; no self change), actor-scoped no-store queries and refetch on focus. Rehearse downgrade and restore without deleting personal work or altering grants; rollback `ENTITLEMENTS_ENFORCEMENT=report_only` then `ADMIN_WRITES_ENABLED=false`/navigation flag off, leave plans/claims/events/data, never roll back to code bypassing P1 session/access enforcement or T24 capability checks once enabled. No production changes. Commit `feat(accounts): separate product entitlements from role`.

## Release checks for every phase

- [ ] **Backend**, with the disposable replica-set exports above: run `pnpm test --maxWorkers=2`, `pnpm run test:mcp:integration`, `pnpm run test:chat:integration` and `pnpm exec vitest run --maxWorkers=2 test/admin`. Verify expected integration files actually ran. **Frontend:** `pnpm test`. Check the scoped suites in every shipped task as well.
- [ ] **Live browser:** start the isolated Task 15 harness in B with `ADMIN_WRITES_ENABLED=true pnpm exec tsx test/helpers/adminBrowserHarness.ts`. Ensure port 5000 is free or isolate the Playwright server so it cannot reuse an unrelated Vite instance. In F run the commands below. Design `ORBIT_REQUIRE_ADMIN_HARNESS=1` to fail on missing harness rather than skip. Use a fresh DB per run, observe real outcomes and distinguish fixture screenshots from live API evidence.

```bash
pnpm exec playwright install chromium
VITE_ADMIN_CONSOLE_ENABLED=true VITE_SERVER_URL=http://127.0.0.1:3012 ORBIT_REQUIRE_ADMIN_HARNESS=1 pnpm exec playwright test e2e/admin-console-live.spec.ts --workers=1
VITE_ADMIN_CONSOLE_ENABLED=true pnpm exec playwright test e2e/admin-console.spec.ts e2e/v2-mobile-navigation.spec.ts e2e/settings.spec.ts
pnpm run test:e2e
```

- [ ] Restart the same harness with `ADMIN_WRITES_ENABLED=false` and run `VITE_ADMIN_CONSOLE_ENABLED=false VITE_SERVER_URL=http://127.0.0.1:3012 ORBIT_REQUIRE_ADMIN_HARNESS=1 pnpm exec playwright test e2e/admin-console-live.spec.ts --workers=1 -g 'disabled fallback'` in F. Select live tests by rollout mode; deterministic tests must also cover default-off builds. Run each additional phase's named browser suite against its approved API and harness, not just fixtures. Repeat P1 privacy, invalidation, self-action and last-admin regressions. Report blocked external services, skips and missing observations as incomplete; do not equate a green mocked test with a live pass.
- [ ] **Both packages independently:** `pnpm run lint && pnpm run format:check && pnpm run build`. Run `pnpm test` in B for the default baseline as well. From root run `git diff --check`. Record exact commands, browser flows, screenshots reviewed, warnings, indexes/migration evidence, rollback result and remaining gaps. Keep no real secrets or personal content in artifacts. Launch flags remain default off (`ADMIN_WRITES_ENABLED`, `VITE_ADMIN_CONSOLE_ENABLED`, `ADMIN_HEALTH_PROBES_ENABLED`, `SYSTEM_SKILLS_CATALOG_ENABLED`, `SUPPORT_DIAGNOSTICS_ENABLED`, `VITE_SUPPORT_DIAGNOSTICS_ENABLED`, and shared `ENTITLEMENTS_ENFORCEMENT=report_only`); `LEGACY_SESSION_CUTOFF` unset denies unversioned tokens. No production changes or real deployment evidence are produced by these checks.

### P1 traceability to spec §7

| Acceptance case                         | Tasks             | Required evidence                                                                                                                         |
| --------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — role and direct access              | 4, 7, 10, 11, 15  | HTTP status matrix, no pre-auth requests, default-off navigation/writes                                                                   |
| 2 — entry, return, responsive layout    | 11–15             | Keyboard and bilingual screenshots, reload and safe return                                                                                |
| 3 — ownership and onboarding            | 1, 3, 5, 6        | Two roles, mixed parents, scoped tools and lifecycle                                                                                      |
| 4 — retired paths and data minimization | 1, 2, 7–10, 15    | Strict payloads and sentinel absence from responses, logs and caches                                                                      |
| 5 — reports, lookup and failures        | 8, 12, 13         | UTC boundary, paging ties, missing targets, retries, `recentEvents: null` vs `[]` and restored position                                   |
| 6 — transitions and audit               | 2, 9, 14          | Replica-set races, rollback, 365-day retention and one immutable event per success                                                        |
| 7 — invalidation                        | 4–6, 9–11, 14, 15 | Token rotation, `LEGACY_SESSION_CUTOFF` unset deny, `AUTH_SESSION_REVOKED`, worker/tool/stream/browser/cache races and reminder watermark |
| 8 — rollout                             | 1, 15             | Second migration no-op, default-off fallback drill, fresh-login/measured-cutoff preconditions and scoped live evidence                    |

### P2–P5 traceability to approved phase contracts

| Phase              | Spec contract                                                                                                                                                                       | Tasks         | Required evidence                                                                                                                                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P2a collection     | [admin-ai-operations](../specs/2026-12-29-admin-ai-operations-design.md)                                                                                                            | 16 (complete) | Durable deduplicated attempt/group ledger, nullable usage, 90-day TTL, no content, verification record in its plan                                                                                                                 |
| P2b reports/quotas | [admin-ai-operations](../specs/2026-12-29-admin-ai-operations-design.md)                                                                                                            | 17–18         | Versioned USD estimates, reconciled logical groups, daily atomic quota, report-only default, fail-closed enforce, Free 50 / 100,000,000 bytes and Pro 500 / 5,000,000,000 bytes configured manual entitlements independent of role |
| P3 monitoring      | [admin-monitoring](../specs/2026-12-29-admin-monitoring-design.md)                                                                                                                  | 19–20         | 60s cadence, 180s stale, 7-day retention/read cutoff, bounded 2s/10s checks, unknown never healthy, passive connectors, default-off probes, 200 `PROBES_DISABLED`                                                                  |
| P4 controls        | [admin-platform-controls](../specs/2026-12-29-admin-platform-controls-design.md), [admin-console §9](../specs/2026-12-28-admin-console-design.md#9-p4--admin-managed-system-skills) | 21–23         | ALL/FREE/PRO announcements with exclusive end and server resolver; suggested-replies enabled/max 1..4 controls with deterministic group rollout and fail-closed fallback; default-off skills import/cutover and DB-only generation |
| P5 delegation      | [admin-delegation](../specs/2026-12-29-admin-delegation-design.md)                                                                                                                  | 24            | Closed 19-capability deny-by-default matrix, explicit recovery migration only, no escalation, immediate authority recheck, no capability-blind rollback                                                                            |
| P5 support         | [admin-support](../specs/2026-12-29-admin-support-design.md)                                                                                                                        | 25            | Deny-all default, owner-granted exact 15-minute diagnostic-only consent for one named staff member, live revocation/denial, no content or session minting                                                                          |
| P5 entitlements    | [account-entitlements](../specs/2026-12-29-account-entitlements-design.md)                                                                                                          | 26            | Free/Pro manual assignment independent of role, 50/500 AI and 100,000,000 / 5,000,000,000 byte storage defaults, report-only default, idempotent migration, preservation on downgrade                                              |
