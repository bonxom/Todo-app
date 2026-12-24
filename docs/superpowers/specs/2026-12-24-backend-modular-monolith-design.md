# Backend Modular Monolith Refactor Design

**Date:** 2026-12-24
**Status:** Draft for review
**Scope:** `backend/` directory restructuring, module boundaries, dependency inversion for cross-module cycles, and ESLint boundary enforcement.

---

## 1. Context & Goal

Orbit's backend is currently organized by horizontal technical layers at the `backend/` root (`routes/`, `controllers/`, `services/`, `repositories/`, `models/`, `validations/`, `types/`, `error/definitions/`, `config/`, `constants/`, `utils/`). As features grew—especially the AI/Chat/Agent/A2UI stack—single features became fragmented across 8–12 top-level directories (`services/` alone holds ~40 files, and `A2UI/` is duplicated across 8 layer folders), while `mcp/` already evolved as a self-contained vertical module.

**Goal:** Refactor `backend/` into a **Modular Monolith** under `backend/src/` with 12 domain modules and a domain-free `shared/` layer, where:

1. Every domain owns its routes, controllers, services, repositories, models, validations, errors, types, and unit tests in one place.
2. Cross-module imports go exclusively through each module's public barrel (`src/modules/<name>/index.ts`).
3. Module dependencies form a strict directed acyclic graph (DAG), enforced automatically by ESLint.
4. Runtime behavior, HTTP/MCP contracts, MongoDB schemas/indexes, and authorization/ownership invariants remain 100% unchanged.

---

## 2. Non-Goals

- No REST or MCP API contract changes (URLs, HTTP methods, request/response shapes, status codes, error codes).
- No frontend changes.
- No database schema, collection name, or index changes.
- No introduction of an event bus or microservice split; existing Mongoose hooks and in-process calls preserve their synchronous/transactional semantics.
- No feature work or behavioral changes mixed into the structural refactor.

---

## 3. Target Directory Structure

```text
backend/
├── src/
│   ├── app.ts                      # Express app & composition root (mounts routers, wires ports)
│   ├── server.ts                   # Standalone HTTP server + startup recovery + graceful shutdown
│   ├── shared/                     # Domain-free infrastructure & cross-cutting primitives
│   │   ├── config/                 # env, db, storage, webPush, aiReasoning, webSearch
│   │   ├── constants/              # datePatterns, priority, taskStatus, projectStatus
│   │   ├── errors/                 # AppError, ErrorDefinition, errorCodes, errorGuards,
│   │   │                           # errorHandler, notFoundHandler, requestContext, commonErrors
│   │   ├── libs/                   # aiClient, aiProvider, aiStream, visionClient,
│   │   │                           # objectStorage, webSearch (+ IWebSearch type)
│   │   ├── middlewares/            # validate (Zod middleware)
│   │   ├── types/                  # PagingParameter, ResponsePage
│   │   ├── utils/                  # dateTime, pagingUtils, entitySerialization
│   │   └── validations/            # commonValidation, pagingValidation
│   ├── types/
│   │   └── orbit/index.d.ts        # App-level Express Request augmentation (uses modules/users type)
│   ├── modules/
│   │   ├── auth/                   # Flat module + protect/authorize middleware
│   │   ├── users/                  # Flat module
│   │   ├── categories/             # Flat module + default categories initializer
│   │   ├── projects/               # Flat module
│   │   ├── tasks/                  # Flat module + taskCommandService, workspaceCommandService, taskDto
│   │   ├── stats/                  # Flat module
│   │   ├── notifications/          # Sub-grouped: routes/controller, services (crud/generation/push),
│   │   │                           # repos, models, workerLoop
│   │   ├── attachments/            # Flat module + visionService, attachmentFile util
│   │   ├── skills/                 # Sub-grouped: registry, policy, templates/, content/,
│   │   │                           # personalSkills, agentDrafts
│   │   ├── a2ui/                   # Sub-grouped: proposals/, surfaces/, actions/, config/,
│   │   │                           # validations/, types/, errors/
│   │   ├── chat/                   # Sub-grouped: conversations/, streaming/, agent/, reply/,
│   │   │                           # config/, constants/, utils/, validations/, types/, errors/
│   │   └── mcp/                    # Existing modular structure moved here + standardized index.ts
│   └── workers/
│       └── notificationWorker.ts   # Standalone worker CLI entrypoint
├── scripts/                        # Dev/ops CLI scripts (updated imports -> ../src/...)
├── test/                           # App-level & cross-module integration tests, fixtures, helpers
├── package.json
├── tsconfig.json
└── eslint.config.js
```

### Internal Layout Conventions

- **Flat modules** (`auth`, `users`, `categories`, `projects`, `tasks`, `stats`, `attachments`): keep files flat inside `src/modules/<name>/` using consistent suffixes:
  - `<name>.routes.ts`, `<name>.controller.ts`, `<name>.service.ts`, `<name>.repository.ts`, `<name>.model.ts`, `<name>.validation.ts`, `<name>.errors.ts`, `<name>.types.ts`, `index.ts`.
  - Unit tests colocated in `__tests__/` or `*.test.ts` inside the module.
- **Sub-feature modules** (`notifications`, `skills`, `a2ui`, `chat`, `mcp`): group internal files by sub-capability rather than repeating 8 horizontal layer folders.
- **NodeNext ESM:** All relative imports continue using explicit `.js` extensions resolving to `.ts` sources.

---

## 4. Module Ownership Mapping

| Target Location | Existing Sources Consolidated |
| --- | --- |
| `src/shared/config/` | `config/{env,db,storage,webPush,aiReasoning,webSearch}.ts` + tests |
| `src/shared/constants/` | `constants/{datePatterns,priority,projectStatus,taskStatus}.ts` |
| `src/shared/errors/` | `error/{AppError,ErrorDefinition,errorCodes,errorGuards,errorHandler,notFoundHandler,requestContext,index}.ts`, `error/definitions/commonErrors.ts` + tests |
| `src/shared/libs/` | `libs/{aiClient,aiProvider,aiStream,visionClient,objectStorage}.ts`, `services/webSearchService.ts`, `types/IWebSearch.ts` + tests |
| `src/shared/middlewares/` | `middlewares/validate.ts` |
| `src/shared/types/` | `types/{PagingParameter,ResponsePage}.ts` |
| `src/shared/utils/` | `utils/{dateTime,pagingUtils,entitySerialization}.ts` |
| `src/shared/validations/` | `validations/{commonValidation,pagingValidation}.ts` |
| `src/types/orbit/` | `types/orbit/index.d.ts` (app-level Express `Request` augmentation importing `type { IUserDocument }` from `../../modules/users/index.js`) |
| `src/modules/users/` | `routes/userRoute.ts`, `controllers/userController.ts`, `services/userService.ts`, `repositories/userRepository.ts`, `models/User.ts`, `validations/userValidation.ts`, `types/IUser.ts`, `error/definitions/userErrors.ts` |
| `src/modules/auth/` | `routes/authRoute.ts`, `controllers/authController.ts`, `services/authService.ts`, `middlewares/auth.ts` (`protect`, `authorize`), `repositories/invalidatedTokenRepository.ts`, `models/InvalidatedToken.ts`, `validations/authValidation.ts`, `types/IInvalidatedToken.ts`, `error/definitions/authErrors.ts` |
| `src/modules/categories/` | `routes/categoryRoute.ts`, `controllers/categoryController.ts`, `services/categoryService.ts`, `repositories/categoryRepository.ts`, `models/Category.ts`, `config/initialize.ts`, `validations/categoryValidation.ts`, `types/ICategory.ts`, `error/definitions/categoryErrors.ts` |
| `src/modules/projects/` | `routes/projectRoute.ts`, `controllers/projectController.ts`, `services/projectService.ts`, `repositories/projectRepository.ts`, `models/Project.ts`, `validations/projectValidation.ts`, `types/IProject.ts`, `error/definitions/projectErrors.ts` |
| `src/modules/tasks/` | `routes/taskRoute.ts`, `controllers/taskController.ts`, `services/{taskService,taskCommandService,workspaceCommandService}.ts`, `repositories/{taskRepository,taskCommandRepository}.ts`, `models/Task.ts`, `validations/{taskValidation,taskCommandValidation,taskDtoValidation,workspaceValidation}.ts`, `utils/taskDto.ts`, `types/{ITask,ITaskCommand}.ts`, `error/definitions/taskErrors.ts` |
| `src/modules/stats/` | `routes/statRoute.ts`, `controllers/statController.ts`, `services/statService.ts`, `repositories/statRepository.ts`, `models/Stat.ts`, `validations/statValidation.ts`, `types/IStat.ts` |
| `src/modules/notifications/` | `routes/notificationRoute.ts`, `controllers/notificationController.ts`, `services/{notificationService,notificationGenerationService,pushDispatchService}.ts`, `repositories/{notificationRepository,notificationTaskRepository}.ts`, `repositories/pushSubscriptionRepository.ts`, `models/{Notification,PushSubscription}.ts`, `validations/notificationValidation.ts`, `types/{INotification,IPushSubscription}.ts`, `error/definitions/notificationErrors.ts`, `workers/notificationWorkerLoop.ts` |
| `src/modules/attachments/` | `routes/attachmentRoutes.ts`, `controllers/attachmentController.ts`, `services/{attachmentService,attachmentVisionService}.ts`, `repositories/attachmentRepository.ts`, `models/Attachment.ts`, `utils/attachmentFile.ts`, `types/IAttachment.ts`, `error/definitions/attachmentErrors.ts` |
| `src/modules/skills/` | `skills/**`, `routes/{skillRoutes,agentDraftRoutes}.ts`, `controllers/skillController.ts`, `services/{personalSkillService,agentSkillService,agentPersonalSkillService,agentDraftService}.ts`, `repositories/userSkillRepository.ts`, `models/{UserSkill,UserSkillQuota,AgentDraft}.ts`, `validations/{skillValidation,agentDraftValidation}.ts`, `types/IUserSkill.ts`, `error/definitions/skillErrors.ts` |
| `src/modules/a2ui/` | `controllers/A2UI/**`, `services/A2UI/**`, `repositories/A2UI/**`, `models/A2UI/**`, `validations/A2UI/**`, `types/A2UI/**`, `config/A2UI/**`, `error/definitions/A2UI/**` |
| `src/modules/chat/` | `routes/aiRoutes.ts` (chat/conversation/turn routes only), `controllers/{aiController,chatStreamController}.ts`, `services/{aiService,agentService,agentInteractionService,agentSuggestedReplyService,agentUiService,agentVisionService,agentWorkspaceService,chatEventStreamService,chatRunRecoveryService,chatRunService,chatStreamBus,conversationContextService,conversationService,conversationTurnService,durableChatEventWriter,interactionAnswerService,replyBuilder,replyPresentationService,replySurfaceUpdateService,replyTransferService}.ts`, `repositories/{conversationRepository,chatTurnRepository,chatStreamRepository}.ts`, `models/{Conversation,ChatTurn,ChatTurnEvent,ChatRunSlot}.ts`, `validations/{aiValidation,agentValidation,chatStreamValidation,pageContext,replyValidation,replyTransferValidation,suggestedReplyValidation}.ts`, `utils/{agentActivity,agentBudget,agentMessages,agentProviderMessages,agentProviderResponse,agentTimeContext,conversationView,dsmlParser,interruptedReply}.ts`, `config/suggestedReplies.ts`, `constants/agent.ts`, `types/{IAgent,IAgentActivity,IAgentTimeContext,IChatStream,IChatTurn,IReplyBlock,ISuggestedReplies}.ts`, `error/definitions/aiErrors.ts` |
| `src/modules/mcp/` | `mcp/**`, `error/mcpErrorHandler.ts`, `error/definitions/mcpErrors.ts` |

---

## 5. Public API Contract, Dependency Graph & Breaking Cycles

### 5.1 Public API Rules (`src/modules/<name>/index.ts`)

Each module's `index.ts` is the **sole entry point** for other modules and `app.ts`:

- **Exported:** Express `router` (or router factory when middleware/ports are injected), domain services / read-query facades, public DTOs/types, shared Zod schemas where needed, and domain error definitions.
- **Never exported:** Raw Mongoose models (`*.model.ts`) and raw repository internals (`*.repository.ts`). External modules must call typed service or read-query functions exposed via `index.ts`.
- **Flat route mounting in `src/app.ts`:** Instead of `chat` mounting `attachments`, `skills`, and `a2ui` routers (as `routes/aiRoutes.ts` currently does), `src/app.ts` mounts all `/api/ai` sub-routers directly in the exact existing order (preserving `Cache-Control: no-store` and identical URL paths).

### 5.2 Layered Dependency Graph (DAG)

```text
Layer 0: src/shared/                               (zero imports from modules/)
Layer 1: users                                     (depends on: shared)
Layer 2: auth, categories, projects                (depends on: shared, users; auth middleware exported to Layer 2+ via composition)
Layer 3: tasks                                     (depends on: shared, users, auth, categories, projects)
Layer 4: stats, notifications, attachments,        (depends on: shared, users, auth, categories, projects, tasks)
         skills, a2ui
Layer 5: chat, mcp                                 (depends on: shared + Layers 1–4)
Composition Root: src/app.ts, src/server.ts,       (wires modules, hooks, and ports)
                  src/workers/notificationWorker.ts
```

### 5.3 Resolving Existing Cross-Module Cycles

Five concrete coupling points exist today and are broken cleanly without changing runtime semantics:

1. **`users ↔ auth` (auth middleware vs user lookup):**
   - `protect` and `authorize` live in `src/modules/auth/auth.middleware.ts` (calling `users` public lookup `findUserByIdForAuth`) so `shared/` remains domain-free.
   - `users` exports `createUserRouter({ protect, authorize })` instead of importing from `auth`. `src/app.ts` wires `{ protect, authorize }` from `modules/auth/index.js` into `createUserRouter`.
2. **`User` model post-save hook → `categories` (`createDefaultCategories`):**
   - `users` exposes `registerUserCreatedHook(fn)` (called once during app/test bootstrap in `src/app.ts` with `createDefaultCategories` from `modules/categories/index.js`).
   - `user.model.ts` invokes registered hooks in its existing post-save handler without importing `categories`. Existing behavior (creating Work, Personal, Health, Uncategorized for new users) is preserved identically.
3. **`tasks ↔ projects` (project summary counts & listing tasks by project):**
   - `tasks` depends on `projects` (ownership check, completed-project guard).
   - `projects` accepts an injected read port (`ProjectTaskReadPort`: `summarizeByProjectIds`, `findTasksByProject`) wired in `src/app.ts` using query functions exported from `modules/tasks/index.js`. Neither `projects` nor `tasks` imports the other in a cycle.
4. **`chat ↔ a2ui` (turn generation vs UI/proposal action persistence):**
   - Direction is strictly **`chat → a2ui`**. `chat` imports `a2ui` surface builders, validators, and proposal generation.
   - `a2ui` action services (`uiActionService`, `taskProposalActionService`, `workspaceActionService`, `contextualActionService`, `formActionService`) receive a typed `ChatTurnPort` (read conversation/turn, locate reply surface, persist updated surface/turn state) wired in `src/app.ts` from `modules/chat/index.js`.
   - `a2ui` routes are mounted under `/api/ai` in `src/app.ts` via `createA2uiRouter(ports)`.
5. **`stats` & `notifications` cross-entity Mongo aggregations:**
   - Currently `statRepository.ts` and `notificationTaskRepository.ts` import raw `Task`, `Category`, `Project` models directly.
   - Replace direct model imports with dedicated read-query / aggregation facades exported from `modules/tasks/index.js`, `modules/categories/index.js`, and `modules/projects/index.js` (keeping existing MongoDB `$lookup`/`$group` pipelines and timezone logic intact so performance and query results are identical).

> Note on Mongoose delete hooks: `Category` and `Project` pre/post-delete hooks that update affected `Task` documents use `mongoose.model("Task")` (runtime model registry lookup rather than static cross-module file import), preserving existing deletion invariants without introducing module import cycles.

---

## 6. ESLint Boundary Enforcement

Install `eslint-plugin-boundaries` as a `devDependency` in `backend/package.json` and configure it in `backend/eslint.config.js`:

1. **Element definitions:**
   - `shared`: `src/shared/**`
   - `module-public`: `src/modules/*/index.ts` (captured with `moduleName`)
   - `module-internal`: `src/modules/*/**` (captured with `moduleName`)
   - `app`: `src/{app,server}.ts`, `src/workers/**`, `src/types/**`
2. **Rules (enforced at `error` level in Wave 4):**
   - **No deep cross-module imports (`boundaries/entry-point`):** Any import targeting another module MUST target its `index.ts` (`src/modules/<other>/index.js`). Internal imports within the same module (`${moduleName}`) remain allowed.
   - **No `shared` → `modules` imports (`boundaries/element-types`):** `shared` may only import `shared` (and external packages).
   - **DAG layer direction (`boundaries/element-types`):** Enforce the allowed dependency matrix from Section 5.2 (e.g., `users` cannot import `auth`/`categories`/`projects`/`tasks`; `projects` cannot import `tasks`; `a2ui` cannot import `chat`; `tasks` cannot import `chat`/`mcp`/`stats`/`notifications`).
   - **Tests:** Module-internal tests (`src/modules/<name>/**/*.test.ts`) may import internal files of their own module; cross-module tests in `backend/test/` should import public APIs (`src/modules/*/index.js`, `src/app.js`) except where testing specific startup/recovery harnesses.

---

## 7. Entry Points, Build, Runtime & Deployment Compatibility

- **`backend/package.json`:**
  - `"main": "src/server.ts"`
  - `"start": "tsx src/server.ts"`
  - `"dev": "MCP_ENABLED=true HOST=127.0.0.1 NODE_ENV=development tsx watch src/server.ts"`
  - `"notifications:worker": "tsx src/workers/notificationWorker.ts"`
  - Update `test:chat:integration` and `test:mcp:integration` paths to the new test locations.
- **`backend/tsconfig.json`:**
  - Update `"typeRoots": ["./node_modules/@types", "./src/types"]`.
  - Keep `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, `"strict": true`, `"outDir": "dist"`, `"rootDir": "."`.
- **Docker:** `backend/Dockerfile` executes `pnpm run start`, which automatically picks up `src/server.ts`.
- **Vercel compatibility:** `backend/.vercel/project.json` uses Vercel's Express framework preset, which natively detects `src/app.ts`, `src/server.ts`, and `package.json`'s `"main": "src/server.ts"`. No legacy root `app.ts`/`server.ts` files are left behind.
- **Scripts (`backend/scripts/`):** Keep at `backend/scripts/` and update imports to `../src/modules/.../index.js` and `../src/shared/...`.

---

## 8. Incremental Migration Plan (5 Waves)

Execute in 5 self-contained waves so the repository builds, lints, and passes all tests after every wave:

1. **Wave 0 — Foundation (`src/shared/` & entrypoints):**
   - Move `config`, `constants`, `error`→`errors`, `libs`, `middlewares/validate.ts`, `types`, `utils` (`dateTime`, `pagingUtils`, `entitySerialization`), `validations/{common,paging}Validation.ts`, and `services/webSearchService.ts` into `src/shared/`.
   - Move `app.ts` and `server.ts` into `src/`; update `package.json` and `tsconfig.json`.
   - Install and configure `eslint-plugin-boundaries` (scoped to `src/`).
2. **Wave 1 — Core domain (`users`, `auth`, `categories`, `projects`, `tasks`):**
   - Migrate in dependency order: `users` → `auth` → `categories` → `projects` → `tasks`.
   - Introduce `createUserRouter`, `registerUserCreatedHook`, and `ProjectTaskReadPort` wired in `src/app.ts`.
   - Create `index.ts` for each module; migrate unit tests into their modules.
3. **Wave 2 — Supporting modules (`stats`, `notifications`, `attachments`, `skills`):**
   - Migrate `stats` and `notifications` (+ `src/workers/notificationWorker.ts`), replacing direct model imports with read-query facades from `tasks`/`categories`/`projects`.
   - Migrate `attachments` and `skills` (including `skills/content`, `skills/templates`, personal skills, and `agentDrafts`).
4. **Wave 3 — AI & MCP cluster (`a2ui`, `chat`, `mcp`):**
   - Migrate `a2ui` with `ChatTurnPort` and `createA2uiRouter`.
   - Migrate `chat` (grouped into `conversations/`, `streaming/`, `agent/`, `reply/`, etc.) and wire `ChatTurnPort` + flat `/api/ai` router mounting in `src/app.ts`.
   - Move `mcp/` (+ `mcpErrorHandler`, `mcpErrors`) into `src/modules/mcp/` with standardized `index.ts`.
5. **Wave 4 — Cleanup, Strict Enforcement & Documentation:**
   - Remove emptied legacy top-level layer folders from `backend/`.
   - Verify `eslint-plugin-boundaries` rules are all at `error` with zero warnings/exceptions.
   - Update `backend/scripts/`, `backend/test/`, and `docs/architecture/backend.md` to reflect the new modular architecture.

---

## 9. Acceptance Criteria & Verification

### Acceptance Criteria

1. All backend application code resides in `backend/src/` under `shared/`, `modules/{auth,users,categories,projects,tasks,stats,notifications,attachments,skills,a2ui,chat,mcp}/`, `workers/`, `app.ts`, and `server.ts`. No legacy horizontal layer folders remain at `backend/` root.
2. Every module exposes a clean `index.ts` and does not export raw Mongoose models.
3. `pnpm run lint` enforces `eslint-plugin-boundaries` at `error` level:
   - Adding a deep import from one module into another module's internal file fails lint.
   - Adding an import from `src/shared/` to `src/modules/` fails lint.
   - Adding a reverse-layer import (e.g., `projects` → `tasks` or `a2ui` → `chat`) fails lint.
4. All existing Vitest unit and integration tests pass with zero skipped regressions.
5. `pnpm run build`, `pnpm run lint`, and `pnpm run format:check` pass in `backend/` (and baseline `frontend/` build/lint remain unaffected).
6. End-to-end browser verification via Playwright against the running refactored backend confirms core flows (auth, tasks/projects/categories CRUD, stats, notifications, and AI chat/A2UI) continue working identically.

### Verification Commands (Run After Each Wave & Final Handoff)

```bash
cd backend && pnpm test && pnpm run lint && pnpm run format:check && pnpm run build
```

Plus DB-backed integration suites (`pnpm run test:chat:integration`, `pnpm run test:mcp:integration`) and Playwright browser verification of the affected UI flows upon final completion.
