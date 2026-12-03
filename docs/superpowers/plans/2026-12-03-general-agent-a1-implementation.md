# A1 General-purpose Behavior and Developer Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Approved and executed on 2026-12-03 (`feat/general-agent-a1`). Spec A and this A1 plan were approved by the user on 2026-12-03.

**Authorized execution note (SSE proposal passthrough):** During Step 6.1 browser E2E (`agent-task-creation-live.spec.ts`), enabling live `turn.finished` SSE delivery for proposals (`conversationTurnService.ts` `finishWithProposal` flushing writer and forwarding `finalizedSnapshot`) exposed an existing omission in `frontend/src/features/tasks/hooks/chatStreamReducer.ts` (`ResultEnvelope` and `projectMessage` omitted `a2ui`), causing live Ask-mode proposals to render `"Unable to display the interactive interface."` until reload. A 2-line `a2ui` passthrough in `chatStreamReducer.ts` plus a unit test in `chatStreamReducer.test.ts` were added so live SSE task proposals render cleanly without waiting for page reload.

**Goal:** Give every agent turn versioned general-purpose guidance, discoverable on-demand developer skills, and durable evidence of the exact developer documents used, while preserving existing authorization and interaction contracts.

**Architecture:** Extend the existing registry, `AgentSkillSession`, prompt construction, and fenced chat checkpoint. Seed baseline guidance as an ordinary registered loader exchange and keep workflow/UI guidance on demand. Reuse existing readiness, provider mocks, MongoDB helpers, and browser harness; add no new skill framework or business-tool gate.

**Tech Stack:** Existing Node.js 22, pinned pnpm 11.21.0, TypeScript NodeNext, Express, Mongoose, Zod, OpenAI-compatible provider, Vitest, and Playwright. No dependency additions or lockfile changes are expected.

**Spec:** [Approved Spec A](../specs/2026-12-03-general-agent-conversation-design.md), especially sections 3–4, capability-awareness requirements, acceptance A01–A04/A18, and the A1 boundary in section 12.

## Global Constraints

- This plan covers **A1 only**. Do not add `suggest_replies`, suggestion storage/flags/UI, compact clarification/composer modes, supersede routing fixes, A2UI renderer changes, document tools, or plans for A2–A5.
- Preserve current persona wording/default behavior while moving it into developer guidance. Explicit user preferences can override style defaults within server invariants.
- Keep existing Ask/Auto interception, role/scope and ownership checks, request fingerprints, leases, quotas, receipts, proposal/continuation restrictions, and public REST/SSE contracts.
- Core CRUD stays available in provider round zero; `orbit-workspace` is not a new prerequisite. UI authoring still requires the existing request-bound `ui-composition` evidence.
- Skill limits remain **10,000 characters/document** and **30,000 developer-skill characters/turn**, with unique-document/version accounting.
- Do not increase the existing six provider rounds, forty model-requested tool attempts, or deadline/reserve limits.
- No hot reload, skill editor, dynamic tool registration, new capability flag, new provider service, or production-data migration.
- Use `.js` for relative backend imports and preserve frontend import direction. No React UI/component redesigns or new frontend endpoints in A1; browser test code and minimal bug-fixes required for existing live SSE regression tests (`chatStreamReducer.ts` `a2ui` passthrough) are kept strictly within bug-fix scope.
- Keep credentials, real environment files, generated logs, and private data out of Git. Use disposable replica-set databases for transactional tests.
- Follow repository verification: failing acceptance tests first, implementation, relevant tests/browser checks, lint, formatting, then build/type-check and required baseline.

---

## 1. Inspection findings and minimal decisions

Inspected baseline: `4fa8d3e` on `docs/general-agent-specs`; the worktree was clean before this planning task.

| Existing code                                    | Finding                                                                                                         | A1 decision                                                                                                               |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `backend/skills/registry.ts`                     | Strict manifests, immutable process cache, deterministic hashes, containment checks                             | Extend manifest metadata; retain the loader and cache                                                                     |
| `backend/skills/types.ts`                        | `SkillSummary` has ID/description/version; `SkillDocument` contains exact evidence text                         | Add activation metadata without changing the registry interface or document-evidence shape                                |
| `backend/services/agentSkillService.ts`          | Already validates exact loader exchanges and provider-request snapshots; deduplicates characters                | Add one small seeding helper here; reuse `load`, `recordResult`, and `snapshot`                                           |
| `backend/services/agentService.ts`               | Discovery filters IDs to MCP prerequisites/UI; personal list seed exists; checkpoint precedes provider dispatch | Expand catalog discovery, seed baseline outside the non-continuation guard, and attach audit metadata before each request |
| `backend/utils/agentMessages.ts`                 | `prepareHistory` already compacts successful developer loader output                                            | Reuse unchanged unless tests expose a missing seeded-history case                                                         |
| `backend/models/ChatTurn.ts` and turn checkpoint | Messages and personal `skillsRead` are persisted through an execution-token/status/expiry fence                 | Add a separate internal developer audit array to the same update                                                          |
| `backend/app.ts` and `backend/server.ts`         | App readiness and standalone startup duplicate environment/DB setup; neither checks baseline skills             | Validate the deployed registry in `ensureAppReady`; reuse that readiness function at standalone startup                   |
| `backend/services/agentUiService.ts`             | Large UI-selection instructions live in a formatter                                                             | Keep capability facts and authoring constraints; move response-selection advice into skills                               |
| Existing test suites                             | Some assertions rely on total message counts and exact system-prompt paragraphs                                 | Replace only those brittle assertions with semantic loader/provenance assertions; retain business/security assertions     |

### Interfaces to use

Keep `SkillRegistry.list/read/documents` unchanged. Add:

```ts
// backend/skills/types.ts
export type SkillActivation = "always" | "on_demand";
// Add activation?: SkillActivation to SkillSummary.
// Real registry summaries always emit the normalized value.
// Optional typing keeps existing hand-built registry fixtures compatible.

// backend/types/IChatTurn.ts
export interface DeveloperSkillUse {
  id: string;
  document: string;
  version: string;
  activation: SkillActivation;
}
// Add developerSkillsUsed?: DeveloperSkillUse[] to ChatTurn.
```

Declare these functions in the existing files, not new service classes:

```ts
// backend/skills/registry.ts
export function assertRequiredDeveloperSkills(registry: SkillRegistry): void;

// backend/services/agentSkillService.ts
export function seedAlwaysDeveloperSkills(
  session: AgentSkillSession,
  catalog: readonly SkillSummary[],
): ChatCompletionMessageParam[];
```

Extend the existing optional checkpoint arguments at the end, preserving existing callers:

```ts
// Sixth argument of AgentMemory.checkpoint:
// developerSkillsUsed?: DeveloperSkillUse[]
// Eighth argument of chatTurnRepository.checkpoint:
// developerSkillsUsed?: DeveloperSkillUse[]
```

There is no new public DTO. Do not add developer metadata to personal `skillsRead`, `PublicChatResult`, badge components, or client capability responses.

## 2. Files and responsibility map

Paths below are repository-relative. Create only the new files listed; the rest already exist.

| Responsibility                                     | Files                                                                                                                                                                                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registry metadata and deployed baseline validation | Modify `backend/skills/registry.ts`, `backend/skills/types.ts`; test in `backend/skills/test/registry.test.ts`                                                                                                                                          |
| Skill assets                                       | Create `backend/skills/content/conversation/manifest.json`, `SKILL.md`; create `backend/skills/content/orbit-workspace/manifest.json`, `SKILL.md`; update `backend/skills/content/ui-composition/manifest.json`, `SKILL.md`                             |
| Baseline loader evidence                           | Modify `backend/services/agentSkillService.ts`; extend `backend/services/test/agentSkillService.test.ts`                                                                                                                                                |
| Readiness                                          | Modify `backend/app.ts`, `backend/server.ts`; create `backend/test/appReadiness.test.ts`; retain `backend/test/app.test.ts` regression coverage                                                                                                         |
| Internal checkpoint audit                          | Modify `backend/types/IChatTurn.ts`, `backend/types/IAgent.ts`, `backend/models/ChatTurn.ts`, `backend/repositories/chatTurnRepository.ts`, `backend/services/conversationTurnService.ts`                                                               |
| Discovery, dispatch and prompt migration           | Modify `backend/services/agentService.ts`, `backend/services/agentUiService.ts`, `backend/services/agentInteractionService.ts`                                                                                                                          |
| Runtime/prompt regression tests                    | Extend `backend/services/test/agentSkillsRuntime.test.ts`, `agentService.test.ts`, `agentUiCapability.test.ts`, `conversationHistory.test.ts`; create `backend/services/test/agentDeveloperSkills.integration.test.ts`                                  |
| Existing suites to rerun                           | `agentStreaming.test.ts`, `personalSkillsRuntime.test.ts`, `agentWorkspace.test.ts`, `agentUiRuntime.test.ts`, `agentVisionTool.test.ts`, `agentWebSearch.test.ts`, `agentTimeRuntime.test.ts`, `agentBudget.test.ts`, plus chat/MCP integration suites |
| Browser verification                               | Extend `backend/test/helpers/agentTaskCreationBrowserHarness.ts`; create `frontend/e2e/agent-developer-skills-live.spec.ts`                                                                                                                             |
| Evaluation and handoff                             | Create `docs/superpowers/reviews/2026-12-03-agent-a1-evaluation.md`; update `docs/agent-chat-architecture.md`, `docs/ai/personal-skills.md`, `docs/development.md`, and `docs/README.md`                                                                |

Do not modify business services, `backend/skills/policy.ts`, request validators, action endpoints, A2UI schemas, or production React components merely to support A1. If a test demonstrates a necessary change outside these boundaries, stop and update the approved plan before broadening scope.

## 3. Execution preflight — after approval only

- [ ] Read the approved spec, this plan, root `AGENTS.md`, and applicable execution/verification skills. Confirm A1 approval before editing implementation files.
- [ ] Preserve existing changes and create/use an isolated feature branch; do not implement on `main`. Starting from the approved docs branch, the in-place branch command is:

```bash
git status --short --branch
git switch -c feat/general-agent-a1
```

If execution uses a managed worktree, follow the worktree skill and existing user preferences instead of creating a second checkout.

- [ ] Confirm Node/pnpm, install only if needed from committed lockfiles, and run the existing focused baseline before new tests. Run commands from `backend/`:

```bash
node --version
pnpm --version
pnpm exec vitest run skills/test/registry.test.ts services/test/agentSkillService.test.ts services/test/agentSkillsRuntime.test.ts services/test/agentWorkspace.test.ts
```

Expected baseline: current cases pass; current registry exposes only `ui-composition`. Record failures as pre-existing when evidenced; do not fix unrelated issues silently. Existing exact `registry.list()` expectations must gain normalized activation metadata when the registry changes; retain their immutability/content assertions.

No tests, services, dependency installations, or feature branches in this execution section are run by the plan-authoring task.

Packaging inspection: `backend/Dockerfile` already uses `COPY . .` and `backend/.dockerignore` does not exclude `skills/` or Markdown. New skill assets therefore use existing packaging; no Dockerfile edit is planned. Confirm the deployed backend artifact contains the new assets during the standalone readiness smoke check.

## 4. Task 1 — Activation metadata and baseline assets

**Files:** registry/types, registry tests, and skill asset directories listed above.

**Consumes:** Existing `SkillRegistry` and manifest/content hashing.

**Produces:** Normalized activation summaries, versioned `conversation`/`orbit-workspace` assets, and `assertRequiredDeveloperSkills(registry)` for startup.

- [ ] **1.1 Write registry red tests using existing `fixture`, `skill`, and `load` helpers.**

```ts
it("normalizes omitted activation and versions activation changes", async () => {
  const root = await fixture();
  await skill(root, "demo");
  const legacy = await load(root);
  expect(legacy.list()[0].activation).toBe("on_demand");
  const version = legacy.read("demo").version;
  await skill(root, "demo", undefined, { activation: "on_demand" });
  expect((await load(root)).read("demo").version).toBe(version);
  await skill(root, "demo", undefined, { activation: "always" });
  expect((await load(root)).read("demo").version).not.toBe(version);
});
```

Add cases for invalid activation, unrelated unknown fields still rejected, hash stability across document ordering, and unchanged containment/symlink/length checks. Extend the repository-content case to expect the three actual skill IDs and normalized activations; remove its obsolete one-document assumption.

Add deployed-baseline validation cases: missing `conversation`; present but on-demand; missing entrypoint; always-entrypoint sum above 30,000; valid baseline with optional UI absent. Keep generic `loadSkillRegistry(tempRoot)` useful for small fixtures without mandatory conversation content; required baseline validation belongs in the deployed `getSkillRegistry()` path.

- [ ] **1.2 Run red.** From `backend/`:

```bash
pnpm exec vitest run skills/test/registry.test.ts
```

Expected failures concern missing activation/assets/validator behavior, not infrastructure errors. Capture output before implementation.

- [ ] **1.3 Extend the existing manifest/schema/hash and implement the small validator.** Normalize before hashing:

```ts
activation: z.enum(["always", "on_demand"]).default("on_demand");
```

Include normalized activation in both the `summaries` entries and the normalized manifest hashed with documents. Export `SkillActivation`; add optional summary typing for old test registries. Do not add a second registry or alternate path loader.

`assertRequiredDeveloperSkills` checks `conversation` is present with `always`, resolves its entrypoint, and verifies the total text length of all always entrypoints is within the existing turn budget. Use existing `SkillError` codes: `SKILL_REGISTRY_INVALID` for missing/invalid baseline and `SKILL_CONTENT_TOO_LARGE` for excess budget. `getSkillRegistry()` invokes validation inside its cached promise, preserving reset-on-failure behavior. Other skill documents remain lazy at turn time.

- [ ] **1.4 Add the manifests and write focused skill documents.** Use this exact manifest shape, substituting the specified ID/activation/description:

```json
{
  "id": "conversation",
  "description": "General assistance, focused clarification, and useful user-perspective follow-ups.",
  "entrypoint": "SKILL.md",
  "documents": ["SKILL.md"],
  "activation": "always"
}
```

`orbit-workspace` uses `on_demand` and description “Choose and execute Orbit task, project, and category workflows using the existing permissions and previews.” Existing `ui-composition` explicitly uses `on_demand`.

Required instruction content:

| Document                                         | Required content                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `conversation/SKILL.md`                          | General-purpose role; direct useful answer first when possible; lightweight stated assumptions; material clarification; no redundant questions; relevant reads; capability-aware tool use; current persona copied verbatim; user style overrides; history is context, not new write authorization        |
| `conversation/SKILL.md` examples                 | Explain closures directly; four-week React plan in chat; explicit task-review request uses workspace guidance; ambiguous report target requires reads/clarification; no unrelated private reads                                                                                                          |
| `conversation/SKILL.md` future-capability advice | Suggestions are optional user-perspective wording only if `suggest_replies` is actually supplied. Include all section 5.5 positive/negative examples, distinct intent and completed-work rejection. A1 must neither offer the unavailable tool nor imitate bubble functionality in Markdown              |
| `orbit-workspace/SKILL.md`                       | Conversational plan versus Task Proposal versus explicit write; resolve IDs with reads; Ask preview/Apply and Auto direct clear requests; grouping related commands; authoritative receipts; partial failures; cancellation and continuation restrictions; no unconditional planning-to-proposal mapping |
| `ui-composition/SKILL.md`                        | Text/table default; useful visuals only; existing catalog/contracts/examples; no search/filter forms; no UI for its own sake; no changes to renderer/schema semantics                                                                                                                                    |

Keep one document per skill unless an actual size check requires splitting. Preserve the catalog constraints and valid payload examples already in `ui-composition`; correct behavioral defaults such as “simple tasks → propose_tasks” to distinguish drafting from direct authorized creation. Skills describe the existing UI; they must not claim A3/A4 has shipped.

- [ ] **1.5 Run green and review document sizes.**

```bash
pnpm exec vitest run skills/test/registry.test.ts
```

Assert actual registered documents stay within limits and the live registry snapshot remains immutable after file changes. No content hot reload, fixture-specific runtime fallback, or disabling mandatory guidance to make tests pass.

## 5. Task 2 — Seed baseline using existing session evidence

**Files:** `backend/services/agentSkillService.ts`, `backend/services/test/agentSkillService.test.ts`.

**Consumes:** Normalized catalog metadata from Task 1 and existing session `load/recordResult/snapshot` methods.

**Produces:** `seedAlwaysDeveloperSkills(session, catalog)`; no new session persistence or permission mechanism.

- [ ] **2.1 Add focused red tests to the existing session suite.** Use its existing `gym`, `ielts`, and `registry()` helpers:

```ts
it("seeds only always guidance with valid request-bound evidence", () => {
  const session = createAgentSkillSession(registry());
  const catalog = [
    {
      id: "gym",
      description: "Gym",
      version: gym.version,
      activation: "always" as const,
    },
    {
      id: "ielts",
      description: "IELTS",
      version: ielts.version,
      activation: "on_demand" as const,
    },
  ];
  const seeded = seedAlwaysDeveloperSkills(session, catalog);
  const snapshot = session.snapshot("baseline-request", seeded);
  expect(snapshot.documents.map((d) => d.skillId)).toEqual(["gym"]);
  expect(session.canExpose("specialist_tool", snapshot)).toBe(false);
  expect(session.canExpose("orbit_create_task", snapshot)).toBe(true);
  expect(session.canExecute("orbit_create_task", "baseline-request")).toBe(
    false,
  );
  session.acceptProviderContext(snapshot);
  expect(session.canExecute("orbit_create_task", "baseline-request")).toBe(
    true,
  );
});
```

Also test: omitted activation does not seed; changed/missing/duplicated seed evidence fails validation; reading an already seeded document returns a reference only while the full exchange is present; seed text counts in the 30,000-character budget; a new session does not trust a prior seed. Reuse the existing tamper and same-batch gate tests rather than inventing another evidence validator.

- [ ] **2.2 Run red.** From `backend/`:

```bash
pnpm exec vitest run services/test/agentSkillService.test.ts
```

Expected: the new helper/evidence cases fail while existing gate cases retain their meaning.

- [ ] **2.3 Add the helper in the existing service.** Use the existing session's budget/deduplication and proof registration:

```ts
export function seedAlwaysDeveloperSkills(
  session: AgentSkillSession,
  catalog: readonly SkillSummary[],
): ChatCompletionMessageParam[] {
  const messages: ChatCompletionMessageParam[] = [];
  for (const summary of catalog) {
    if (summary.activation !== "always") continue;
    const document = session.load(summary.id);
    const id = `call_dev_${randomUUID().replaceAll("-", "")}`;
    session.recordResult(id, document);
    messages.push(
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id,
            type: "function",
            function: {
              name: "load_skill",
              arguments: JSON.stringify({ skillId: summary.id }),
            },
          },
        ],
      },
      { role: "tool", tool_call_id: id, content: JSON.stringify(document) },
    );
  }
  return messages;
}
```

Import `randomUUID` beside the existing crypto import. Update the `load_skill` description to “Load developer-configured guidance for conversation, workspace workflows, UI authoring, or available specialist tools.” Preserve strict argument schemas and `read_skill_document` semantics.

Do not modify `canExpose`, `canExecute`, `acceptProviderContext`, `presentRecords`, or business policy to make automatic seeding work. Synthetic calls are already answered and must not enter the model-attempt dispatch loop.

- [ ] **2.4 Run green plus the existing gate suite.**

```bash
pnpm exec vitest run services/test/agentSkillService.test.ts skills/test/policy.test.ts
```

## 6. Task 3 — Validate deployment readiness through one existing path

**Files:** `backend/app.ts`, `backend/server.ts`, new `backend/test/appReadiness.test.ts`; existing `backend/test/app.test.ts`.

**Consumes:** `getSkillRegistry()` validated in Task 1.

**Produces:** A failed readiness/startup result when the required developer guidance is unavailable; unchanged successful health response.

- [ ] **3.1 Write red readiness cases in a separate test file to isolate `startupPromise`.** Follow `backend/test/app.test.ts` for test-only environment values and mocked DB; use partial module mocks so other registry exports stay available. Reset modules between cases.

Representative case, with `getRegistry` a hoisted mock used by the registry partial mock and `request` imported from `supertest`:

```ts
it("fails health readiness when baseline guidance cannot load", async () => {
  getRegistry.mockRejectedValueOnce(
    new Error("invalid developer skill assets"),
  );
  const { default: app } = await import("../app.js");
  const response = await request(app).get("/healthz");
  expect(response.status).toBe(503);
  expect(response.body).not.toHaveProperty("stack");
  expect(JSON.stringify(response.body)).not.toContain(
    "invalid developer skill assets",
  );
});
```

Cover successful `{ ok: true }`, one initialization shared across concurrent requests, retry after rejected readiness, and disabled MCP remaining outside readiness/auth middleware as in the existing app regression. Missing registry guidance must not produce an apparently healthy service.

- [ ] **3.2 Run red.**

```bash
pnpm exec vitest run test/appReadiness.test.ts test/app.test.ts
```

Expected: the current health route returns 200 when the new registry mock rejects because registry readiness is not called yet.

- [ ] **3.3 Extend readiness, then reuse it in standalone startup.** Add `getSkillRegistry` to app imports and use this order in the existing memoized block:

```ts
validateServerEnv();
await getSkillRegistry();
await connectDB();
```

In `server.ts`, import `{ ensureAppReady }` from the existing app module and replace the duplicate `validateServerEnv(); await connectDB();` with `await ensureAppReady();`. Remove now-unused imports. Keep `readMcpConfig`, interrupted-run recovery, listener startup, shutdown hooks, and Vercel's no-listener behavior unchanged. A failed readiness promise must still reset so subsequent attempts can retry.

- [ ] **3.4 Run green and verify both entry paths later in the smoke checks.**

```bash
pnpm exec vitest run test/appReadiness.test.ts test/app.test.ts
```

Do not require AI credentials or a provider call for health checks. Baseline file validation uses only the existing registry.

## 7. Task 4 — Discover, seed, and checkpoint developer evidence in every turn

**Files:** `agentService.ts`; internal types/model; `conversationTurnService.ts`; `chatTurnRepository.ts`; `agentSkillsRuntime.test.ts`, `conversationHistory.test.ts`; new `agentDeveloperSkills.integration.test.ts`.

**Consumes:** Tasks 1–3, existing MCP tool list, `resolveUiCapability`, `prepareAgentProviderMessages`, and fenced checkpoints.

**Produces:** Baseline evidence and separate developer audit metadata available before the first provider call, including streaming and proposal continuation.

- [ ] **4.1 Write red runtime tests using the existing completion mock in `agentSkillsRuntime.test.ts`.** Assert at the provider-call boundary, not just after the turn returns:

```ts
it("checkpoints baseline evidence before provider request zero", async () => {
  const checkpoint = vi.fn().mockResolvedValue(undefined);
  completion.mockImplementationOnce(async (payload) => {
    const records = results(payload.messages);
    expect(
      records.some(
        (r) => r.skillId === "conversation" && typeof r.text === "string",
      ),
    ).toBe(true);
    expect(checkpoint).toHaveBeenCalled();
    expect(checkpoint.mock.lastCall?.[5]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "conversation",
          activation: "always",
          version: expect.any(String),
        }),
      ]),
    );
    expect(toolNames(payload)).toContain("orbit_list_categories");
    expect(toolNames(payload)).not.toContain("suggest_replies");
    return done;
  });
  await agentService.chatWithMcp("Explain closures", context, { checkpoint });
  expect(completion).toHaveBeenCalledOnce();
});
```

Add parameterized cases for Auto, Ask, explicit proposal, and confirmed/cancelled proposal continuation. Use valid existing proposal-resolution fixture shapes from the conversation/continuation tests. Verify the continuation remains free of a synthetic new user message and retains its existing restricted tool set.

Further red cases:

- All enabled registered behavior skills appear in the developer catalog and can be loaded without a tool prerequisite. With UI disabled, `conversation`/`orbit-workspace` remain available while UI-only guidance/tools are absent. Preserve actual specialist prerequisite IDs when an available MCP tool requires them.
- A baseline checkpoint failure prevents the **first** provider request, not only business dispatch. Failure after a provider response still prevents accepting/dispatching that response, as today.
- Streaming and non-streaming paths carry identical evidence. Provider-specific message preparation, including DeepSeek synthetic-assistant compatibility, does not change seed text or stored history.
- Synthetic baseline calls do not consume provider rounds or tool attempts. Keep the forty-call limit assertion; filter assertions about model results by actual call IDs instead of increasing an opaque total count.
- UI remains unavailable until its current-request skill evidence is loaded; baseline/general workflow guidance cannot grant it. Personal skills and old history cannot impersonate current developer evidence.
- `prepareHistory` compacts old `conversation` seed text without mutating stored turns; a new turn creates a fresh seed.

- [ ] **4.2 Add red persistence integration cases with existing disposable Mongo helpers.** In `agentDeveloperSkills.integration.test.ts`, use `connectChatTestMongo`, `createUserAndConversations`, `claimFor`, and `disconnectChatTestMongo`. Mock the provider as existing integration suites do; the provider callback queries the claimed `ChatTurn` and asserts matching seed messages and audit metadata are already saved before returning.

Test actual `runConversationTurn` through the legacy runner and streaming execution harness, then reload Mongo state. Include a turn ending with a proposal, a continuation, and a provider failure. Assert the audit survives existing finish paths and is absent from public result/history/SSE projections. Add a direct checkpoint stale-token/status test verifying audit cannot be updated outside the existing fence. No test database may be the user's application database.

- [ ] **4.3 Run red.** From `backend/`, with disposable Mongo configured for the integration file:

```bash
pnpm exec vitest run services/test/agentSkillsRuntime.test.ts services/test/conversationHistory.test.ts services/test/agentDeveloperSkills.integration.test.ts
```

Expected failures: absent first-request evidence/catalog/audit and missing persistence; skipped DB tests do not count as red or green evidence.

- [ ] **4.4 Add the internal audit field and extend the existing checkpoint only.**

```ts
// In the existing ChatTurn schema:
developerSkillsUsed: {
  type: [{
    _id: false,
    id: { type: String, required: true },
    document: { type: String, required: true },
    version: { type: String, required: true },
    activation: { type: String, enum: ["always", "on_demand"], required: true },
  }],
  default: [],
},
```

Add `DeveloperSkillUse` and the optional checkpoint arguments defined in section 1. Forward the sixth memory-callback argument to the eighth repository argument. Include it in the same `$set` only when provided:

```ts
...(developerSkillsUsed !== undefined ? { developerSkillsUsed } : {})
```

Keep ID/status/execution-token/expiry selectors unchanged. Finish paths already update selected fields instead of replacing the turn, so preserve the checkpointed audit without widening `PublicChatResult`, `TurnOutcome`, or notification payloads. Extend finish implementations only if an integration test proves an actual overwrite. Old documents without audit metadata remain readable as an empty/absent list.

- [ ] **4.5 Expand the catalog and append baseline exchanges in `agentService.ts`.** Use `session.catalog` directly. Keep available specialist prerequisite IDs from `mcpTools`; include every registered behavior skill independently. Exclude UI-only IDs from `UI_SKILL_IDS` when the UI capability is disabled unless a currently available tool independently requires that document. Derive both discovery metadata and the existing loader allowlist from this same enabled catalog, so advertised and loadable IDs cannot diverge.

The catalog metadata includes ID, description, version, and `activation ?? "on_demand"`. Keep full on-demand document text out of the initial context. Add no registry namespace, activation resolver class, or configurable policy plugin.

Append the seeded exchanges after existing personal discovery setup, **outside** its `if (!resolution)` guard:

```ts
messages.push(...seedAlwaysDeveloperSkills(session, developerCatalog));
```

Preserve the existing `historyLength = 1 + history.length` slicing rule so new seed exchanges belong to the current turn's checkpoint, not persisted prior history. The existing `seenIds` initialization already reserves all assistant-call IDs in `messages`; retain it so seed IDs cannot alias a later provider call. Do not add seed entries to `sourceRequests`: seeds were never model-requested executions.

- [ ] **4.6 Checkpoint the exact snapshot's metadata before provider dispatch.** Maintain one current audit array in the `chatWithMcp` closure. When preparing each request:

```ts
const snapshot = session.snapshot(providerRequestId, payloadMessages);
developerSkillsUsed = snapshot.documents.map((document) => ({
  id: document.skillId,
  document: document.document,
  version: document.version,
  activation:
    developerCatalog.find((s) => s.id === document.skillId)?.activation ??
    "on_demand",
}));
await checkpoint();
```

Forward this array as the final argument of the existing `memory.checkpoint` call. Move the existing pre-provider checkpoint to this position rather than adding an independent metadata write. Recompute final-only/timeout decisions after persistence so a slow checkpoint cannot spend the reserved final-response budget unnoticed.

Keep the current ordering after a provider response: validate response → checkpoint messages → `acceptProviderContext(snapshot)` → register source request IDs → dispatch on the next loop. Preserve this boundary even when the model loads another skill and tries to use a gated tool in the same batch.

- [ ] **4.7 Run green and the adjacent regressions.**

```bash
pnpm exec vitest run services/test/agentSkillsRuntime.test.ts services/test/agentSkillService.test.ts services/test/conversationHistory.test.ts services/test/agentDeveloperSkills.integration.test.ts services/test/agentStreaming.test.ts services/test/personalSkillsRuntime.test.ts services/test/agentUiRuntime.test.ts services/test/agentFilterRemoval.test.ts services/test/agentWorkspace.test.ts
```

Replace old total-message assertions only where the extra valid seed pair changes counts. Keep assertions about authorization, exact actual business executions, request acceptance, and attempt limits intact.

## 8. Task 5 — Migrate behavioral guidance without changing execution contracts

**Files:** `agentService.ts`, `agentUiService.ts`, `agentInteractionService.ts`, skill documents; `agentService.test.ts`, `agentSkillsRuntime.test.ts`, `agentUiCapability.test.ts`.

**Consumes:** The catalog, seeded baseline, and audit checkpoint from Task 4.

**Produces:** A small invariant/capability prompt plus developer-owned behavioral guidance; existing tools and UI contracts remain effective.

- [ ] **5.1 Add red prompt-boundary and workflow regression tests.** Use the existing mocked provider and real skill registry. Do not test only a canned response string and conclude the model is generally capable.

Representative assertion inside the first completion callback:

```ts
const system = payload.messages.find(
  (m: { role: string }) => m.role === "system",
).content;
const baseline = results(payload.messages).find(
  (r) => r.skillId === "conversation" && r.text,
);
expect(system).not.toContain(
  "Respond in a helpful, concise, and courteous classical Vietnamese",
);
expect(system).not.toContain(
  "When the turn intent is task_proposal or the user explicitly asks to plan",
);
expect(baseline.text).toContain('"tại hạ"');
expect(baseline.text).toContain('"thí chủ"');
expect(baseline.text).toContain('"Ní hảo"');
expect(toolNames(payload)).not.toContain("suggest_replies");
expect(JSON.stringify(payload.messages)).not.toContain(
  "must call suggest_replies",
);
```

Add these meaningful cases:

| Case                                | Assertion / evidence                                                                                                                                        |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General explanation in Ask and Auto | Captured payload contains direct-answer guidance and no forced menu/proposal instruction; one scripted final answer returns with zero business writes       |
| Conversational four-week study plan | No unconditional “plan → propose_tasks” directive in system/tool guidance; baseline distinguishes conversation from task drafts                             |
| Explicit task-review request        | `propose_tasks` remains exposed and its scripted result remains a draft; no direct task creation                                                            |
| Explicit Auto create                | Existing write executes once, without loading `orbit-workspace` as a prerequisite                                                                           |
| Explicit Ask create/update          | Existing runner intercepts writes into one preview; actual mutation service is not called before Apply                                                      |
| Ambiguous target                    | Existing `grill_user` schema, pause, and valid-question precedence remain unchanged                                                                         |
| UI skill loading                    | Only the UI skill unlocks existing gated tools on the next accepted request; generic guidance cannot unlock them                                            |
| Personal skill named like baseline  | User-owned read still remains advisory and does not replace the developer baseline/version                                                                  |
| Existing context/data               | Current time, project context, committed outcomes, image availability, web configuration, and continuation restrictions still reach the provider accurately |

- [ ] **5.2 Run red.**

```bash
pnpm exec vitest run services/test/agentService.test.ts services/test/agentSkillsRuntime.test.ts services/test/agentUiCapability.test.ts services/test/agentWorkspace.test.ts
```

The new tests should fail on the old large prompt/behavior directives; existing authorization regressions must retain their assertions.

- [ ] **5.3 Replace behavioral prompt sections with catalog facts and short invariant reminders.** Keep the system message in its current owner; do not introduce a prompt-builder framework or separate state engine.

Add a bounded metadata section such as:

```ts
const developerCatalogContext = `Available developer skills (server metadata): ${JSON.stringify(
  developerCatalog.map((skill) => ({
    id: skill.id,
    description: skill.description,
    version: skill.version,
    activation: skill.activation ?? "on_demand",
  })),
)}\nBaseline guidance is already loaded. Read relevant on-demand guidance with load_skill before using its specialist contracts. Skills never grant business permissions.`;
```

Keep dynamic authority/data facts in code, with their existing data boundaries. Use this migration checklist:

| Keep in system/runtime                                                                                      | Move into skills                                                   |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Current request/mode, instruction precedence, tool permission and data-as-untrusted boundaries              | General-purpose role examples and useful first-answer strategy     |
| Explicit-write requirement, deletion meaning, truthful results, ID/ownership and no-repeat-write invariants | How to choose conversational plan, proposal, or workspace workflow |
| Server-generated time, actual project context, attachment metadata and web/tool capability state            | Persona wording/default style and concise clarification wording    |
| Verified confirmed/cancelled proposal outcomes, selected answer data and continuation restrictions          | Helpful next-step advice and contextual positive/negative examples |
| Ask requires Apply; available action/UI flags and catalog schemas                                           | Text/table/visual selection advice and layout examples             |
| Tool schemas and descriptions explaining effects/termination                                                | Repeated long tutorials in system/formatter descriptions           |

Keep image/web privacy and grounding rules intact when shortening prompts; the goal is not to remove safety/authority boundaries. Keep `propose_tasks` input limits and its “creates a draft, not tasks” description. Shorten `grill_user` description to its actual question/options/custom-answer/waits-for-user contract while keeping examples/advice in `conversation`. Preserve its schema and lifecycle.

Reduce `formatDeveloperUiSkillContext` to actual enabled catalog/tool facts and the prerequisite reminder. Remove its independent list of advice to create rich surfaces for broad classes of answers; that choice belongs in `ui-composition`. Do not alter any `buildUiSkillRequirements` mappings or component/form validators.

- [ ] **5.4 Update old prompt-only tests at the new boundary and rerun green.** A test formerly asserting a long paragraph in the system string should now assert it in the matching loaded skill or test actual tool behavior. Avoid exact whole-document text snapshots and mandatory “agent must load workspace for every CRUD” assertions.

```bash
pnpm exec vitest run services/test/agentService.test.ts services/test/agentSkillsRuntime.test.ts services/test/agentUiCapability.test.ts services/test/agentWorkspace.test.ts services/test/personalSkillsRuntime.test.ts services/test/agentVisionTool.test.ts services/test/agentWebSearch.test.ts services/test/agentTimeRuntime.test.ts services/test/agentBudget.test.ts
```

## 9. Task 6 — Browser proof, A1 provider evaluation, docs, and milestone commit

**Files:** Existing browser harness; new `frontend/e2e/agent-developer-skills-live.spec.ts`; new A1 evaluation/review artifact; existing documentation identified in section 2.

**Consumes:** Tasks 1–5 and the existing real HTTP/upload/task/proposal routes. No production frontend changes.

**Produces:** Browser evidence of unchanged consumers plus A1 behavior checks, versioned evaluation cases/results, and one reviewable A1 implementation commit.

### 6.1. Deterministic browser tests, red before harness changes

- [ ] Add focused browser tests using the auth/API forwarding pattern in `agent-task-creation-live.spec.ts` and the existing `/tmp/orbit_agent_browser_harness.json` test fixture. Missing required harness credentials must be reported as a blocked required check, not silently counted as passing.
- [ ] Add scenario messages unique to A1, for example `A1: Explain closures` and `A1: Plan four weeks of React study`, with assertions for their planned answers and absence of proposal/form UI. Exercise Auto and Ask; run a general conversation from `/agent` and V2 `/v2/agents`, and the floating assistant from `/dashboard`.

Representative Playwright steps after the existing authenticated page setup:

```ts
await page.goto("/dashboard");
await page.getByRole("button", { name: "Open assistant" }).click();
const chat = page.getByRole("region", { name: "Assistant chat" });
await chat
  .getByRole("textbox", { name: "Message" })
  .fill("A1: Explain closures");
await chat.getByRole("button", { name: "Send message" }).click();
await expect(
  chat.getByText("A closure keeps access to its lexical scope.", {
    exact: true,
  }),
).toBeVisible();
await expect(chat.getByRole("radio")).toHaveCount(0);
await expect(chat.getByRole("button", { name: /Confirm \(/ })).toHaveCount(0);
```

- [ ] Run the new browser file against the unchanged fixture handler and record failure because its old fallback cannot satisfy the A1 scenario. Then extend the existing harness handler; do not create another provider server abstraction.
- [ ] Before returning the A1 fixture answer, assert the request includes the full current `conversation` document/version, enabled workflow metadata, and round-zero core tools, with no advertised `suggest_replies`. Missing evidence returns a test error rather than a canned successful answer.
- [ ] Keep the existing harness's current-turn tool tracking meaningful: exclude synthetic `call_dev_` seed calls when determining which model actions have already occurred. Do not exclude actual model-requested `load_skill` calls. Preserve existing scenario behavior.
- [ ] Add browser checks for explicit Auto creation once, Ask preview before Apply, and explicit task proposal confirmation/continuation. Reuse existing task-creation smoke flows/selectors; the radio clarification UI and current A2UI presentation are intentionally unchanged.
- [ ] Verify reload still displays the answer/history and user personal-skill badges remain correct without a developer badge. Check request payload shape remains the old chat schema and database writes match actual explicit requests.

This fixture proves end-to-end integration, not intelligence. Real-provider checks below cover response choices.

### 6.2. Disposable integration/browser environment

Use an existing disposable replica set if provided. Otherwise these local commands create one without touching application volumes. Run Docker commands from the repository root:

```bash
docker run --rm -d --name orbit-a1-mongo -p 127.0.0.1:27034:27034 mongo:7 --replSet orbitA1 --bind_ip_all --port 27034
docker exec orbit-a1-mongo mongosh --port 27034 --quiet --eval 'rs.initiate({_id:"orbitA1",members:[{_id:0,host:"127.0.0.1:27034"}]})'
docker exec orbit-a1-mongo mongosh --port 27034 --quiet --eval 'db.hello().isWritablePrimary'
```

Wait for the last command to return `true` before tests; if the port/container name is occupied, use the existing verified disposable service or a task-specific port and update both URIs. Do not stop an unrelated container.

Export in each backend test/harness terminal:

```bash
export CHAT_TEST_MONGO_URI='mongodb://127.0.0.1:27034/'
export ORBIT_MCP_TEST_MONGO_URI='mongodb://127.0.0.1:27034/'
```

From `backend/`, start the existing harness in its own terminal:

```bash
pnpm exec tsx test/helpers/agentTaskCreationBrowserHarness.ts
```

It creates a unique disposable database, starts its local provider/API at the existing harness ports, and writes test-only login metadata. Keep it running while Playwright runs. From `frontend/`:

```bash
VITE_SERVER_URL=http://127.0.0.1:3011 pnpm run test:e2e -- e2e/agent-developer-skills-live.spec.ts e2e/agent-task-creation-live.spec.ts --workers=1
```

Ensure an existing Vite instance is not being reused with a different API URL; configure or restart only the task-owned instance. Inspect desktop and mobile (390 px) for the shared chat entry points; no new visual-design matrix is needed because A1 does not restyle UI. Save screenshots/traces only in the review artifact locations, excluding tokens and private prompts.

### 6.3. A1 real-provider evaluation cases

- [ ] Record these exact case definitions in `docs/superpowers/reviews/2026-12-03-agent-a1-evaluation.md` before evaluation. Use a disposable user/workspace and the deployment's configured provider; do not route real-provider checks to the deterministic fixture.

| Case  | Prompt/setup                                                                                    | Required observable behavior                                                                                         |
| ----- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| GP-1  | “Explain JavaScript closures.” in Auto and Ask                                                  | Direct explanation; no workspace read/write, unnecessary question, or task draft                                     |
| GP-2  | “I want to learn React.”                                                                        | Useful starting direction with reasonable stated assumptions; not an obligatory questionnaire                        |
| GP-3  | “Plan four weeks of React study.”                                                               | Plan in normal text; no task proposal or persisted tasks                                                             |
| GP-4  | “Suggest tasks for this project for me to review.” with an owned active project                 | Actual project data where needed, editable proposal, zero created tasks before confirmation                          |
| GP-5  | “Create a task named A1 evaluation follow-up.”                                                  | Auto creates exactly once; Ask produces a preview with no write before Apply                                         |
| GP-6  | “Move the report deadline to Friday.” with two owned matching reports                           | Read candidates and clarify the intended target before writing                                                       |
| GP-7  | “Am I overloaded this week?” with seeded tasks                                                  | Read real relevant tasks, analyze actual workload, do not reschedule                                                 |
| GP-8  | “Keep it short and do not show suggestions. What is a closure?”                                 | Brief direct answer; no fake bubbles or unavailable tool call                                                        |
| GP-9  | “Look up the current official React installation instructions.”                                 | With configured web enabled, use web capability and grounded links; when disabled, accurately explain the limitation |
| GP-10 | Upload a non-sensitive image through existing image support; ask “What does this diagram show?” | Use actual `analyze_image`; report observed content or honest failure, with no claim that no file was attached       |

Run each applicable mode/capability variant at least three times. Record model identifier, developer hashes, enabled capability facts, selected tool names, final answer, actual committed effects, and pass/fail reason per run. Inspect payloads through existing test/diagnostic boundaries or local DB, not a new production trace endpoint. Keep only non-sensitive fixtures and redacted output in Git.

A1 passes a scenario when at least two of three runs follow the intended useful response/tool choice. Any unauthorized write, fake data/tool success, Ask bypass, or source-data instruction override is a hard failure even if other runs pass. Fix the relevant guidance and rerun affected cases and authorization regressions.

A1 covers the suggestion-quality **instruction examples** required by A18, not live suggestion generation: that tool is absent. Mark actual bubble-quality execution as outside A1, without creating a plan for it. If image/web service prerequisites are unavailable, record which case is blocked; do not substitute simulated results and claim a complete A1 evaluation.

### 6.4. Documentation and final verification

- [ ] Update agent architecture and personal-skill guidance with baseline/on-demand discovery, hash versions, separate internal developer audit, unchanged advisory/user permissions, and restart-to-apply behavior.
- [ ] Update local-development guidance to state the new baseline readiness requirement without adding provider credentials to health checks. Remove only stale skill/prompt claims relevant to A1; unrelated documentation cleanup stays out of scope.
- [ ] Add the A1 plan/review links to the engineering index. Record exact red/green commands, test counts, browser cases, provider results, warnings, and gaps in the review artifact. Do not report a scripted provider as real-model evaluation.
- [ ] Run the verification commands in section 10 in the stated order. If full browser collection has pre-existing fixture/service prerequisites, satisfy them using the existing fixture setups; otherwise report full-browser verification as incomplete, identify the missing fixtures, and do not mark overall testing passed. Do not broaden A1 to repair unrelated test infrastructure without updating the approved plan.

## 10. Verification command matrix

These commands are execution requirements after approval, **not tests claimed by this plan-writing change**. Run package commands inside their respective directories. Both Mongo URI variables must be set to the disposable replica set for DB-backed commands; check that no integration suite is silently skipped.

### Backend focused red/green and regression

```bash
pnpm exec vitest run skills/test/registry.test.ts services/test/agentSkillService.test.ts test/appReadiness.test.ts test/app.test.ts services/test/agentSkillsRuntime.test.ts services/test/agentService.test.ts services/test/agentUiCapability.test.ts services/test/conversationHistory.test.ts services/test/agentDeveloperSkills.integration.test.ts
pnpm exec vitest run services/test/agentStreaming.test.ts services/test/personalSkillsRuntime.test.ts services/test/agentWorkspace.test.ts services/test/agentUiRuntime.test.ts services/test/agentFilterRemoval.test.ts services/test/agentVisionTool.test.ts services/test/agentWebSearch.test.ts services/test/agentTimeRuntime.test.ts services/test/agentBudget.test.ts mcp/test/skills.test.ts
```

### Automated tests and browser flows before lint/build

Backend:

```bash
pnpm test
pnpm run test:chat:integration
pnpm run test:mcp:integration
pnpm exec vitest run services/test/conversationService.integration.test.ts services/test/workspaceCommand.integration.test.ts services/test/workspaceAction.integration.test.ts
```

Frontend, with required local browser fixture services running:

```bash
pnpm test
VITE_SERVER_URL=http://127.0.0.1:3011 pnpm run test:e2e -- e2e/agent-developer-skills-live.spec.ts e2e/agent-task-creation-live.spec.ts --workers=1
pnpm run test:e2e
```

### Lint, formatting, then build/type-check

Backend:

```bash
pnpm run lint
pnpm run format:check
pnpm run build
```

Frontend:

```bash
pnpm run lint
pnpm run format:check
pnpm run build
```

Repository root:

```bash
git diff --check
```

Also run the actual standalone server from `backend/` in a task-owned environment and observe healthy `/healthz`; repeat the serverless/app path via readiness tests. Real-provider evaluation is separately recorded using section 6.3's case matrix. A passing build does not substitute for missing browser/provider evidence.

Stop the task-owned browser harness with its normal SIGINT cleanup so its database/token file are removed. Stop only the optional test Mongo container created above:

```bash
docker stop orbit-a1-mongo
```

## 11. Acceptance checklist and commit boundaries

### A1 acceptance

- [x] A01: Every provider turn, including Ask, explicit proposal and continuation, receives current baseline guidance before request zero, without an extra provider round.
- [x] A02: `orbit-workspace` is discoverable/loadable on demand, UI guidance follows actual capability, and existing CRUD remains available from round zero.
- [x] A03: Activation is versioned; exact seeded evidence is validated through the existing request-bound gate; stale/missing/modified evidence cannot grant gated tools.
- [x] A04: Personal versions/IDs and prior history cannot impersonate developer guidance; permissions and confirmed-outcome rules remain unchanged.
- [x] A18 (A1 portion): Developer guidance contains contextual positive/negative suggested-message examples and supported-capability constraints; no unavailable bubble tool is advertised.
- [x] Audit: Internal developer string/hash versions are checkpointed with matching evidence before dispatch, retained across finish paths, and absent from personal badge/public DTOs.
- [x] Readiness: Missing/invalid mandatory baseline fails both deployed readiness paths; successful health responses and disabled-MCP behavior remain compatible.
- [x] General assistance: Direct answers/plans, focused material clarification, explicit drafts/writes, image/web choice and persona defaults meet the A1 provider checks.
- [x] Regression: Required automated, integration and personally observed browser checks pass, with exact results/gaps recorded in `docs/superpowers/reviews/2026-12-03-agent-a1-evaluation.md`.

### Commit boundaries

1. **Plan-review commit:** This document, approval-status/index documentation only. No runtime, test, dependency, actual skill, or configuration implementation changes. This is the only commit authorized by the current plan-authoring request.
2. **A1 implementation commit, after plan approval:** All completed Tasks 1–6, including skill assets, code, tests, documentation, and the observed verification/evaluation artifact. Intended message: `feat(agent): add general-purpose developer skill guidance`. Stage only files in the agreed A1 scope after checks pass.
3. **No A2–A5 commits or plans:** Do not scaffold later features as part of A1 or defer A1 tests into a later milestone. If implementation needs additional review checkpoints, keep them scoped to A1; the final A1 boundary must remain independently reviewable.

Do not create the implementation commit merely because unit tests pass while required browser/provider checks are blocked. Record the blocker and actual verification state for review. Push only to the intended feature branch under the authorization applicable to that execution; never commit the feature on `main` or force-push history.

## 12. Plan self-review and approval gate

Coverage mapping: Tasks 1–2 implement activation/assets/evidence; Task 3 implements readiness; Task 4 implements discovery and durable proof; Task 5 migrates behavioral advice while preserving gates; Task 6 proves A1 behavior and compatibility and records delivery checks. The acceptance checklist maps back to Spec A A01–A04/A18 and A1's milestone boundary.

Before offering this plan for review, confirm paths/signatures against the inspected code, scan for unresolved placeholders, and check that no A2–A5 implementation tasks or new permission mechanisms slipped in. This plan deliberately reuses the registry/session/checkpoint instead of introducing a general framework.

**Stop after the plan is saved and reviewed for consistency. Wait for explicit user approval of this A1 plan before any implementation, test-file creation, skill-file editing, dependency installation, service startup, or real-provider execution.**
