# AI usage measurement implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record user operations and actual AI dispatches before choosing a plan policy.

**Architecture:** A write-only shared port feeds a private MongoDB ledger. A request-local transport observer counts SDK sends; only the typed SDK completion or stream supplies counts. No admin dependency or reader.

**Tech Stack:** Node 22, TypeScript NodeNext, OpenAI SDK, Mongoose, Vitest, Playwright. No new dependency.

**Spec:** [P2a contract](../specs/2026-12-29-admin-ai-operations-design.md), superseding Task 16's P1 dependency only for collection.

## Global Constraints

- UTC, server-generated group and attempt UUIDs, authenticated owner. Delete with user; TTL 90 days. Pending older than one hour becomes unknown.
- No content, provider errors, credentials or API changes. No extra dispatches or quota. `AI_STREAM_INCLUDE_USAGE=true` is explicitly opt-in. Storage failure does not break a turn.
- Paths relative to `backend/` except `frontend/` and `docs/`. Use pinned pnpm in each package and `CHAT_TEST_MONGO_URI` pointing at a disposable replica set.

---

### Task 1: Durable attempts

**Files:** create `src/shared/libs/usagePort.ts`, `src/modules/usage/{index,usage.model,usage.service}.ts`, `test/adminUsage.integration.test.ts`; modify `src/bootstrap.ts`, `src/app.ts`, `eslint.config.js`, `test/moduleBoundaries.test.ts`.

- [ ] Test repeated starts, racing terminal writes and deletion. Seed expired vs fresh pending attempts and verify index TTL and nullable counts. Assert shared cannot import usage. Run `pnpm exec vitest run test/adminUsage.integration.test.ts test/moduleBoundaries.test.ts` and see missing port/boundary fail.

```ts
await usageWriter.start(event);
await Promise.all([usageWriter.finish(result), usageWriter.finish(result)]);
expect(await Usage.countDocuments({ _id: event.attemptId })).toBe(1);
```

- [ ] Define `UsageWriter.start(event: UsageStart): Promise<void>` and `finish(result: UsageFinish): Promise<void>` with only spec fields. Use explicit projection and `_id` conditional operations. Wire at bootstrap with `registerUserDeletedHook`, initialize recovery after DB connection and throttle subsequent sweeps. Register as L4.

```ts
await Usage.updateOne(
  { _id: result.attemptId, outcome: "pending" },
  { $set: terminal },
);
```

- [ ] Rerun the focused suite; expect green. Commit the ledger and boundary tests.

### Task 2: SDK observation

**Files:** create `src/shared/libs/aiUsage.ts`, `test/aiUsage.test.ts`; modify `src/shared/libs/aiClient.ts`, `src/modules/chat/{controllers/aiController,agent/services/aiService,__tests__/aiService.test}.ts`.

- [ ] Use a real SDK with a local fake HTTP transport. Test pre-dispatch failure, rejected writes, sanitized fields, HTTP retry, parallel owners, unknown vs zero and unchanged provider errors. Run `pnpm exec vitest run test/aiUsage.test.ts aiService.test.ts` before implementation; expect missing observer.

```ts
expect(new Set(starts.map((row) => row.groupId)).size).toBe(1);
expect(new Set(starts.map((row) => row.attemptId)).size).toBe(2);
```

- [ ] `createUsageGroup(ownerId: string)` returns a fresh immutable logical group. Pass group, model, feature and optional signal to `measureCompletion` around the typed provider operation. Inject `usageFetch` into the SDK, observe each dispatch with AsyncLocalStorage, chain writes per attempt and use `performance.now()` for elapsed time. Never inspect request or response bodies in the transport. Propagate the authenticated owner to direct chat and task generation. Preserve SDK retry behavior.

```ts
const group = createUsageGroup(String(userId));
const response = await measureCompletion(
  { group, feature: "chat", model },
  operation,
);
```

- [ ] Rerun focused tests and check that no SDK retries were added. Commit the observer and direct paths.

### Task 3: Agent, streaming and vision

**Files:** modify `src/modules/chat/agent/services/agentService.ts`, `src/modules/attachments/attachmentVisionService.ts`, `src/shared/libs/{visionClient,aiUsage}.ts`, `.env.example`, `test/aiUsage.test.ts`, `src/modules/chat/__tests__/agentStreaming.test.ts`.

- [ ] Add failing tests for opt-in/default streaming, usage-only chunks, interrupted and failed streams, and an Agent → vision → Agent sequence. Run `pnpm exec vitest run test/aiUsage.test.ts agentStreaming.test.ts` and confirm missing behavior.

```ts
expect(starts.map((row) => row.feature)).toEqual(["agent", "vision", "agent"]);
expect(new Set(starts.map((row) => row.groupId)).size).toBe(1);
```

- [ ] Create one group at `chatWithMcp` entry; pass it through existing authorized attachment analysis. Wrap stream creation and iteration in `measureStream` so the observer reads usage before `readAiStream` skips empty choices. Pass original chunks through unchanged. Classify aborted signals separately from timeout. Preserve final reported counts, not a sum.

```ts
const options =
  process.env.AI_STREAM_INCLUDE_USAGE === "true"
    ? { stream_options: { include_usage: true } }
    : {};
```

- [ ] Rerun focused tests and `pnpm test` with the disposable DB. Use Playwright Chromium against local Orbit and a controlled provider; send a chat and check the rendered response against MongoDB. Run `pnpm run lint`, `pnpm run format:check`, `pnpm run build && pnpm test` in backend, `pnpm run lint && pnpm run build` in frontend, and `git diff --check`. Commit integrations and tests. Report exact results and gaps.
