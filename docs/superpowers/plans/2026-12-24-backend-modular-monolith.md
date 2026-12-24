# Backend Modular Monolith Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor `backend/` from horizontal technical layers at package root into a 12-module Modular Monolith under `backend/src/` with a domain-free `shared/` layer, acyclic module boundaries (`index.ts`), and automated ESLint enforcement.

**Architecture:** All application code moves into `backend/src/` split into `shared/` (domain-free infrastructure), `types/` (app-level Express augmentation), `modules/<name>/` (12 bounded modules exposing public APIs via `index.ts` and never exporting raw Mongoose models), `bootstrap.ts` (idempotent wiring of cross-module ports and hooks), `app.ts`, `server.ts`, and `workers/`. Five existing circular/cross-model couplings are broken via router factories, typed read/turn ports, and hook registration, and `eslint-plugin-boundaries` enforces both public entrypoints and DAG layer direction.

**Tech Stack:** Node 22, Express 5, TypeScript (`NodeNext` ESM with `.js` relative import extensions), Mongoose 9, Zod 4, Vitest 4, ESLint 10 (`eslint-plugin-boundaries`), Prettier 3, pnpm 11.

**Spec:** `docs/superpowers/specs/2026-12-24-backend-modular-monolith-design.md`

## Global Constraints

- Zero REST or MCP API contract changes (URLs, HTTP methods, status codes, payload/response shapes, error codes, `Cache-Control: no-store` on `/api/ai`).
- Zero frontend changes; zero MongoDB schema, collection name, index, or deletion-hook invariant changes.
- All relative TypeScript imports MUST keep explicit `.js` extensions (`NodeNext` ESM).
- Run all backend commands from `backend/` using `pnpm`.
- No raw Mongoose models (`*.model.ts`) or raw repository internals (`*.repository.ts`) exported from any `src/modules/<name>/index.ts`.
- `src/shared/` MUST NEVER import from `src/modules/`.
- After every task, `cd backend && pnpm test && pnpm run build && pnpm run lint && pnpm run format:check` MUST pass.
- Preserve existing authorization and ownership checks (`protect`, `authorize`, task ownership helper, MCP role policy).

---

### Task 1: Create `src/shared/`, `src/types/`, and move entrypoints (`app.ts`, `server.ts`)

**Files:**

- Move to `backend/src/shared/config/`: `config/{env,db,storage,webPush,aiReasoning,webSearch}.ts` and `config/test/{aiReasoning,webSearch}.test.ts` → `backend/src/shared/config/__tests__/`
- Move to `backend/src/shared/constants/`: `constants/{datePatterns,priority,projectStatus,taskStatus}.ts`
- Move to `backend/src/shared/errors/`: `error/{AppError,ErrorDefinition,errorCodes,errorGuards,errorHandler,notFoundHandler,requestContext,index}.ts`, `error/definitions/commonErrors.ts`, and `error/test/{AppError,errorHandler}.test.ts` → `backend/src/shared/errors/__tests__/`
- Move to `backend/src/shared/libs/`: `libs/{aiClient,aiProvider,aiStream,visionClient,objectStorage}.ts`, `services/webSearchService.ts` → `webSearch.ts`, `types/IWebSearch.ts`, and `libs/test/{aiClient,aiStream}.test.ts`, `services/test/{visionClient,webSearchService}.test.ts` → `backend/src/shared/libs/__tests__/`
- Move to `backend/src/shared/middlewares/`: `middlewares/validate.ts`
- Move to `backend/src/shared/types/`: `types/{PagingParameter,ResponsePage}.ts`
- Move to `backend/src/shared/utils/`: `utils/{dateTime,pagingUtils,entitySerialization}.ts`
- Move to `backend/src/shared/validations/`: `validations/{commonValidation,pagingValidation}.ts`
- Move to `backend/src/types/orbit/`: `types/orbit/index.d.ts`
- Move to `backend/src/`: `app.ts`, `server.ts`
- Modify: `backend/tsconfig.json`, `backend/package.json`

**Interfaces:**

- Consumes: Existing legacy modules temporarily from `../routes/*.js`, `../skills/*.js`, `../mcp/*.js`, `../services/*.js` until Waves 1–3 migrate them.
- Produces: Stable `src/shared/{config,constants,errors,libs,middlewares,types,utils,validations}/*` paths, `src/types/orbit/index.d.ts`, `src/app.ts`, `src/server.ts`.

- [ ] **Step 1: Verify clean baseline before moving any files**

Run:
```bash
cd backend && pnpm test && pnpm run build && pnpm run lint && pnpm run format:check
```
Expected: All checks exit 0.

- [ ] **Step 2: Create `src/shared/`, `src/types/`, and move shared files using `git mv`**

Create directories and move files:
```bash
mkdir -p backend/src/shared/{config/__tests__,constants,errors/__tests__,libs/__tests__,middlewares,types,utils,validations} backend/src/types/orbit

git mv backend/config/env.ts backend/config/db.ts backend/config/storage.ts backend/config/webPush.ts backend/config/aiReasoning.ts backend/config/webSearch.ts backend/src/shared/config/
git mv backend/config/test/aiReasoning.test.ts backend/config/test/webSearch.test.ts backend/src/shared/config/__tests__/

git mv backend/constants/datePatterns.ts backend/constants/priority.ts backend/constants/projectStatus.ts backend/constants/taskStatus.ts backend/src/shared/constants/

git mv backend/error/AppError.ts backend/error/ErrorDefinition.ts backend/error/errorCodes.ts backend/error/errorGuards.ts backend/error/errorHandler.ts backend/error/notFoundHandler.ts backend/error/requestContext.ts backend/error/index.ts backend/error/definitions/commonErrors.ts backend/src/shared/errors/
git mv backend/error/test/AppError.test.ts backend/error/test/errorHandler.test.ts backend/src/shared/errors/__tests__/

git mv backend/libs/aiClient.ts backend/libs/aiProvider.ts backend/libs/aiStream.ts backend/libs/visionClient.ts backend/libs/objectStorage.ts backend/src/shared/libs/
git mv backend/services/webSearchService.ts backend/src/shared/libs/webSearch.ts
git mv backend/types/IWebSearch.ts backend/src/shared/libs/IWebSearch.ts
git mv backend/libs/test/aiClient.test.ts backend/libs/test/aiStream.test.ts backend/services/test/visionClient.test.ts backend/services/test/webSearchService.test.ts backend/src/shared/libs/__tests__/

git mv backend/middlewares/validate.ts backend/src/shared/middlewares/
git mv backend/types/PagingParameter.ts backend/types/ResponsePage.ts backend/src/shared/types/
git mv backend/utils/dateTime.ts backend/utils/pagingUtils.ts backend/utils/entitySerialization.ts backend/src/shared/utils/
git mv backend/validations/commonValidation.ts backend/validations/pagingValidation.ts backend/src/shared/validations/

git mv backend/types/orbit/index.d.ts backend/src/types/orbit/index.d.ts
git mv backend/app.ts backend/src/app.ts
git mv backend/server.ts backend/src/server.ts
```

- [ ] **Step 3: Update `backend/tsconfig.json` and `backend/package.json`**

In `backend/tsconfig.json`, update `typeRoots`:
```json
    "typeRoots": ["./node_modules/@types", "./src/types"],
```

In `backend/package.json`, update entry scripts:
```json
  "main": "src/server.ts",
  "scripts": {
    "start": "tsx src/server.ts",
    "dev": "MCP_ENABLED=true HOST=127.0.0.1 NODE_ENV=development tsx watch src/server.ts"
  }
```
(Keep all other existing scripts unchanged until their target files move.)

- [ ] **Step 4: Rewrite relative imports across moved files and remaining consumers**

Update all imports pointing to the moved shared files (including `src/shared/errors/index.ts`, `src/types/orbit/index.d.ts` pointing to `../../../types/IUser.js` until Task 3, `src/app.ts`, `src/server.ts`, `test/app.test.ts`, `test/appReadiness.test.ts`, `scripts/`, and legacy layer folders). Ensure zero files in `src/shared/` import anything outside `src/shared/` or external npm packages.

- [ ] **Step 5: Run full verification**

Run:
```bash
cd backend && pnpm run build && pnpm test && pnpm run lint && pnpm run format:check
```
Expected: All tests, TypeScript check, ESLint, and Prettier pass with 0 errors.

- [ ] **Step 6: Commit Wave 0a**

```bash
git add -A backend/
git commit -m "refactor(backend): move shared infrastructure and entrypoints into src/"
```

---

### Task 2: Install & configure `eslint-plugin-boundaries` with TDD boundary tests

**Files:**

- Modify: `backend/package.json`, `backend/pnpm-lock.yaml`
- Modify: `backend/eslint.config.js`
- Create: `backend/test/moduleBoundaries.test.ts`

**Interfaces:**

- Consumes: `src/shared/**`, `src/modules/**`, `src/{app,server,bootstrap}.ts`, `src/workers/**`, `src/types/**`
- Produces: Automated ESLint rules enforcing public `index.ts` entrypoints, pure `src/shared/`, and strict DAG layer order, backed by a regression test suite proving violations fail lint.

- [ ] **Step 1: Install `eslint-plugin-boundaries`**

Run:
```bash
cd backend && pnpm add -D eslint-plugin-boundaries
```
Expected: `eslint-plugin-boundaries` added to `backend/package.json` `devDependencies` and `backend/pnpm-lock.yaml` updated.

- [ ] **Step 2: Write failing boundary-enforcement test (`backend/test/moduleBoundaries.test.ts`)**

Create `backend/test/moduleBoundaries.test.ts` using ESLint's programmatic `ESLint` API against synthetic in-memory file paths (`lintText`) so tests run fast and deterministically without polluting `src/`:
```ts
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";

const backendRoot = path.resolve(import.meta.dirname, "..");

async function lintSnippet(code: string, relativePath: string) {
  const eslint = new ESLint({ cwd: backendRoot });
  const results = await eslint.lintText(code, {
    filePath: path.join(backendRoot, relativePath),
  });
  return results.flatMap((result) => result.messages);
}

describe("backend module boundaries (ESLint)", () => {
  it("blocks deep cross-module imports into internal files", async () => {
    const messages = await lintSnippet(
      `import { taskRepository } from "../tasks/task.repository.js";\nexport const x = taskRepository;\n`,
      "src/modules/stats/stat.service.ts",
    );
    expect(
      messages.some((m) => m.ruleId === "boundaries/entry-point" && m.severity === 2),
    ).toBe(true);
  });

  it("allows cross-module imports through index.js in allowed DAG direction", async () => {
    const messages = await lintSnippet(
      `import { getUserSummary } from "../users/index.js";\nexport const x = getUserSummary;\n`,
      "src/modules/auth/auth.service.ts",
    );
    expect(
      messages.filter((m) => m.ruleId?.startsWith("boundaries/")),
    ).toHaveLength(0);
  });

  it("blocks shared/ from importing any module", async () => {
    const messages = await lintSnippet(
      `import { userRouter } from "../../modules/users/index.js";\nexport const x = userRouter;\n`,
      "src/shared/utils/badHelper.ts",
    );
    expect(
      messages.some((m) => m.ruleId === "boundaries/element-types" && m.severity === 2),
    ).toBe(true);
  });

  it("blocks reverse DAG imports (projects -> tasks, a2ui -> chat)", async () => {
    const projToTask = await lintSnippet(
      `import { taskService } from "../tasks/index.js";\nexport const x = taskService;\n`,
      "src/modules/projects/project.service.ts",
    );
    expect(
      projToTask.some((m) => m.ruleId === "boundaries/element-types" && m.severity === 2),
    ).toBe(true);

    const a2uiToChat = await lintSnippet(
      `import { chatRunService } from "../chat/index.js";\nexport const x = chatRunService;\n`,
      "src/modules/a2ui/actions/uiActionService.ts",
    );
    expect(
      a2uiToChat.some((m) => m.ruleId === "boundaries/element-types" && m.severity === 2),
    ).toBe(true);
  });
});
```

- [ ] **Step 3: Run the new test to verify it fails (TDD red)**

Run:
```bash
cd backend && pnpm exec vitest run test/moduleBoundaries.test.ts
```
Expected: FAIL — `boundaries/*` rules are not configured yet.

- [ ] **Step 4: Configure `eslint-plugin-boundaries` in `backend/eslint.config.js`**

Add `eslint-plugin-boundaries` to `backend/eslint.config.js` scoped to `src/**/*.ts`:
```js
import boundaries from "eslint-plugin-boundaries";
```
Add this config entry to `defineConfig([...])`:
```js
  {
    files: ["src/**/*.ts"],
    plugins: { boundaries },
    settings: {
      "boundaries/include": ["src/**/*.ts"],
      "boundaries/elements": [
        { type: "shared", pattern: "src/shared/**", mode: "full" },
        { type: "app", pattern: ["src/*.ts", "src/workers/**", "src/types/**"], mode: "full" },
        {
          type: "module-users",
          pattern: "src/modules/users/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-auth",
          pattern: "src/modules/auth/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-layer2",
          pattern: "src/modules/@(categories|projects)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-tasks",
          pattern: "src/modules/tasks/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-layer4",
          pattern: "src/modules/@(stats|notifications|attachments|skills|a2ui)/**",
          mode: "full",
          capture: ["moduleName"],
        },
        {
          type: "module-layer5",
          pattern: "src/modules/@(chat|mcp)/**",
          mode: "full",
          capture: ["moduleName"],
        },
      ],
    },
    rules: {
      "boundaries/entry-point": [
        "error",
        {
          default: "disallow",
          rules: [
            { target: ["shared", "app"], allow: "**" },
            {
              target: [
                ["module-users", { moduleName: "${from.moduleName}" }],
                ["module-auth", { moduleName: "${from.moduleName}" }],
                ["module-layer2", { moduleName: "${from.moduleName}" }],
                ["module-tasks", { moduleName: "${from.moduleName}" }],
                ["module-layer4", { moduleName: "${from.moduleName}" }],
                ["module-layer5", { moduleName: "${from.moduleName}" }],
              ],
              allow: "**",
            },
            {
              target: [
                "module-users",
                "module-auth",
                "module-layer2",
                "module-tasks",
                "module-layer4",
                "module-layer5",
              ],
              allow: "index.{ts,js}",
            },
          ],
        },
      ],
      "boundaries/element-types": [
        "error",
        {
          default: "disallow",
          rules: [
            { from: "shared", allow: ["shared"] },
            { from: "module-users", allow: ["shared", "module-users"] },
            { from: "module-auth", allow: ["shared", "module-users", "module-auth"] },
            {
              from: "module-layer2",
              allow: [
                "shared",
                "module-users",
                "module-auth",
                ["module-layer2", { moduleName: "${from.moduleName}" }],
              ],
            },
            {
              from: "module-tasks",
              allow: ["shared", "module-users", "module-auth", "module-layer2", "module-tasks"],
            },
            {
              from: "module-layer4",
              allow: [
                "shared",
                "module-users",
                "module-auth",
                "module-layer2",
                "module-tasks",
                ["module-layer4", { moduleName: "${from.moduleName}" }],
              ],
            },
            {
              from: "module-layer5",
              allow: [
                "shared",
                "module-users",
                "module-auth",
                "module-layer2",
                "module-tasks",
                "module-layer4",
                ["module-layer5", { moduleName: "${from.moduleName}" }],
              ],
            },
            {
              from: "app",
              allow: [
                "shared",
                "app",
                "module-users",
                "module-auth",
                "module-layer2",
                "module-tasks",
                "module-layer4",
                "module-layer5",
              ],
            },
          ],
        },
      ],
    },
  },
```
Also update the existing `no-control-regex` override to cover both `skills/registry.ts` and `src/modules/skills/registry.ts` during migration.

- [ ] **Step 5: Run boundary test and full checks to verify green**

Run:
```bash
cd backend && pnpm exec vitest run test/moduleBoundaries.test.ts && pnpm run lint && pnpm run format:check
```
Expected: All 4 boundary tests PASS, `pnpm run lint` passes with 0 errors.

- [ ] **Step 6: Commit Wave 0b**

```bash
git add backend/package.json backend/pnpm-lock.yaml backend/eslint.config.js backend/test/moduleBoundaries.test.ts
git commit -m "chore(backend): enforce module boundaries and DAG with eslint-plugin-boundaries"
```

---

### Task 3: Migrate `users` and `auth` modules + break `users ↔ auth` cycle

**Files:**

- Create: `backend/src/modules/users/index.ts`, `backend/src/modules/auth/index.ts`, `backend/src/modules/users/user.hooks.ts`
- Move to `backend/src/modules/users/`: `routes/userRoute.ts` → `user.routes.ts`, `controllers/userController.ts` → `user.controller.ts`, `services/userService.ts` → `user.service.ts`, `repositories/userRepository.ts` → `user.repository.ts`, `models/User.ts` → `user.model.ts`, `validations/userValidation.ts` → `user.validation.ts`, `types/IUser.ts` → `user.types.ts`, `error/definitions/userErrors.ts` → `user.errors.ts`
- Move to `backend/src/modules/auth/`: `routes/authRoute.ts` → `auth.routes.ts`, `controllers/authController.ts` → `auth.controller.ts`, `services/authService.ts` → `auth.service.ts`, `middlewares/auth.ts` → `auth.middleware.ts`, `repositories/invalidatedTokenRepository.ts` → `invalidatedToken.repository.ts`, `models/InvalidatedToken.ts` → `invalidatedToken.model.ts`, `validations/authValidation.ts` → `auth.validation.ts`, `types/IInvalidatedToken.ts` → `auth.types.ts`, `error/definitions/authErrors.ts` → `auth.errors.ts`, `services/test/authService.test.ts` → `__tests__/auth.service.test.ts`
- Create: `backend/src/modules/users/__tests__/user.hooks.test.ts`
- Modify: `backend/src/types/orbit/index.d.ts`, `backend/src/app.ts`, `backend/src/bootstrap.ts` (create)

**Interfaces:**

- Consumes: `src/shared/*`
- Produces:
  - `src/modules/users/index.ts`: `createUserRouter({ protect, authorize })`, `userService`, `userQueries` (`findById`, `findByIdWithoutPassword`, `findByEmail`, `findByEmailWithPassword`, `createUser`, `existsById`, `appendCategoryIds`), `registerUserCreatedHook(hook)`, `USER_ERROR`, types (`IUser`, `IUserDocument`, `IUserModel`).
  - `src/modules/auth/index.ts`: `authRouter`, `authService`, `protect`, `authorize`, `AUTH_ERROR`, types (`IInvalidatedToken`).
  - `src/bootstrap.ts`: idempotent `wireModules()` function called on `src/app.ts` initialization.

- [ ] **Step 1: Write unit test for `registerUserCreatedHook` (`backend/src/modules/users/__tests__/user.hooks.test.ts`)**

```ts
import mongoose from "mongoose";
import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  clearUserCreatedHooks,
  registerUserCreatedHook,
  runUserCreatedHooks,
} from "../user.hooks.js";

describe("user creation hooks", () => {
  beforeEach(() => {
    clearUserCreatedHooks();
  });

  it("invokes registered hooks with userId and email without duplicates", async () => {
    const hook = vi.fn().mockResolvedValue(undefined);
    registerUserCreatedHook(hook);
    registerUserCreatedHook(hook);

    const id = new mongoose.Types.ObjectId();
    await runUserCreatedHooks(id, "test@example.com");

    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith(id, "test@example.com");
  });
});
```

- [ ] **Step 2: Run new test to confirm it fails (TDD red)**

Run:
```bash
cd backend && pnpm exec vitest run src/modules/users/__tests__/user.hooks.test.ts
```
Expected: FAIL — `../user.hooks.js` does not exist.

- [ ] **Step 3: Move `users` and `auth` files and implement `user.hooks.ts`, `createUserRouter`, `userQueries`, and barrels**

1. Create `src/modules/users/user.hooks.ts`:
```ts
import type mongoose from "mongoose";

export type UserCreatedHook = (
  userId: mongoose.Types.ObjectId,
  email: string,
) => Promise<void>;

const hooks = new Set<UserCreatedHook>();

export function registerUserCreatedHook(hook: UserCreatedHook): void {
  hooks.add(hook);
}

export function clearUserCreatedHooks(): void {
  hooks.clear();
}

export async function runUserCreatedHooks(
  userId: mongoose.Types.ObjectId,
  email: string,
): Promise<void> {
  for (const hook of hooks) {
    await hook(userId, email);
  }
}
```
2. Update `src/modules/users/user.model.ts` post-save hook to call `await runUserCreatedHooks(doc._id as mongoose.Types.ObjectId, doc.email);` (removing direct import of `config/initialize.js`).
3. Update `src/modules/users/user.routes.ts` to export:
```ts
export interface UserRouterMiddleware {
  protect: RequestHandler;
  authorize: (...roles: string[]) => RequestHandler;
}

export function createUserRouter({
  protect,
  authorize,
}: UserRouterMiddleware): express.Router {
  const router = express.Router();
  router.post("/", protect, authorize("ADMIN"), validate({ body: createUserSchema }), createUser);
  router.get("/", protect, authorize("ADMIN"), getAllUsers);
  router.get("/:id", protect, authorize("ADMIN"), validate({ params: idParamSchema }), getUserById);
  router.put("/:id", protect, authorize("ADMIN"), validate({ params: idParamSchema, body: updateUserSchema }), updateUser);
  router.delete("/:id", protect, authorize("ADMIN"), validate({ params: idParamSchema }), deleteUser);
  return router;
}
```
4. Update `src/modules/auth/auth.middleware.ts` and `auth.service.ts` to use `userQueries` from `../users/index.js` instead of importing `User` model or `userRepository` directly.
5. Create `src/modules/users/index.ts` and `src/modules/auth/index.ts` (never exporting raw Mongoose models or repositories).
6. Update `src/types/orbit/index.d.ts` to import `type { IUserDocument }` from `../../modules/users/index.js`.
7. Create `src/bootstrap.ts` registering `createDefaultCategories` (from legacy `../config/initialize.js` until Task 4) via `registerUserCreatedHook`, and call `wireModules()` in `src/app.ts` and mount `createUserRouter({ protect, authorize })` + `authRouter`.
8. Update all remaining legacy consumers of `user*`, `auth*`, `middlewares/auth.js`, and `IUser.js` to import from `src/modules/users/index.js` or `src/modules/auth/index.js`.

- [ ] **Step 4: Run tests, build, lint, format**

Run:
```bash
cd backend && pnpm test && pnpm run build && pnpm run lint && pnpm run format:check
```
Expected: All unit/boundary tests, TypeScript check, ESLint (zero boundary errors), and Prettier pass.

- [ ] **Step 5: Commit Task 3**

```bash
git add -A backend/
git commit -m "refactor(backend): migrate users and auth modules with acyclic boundaries"
```

---

### Task 4: Migrate `categories` and `projects` modules + `ProjectTaskReadPort`

**Files:**

- Create: `backend/src/modules/categories/index.ts`, `backend/src/modules/projects/index.ts`, `backend/src/modules/projects/project.ports.ts`, `backend/src/modules/projects/__tests__/project.ports.test.ts`
- Move to `backend/src/modules/categories/`: `routes/categoryRoute.ts` → `category.routes.ts`, `controllers/categoryController.ts` → `category.controller.ts`, `services/categoryService.ts` → `category.service.ts`, `repositories/categoryRepository.ts` → `category.repository.ts`, `models/Category.ts` → `category.model.ts`, `config/initialize.ts` → `defaultCategories.ts`, `validations/categoryValidation.ts` → `category.validation.ts`, `types/ICategory.ts` → `category.types.ts`, `error/definitions/categoryErrors.ts` → `category.errors.ts`
- Move to `backend/src/modules/projects/`: `routes/projectRoute.ts` → `project.routes.ts`, `controllers/projectController.ts` → `project.controller.ts`, `services/projectService.ts` → `project.service.ts`, `repositories/projectRepository.ts` → `project.repository.ts`, `models/Project.ts` → `project.model.ts`, `validations/projectValidation.ts` → `project.validation.ts`, `types/IProject.ts` → `project.types.ts`, `error/definitions/projectErrors.ts` → `project.errors.ts`
- Modify: `backend/src/bootstrap.ts`, `backend/src/app.ts`

**Interfaces:**

- Consumes: `src/shared/*`, `src/modules/users/index.js`, `src/modules/auth/index.js` (`protect`, `authorize`)
- Produces:
  - `src/modules/categories/index.ts`: `categoryRouter`, `categoryService`, `categoryQueries` (`findById`, `findByIdLean`, `findByIds`, `findByUserId`, `findByUserAndName`, `findOwnedCategoryIds`, `findUncategorizedByUser`), `createDefaultCategories`, `CATEGORY_ERROR`, types (`ICategory`, `ICategoryDocument`, `ICategoryModel`).
  - `src/modules/projects/index.ts`: `projectRouter`, `projectService`, `projectQueries` (`findById`, `findByIdLean`, `findByIds`, `findByUserId`, `findOwnedProjectIds`), `configureProjectTaskReadPort(port)`, types (`ProjectTaskReadPort`, `ProjectSummary`, `IProject`, `IProjectDocument`, `IProjectModel`), `PROJECT_ERROR`.

- [ ] **Step 1: Write unit test for `ProjectTaskReadPort` wiring (`backend/src/modules/projects/__tests__/project.ports.test.ts`)**

```ts
import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";
import {
  configureProjectTaskReadPort,
  getProjectTaskReadPort,
  type ProjectTaskReadPort,
} from "../project.ports.js";

describe("ProjectTaskReadPort", () => {
  it("delegates to the configured read port", async () => {
    const port: ProjectTaskReadPort = {
      summarizeByProjectIds: vi.fn().mockResolvedValue(new Map()),
      isProjectCompletionEligible: vi.fn().mockResolvedValue(true),
      findPopulatedByProjectId: vi.fn().mockResolvedValue([]),
    };

    configureProjectTaskReadPort(port);
    const id = new mongoose.Types.ObjectId();

    expect(await getProjectTaskReadPort().isProjectCompletionEligible(id)).toBe(true);
    expect(port.isProjectCompletionEligible).toHaveBeenCalledWith(id);
  });
});
```

- [ ] **Step 2: Run test to verify it fails (TDD red)**

Run:
```bash
cd backend && pnpm exec vitest run src/modules/projects/__tests__/project.ports.test.ts
```
Expected: FAIL — `../project.ports.js` does not exist.

- [ ] **Step 3: Move `categories` and `projects` files, decouple `defaultCategories.ts` and `project.service.ts`**

1. Update `src/modules/categories/defaultCategories.ts` to use `userQueries` from `../users/index.js` instead of importing `User` model directly.
2. Create `src/modules/projects/project.ports.ts` defining `ProjectTaskReadPort`, `configureProjectTaskReadPort`, and `getProjectTaskReadPort` (throwing a clear startup configuration error if invoked before `wireModules()`).
3. Update `src/modules/projects/project.service.ts` to replace all 3 `taskRepository` calls (`computeSummaryMap`, `getCompletionEligibility`, `getProjectTasks`) with `getProjectTaskReadPort().summarizeByProjectIds(...)`, `.isProjectCompletionEligible(...)`, and `.findPopulatedByProjectId(...)`.
4. Update `src/bootstrap.ts` to register `createDefaultCategories` from `./modules/categories/index.js`, and wire `configureProjectTaskReadPort(...)` (pointing to legacy `taskRepository` until Task 5 moves `tasks`).
5. Export clean public facades from `src/modules/categories/index.ts` and `src/modules/projects/index.ts`.
6. Update `src/app.ts` and remaining legacy imports pointing to `category*` and `project*`.

- [ ] **Step 4: Run tests, build, lint, format**

Run:
```bash
cd backend && pnpm test && pnpm run build && pnpm run lint && pnpm run format:check
```
Expected: PASS with 0 boundary errors.

- [ ] **Step 5: Commit Task 4**

```bash
git add -A backend/
git commit -m "refactor(backend): migrate categories and projects modules with ProjectTaskReadPort"
```

---

### Task 5: Migrate `tasks` module (including commands & workspace command orchestrator)

**Files:**

- Create: `backend/src/modules/tasks/index.ts`, `backend/src/modules/tasks/task.queries.ts`
- Move to `backend/src/modules/tasks/`:
  - `routes/taskRoute.ts` → `task.routes.ts`
  - `controllers/taskController.ts` → `task.controller.ts`
  - `services/taskService.ts` → `task.service.ts`
  - `services/taskCommandService.ts` → `taskCommand.service.ts`
  - `services/workspaceCommandService.ts` → `workspaceCommand.service.ts`
  - `repositories/taskRepository.ts` → `task.repository.ts`
  - `repositories/taskCommandRepository.ts` → `taskCommand.repository.ts`
  - `models/Task.ts` → `task.model.ts`
  - `validations/{taskValidation,taskCommandValidation,taskDtoValidation,workspaceValidation}.ts`
  - `utils/taskDto.ts`
  - `types/{ITask,ITaskCommand}.ts`
  - `error/definitions/taskErrors.ts` → `task.errors.ts`
  - Tests: `services/test/{taskService.test.ts,taskService.getAll.test.ts,taskService.getAll.integration.test.ts,taskService.getReadableById.test.ts,taskCommand.test.ts,taskCommand.integration.test.ts,workspaceCommand.integration.test.ts,deadlines.test.ts}`, `validations/test/workspaceValidation.test.ts` → `backend/src/modules/tasks/__tests__/`
- Modify: `backend/src/bootstrap.ts`, `backend/src/app.ts`

**Interfaces:**

- Consumes: `src/shared/*`, `src/modules/{users,auth,categories,projects}/index.js`
- Produces:
  - `src/modules/tasks/index.ts`: `taskRouter`, `taskService`, `taskCommandService`, `TaskCommandError`, `workspaceCommandService`, `taskQueries` (including `projectTaskReadAdapter`, `getReadableTaskScope`, `aggregateStatsSummary`, `findTasksForNotificationWindow`, `findTasksByIds`, `countAndListTasks`), `taskDto` helpers, Zod validation schemas (`taskDtoSchema`, `workspaceBatchInputSchema`, etc.), `TASK_ERROR`, types (`ITask`, `ITaskDocument`, `TaskCommandOutput`, `WorkspaceBatchResult`, etc.).

- [ ] **Step 1: Move `tasks` files and tests into `backend/src/modules/tasks/`**

Use `git mv` for all files listed above.

- [ ] **Step 2: Create `src/modules/tasks/task.queries.ts` and `src/modules/tasks/index.ts`**

Implement `projectTaskReadAdapter: ProjectTaskReadPort` inside `task.queries.ts` (moving the exact Mongo aggregation pipelines for `summarizeByProjectIds`, `isProjectCompletionEligible`, and `findPopulatedByProjectId` into `tasks` where `task.repository.ts` lives) and export read-query facades needed by `stats`, `notifications`, `a2ui`, `chat`, and `mcp`.

- [ ] **Step 3: Wire `projectTaskReadAdapter` in `src/bootstrap.ts` and update consumers**

1. Update `src/bootstrap.ts` to call `configureProjectTaskReadPort(projectTaskReadAdapter)` from `./modules/tasks/index.js`.
2. Update `src/modules/tasks/task.service.ts`, `taskCommand.service.ts`, and `workspaceCommand.service.ts` to import from `../categories/index.js` and `../projects/index.js`.
3. Update `src/app.ts` and remaining legacy imports pointing to `task*` and `workspaceCommand*`.

- [ ] **Step 4: Run full verification**

Run:
```bash
cd backend && pnpm test && pnpm run build && pnpm run lint && pnpm run format:check
```
Expected: All tests, TypeScript check, ESLint (0 boundary errors), and Prettier pass.

- [ ] **Step 5: Commit Task 5**

```bash
git add -A backend/
git commit -m "refactor(backend): migrate tasks module and wire project read adapter"
```

---

### Task 6: Migrate `stats` and `notifications` modules (+ `src/workers/`)

**Files:**

- Create: `backend/src/modules/stats/index.ts`, `backend/src/modules/notifications/index.ts`
- Move to `backend/src/modules/stats/`: `routes/statRoute.ts` → `stat.routes.ts`, `controllers/statController.ts` → `stat.controller.ts`, `services/statService.ts` → `stat.service.ts`, `repositories/statRepository.ts` → `stat.repository.ts`, `models/Stat.ts` → `stat.model.ts`, `validations/statValidation.ts` → `stat.validation.ts`, `types/IStat.ts` → `stat.types.ts`, `services/test/statistics.integration.test.ts` → `__tests__/`
- Move to `backend/src/modules/notifications/`: `routes/notificationRoute.ts` → `notification.routes.ts`, `controllers/notificationController.ts` → `notification.controller.ts`, `services/{notificationService,notificationGenerationService,pushDispatchService}.ts`, `repositories/{notificationRepository,notificationTaskRepository,pushSubscriptionRepository}.ts`, `models/{Notification,PushSubscription}.ts`, `validations/notificationValidation.ts` → `notification.validation.ts`, `types/{INotification,IPushSubscription}.ts`, `error/definitions/notificationErrors.ts` → `notification.errors.ts`, `workers/notificationWorkerLoop.ts`, tests (`services/test/{notificationService,notificationGenerationService,notificationGeneration.integration,pushNotification}.test.ts`, `repositories/test/notificationRepository.integration.test.ts`, `workers/test/notificationWorkerLoop.test.ts`) → `__tests__/`
- Move to `backend/src/workers/`: `workers/notificationWorker.ts`
- Modify: `backend/package.json` (`notifications:worker`), `backend/src/app.ts`, `backend/src/modules/tasks/task.queries.ts` (add stat/notification read queries)

**Interfaces:**

- Consumes: `src/shared/*`, `src/modules/{users,auth,categories,projects,tasks}/index.js`
- Produces:
  - `src/modules/stats/index.ts`: `statRouter`, `statService`, types.
  - `src/modules/notifications/index.ts`: `notificationRouter`, `notificationService`, `notificationGenerationService`, `pushDispatchService`, `runNotificationWorkerLoop`, `NOTIFICATION_ERROR`, types.

- [ ] **Step 1: Move `stats`, `notifications`, and `src/workers/notificationWorker.ts`**

Use `git mv` for all files listed above. Update `backend/package.json` `"notifications:worker": "tsx src/workers/notificationWorker.ts"`.

- [ ] **Step 2: Replace direct `Task`/`Category`/`Project` model imports in `stat.repository.ts` and `notificationTaskRepository.ts`**

Expose dedicated read-only aggregation/query functions from `src/modules/tasks/index.ts` (using `categoryQueries` and `projectQueries` from their respective barrels) so `stats` and `notifications` execute the exact same MongoDB queries and timezone window logic without importing any raw Mongoose models from `tasks`, `categories`, or `projects`.

- [ ] **Step 3: Create barrels and update `src/app.ts`, `test/notifications.test.ts`, and `scripts/generate-notifications.ts`**

Create `src/modules/stats/index.ts` and `src/modules/notifications/index.ts`. Update `src/app.ts` and remaining consumers.

- [ ] **Step 4: Run full verification**

Run:
```bash
cd backend && pnpm test && pnpm run build && pnpm run lint && pnpm run format:check
```
Expected: All unit/integration/boundary tests pass with 0 ESLint boundary errors.

- [ ] **Step 5: Commit Task 6**

```bash
git add -A backend/
git commit -m "refactor(backend): migrate stats and notifications modules with read facades"
```

---

### Task 7: Migrate `attachments` and `skills` modules

**Files:**

- Create: `backend/src/modules/attachments/index.ts`, `backend/src/modules/skills/index.ts`
- Move to `backend/src/modules/attachments/`: `routes/attachmentRoutes.ts` → `attachment.routes.ts`, `controllers/attachmentController.ts` → `attachment.controller.ts`, `services/{attachmentService,attachmentVisionService}.ts`, `repositories/attachmentRepository.ts` → `attachment.repository.ts`, `models/Attachment.ts` → `attachment.model.ts`, `utils/attachmentFile.ts`, `types/IAttachment.ts` → `attachment.types.ts`, `error/definitions/attachmentErrors.ts` → `attachment.errors.ts`, tests (`services/test/{attachmentService,attachments.integration,attachmentVisionService}.test.ts`, `repositories/test/attachmentAnalysis.test.ts`) → `__tests__/`
- Move to `backend/src/modules/skills/`: `skills/{content,templates,policy.ts,registry.ts,types.ts}`, `routes/{skillRoutes,agentDraftRoutes}.ts`, `controllers/skillController.ts`, `services/{personalSkillService,agentSkillService,agentPersonalSkillService,agentDraftService}.ts`, `repositories/userSkillRepository.ts`, `models/{UserSkill,UserSkillQuota,AgentDraft}.ts`, `validations/{skillValidation,agentDraftValidation}.ts`, `types/IUserSkill.ts`, `error/definitions/skillErrors.ts`, tests (`skills/test/*`, `services/test/{personalSkillService,personalSkills.integration,personalSkillsRuntime,agentSkillService,agentPersonalSkillService,agentSkillsRuntime,agentDeveloperSkills.integration,agentDraft.integration}.test.ts`) → `__tests__/`
- Modify: `backend/eslint.config.js` (`no-control-regex` override path → `src/modules/skills/registry.ts`), `backend/src/app.ts`

**Interfaces:**

- Consumes: `src/shared/*`, `src/modules/{users,auth,categories,projects,tasks}/index.js`
- Produces:
  - `src/modules/attachments/index.ts`: `attachmentRouter`, `attachmentService`, `attachmentVisionService`, `attachmentQueries`, `ATTACHMENT_ERROR`, types.
  - `src/modules/skills/index.ts`: `skillRouter`, `getSkillRegistry`, `skillPolicy`, `personalSkillService`, `agentSkillService`, `agentPersonalSkillService`, `agentDraftService`, `SKILL_ERROR`, types.

- [ ] **Step 1: Move `attachments` and `skills` files using `git mv`**

Verify `skills/registry.ts` path resolution to `content/` and `templates/` still resolves relative to `import.meta.dirname` (or `import.meta.url`) inside `src/modules/skills/`.

- [ ] **Step 2: Create `src/modules/attachments/index.ts` and `src/modules/skills/index.ts`**

Export public routers, services, queries, errors, and types (no raw Mongoose models). Note: if `agentDraftService` or `attachmentService` previously depended on any helper inside `conversation*`, replace with a typed parameter or keep conversation lookup in `chat` (Layer 5). Verify with ESLint!

- [ ] **Step 3: Update `eslint.config.js`, `src/app.ts`, and remaining consumers**

Update `getSkillRegistry` import in `src/app.ts` to `./modules/skills/index.js`, and update `routes/aiRoutes.ts`, `mcp/`, and `scripts/` consumers to import via `src/modules/attachments/index.js` and `src/modules/skills/index.js`.

- [ ] **Step 4: Run full verification**

Run:
```bash
cd backend && pnpm test && pnpm run build && pnpm run lint && pnpm run format:check
```
Expected: All tests (including skill registry/templates/policy tests), TypeScript check, ESLint, and Prettier pass.

- [ ] **Step 5: Commit Task 7**

```bash
git add -A backend/
git commit -m "refactor(backend): migrate attachments and skills modules"
```

---

### Task 8: Migrate `a2ui` module + `A2uiChatPort` & `a2uiRouter`

**Files:**

- Create: `backend/src/modules/a2ui/index.ts`, `backend/src/modules/a2ui/a2ui.ports.ts`, `backend/src/modules/a2ui/a2ui.routes.ts`, `backend/src/modules/a2ui/__tests__/a2ui.ports.test.ts`
- Move to `backend/src/modules/a2ui/`:
  - `config/A2UI/**` → `config/`
  - `controllers/A2UI/**` → `controllers/`
  - `services/A2UI/**` → `services/`
  - `repositories/A2UI/**` → `repositories/`
  - `models/A2UI/**` → `models/`
  - `validations/A2UI/**` → `validations/`
  - `types/A2UI/**` → `types/`
  - `error/definitions/A2UI/**` → `errors/`
  - Tests: `controllers/test/{formActionController,uiActionController}.test.ts`, `repositories/test/{taskProposalRepository.integration,uiSurfacePersistence.integration}.test.ts`, `services/test/{contextualAction.integration,contextualUi,formAction.integration,formUi,interactiveUi,taskProposalActions.integration,taskProposalActions,taskProposalCapability,taskProposalGeneration,taskProposalUi,uiAction.integration,uiAction,uiPresentation,uiSurface,workspaceAction.integration,workspaceUi}.test.ts`, `validations/test/{contextualUiValidation,formUiValidation,interactiveUiValidation,taskProposalValidation,uiSurfaceValidation}.test.ts` → `__tests__/`
- Modify: `backend/src/bootstrap.ts`, `backend/src/app.ts`, `backend/routes/aiRoutes.ts`

**Interfaces:**

- Consumes: `src/shared/*`, `src/modules/{users,auth,categories,projects,tasks}/index.js`
- Produces:
  - `src/modules/a2ui/index.ts`: `a2uiRouter` (proposal, surface UI action, and workspace action routes), `configureA2uiChatPort(port)`, `A2uiChatPort`, `uiPresentationService`, `taskProposalGenerationService`, `taskProposalActionService`, `uiActionService`, `workspaceActionService`, `contextualActionService`, `formActionService`, A2UI config/validators/errors/types.

- [ ] **Step 1: Write unit test for `A2uiChatPort` (`backend/src/modules/a2ui/__tests__/a2ui.ports.test.ts`)**

```ts
import { describe, expect, it, vi } from "vitest";
import {
  configureA2uiChatPort,
  getA2uiChatPort,
  type A2uiChatPort,
} from "../a2ui.ports.js";

describe("A2uiChatPort", () => {
  it("stores and returns the configured chat port", async () => {
    const port = {
      findConversationById: vi.fn(),
      findTurnById: vi.fn(),
      findReplySurface: vi.fn(),
      updateTurnReplyBlocks: vi.fn(),
      appendProposalActionEvents: vi.fn(),
      getConversationRunState: vi.fn(),
    } as unknown as A2uiChatPort;

    configureA2uiChatPort(port);
    expect(getA2uiChatPort()).toBe(port);
  });
});
```

- [ ] **Step 2: Run test to verify it fails (TDD red)**

Run:
```bash
cd backend && pnpm exec vitest run src/modules/a2ui/__tests__/a2ui.ports.test.ts
```
Expected: FAIL — `../a2ui.ports.js` does not exist.

- [ ] **Step 3: Move `A2UI` files, implement `a2ui.ports.ts` & `a2ui.routes.ts`, decouple all 4 `a2ui → chat` touchpoints**

1. Move all `A2UI` source & test files into `src/modules/a2ui/`.
2. Define exact `A2uiChatPort` methods in `src/modules/a2ui/a2ui.ports.ts` covering the exact operations currently called by `uiActionService`, `workspaceActionService`, `uiPresentationService`, and `taskProposalController` (reading conversation/turn, locating a reply surface, persisting updated surface/turn state, reading/emitting chat stream/run state for proposals).
3. Update those 4 files in `src/modules/a2ui/` to call `getA2uiChatPort()` instead of importing `chatTurnRepository`, `conversationRepository`, `chatStreamRepository`, `chatRunService`, `conversationService`, or `replyPresentationService`.
4. Extract the 3 A2UI routes from `routes/aiRoutes.ts` into `src/modules/a2ui/a2ui.routes.ts` (preserving exact paths, body size limits `128kb`/`16kb`/`64kb`, `protect`, and Zod validators).
5. Wire `configureA2uiChatPort(...)` in `src/bootstrap.ts` (pointing to legacy chat services until Task 9 moves `chat`), and mount `a2uiRouter` under `/api/ai` in `src/app.ts` (with `Cache-Control: no-store`).
6. Update legacy `chat` services (`conversationTurnService`, `agentUiService`, `replyTransferService`) to import from `src/modules/a2ui/index.js`.

- [ ] **Step 4: Run full verification**

Run:
```bash
cd backend && pnpm test && pnpm run build && pnpm run lint && pnpm run format:check
```
Expected: PASS with 0 ESLint boundary errors (`a2ui` has zero imports from `chat`).

- [ ] **Step 5: Commit Task 8**

```bash
git add -A backend/
git commit -m "refactor(backend): migrate a2ui module and break chat<->a2ui cycle with A2uiChatPort"
```

---

### Task 9: Migrate `chat` module (sub-feature grouped) & flatten `/api/ai` mounts in `src/app.ts`

**Files:**

- Create: `backend/src/modules/chat/index.ts`, `backend/src/modules/chat/a2uiChatAdapter.ts`
- Move to `backend/src/modules/chat/`:
  - `routes/aiRoutes.ts` → `chat.routes.ts` (only conversation/turn/chat endpoints; remove `attachmentRoutes`/`skillRoutes` sub-mounts because `src/app.ts` mounts them flat)
  - `controllers/{aiController,chatStreamController}.ts` → `controllers/`
  - `conversations/`: `services/{conversationService,conversationContextService,conversationTurnService}.ts`, `repositories/conversationRepository.ts`, `models/Conversation.ts`
  - `streaming/`: `services/{chatEventStreamService,chatRunRecoveryService,chatRunService,chatStreamBus,durableChatEventWriter}.ts`, `repositories/{chatStreamRepository,chatTurnRepository}.ts`, `models/{ChatTurn,ChatTurnEvent,ChatRunSlot}.ts`
  - `agent/`: `services/{aiService,agentService,agentInteractionService,agentSuggestedReplyService,agentUiService,agentVisionService,agentWorkspaceService,interactionAnswerService}.ts`, `config/suggestedReplies.ts`, `constants/agent.ts`
  - `reply/`: `services/{replyBuilder,replyPresentationService,replySurfaceUpdateService,replyTransferService}.ts`
  - `utils/`: `utils/{agentActivity,agentBudget,agentMessages,agentProviderMessages,agentProviderResponse,agentTimeContext,conversationView,dsmlParser,interruptedReply}.ts`
  - `validations/`: `validations/{aiValidation,agentValidation,chatStreamValidation,pageContext,replyValidation,replyTransferValidation,suggestedReplyValidation}.ts`
  - `types/`: `types/{IAgent,IAgentActivity,IAgentTimeContext,IChatStream,IChatTurn,IReplyBlock,ISuggestedReplies}.ts`
  - `errors/`: `error/definitions/aiErrors.ts`
  - Tests: all remaining chat/agent/reply/conversation/stream tests from `controllers/test/`, `repositories/test/`, `services/test/`, `utils/test/`, `validations/` → `backend/src/modules/chat/__tests__/`
- Modify: `backend/src/bootstrap.ts`, `backend/src/app.ts`, `backend/src/server.ts`, `backend/package.json` (`test:chat:integration`)

**Interfaces:**

- Consumes: `src/shared/*`, `src/modules/{users,auth,categories,projects,tasks,attachments,skills,a2ui}/index.js`
- Produces:
  - `src/modules/chat/index.ts`: `chatRouter`, `a2uiChatAdapter`, `chatRunService`, `recoverInterruptedRuns`, `AI_ERROR`, public types.

- [ ] **Step 1: Move `chat` files into sub-feature folders under `backend/src/modules/chat/`**

Use `git mv` for all files listed above.

- [ ] **Step 2: Implement `a2uiChatAdapter.ts` and `src/modules/chat/index.ts`**

Implement `a2uiChatAdapter: A2uiChatPort` in `src/modules/chat/a2uiChatAdapter.ts` using `chat`'s internal repositories and services, and export it from `src/modules/chat/index.ts`.

- [ ] **Step 3: Wire flat `/api/ai` router mounting in `src/app.ts`, update `src/bootstrap.ts`, `src/server.ts`, and `package.json`**

In `src/app.ts`:
```ts
const aiApiRouter = express.Router();
aiApiRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
aiApiRouter.use(attachmentRouter);
aiApiRouter.use(skillRouter);
aiApiRouter.use(chatRouter);
aiApiRouter.use(a2uiRouter);
app.use("/api/ai", aiApiRouter);
```
Update `src/bootstrap.ts` to wire `configureA2uiChatPort(a2uiChatAdapter)`.
Update `src/server.ts` to import `{ chatRunService, recoverInterruptedRuns }` from `./modules/chat/index.js`.
Update `backend/package.json` `test:chat:integration` to point to `src/modules/chat/__tests__/*`.

- [ ] **Step 4: Run full verification**

Run:
```bash
cd backend && pnpm test && pnpm run build && pnpm run lint && pnpm run format:check
```
Expected: PASS with 0 ESLint boundary errors.

- [ ] **Step 5: Commit Task 9**

```bash
git add -A backend/
git commit -m "refactor(backend): migrate chat module and flatten /api/ai router composition"
```

---

### Task 10: Migrate `mcp` module into `src/modules/mcp/`

**Files:**

- Create: `backend/src/modules/mcp/index.ts`
- Move to `backend/src/modules/mcp/`: `mcp/**`, `error/mcpErrorHandler.ts`, `error/definitions/mcpErrors.ts`
- Modify: `backend/src/app.ts`, `backend/src/server.ts`, `backend/package.json` (`test:mcp:integration`)

**Interfaces:**

- Consumes: `src/shared/*`, `src/modules/{users,auth,categories,projects,tasks,skills}/index.js`
- Produces:
  - `src/modules/mcp/index.ts`: `createMcpRouter`, `readMcpConfig`, `mcpErrorHandler`, `MCP_ERROR`.

- [ ] **Step 1: Move `mcp/` and MCP error files into `backend/src/modules/mcp/`**

Use `git mv`:
```bash
git mv backend/mcp backend/src/modules/mcp
git mv backend/error/mcpErrorHandler.ts backend/src/modules/mcp/mcpErrorHandler.ts
git mv backend/error/definitions/mcpErrors.ts backend/src/modules/mcp/mcpErrors.ts
```

- [ ] **Step 2: Update internal imports inside `src/modules/mcp/` to use module barrels (`../tasks/index.js`, `../categories/index.js`, `../projects/index.js`, `../users/index.js`, `../skills/index.js`, `../../shared/*`)**

Replace any remaining deep imports into legacy `models/`, `repositories/`, or `services/` with public barrel imports from `src/modules/*/index.js` and `src/shared/*`.

- [ ] **Step 3: Create `src/modules/mcp/index.ts` and update `src/app.ts`, `src/server.ts`, `package.json`**

Update `src/app.ts` and `src/server.ts` to import `{ createMcpRouter, readMcpConfig }` from `./modules/mcp/index.js`.
Update `backend/package.json` `"test:mcp:integration": "vitest run src/modules/mcp/test/mcp.integration.test.ts"`.

- [ ] **Step 4: Run full verification**

Run:
```bash
cd backend && pnpm test && pnpm run build && pnpm run lint && pnpm run format:check
```
Expected: All tests (including MCP unit & schema/router tests), TypeScript check, ESLint, and Prettier pass.

- [ ] **Step 5: Commit Task 10**

```bash
git add -A backend/
git commit -m "refactor(backend): move mcp module into src/modules/mcp with public barrel"
```

---

### Task 11: Cleanup legacy root folders, update `scripts/` & docs, and run end-to-end verification

**Files:**

- Remove empty legacy root directories from `backend/`: `config/`, `constants/`, `controllers/`, `error/`, `libs/`, `middlewares/`, `models/`, `repositories/`, `routes/`, `services/`, `skills/`, `types/`, `utils/`, `validations/`, `workers/`
- Modify: `backend/scripts/*.ts` (ensure all imports point to `../src/modules/*/index.js` or `../src/shared/*`), `backend/test/**`
- Modify: `backend/eslint.config.js` (remove legacy `skills/registry.ts` entry if still present; verify zero `boundaries` warnings/exceptions)
- Modify: `docs/architecture/backend.md` (document the new `backend/src/` modular monolith layout, `index.ts` contract, DAG layers, `bootstrap.ts`, and ESLint boundary rules)

**Interfaces:**

- Consumes: All 12 modules under `src/modules/*`, `src/shared/*`, `src/bootstrap.ts`, `src/app.ts`, `src/server.ts`
- Produces: Clean `backend/` package root, updated architecture documentation, and verified full-stack checks.

- [ ] **Step 1: Audit `backend/` root and `backend/scripts/` for any leftover legacy files or imports**

Run:
```bash
find backend -maxdepth 2 -not -path '*/node_modules*' -not -path '*/dist*' -not -path '*/.vercel*' | sort
```
Expected: Only `src/`, `scripts/`, `test/`, and root config/manifest files remain. Remove any empty legacy directories.

- [ ] **Step 2: Update `docs/architecture/backend.md` to document the modular monolith structure**

Update startup paths (`backend/src/server.ts`, `backend/src/app.ts`, `backend/src/bootstrap.ts`), module directory overview (`src/modules/*`, `src/shared/*`), public barrel contract, DAG layering, and `eslint-plugin-boundaries` enforcement while preserving all Domain Invariants documentation.

- [ ] **Step 3: Run full backend & frontend verification suite**

Run:
```bash
(cd backend && pnpm test && pnpm run lint && pnpm run format:check && pnpm run build)
(cd frontend && pnpm run lint && pnpm run build)
```
Plus DB-backed integration tests when MongoDB is available:
```bash
cd backend && pnpm run test:chat:integration && pnpm run test:mcp:integration
```
Expected: All suites exit 0 with 0 lint/type/format errors.

- [ ] **Step 4: Run Playwright browser verification against the refactored backend**

Start the backend (`cd backend && pnpm run dev`) and frontend (`cd frontend && pnpm run dev`) against a disposable test database, then exercise affected UI flows with Playwright:
- Auth (login/session)
- Tasks, Categories, Projects CRUD & ownership/completion rules
- Statistics view & Notifications panel
- AI Chat conversation/turn + A2UI surface interaction

Confirm all flows succeed with zero 500s or console/network contract regressions.

- [ ] **Step 5: Final commit**

```bash
git add -A backend/ docs/architecture/backend.md
git commit -m "refactor(backend): finish modular monolith cleanup and update architecture docs"
```
