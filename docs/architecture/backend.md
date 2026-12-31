# Backend architecture

Read this for changes in `backend/` or changes to an API or data contract. Orbit's backend runs on Node 22 with Express 5, TypeScript, Mongoose, Zod, and an OpenAI-compatible SDK. The backend is a **modular monolith**: all code lives under `backend/src/`, domain logic is partitioned into domain modules, and a lint-enforced DAG keeps modules from importing each other in cycles.

## 1. Directory layout

```text
backend/
├── src/
│   ├── shared/                 # Cross-module foundation, must not import modules
│   │   ├── config/             # env, db, storage, AI/web-push/web-search config
│   │   ├── constants/          # status, priority and date-pattern constants
│   │   ├── errors/             # AppError, errorHandler, guards, definitions/ (data only)
│   │   ├── libs/               # AI client/stream, object storage, vision, web search adapters
│   │   ├── middlewares/        # validate() request parsing
│   │   ├── types/              # paging/response types
│   │   ├── utils/              # date/timezone, paging, serialization helpers
│   │   └── validations/        # shared Zod schemas
│   ├── modules/                # One folder per domain module (see module list)
│   │   └── <name>/
│   │       ├── index.ts        # Public barrel — the only cross-module entry point
│   │       ├── __tests__/      # Module unit/integration tests (colocated)
│   │       └── *.model.ts, *.repository.ts, *.service.ts, *.controller.ts, *.routes.ts, ...
│   ├── workers/
│   │   └── notificationWorker.ts   # Standalone notification generation loop
│   ├── types/orbit/index.d.ts  # Express Request augmentation (req.user, req.requestId, req.validatedBody)
│   ├── app.ts                  # Express app composition, readiness and route mounts
│   ├── server.ts               # Standalone HTTP listener, dotenv, recovery, graceful shutdown
│   └── bootstrap.ts            # Composition root: wireModules() port/hook injection
├── scripts/                    # Operational/smoke scripts and the ESLint boundaries resolver
└── test/                       # Cross-module tests, fixtures and helpers
```

### Modules

| Module | Responsibility |
| --- | --- |
| `users` | Account storage and access state (`role`, `status`, `sessionVersion`, `accessRevision`, normalized search keys), safe account projections and counts, password hashing, queries, the idempotent access migration, and user created/deleted lifecycle hooks. The legacy `/api/users` CRUD router is retired and returns uniform `410` to authenticated active ADMIN. |
| `auth` | Registration/login, JWT access and refresh rotation, `protect`/`authorize` middleware, and the `InvalidatedToken` store. |
| `categories` | Category CRUD, default-category seeding, `Uncategorized` protection, and task reassignment on category deletion. |
| `projects` | Project CRUD, project summaries through `ProjectTaskReadPort`, and task unlinking on project deletion. |
| `tasks` | Task CRUD, task/workspace command services with receipts, ownership-scoped queries, and task statistics aggregation. |
| `stats` | Read-only statistics derived from tasks (summary and completed-tasks-by-date) honoring the `timeZone` contract. |
| `notifications` | Notification persistence and API, push subscriptions, generation service, and the worker loop. |
| `attachments` | Attachment upload/storage, metadata queries, authorized document extraction and search, image/vision analysis, and conversation lookup via port. |
| `skills` | Developer skill registry/loading, personal skills, draft lifecycle, template catalog, and the skill-chat port. |
| `a2ui` | Interactive UI surfaces, forms, workspace views, task proposals/actions, and the a2ui-chat port. |
| `chat` | AI chat conversations, streaming runs and recovery, agent loop, reply presentation, and adapters into a2ui/skills/attachments. |
| `mcp` | MCP transport/server, tools, resources, routes, write receipts, and the active USER/ADMIN personal MCP access policy (token scopes, ownership and before-write session checks still apply). |
| `integrations` | Per-user external OAuth connectors (Gmail, Outlook Mail, Microsoft Teams): PKCE OAuth flow, encrypted token vault, in-process read-only MCP drivers, and the `McpConnectorHub` federation layer consumed by `chat`. |
| `admin` | Restricted `/api/admin` console API: account lookup, overview aggregates, read-only audit history, and transactional access actions with immutable audit metadata. Private, no-store, allowlisted responses; consumes public module exports only (`shared`, `users`, `auth`, `categories`, `projects`, `tasks`). |
| `usage` | Durable, content-free AI usage attempt ledger (`ai_usage_attempts`, 90-day TTL). |

### Public barrel contract

- `src/modules/<name>/index.ts` is the **only** cross-module entry point. Modules import each other exclusively through `../<other>/index.js`.
- Raw Mongoose models (`*.model.ts`) and repositories (`*.repository.ts`) are never exported cross-module. A module that needs another module's persistence exposes a service/query function or a port from its barrel instead (see §4).
- Internal files (`*.repository.ts`, `*.model.ts`, `*.routes.ts`, controllers, services, validations) are module-private and must not be imported by another module.
- For [document tools](../agent-chat-architecture.md#on-demand-document-reading-and-search), `chat` (L5) owns discovery, policy, progress and history. Through `attachments/index.js`, `attachments` (L4) reauthorizes each ID, keeps storage keys private and shares extraction and pagination between reads and searches. Only one document is cached per live turn; switches, failure, cancellation and turn exit release it.
- Local PDF.js parsing runs in a terminable worker (one active parser per turn, 128 MiB old-generation heap, 1,000 pages per file, 1,000,000 extracted code points per page). Cancellation and timeout stop storage streams and parsing. No rendering, external resource fetching or vision fallback.
- Module tests live beside the code in `src/modules/<name>/__tests__/`; cross-module tests (app composition, readiness, command integration, boundary lint) live in `backend/test/`, with shared helpers in `backend/test/helpers/` and fixtures in `backend/test/fixtures/`.
- `shared/` is acyclic foundation code: it may import only `shared/` and never a module or `app`.

## 2. Request flow

```text
routes -> middleware and Zod validation -> controllers -> services -> repositories -> Mongoose models
```

| Layer (per module) | Responsibility |
| --- | --- |
| `*.routes.ts` | Compose `protect`, `authorize` where applicable, `validate(...)`, and the controller. |
| `src/shared/middlewares/validate.ts` and module `*.validation.ts` | Authenticate requests and parse request input. Use `req.validatedBody` for validated JSON. Request type augmentation lives in [`src/types/orbit/index.d.ts`](../../backend/src/types/orbit/index.d.ts). `protect`/`authorize` live in the auth module ([`auth.middleware.ts`](../../backend/src/modules/auth/auth.middleware.ts)). |
| Module controllers | Translate HTTP input and output and forward failures to the central error handler. |
| Module services (`*Service.ts`, `*.service.ts`) | Own business rules, resource authorization, orchestration, and stats updates. |
| Module repositories | Own Mongoose queries, population, aggregation, and persistence. |
| Module models (`*.model.ts`) | Define stored fields, indexes, and existing persistence hooks. |

Backend TypeScript uses NodeNext ESM. Use the `.js` extension for relative imports that resolve to `.ts` sources.

## 3. Dependency DAG

Module dependencies are acyclic and layered. A module may import only from layers at or below its own, plus files inside its own module (always through its own relative files; other modules only through `index.ts`).

| Layer | Element type(s) | Members | May import (modules) |
| --- | --- | --- | --- |
| L0 | `shared` | `src/shared/**` | `shared` only |
| L1 | `module-users` | `users` | `shared`, `users` |
| L2 | `module-auth`, `module-layer2` | `auth`; `categories`, `projects` | `auth`: `shared`, `users`, `auth`. `categories`/`projects`: `shared`, `users`, `auth`, same module only (`categories` and `projects` cannot import each other) |
| L3 | `module-tasks` | `tasks` | `shared`, `users`, `auth`, `categories`, `projects`, `tasks` |
| L3 | admin boundary element | `admin` | `shared`, `users`, `auth`, `categories`, `projects`, `tasks`, same module only (no reverse imports from other modules into `admin`) |
| L4 | `module-layer4` | `stats`, `notifications`, `attachments`, `skills`, `a2ui`, `integrations` | `shared`, `users`, `auth`, `categories`, `projects`, `tasks`, same layer-4 module only |
| L5 | `module-layer5` | `chat` | `shared`, `users`, `auth`, `categories`, `projects`, `tasks`, all L4 modules, `chat`, `mcp` |
| L6 | `module-mcp` | `mcp` | `shared`, `users`, `auth`, `categories`, `projects`, `tasks`, all L4 modules, `mcp` |
| Composition | `app` | `src/app.ts`, `src/server.ts`, `src/bootstrap.ts`, `src/workers/**`, `src/types/**` | everything (`shared`, `app`, and every module) |

`app`/composition-root code is the only place allowed to import every module and to pass cross-cutting middleware or wire ports. `mcp` is intentionally a leaf (it never imports `chat`); `chat` may import `mcp` for MCP tool/context construction.

Because the graph is a strict DAG, every module can only reach downward. Where a lower layer must observe or call behavior owned by a higher layer, the lower layer declares an interface/registration point and `bootstrap.ts` injects the higher-layer implementation.

## 4. Port and hook inversion points

All inversion points are wired idempotently by `wireModules()` in [`src/bootstrap.ts`](../../backend/src/bootstrap.ts) (guarded by a `wired` flag). `app.ts` calls it inside `ensureAppReady()` before serving traffic; tests may call the `configure*`/`register*` functions directly.

| Inversion point | Owner (declares) | Implementation (injected) | Why inversion is needed |
| --- | --- | --- | --- |
| `createUserRouter({ protect, authorize })` | `users` (`user.routes.ts`) | `auth`'s `protect`/`authorize` | `users` (L1) cannot import `auth` (L2); `app.ts` passes auth's middleware into the factory. The legacy routes are retired behind `protect`, `authorize("ADMIN")` and a uniform `410`; self-service lives in `auth`. |
| `registerUserCreatedHook(createDefaultCategories)` | `users` (`user.hooks.ts`) | `categories` (`createDefaultCategories`) | `users` (L1) cannot import `categories` (L2). The user model's post-save hook invokes registered hooks. |
| `registerUserDeletedHook(cleanupAgentDraftsForUser)` | `users` (`user.hooks.ts`) | `skills` (`cleanupAgentDraftsForUser`) | `users` (L1) cannot import `skills` (L4). `user.repository.deleteById` runs hooks inside the delete transaction. |
| `registerUserDeletedHook(cleanupIntegrationsForUser)` | `users` (`user.hooks.ts`) | `integrations` (`cleanupIntegrationsForUser`) | `users` (L1) cannot import `integrations` (L4). Deletes the user's `ExternalConnection` and `OAuthAttempt` records inside the same delete transaction. |
| `ProjectTaskReadPort` / `projectTaskReadAdapter` | `projects` (`project.ports.ts`) | `tasks` (`projectTaskReadAdapter` in `task.queries.ts`) | `projects` (L2) cannot import `tasks` (L3); project summaries and completion eligibility need task aggregates. |
| `A2uiChatPort` / `a2uiChatAdapter` | `a2ui` (`a2ui.ports.ts`) | `chat` (`a2uiChatAdapter.ts`) | `a2ui` (L4) cannot import `chat` (L5); UI actions need conversation/turn/surface persistence. |
| `SkillChatPort` / `skillChatAdapter` | `skills` (`skill.ports.ts`) | `chat` (`skillChatAdapter.ts`) | `skills` (L4) cannot import `chat` (L5); drafts open chat conversations and check active turns. |
| `AttachmentConversationPort` / `attachmentConversationAdapter` | `attachments` (`attachment.ports.ts`) | `chat` (`attachmentConversationAdapter.ts`) | `attachments` (L4) cannot import `chat` (L5); attachment endpoints validate conversation ownership. |

Each port exposes a typed interface plus `configure<Port>()`/`get<Port>()` helpers; the getter throws when the composition root has not wired it, so a missing wiring fails at first use rather than silently degrading.

## 5. Error architecture

- **Definitions are data only.** Error groups (`{ code, message, statusCode }` objects typed by [`ErrorDefinition`](../../backend/src/shared/errors/ErrorDefinition.ts)) live in [`src/shared/errors/definitions/`](../../backend/src/shared/errors/definitions/) (with A2UI groups under `definitions/A2UI/`). `commonErrors.ts` holds `COMMON_ERROR`; all other groups live in `definitions/`.
- **Module re-export pattern.** Each module ships `<name>.errors.ts` that re-exports its group from `shared/errors/definitions/` (for example `src/modules/tasks/task.errors.ts` re-exports `TASK_ERROR`). Module code imports the group from its local `*.errors.ts` file; the barrel exposes the group for consumers.
- **Registry.** [`src/shared/errors/errorCodes.ts`](../../backend/src/shared/errors/errorCodes.ts) aggregates every group in `ERROR_DEFINITION_GROUPS` (`as const satisfies Record<string, Record<string, ErrorDefinition>>`) and re-exports the groups. Add a new group to both the registry and its module re-export.
- **Handling.** Expected failures throw [`AppError`](../../backend/src/shared/errors/AppError.ts). [`errorHandler`](../../backend/src/shared/errors/errorHandler.ts) normalizes unknown errors before responding with `{ code, message, details? }`:
  - `AppError` passes through; `ZodError` and Mongoose `ValidationError` map to `INVALID_PAYLOAD` with `details`; Mongoose `CastError` maps to `INVALID_OBJECT_ID`.
  - Duplicate key `11000` maps to `DUPLICATE_RESOURCE`; malformed JSON, payload-too-large (`413`/`entity.too.large`), and `MulterError` have explicit mappings.
  - JWT guards map `jwt.TokenExpiredError` and `jwt.JsonWebTokenError` to `AUTH_ERROR.TOKEN_EXPIRED`/`TOKEN_INVALID`; OpenAI timeouts/API errors map to `AI_ERROR`; remaining Mongoose/Mongo errors map to `DATABASE_ERROR`; everything else to `UNCATEGORIZED_EXCEPTION`.
  - 5xx and errors with a `cause` are logged with `requestId` via `requestContext`; response headers already sent are delegated to Express.
- **Guards.** Reusable predicates (`hasErrorCode`, `isMalformedJsonError`, `isMongooseError`, `mapDatabaseError`) live in [`errorGuards.ts`](../../backend/src/shared/errors/errorGuards.ts). Middleware also includes `notFoundHandler` and `requestContext`.

## 6. ESLint boundary enforcement

[`backend/eslint.config.js`](../../backend/eslint.config.js) enables `eslint-plugin-boundaries` for `src/**/*.ts` (the config file and the resolver are ignored as non-TS).

- **Element types:** `shared` (`src/shared/**`), `app` (`src/*.ts`, `src/workers/**`, `src/types/**`), `module-users`, `module-auth`, `module-layer2` (`categories|projects`), `module-tasks`, a dedicated admin element (`admin`), `module-layer4` (`stats|notifications|attachments|skills|a2ui|integrations|usage`), `module-layer5` (`chat`), `module-mcp`. Each module element captures `moduleName` for same-module allowances.
- **`boundaries/entry-point`:** default `disallow`; `shared` and `app` may import any file; a module may import any file in its **own** module; all cross-module imports must land on `index.{ts,js}`.
- **`boundaries/element-types`:** default `disallow`, with the DAG matrix from §3 (self, lower layers and — for `chat`/`app` — `mcp` are allowed; `admin` may import only `shared`, `users`, `auth`, `categories`, `projects`, `tasks` and itself; `shared` only imports `shared`; reverse edges such as `projects -> tasks` or `a2ui -> chat` are errors).
- **Test exemption:** `src/modules/**/__tests__/**/*.ts` turns off `boundaries/entry-point` and `boundaries/element-types`, because module tests are integration harnesses that exercise app/bootstrap and cross-module fixtures. Production module source still follows the boundaries, and `backend/test/` is outside the `src/**/*.ts` boundaries scope.
- **NodeNext resolver:** [`backend/scripts/eslint-boundaries-resolver.cjs`](../../backend/scripts/eslint-boundaries-resolver.cjs) is registered via `settings["import/resolver"]`. The plugin resolves every import to a path on disk before classifying it; the default resolver cannot map NodeNext `.js` specifiers to on-disk `.ts` sources, and unresolved imports are silently skipped. The custom resolver maps `.js`/`.mjs` to `.ts`/`.tsx`, resolves `package.json` `main`, and falls back to `index.{ts,js}`.
- **Regression suite:** [`backend/test/moduleBoundaries.test.ts`](../../backend/test/moduleBoundaries.test.ts) lints synthetic snippets (creating scratch target files so unresolved imports are not silently skipped) and asserts that deep cross-module imports are blocked, allowed `index.js` imports in the DAG direction pass, `shared/` cannot import modules, and reverse DAG edges (`projects -> tasks`, `a2ui -> chat`) are rejected.

## 7. Runtime entrypoints and mounts

- [`src/server.ts`](../../backend/src/server.ts) loads dotenv, reads MCP config, validates server configuration, and — unless `VERCEL` is set — calls `ensureAppReady()`, recovers interrupted chat runs (`recoverInterruptedRuns(instanceId)`), starts listening, and handles `SIGTERM`/`SIGINT` by closing the server and draining `chatRunService.shutdown(10_000)`.
- [`src/app.ts`](../../backend/src/app.ts) exports the Express app and memoized `ensureAppReady()`. Readiness validates config, runs `wireModules()`, loads the skill registry (`getSkillRegistry()`), and connects MongoDB; a failed attempt clears the promise so the next request retries. `/healthz` returns `{ ok: true }` or `503 SERVICE_UNAVAILABLE`, and a readiness middleware guards every route after it.
- Route mounts: `/mcp` is mounted first (before CORS/body parsing) via `createMcpRouter(readMcpConfig(process.env), ensureAppReady)` and has its own transport/access policy. REST routes mount under `/api/auth`, `/api/users` (retired legacy router via `createUserRouter({ protect, authorize })`, uniform `410` for authenticated active ADMIN), `/api/admin` (via `protect` + `authorize("ADMIN")`, private no-store responses), `/api/categories`, `/api/projects`, `/api/tasks`, `/api/ai`, `/api/stats`, `/api/notifications`, and `/api/integrations`, followed by `notFoundHandler` and `errorHandler`.
- `/api/admin` exposes `GET /overview`, `GET /users`, `GET /users/:id`, `POST /users/:id/actions` and `GET /audit`. Reads require an active ADMIN session and the route's live read capability; mutations require the route's live manage capability, rechecked within transactional changes, and otherwise return `403` without writing. `ADMIN` alone grants no capabilities; explicit grants/recovery bootstrap control access. Responses contain only allowlisted account metadata, counts and audit fields — never personal content. The legacy `/api/users` methods (`POST/GET /api/users`, `GET/PUT/DELETE /api/users/:id`, plus the removed `PUT /api/users/:id/change-password`) return `410` to authenticated active ADMIN, `403` to non-admins and `401` to missing/invalid sessions; the Postman collection documents the replacement mapping.
- Account access migration: from `backend/`, run `pnpm exec tsx scripts/migrate-admin-access.ts`. It idempotently backfills missing access fields, initializes the `account-access` guard and indexes, reports counts without exposing content, and exits nonzero without an active admin or transaction support.
- `/api/integrations` is the `integrations` module router (`Cache-Control: no-store`). It exposes provider configuration and connections (`GET /`), OAuth start/callback (`POST /:provider/connect`, public `GET /:provider/callback`), per-service toggles (`PATCH /:connectionId/services`), connection test (`POST /:connectionId/test`), and disconnect (`DELETE /:connectionId`). Every non-callback route requires `protect` and enforces per-user ownership. The public callback completes the PKCE exchange, upserts the encrypted `ExternalConnection`, and redirects to the allowlisted Settings `returnPath` with `integrationStatus`/`provider` query parameters.
- `/api/ai` is a single flat router that sets `Cache-Control: no-store` and then mounts module routers in order: `attachmentRouter` -> `skillRouter` -> `chatRouter` -> `a2uiRouter`. The order is load-bearing because the routers contribute overlapping `/api/ai` paths; keep it when adding AI routes. The test helper [`backend/test/helpers/aiApiRouter.ts`](../../backend/test/helpers/aiApiRouter.ts) mirrors this composition.
- [`src/workers/notificationWorker.ts`](../../backend/src/workers/notificationWorker.ts) connects MongoDB, initializes notification/push indexes, and runs `runNotificationWorkerLoop` with abort on `SIGTERM`/`SIGINT`.

[`backend/package.json`](../../backend/package.json) scripts (run from `backend/`):

| Script | Command |
| --- | --- |
| `start` | `tsx src/server.ts` |
| `dev` | `MCP_ENABLED=true HOST=127.0.0.1 NODE_ENV=development tsx watch src/server.ts` |
| `notifications:worker` | `tsx src/workers/notificationWorker.ts` |
| `notifications:generate` | `tsx scripts/generate-notifications.ts` |
| `test:chat:integration` | `vitest run src/modules/chat/__tests__/chatStreamRepository.integration.test.ts src/modules/chat/__tests__/chatRunRecovery.integration.test.ts src/modules/chat/__tests__/chatStreamingLifecycle.integration.test.ts src/modules/chat/__tests__/chatStreamingHttp.integration.test.ts` |
| `test:mcp:integration` | `vitest run src/modules/mcp/__tests__/mcp.integration.test.ts` |
| `mcp:smoke` | `tsx scripts/mcp-smoke.ts` |
| `storage:cleanup` / `storage:smoke` | `tsx scripts/cleanup-attachments.ts` / `tsx scripts/storage-smoke.ts` |
| Admin access migration | `pnpm exec tsx scripts/migrate-admin-access.ts` (idempotent; no package script alias) |
| `test` / `lint` / `format:check` / `build` | `vitest run` / `eslint .` / `prettier --check .` / `tsc --noEmit` |

## Domain invariants

- **Task access.** The task model has no direct `userId`. [`task.service.ts`](../../backend/src/modules/tasks/task.service.ts) scopes list/readable queries to a category or project owned by the user. Its REST ownership helper resolves the category owner first and falls back to the project owner. Preserve the check used by the entry point you are editing. Both active roles use the same personal ownership policy; `ADMIN` receives no bypasses in personal REST queries, aggregates, MCP tools, Agent or A2UI paths. Mixed-owner or dangling parent references are rejected on writes and excluded from personal reads until reconciled.
- **Task assignment.** Normal task creation resolves a missing category to the user's `Uncategorized` category. A project is optional. Check ownership on assignment and reject new assignments to completed projects.
- **Category and project lifecycle.** New users receive Work, Personal, Health, and Uncategorized through the User post-save flow. `Uncategorized` is protected against renaming and deletion. Category deletion reassigns affected tasks to the owner's `Uncategorized` category when it exists, otherwise to `null`. Project deletion sets affected tasks' `projectId` to `null`. Preserve the model hooks when changing deletion queries.
- **Statistics.** Tasks are the source of truth. The summary aggregates readable tasks by status, local event day and category. Active overdue and high-priority counts cover all pages. Neither reads nor task commands update legacy Stat documents.
- **Calendar days.** Stats, completed-task detail and today’s deadlines accept an optional IANA `timeZone` query parameter (UTC by default). Daily dates encode the local day key at UTC midnight. Clients send explicit offsets for task times. Unzoned input uses UTC. Day ranges include local midnight up to but excluding the next midnight.
- **Token rotation and sessions.** Access and refresh tokens use separate secrets and carry the account `sessionVersion`. Used refresh tokens are recorded through the [`InvalidatedToken` model](../../backend/src/modules/auth/invalidatedToken.model.ts) and cannot be reused. Session checks load current account status, role and version; a missing, suspended or version-mismatched account session returns terminal `401 AUTH_SESSION_REVOKED`, distinct from refreshable access-token expiry. `LEGACY_SESSION_CUTOFF` is unset by default (unversioned tokens are denied); an explicit UTC ISO 8601 instant permits missing version claims as zero only before that instant and only for stored version zero.
- **Admin access changes.** Every access action (`SUSPEND`, `RESTORE`, `REVOKE_SESSIONS`, `PROMOTE`, `DEMOTE`) runs in a MongoDB transaction that serializes on the shared access guard, rechecks the actor's current session, enforces the last-active-admin invariant, increments `accessRevision` and `sessionVersion`, and inserts one immutable audit record (`admin_audit_events`, 365-day TTL). Stale revisions and invalid transitions return `409`. Audit records contain metadata only — no names, emails, searches, bodies, tokens or credentials.
- **Integration ownership and tokens.** `ExternalConnection` documents are scoped by `userId`; every REST read/mutation checks ownership and public DTOs never project encrypted tokens or raw provider payloads. Tokens are encrypted with AES-256-GCM bound to `orbit:integration:v1:${userId}:${provider}:${purpose}` AAD. V1 connectors are strictly read-only, and `/mcp` never exposes `gmail_*`, `outlook_*`, or `teams_*` tools. Optional OAuth env vars are documented in [local development](../development.md#external-mcp-connectors).

For chat and agent tools, continue with [agent chat architecture](../agent-chat-architecture.md). For runtime settings, see [local development](../development.md).
