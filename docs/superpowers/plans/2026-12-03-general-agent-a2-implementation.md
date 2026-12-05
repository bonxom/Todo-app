# A2 Suggested Replies Implementation Plan

## Review follow-up — 2026-12-04

Authorized after the A2 validation review. This is a bounded correction to A2, not an A3–A5 implementation plan.

1. Add failing integration assertions for committed suggestion publication/suppression diagnostics, duplicate/stale finish calls, and clarification clearing. Reuse the existing policy, metrics sink and disposable Mongo harness.
2. Add low-cardinality publication/suppression metrics. Record terminal decisions only after a successful fenced transaction; record runtime clearing in the existing agent metrics. Do not log suggested text, alter persisted/public contracts or add storage.
3. Replace the A2 screenshot directory with Playwright's per-test output path. Verify the existing browser scenarios and generated artifacts; no extra unit test for the path plumbing.
4. Correct the focused Playwright command to `pnpm exec playwright test ...` and document fixture prerequisites/full-suite gaps honestly. Complete any available provider checks without claiming blocked cases passed.
5. Run focused red/green, complete package tests, the enabled/disabled A2 browser suites, lint, format, builds and `git diff --check`. Update the A2 review with exact results and remaining blockers. Commit this follow-up separately and push `feat/general-agent-a2`.

Acceptance: publication counts follow committed outcomes (including stop/deadline), stale/repeated finishes do not count again, suppression reasons contain no user text, screenshots stay in test artifacts, ordinary chat and Ask/Auto contracts remain unchanged. External provider/fixture blockers remain explicit acceptance gaps.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Implemented on `feat/general-agent-a2`; real-provider checks resumed and passed after the 2026-12-04 user-voice and legacy-content corrections. Acceptance still has the broader E2E gaps recorded in the [A2 evaluation and review](../reviews/2026-12-03-agent-a2-evaluation.md#7-provider-resumption-and-content-corrections-2026-12-04). Earlier follow-up fixes cover diagnostics, recovery cleanup and portable browser artifacts. A3–A5 and Document Reading remain unstarted.

**Goal:** Let the agent publish useful suggested next messages and let users send their visible text through ordinary chat, with durable history and reliable streaming/reload behavior.

**Architecture:** Add one internal metadata tool, one nullable candidate field on the existing turn, and additive response/capability fields. Reuse A1's agent/checkpoint hooks and existing terminal transactions, snapshot/history projections, reply hydration, send lock, request IDs, and retry path. Render small buttons in the shared transcript; introduce no suggestion selection protocol, consumption state, new endpoint, or autonomous action.

**Tech Stack:** Existing Node.js 22, pinned pnpm 11.21.0, TypeScript, Express, Mongoose, Zod, React, Tailwind, Vitest, and Playwright. No dependency additions are expected.

**Spec:** [Approved Spec A](../specs/2026-12-03-general-agent-conversation-design.md), sections 5, 6.1, 8–11, and A2's boundary in section 12; acceptance A05–A12 and the A2 portion of A18.

## Global Constraints

- Plan and implement **A2 only**. Do not redesign `grill_user`, add composer reply modes, fix supersede routing, simplify existing A2UI, add document tools, or create A3–A5 plans.
- A bubble click sends exactly its visible text through the existing ordinary send path. Keep both chat request schemas and fingerprints unchanged.
- Do not add selection/group/reply/source IDs, special approval payloads, consumption transactions, expiry checks, new suggestion endpoints/errors, or server comparisons against generated text.
- `suggest_replies` is internal to authenticated conversation turns, available in Ask/Auto when enabled, without `ui-composition` prerequisites and independently of A2UI/block flags.
- Strict input: 1–4 unique entries, each with one trimmed text field of 1–200 characters; no newline/control characters or extra fields. One field is both label and sent message.
- One candidate list per turn; later valid calls replace it. Invalid input preserves a previous valid list. No candidate appears while processing.
- Publish only with a useful completed answer and no pending clarification, proposal, or editable preview. Explicit proposal turns and proposal continuations do not expose the tool. All non-completed terminal states suppress suggestions.
- Preserve Ask/Auto, actual tool permissions, ownership, execution-token fences, quota, receipt, cancellation/deadline precedence, and A1 developer-skill evidence.
- Do not change reply-block kinds/version, add bubble SSE delta events, raise turn/provider/tool/payload limits, or add another LLM/validation service.
- Keep account isolation, local drafts, dirty guards, accessibility, and English/Vietnamese i18n. No raw suggestion content in logs/analytics or localStorage.
- Every task has red/green evidence. Complete required application/browser/provider checks before the dedicated A2 implementation commit. Separate user-facing release is not required.

---

## 1. Planning baseline and branch handling

Planning is performed on `docs/general-agent-specs`. The completed A1 implementation is commit `51bf8e34e1a451726b37118ec9ab42ea3184e69b`, merged into this branch by `9ca34da` (PR #49). A2 integration points were read from that completed revision; no A1 tests or provider evaluation were rerun. The plan commit is based on the merged A1 code and preserves the existing A1 history and review links.

A1 already supplies the current baseline skill and developer audit. Its memory checkpoint callback has six arguments and its repository checkpoint has eight. Append A2 data after those arguments rather than overwriting them or following the pre-A1 signatures.

After plan approval, create the A2 feature branch from the docs branch containing the completed A1 merge and this approved plan:

```bash
git switch docs/general-agent-specs
git switch -c feat/general-agent-a2
```

Do not amend or move A1's implementation commit. If execution uses a managed worktree, use that workspace's branch mechanism. Do not implement on `main` or force-push.

No execution preflight, application tests, service startup, or dependency installation in this plan is performed by the current plan-writing task.

## 2. Current integration points and interfaces

| Existing owner                                   | A2 use                                                                                                                                            |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agentService.chatWithMcp`                       | Add an internal metadata-tool branch before MCP dispatch; keep its existing return union                                                          |
| A1 `AgentMemory.checkpoint`                      | Append a seventh optional argument for candidate state                                                                                            |
| `chatTurnRepository.checkpoint`                  | Append a ninth optional argument, preserving the existing atomic fence                                                                            |
| `runConversationTurn`                            | Track the latest candidate through the callback; supply it to terminal handling                                                                   |
| Legacy `chatTurnRepository.finish`               | Append the candidate as optional argument ten and publish/clear inside the existing transaction                                                   |
| `chatStreamRepository.finishInSession`           | Publish/clear after effective terminal status and canonical content are resolved; include metadata in saved result/event                          |
| `resultFor`, `turnMessages`, `toSnapshot`        | Add bounded public metadata only for eligible completed turns                                                                                     |
| `ChatField.jsx`                                  | Own composer/draft eligibility and render under the latest actual message; `Bubble.jsx` is the assistant launcher and is not the message renderer |
| `useConversationSession.receive`, stream reducer | Carry additive metadata into bot messages through legacy and streaming paths                                                                      |
| `replyService.hydrateReply`                      | Already fetches a full authenticated snapshot but currently returns/caches only blocks; retain suggestions from that same fetch                   |
| `useConversationChat.send`                       | Remain the single ordinary send/retry/optimistic-message authority                                                                                |

### Shared shapes and small helpers

```ts
// backend/types/ISuggestedReplies.ts; mirror the public type in FE domain.ts
export type SuggestedReplies = {
  version: 1;
  replies: Array<{ text: string }>;
};

// New optional internal data, separate from developerSkillsUsed:
// ChatTurn.suggestedReplies?: SuggestedReplies | null
// AgentMemory.checkpoint argument 7: suggestedReplies?: SuggestedReplies | null
// chatTurnRepository.checkpoint argument 9: same
// chatTurnRepository.finish argument 10: same
// TurnOutcome.suggestedReplies?: SuggestedReplies | null
```

Use `undefined` for “no candidate update”, `null` for explicit clearing, and a validated object for replacement. During processing, the turn field contains an internal candidate; public projection never reveals it until successful publication. Terminal transactions normalize the field to the published object or `null`.

Keep business logic in one focused service plus its validator/config, not a stateful framework:

```ts
// backend/config/suggestedReplies.ts
export const isSuggestedRepliesEnabled = (): boolean =>
  process.env.CHAT_SUGGESTED_REPLIES_ENABLED === "true";

// backend/validations/suggestedReplyValidation.ts
export const suggestRepliesInputSchema: z.ZodType<
  Pick<SuggestedReplies, "replies">
>;
export function parseSuggestRepliesInput(raw: unknown): SuggestedReplies;

// backend/services/agentSuggestedReplyService.ts
export const suggestRepliesTool: ChatCompletionTool;
export function publicSuggestedReplies(
  turn: SuggestionTurn,
): SuggestedReplies | undefined;
```

Define the service-local structural type using existing backend types:

```ts
type SuggestionTurn = Pick<ChatTurn, "status"> &
  Partial<
    Pick<
      ChatTurn,
      | "response"
      | "suggestedReplies"
      | "intent"
      | "proposalId"
      | "proposalResolution"
      | "interactions"
      | "uiSurface"
      | "reply"
    >
  >;
```

The helper checks the flag, effective terminal status, actual answer, and pending/proposal/editable-surface conditions. It also validates stored metadata defensively; malformed legacy/corrupt metadata is omitted without breaking an answer. Use this same helper for finish and public projection so policy does not drift.

Detect editable workspace/form surfaces using existing catalog constants and stored surface/reply-block metadata, including proposal IDs on blocks. Do not reject ordinary text, a valid read-only surface, or simple non-editable task-action buttons merely because UI exists. Existing task/proposal confirmation protocols remain authoritative.

## 3. Affected files

All paths are repository-relative. Existing files are modified only where an A2 test requires it.

| Responsibility                    | Files                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tool input and publication policy | Create `backend/types/ISuggestedReplies.ts`, `backend/config/suggestedReplies.ts`, `backend/validations/suggestedReplyValidation.ts`, `backend/services/agentSuggestedReplyService.ts`, `backend/services/test/agentSuggestedReplyService.test.ts`                                                                                                                                                                             |
| Internal dispatch/checkpoint      | Modify `backend/services/agentService.ts`, `backend/types/IAgent.ts`, `backend/types/IChatTurn.ts`, `backend/models/ChatTurn.ts`, `backend/repositories/chatTurnRepository.ts`, `backend/services/conversationTurnService.ts`; extend `backend/services/test/agentSkillsRuntime.test.ts`                                                                                                                                       |
| Terminal/result projection        | Modify `backend/types/IChatStream.ts`, `backend/repositories/chatStreamRepository.ts`, `backend/utils/conversationView.ts`; extend `backend/services/test/conversationHistory.test.ts`, `backend/repositories/test/chatStreamRepository.integration.test.ts`, `backend/services/test/chatStreamingHttp.integration.test.ts`; create `backend/services/test/suggestedReplies.integration.test.ts`                               |
| Capability projection             | Modify `backend/controllers/aiController.ts`, `backend/services/conversationService.ts`, `frontend/src/shared/services/aiService.ts`, `frontend/src/shared/types/domain.ts`, `frontend/src/features/tasks/hooks/useConversationSession.ts`                                                                                                                                                                                     |
| FE validation and recovery        | Create `frontend/src/shared/services/suggestedReplyValidation.ts`; modify `frontend/src/shared/services/replyService.ts`, `frontend/src/features/tasks/hooks/useChatRunStream.ts`, `frontend/src/features/tasks/hooks/chatStreamReducer.ts`; extend existing reply-service, stream-hook, and reducer tests                                                                                                                     |
| Shared rendering/send             | Create `frontend/src/features/tasks/components/chat/SuggestedReplies.tsx`; modify `frontend/src/features/tasks/components/chat/ChatField.jsx`; create `frontend/src/features/tasks/components/test/SuggestedReplies.test.tsx`; extend `frontend/src/features/tasks/components/test/ChatField.test.jsx` and `frontend/src/features/tasks/hooks/test/useConversationAttachments.test.tsx` where ordinary send/retry is exercised |
| User-facing copy                  | Modify `frontend/src/shared/i18n/locales/en/agent.json`, `frontend/src/shared/i18n/locales/vi/agent.json`                                                                                                                                                                                                                                                                                                                      |
| Browser checks                    | Extend the A1 version of `backend/test/helpers/agentTaskCreationBrowserHarness.ts`; create `frontend/e2e/agent-suggested-replies-live.spec.ts`                                                                                                                                                                                                                                                                                 |
| Guidance/docs                     | Use the already capability-aware A1 `conversation` skill; change its examples only if A2 provider evaluation demonstrates a gap. Update `docs/agent-chat-architecture.md`, `docs/development.md`, `docs/README.md`; create `docs/superpowers/reviews/2026-12-03-agent-a2-evaluation.md` during implementation                                                                                                                  |

Do not modify request validators/fingerprints, `skills/policy.ts`, MCP tool registration, business services, clarification UI, or A2UI renderers for A2. No new response field is added to a user-message payload.

## 4. Task 1 — Validate the tool and define publication policy

**Consumes:** Approved shapes and existing catalog/turn types. **Produces:** Parser, feature flag, internal tool definition, and the shared publication helper.

- [ ] **1.1 Write failing validation/policy tests.** Representative cases:

```ts
it("keeps visible text and rejects equivalent suggestions", () => {
  expect(
    parseSuggestRepliesInput({
      replies: [{ text: "  Compare Redis and MongoDB  " }],
    }),
  ).toEqual({
    version: 1,
    replies: [{ text: "Compare Redis and MongoDB" }],
  });
  expect(() =>
    parseSuggestRepliesInput({
      replies: [{ text: "Compare Redis" }, { text: " compare   redis " }],
    }),
  ).toThrow();
});
```

Table-drive zero/five entries; empty/overlong text; non-string values; unknown top-level/item keys; newline, tab, C0/C1 controls and Unicode line separators; normalization-equivalent Unicode; and valid 200-character boundaries. Reject controls **before** trim so a newline at an edge is not silently accepted.

With the flag enabled, test publication for a completed useful answer and omission for processing/stopping/failed/cancelled/timed_out/interrupted, empty answer, pending question, explicit proposal/continuation, proposal reply block, workspace preview, and editable form. Test eligible read-only UI, legacy absence, malformed stored candidates, and independent A2UI/block flags. Disabled suggestions must not affect ordinary chat.

- [ ] **1.2 Run red from `backend/`.**

```bash
pnpm exec vitest run services/test/agentSuggestedReplyService.test.ts
```

Expected: missing A2 parser/tool/policy behavior, not a test database/configuration error.

- [ ] **1.3 Implement strict validation and the small service.** Use Zod strict objects, current string-length conventions, and a canonical duplicate key:

```ts
const duplicateKey = (text: string) =>
  text.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
```

Return `{ version: 1, replies }` with trimmed text, never IDs or separate hidden messages. Define the OpenAI-compatible internal tool from the same schema with a short description explaining user-perspective optional messages, no mutation, and continuation of the turn. Do not add a keyword blacklist or an LLM quality-approval pass.

Implement `publicSuggestedReplies` from the structural turn facts described in section 2. For canonical text blocks/read-only surfaces, count actual stored response/fallback content as an answer. Do not inspect rendered HTML or model claims to determine eligibility.

- [ ] **1.4 Run green and retain exact output bounds.**

```bash
pnpm exec vitest run services/test/agentSuggestedReplyService.test.ts
```

Log only counts/reasons when appropriate, not suggestion text. No deployment flag is enabled in a real environment during this task.

## 5. Task 2 — Integrate the internal tool and fenced candidate checkpoint

**Files:** `backend/services/agentService.ts`, `backend/types/IAgent.ts`, `backend/types/IChatTurn.ts`, `backend/models/ChatTurn.ts`, `backend/repositories/chatTurnRepository.ts`, `backend/services/conversationTurnService.ts`, and runtime tests.

**Consumes:** Task 1 and A1's six/eight-argument checkpoint contracts. **Produces:** One durable candidate, with the normal agent loop continuing after tool execution.

- [ ] **2.1 Add runtime red tests using the A1 `agentSkillsRuntime.test.ts` provider mock.** Supply authenticated context and conversation/turn IDs in memory. Stub `CHAT_SUGGESTED_REPLIES_ENABLED=true` only for relevant tests.

```ts
completion
  .mockResolvedValueOnce(
    response(
      call("suggest-1", "suggest_replies", {
        replies: [{ text: "Compare Redis and MongoDB" }],
      }),
    ),
  )
  .mockImplementationOnce(async (payload) => {
    expect(results(payload.messages)).toContainEqual({
      ok: true,
      count: 1,
      replacesPrevious: false,
    });
    expect(checkpoint.mock.lastCall?.[6]).toEqual({
      version: 1,
      replies: [{ text: "Compare Redis and MongoDB" }],
    });
    return done;
  });
```

Use the suite's existing `call/response/results/done/context` helpers and a `vi.fn().mockResolvedValue(undefined)` checkpoint. Assert normal final text, no pending interaction, no business activity/write, and two provider calls for suggestion → answer, with no extra forced summary call.

Add replacement, invalid-after-valid preservation, multiple-call order, limit accounting, checkpoint failure, flag-off/unmanaged-call non-exposure, independent UI flags, and explicit proposal/continuation non-exposure cases. Fabricated unavailable calls must use existing denial handling. A valid `grill_user` in the same batch discards suggestions and preserves the existing prevention of unexecuted writes. A preview/proposal produced later must suppress the candidate.

- [ ] **2.2 Run red from `backend/`.**

```bash
pnpm exec vitest run services/test/agentSkillsRuntime.test.ts services/test/agentSuggestedReplyService.test.ts
```

Expected: missing internal tool/candidate checkpoint behavior. Do not repair unrelated A1 behavior or rerun A1's separate provider audit.

- [ ] **2.3 Add optional candidate state to the existing turn/schema/checkpoint.** Use a bounded nested schema, `default: null`, and the shared type. Append after `developerSkillsUsed`:

```ts
// Preserve the existing checkpoint selector and other fields.
...(suggestedReplies !== undefined ? { suggestedReplies } : {})
```

Messages, tool receipt, candidate, developer audit and existing reply state must share one checkpoint update. A stale execution token, non-processing status, or expired lease cannot update the candidate. Do not create a separate collection or write after the checkpoint succeeds.

- [ ] **2.4 Add the special tool branch before ordinary MCP business dispatch.** Compute availability once per turn from the flag, authenticated conversation context, and non-proposal/non-continuation scope. Add the tool to provider definitions only when available; do not add it to `skills/policy.ts` or external MCP.

Keep a local candidate, initially undefined. On a valid call:

```ts
const next = parseSuggestRepliesInput(args);
const replacesPrevious = suggestedReplies != null;
suggestedReplies = next;
messages.push({
  role: "tool",
  tool_call_id: toolCall.id,
  content: JSON.stringify({
    ok: true,
    count: next.replies.length,
    replacesPrevious,
  }),
});
await checkpoint();
```

The branch continues the loop. It uses existing argument-size limits, attempt accounting, error results, cancellation checks, and provider-source handling. A failed parse must not change the candidate. Clear it explicitly before a displayed clarification/proposal/preview where those paths terminate early. Do not modify gate acceptance or role/scope checks for business tools.

The existing tool call/result pair and checkpoint establish replay identity. Recovery must not rerun the completed tool or invent a new candidate ID. Existing interruption policy still terminates interrupted runs instead of reexecuting them.

- [ ] **2.5 Carry candidate through `runConversationTurn` without changing `chatWithMcp`'s return union.** Track the seventh callback argument locally, preserving `undefined` versus `null`, and forward it as repository argument nine. Use the latest value for the legacy/stream terminal paths in Task 3. Do not overwrite A1 audit metadata or return metadata as assistant text.

- [ ] **2.6 Run green with focused loop and fence tests.**

```bash
pnpm exec vitest run services/test/agentSkillsRuntime.test.ts services/test/agentSuggestedReplyService.test.ts
```

The new Mongo fence/replay cases belong to the integration suite introduced in Task 3. The metadata tool may consume a normal model tool attempt but must not increase any budget.

## 6. Task 3 — Commit publication atomically and project it everywhere

**Files:** Legacy/stream repositories, `conversationTurnService.ts`, `IChatStream.ts`, `conversationView.ts`, capability owners, and backend integration/history tests.

**Consumes:** A checkpointed candidate. **Produces:** Public metadata only after the effective terminal outcome is committed, on both existing chat transports.

- [ ] **3.1 Write persistence/projection red tests using existing disposable Mongo helpers.** Create `suggestedReplies.integration.test.ts` with `connectChatTestMongo`, `createUserAndConversations`, `claimFor`, and `disconnectChatTestMongo`. Mock/fixture the provider as existing HTTP integration suites do.

Cover this state table through real repository writes, not only fake objects:

| State/flow                                                   | Expected metadata                                                            |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Processing candidate checkpoint                              | Saved internally, absent from GET snapshot/history/public messages           |
| Completed text answer                                        | Published with exactly the validated text/order                              |
| Candidate followed by valid replacement                      | Only replacement published                                                   |
| Candidate followed by invalid input                          | Previous valid list survives if answer completes                             |
| Read-only UI or ordered text/UI reply                        | List appears after the complete answer                                       |
| Pending question, proposal, workspace preview, editable form | Candidate cleared and omitted publicly                                       |
| Provider failure, cancel, timeout, interruption/recovery     | No actionable metadata, regardless of earlier checkpoint                     |
| Stop/deadline wins the race against completion               | Effective cancelled/timed_out result wins; no list                           |
| Repeated finish or same request replay                       | Same result, no duplicate message or metadata mutation                       |
| Legacy turn without candidate or malformed saved metadata    | Ordinary answer unaffected; no list                                          |
| Flag disabled after an earlier completed answer              | Public projection/client capability hide suggestions; typed chat stays valid |

Also assert foreign-user conversation/snapshot requests remain denied and developer audit stays internal. Assert A2 leaves request schemas/fingerprints unchanged; an identical ordinary message is equally valid regardless of whether it was once suggested.

- [ ] **3.2 Write resultRef/stream red cases.** Extend `chatStreamingHttp.integration.test.ts` and `chatStreamRepository.integration.test.ts`: inspect live SSE, terminal notification, stored `finalResult`, GET snapshot, reload/history and pagination, with block messages on/off. Include maximum-size Unicode suggestions beside a large reply using `resultRef`; keep events within the existing 16 KiB payload limit.

- [ ] **3.3 Run red with a disposable replica set, from `backend/`.**

```bash
pnpm exec vitest run services/test/suggestedReplies.integration.test.ts repositories/test/chatStreamRepository.integration.test.ts services/test/chatStreamingHttp.integration.test.ts services/test/conversationHistory.test.ts
```

A skipped integration suite is not red/green evidence. Use both existing test Mongo environment variables where required; never point these helpers at an application database.

- [ ] **3.4 Publish inside existing finish transactions.** Append optional candidate argument ten to legacy `finish`. The local conversation finish wrapper supplies the latest candidate while retaining all current reply arguments. Forward it as `TurnOutcome.suggestedReplies` in streaming execution.

Inside each terminal transaction, first resolve final response/reply/interaction/proposal facts and the **effective** terminal status. For streaming, this must occur after the existing stop/deadline override. Apply `publicSuggestedReplies` to that terminal turn view, then set:

```ts
turn.suggestedReplies = published ?? null;
```

Persist that field together with status, final result, slot release, and terminal event. Legacy update-based finish uses the same value in its transactional `$set`. Update the finalized in-memory view used by `runConversationTurn` return paths as well: projecting its original input `turn` after finish would otherwise omit the newly saved list. `finishWithProposal` explicitly clears the candidate. Error/recovery finish paths cannot retain a candidate as published data. Keep receipts and already committed business outcomes intact.

Do not trust a stale success/result object after a stop wins. Do not copy `outcome.result.suggestedReplies` directly without final policy checks.

- [ ] **3.5 Preserve metadata through canonical results and compact resultRef events.** Add optional `suggestedReplies` to backend `PublicChatResult` and public result/message projections. In `finishInSession`, copy the bounded published list into both canonical `finalResult` and the compact `finishPayload.result` after `terminalReplyNotification` is created, just as existing activities/skills are retained.

`toSnapshot` must not lose it when `turn.finalResult` is preferred over a reconstructed result. On reads, filter saved metadata through the current feature/status policy without changing historical text. `resultFor` and the appropriate bot message from `turnMessages` include it once; interaction/user messages never carry it. Check reply blocks for proposal/editable surfaces even when the legacy top-level fields are absent.

No new SSE event, reply block, reply version, resultRef token, or hydration endpoint is introduced. Do not raise payload limits; maximum-bound suggestions and existing terminal metadata must fit the current transport contract, with large answer bodies remaining behind `resultRef` as today.

- [ ] **3.6 Add capability facts at both existing sources.** Include `suggestedReplies: isSuggestedRepliesEnabled()` in `/api/ai/conversations/capabilities` and conversation snapshot capabilities. Default false; no real environment file is changed. New input validation/error codes are unnecessary because every click is ordinary chat.

- [ ] **3.7 Run green and affected lifecycle tests.**

```bash
pnpm exec vitest run services/test/suggestedReplies.integration.test.ts repositories/test/chatStreamRepository.integration.test.ts services/test/chatStreamingHttp.integration.test.ts services/test/conversationHistory.test.ts services/test/chatRunRecovery.integration.test.ts services/test/replyTransfer.integration.test.ts
```

## 7. Task 4 — Keep suggestions through FE receive, stream, and hydration

**Files:** FE domain/capability types, `aiService.ts`, `useConversationSession.ts`, stream reducer, `replyService.ts`, `useChatRunStream.ts`, the small FE validator, and existing tests.

**Consumes:** Additive server metadata. **Produces:** Consistent terminal `ConversationMessage.suggestedReplies` without a second source of truth or new network protocol.

- [ ] **4.1 Write red service/reducer tests.** Write tests for the planned public shape in `domain.ts`, optional response/message metadata, and capability loading. The type/wiring changes occur in step 4.3, after red evidence; `ChatPayload` must remain unchanged.

Test legacy `receive`, initial history, terminal stream events, reconnect snapshot, `resultRef` hydration, block messages on/off, duplicate event sequences, account switches, and malformed optional metadata. Processing/failure messages must not show candidate lists.

Representative reducer assertion using its existing snapshot/event helpers:

```ts
expect(projectMessage(completedSnapshot, false).at(-1)).toMatchObject({
  suggestedReplies: {
    version: 1,
    replies: [{ text: "Compare Redis and MongoDB" }],
  },
});
```

Construct `completedSnapshot` with the existing required fields and `result.suggestedReplies`; assert its processing/failed variants omit the property. Do not assert that arbitrary unreadable metadata must break the whole message.

- [ ] **4.2 Run red from `frontend/`.**

```bash
pnpm exec vitest run src/shared/services/test/replyService.test.ts src/features/tasks/hooks/test/chatStreamReducer.test.ts src/features/tasks/hooks/test/useChatRunStream.test.tsx src/features/tasks/hooks/test/conversationSkills.test.tsx
```

The inspected stream-hook test is `src/features/tasks/hooks/test/useChatRunStream.test.tsx`; extend that existing suite.

- [ ] **4.3 Add one defensive FE metadata parser and wire the existing paths.** Export `parseSuggestedReplies(raw: unknown): SuggestedReplies | undefined` from the new FE validation file. It returns the validated public shape or `undefined`, without changing valid text. Reuse the same 1–4/200-character/control/unique constraints with existing Zod, and do not parse a hidden command or normalize a label into a different submitted message.

Mirror `SuggestedReplies` in `domain.ts`, add optional response/message metadata and the capability to existing service/session types, and leave `ChatPayload` unchanged. Add metadata to `receive` and stream `ResultEnvelope/projectMessage` only for completed messages. Keep `load/loadEarlier` as the canonical conversation history path. Default missing capability to false; old servers and messages continue to render normally.

- [ ] **4.4 Extend existing reply hydration, keeping its cache and guards.** There is one production caller, `useChatRunStream`. Change the internal result cached by `hydrateReply` to:

```ts
export type HydratedReply = {
  reply?: PublicReply;
  suggestedReplies?: SuggestedReplies;
};
```

Use the **same** authenticated `getTurn` response already fetched by this function. Validate a supplied reply using the existing parser and retain valid optional suggestions. A valid completed text/metadata-only snapshot can return no reply; a supplied corrupt reply must still follow existing failure/retry behavior. Do not invent an empty reply just to hide an error.

Update the sole hook caller and `HYDRATE_REPLY_SUCCESS` action to merge metadata as well as any reply, including a terminal notification with no blocks. Keep existing terminal metadata when older servers/hydration results omit the field. Keep generation/session checks, account-scoped cache keys, deduplicated fetches, cache reset/limits, and retry behavior. Add no new hydration cache or extra endpoint.

- [ ] **4.5 Run green.**

```bash
pnpm exec vitest run src/shared/services/test/replyService.test.ts src/shared/services/test/aiService.test.ts src/features/tasks/hooks/test/chatStreamReducer.test.ts src/features/tasks/hooks/test/useChatRunStream.test.tsx src/features/tasks/hooks/test/conversationSkills.test.tsx
```

Verify one fetch per existing hydration cache key and rejection of stale account responses.

## 8. Task 5 — Render lightweight bubbles and call ordinary send

**Files:** New `SuggestedReplies.tsx` and component test; existing `ChatField.jsx`, its tests, ordinary-send hook tests, and English/Vietnamese agent translations.

**Consumes:** Terminal metadata/capability from Task 4 and existing `onSendMessage`, composer state, `chat.confirmDiscard`, send lock, and retry state. **Produces:** Accessible suggested messages beneath the latest completed answer, without editing clarification or A2UI.

- [ ] **5.1 Add red component and ChatField integration tests.** The new component's narrow contract is:

```ts
type SuggestedRepliesProps = {
  replies: Array<{ text: string }>;
  disabled: boolean;
  disabledReason?: string;
  onSelect: (text: string) => void | Promise<void>;
};
```

Use React Testing Library/userEvent. For `ChatField`, reuse its `defaultChat` fixture extended with `capabilities: { suggestedReplies: true }`, a completed bot message carrying the public list, and `onSendMessage: vi.fn().mockResolvedValue(true)`.

```ts
await user.click(
  screen.getByRole("button", {
    name: "Compare Redis and MongoDB",
    exact: true,
  }),
);
expect(onSendMessage).toHaveBeenCalledExactlyOnceWith(
  "Compare Redis and MongoDB",
);
```

Assert complete text is visible, keyboard Enter/Space works, loading/pending disables buttons, and malformed optional metadata does not crash the answer. Add integration cases for no capability, processing/stopping, failed terminal, pending question/preview, newest actual message being a user message, history pagination, draft text/files/selected slash skill, dirty-form guard cancellation, unknown-admission retry, account/conversation changes, and two rapid clicks.

- [ ] **5.2 Run red from `frontend/`.**

```bash
pnpm exec vitest run src/features/tasks/components/test/SuggestedReplies.test.tsx src/features/tasks/components/test/ChatField.test.jsx src/features/tasks/hooks/test/useConversationAttachments.test.tsx
```

Expected: absent component/projection/send behavior. The existing ordinary attachment/retry tests remain unchanged in intent.

- [ ] **5.3 Add the small presentation component.** Render ordinary `type="button"` elements with quiet semantic-token styling, thin borders, wrapping complete text, at least 44×44 px targets, and visible keyboard focus. No extra card, decorative icon/title, horizontal clipping, or Markdown-generated HTML.

A screen-reader group label and disabled reason come from i18n. Suggested message text comes from the validated model metadata and is not translated/rephrased by the frontend. Keep the disabled explanation readable/accessible rather than tooltip-only. Do not change the assistant-launcher `Bubble.jsx`.

- [ ] **5.4 Compute eligibility in the shared ChatField owner.** Use the actual full `messages` array **before** its existing display filtering. Only its final eligible bot message can receive suggestions; do not search backward for an older bot answer when a newer user/message exists.

Require capability true, valid metadata, useful answer, no processing/stopping run, no pending interaction/editable preview, and no conflicting send/recovery state. A non-null `activeRun` can already be terminal; use its status/`chat.isStreaming`, not object presence alone. Loading earlier pages must not replace the current conversation tail or reactivate old suggestions.

Pass the list/callback into `ChatMessageItem` and render after its full text/reply/surface content. Do not add a new transcript host, wrap/reorder every message, or append suggestions to an intermediate reply block. Preserve current legacy/block fallback rendering.

- [ ] **5.5 Wire the callback to ordinary send.** Do not route through `handleSubmit`, which can prepend a selected slash-skill marker. Do not clear/replace the composer or attach its files. Disable suggestions when composer text, files, or an unsent selected slash skill is present, with an explanation to send/clear that draft first.

For an otherwise eligible click, call the existing dirty guard. After awaiting it, recheck current session revision, conversation, latest message and send eligibility using current refs before dispatch. The callback may outlive a dialog/account change; do not send into a different session. Then:

```ts
await onSendMessage(text);
```

No second optimistic message or local suggestion-consumption store is needed. Existing `chat.send` synchronously locks admission and creates the one user message/request. Its pending request carries retries after an unknown network outcome; other suggestions remain disabled. When acceptance is known, the new user message makes the previous list ineligible. Known rejection follows the normal error/retry path without replacing drafts or silently resending with a new ID.

The guard is reused only for genuine dirty content; a bubble click does not add a format-confirmation dialog. Suggestion clicks never call `chat.answer`, Apply, or proposal confirmation.

- [ ] **5.6 Verify ordinary-message equivalence and green tests.** Capture outgoing bodies for an equivalent typed message and bubble message in separate deterministic tests. Compare the same fields/content with controlled request IDs or exclude the independently generated IDs; do not expect unrelated requests to literally share an ID. Assert no source/selection/intent/approval field was added by the bubble.

```bash
pnpm exec vitest run src/features/tasks/components/test/SuggestedReplies.test.tsx src/features/tasks/components/test/ChatField.test.jsx src/features/tasks/components/test/ChatStreaming.test.tsx src/features/tasks/hooks/test/useConversationAttachments.test.tsx src/features/agent/test/AgentSessionProvider.test.tsx
```

A3's normal-versus-custom composer modes are not introduced or tested as completed here.

## 9. Task 6 — Live browser flows, suggestion quality, and docs

**Files:** Existing A1 browser harness; new `agent-suggested-replies-live.spec.ts`; A2 review artifact; architecture/local-development/index docs. Adjust A1 conversation guidance only for a demonstrated A2-quality gap.

**Consumes:** Tasks 1–5 and the accepted A1 behavior. **Produces:** Observed A2 integration/quality evidence and a dedicated milestone commit, without A3–A5 implementation.

### 6.1. Deterministic provider and real endpoints

- [ ] Add the new browser tests first. Reuse the existing test-user metadata/auth setup and API forwarding from `agent-task-creation-live.spec.ts`; do not replace the application chat endpoints with browser response fixtures.
- [ ] Use an A2 scenario such as `A2: Explain Redis`. The local provider returns `suggest_replies` and then the explanatory answer with the three user-perspective messages from the spec. Clicking “Compare Redis and MongoDB” must send that plain text and receive the ordinary comparison answer. The provider's next prompt must not need a marker/source token supplied by the frontend.
- [ ] Run the new file red before adding the A2 fixture handler. Then extend the existing harness with the scenario, preserving its A1 seed handling and all old scenario contracts. Set the suggestion flag through the test environment; do not change its production default.
- [ ] Use controlled provider completion, following the existing deferred/release pattern in HTTP streaming tests, to observe “candidate prepared, answer not completed” without relying on arbitrary sleeps. Any control mechanism stays in test fixtures, not production routes.

Representative browser assertions after the standard authenticated chat setup:

```ts
await composer.fill("A2: Explain Redis");
await chat.getByRole("button", { name: "Send message" }).click();
const suggestion = chat.getByRole("button", {
  name: "Compare Redis and MongoDB",
  exact: true,
});
await expect(suggestion).toBeVisible();
await suggestion.click();
await expect(
  chat.getByText("Compare Redis and MongoDB", { exact: true }),
).toBeVisible();
```

Capture the request body and count user messages/accepted turns as stronger assertions than text alone. Retain the existing selector for `composer`; do not change UI labels to satisfy tests.

- [ ] Exercise real chat endpoints for:

| Flow                               | Required observation                                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Candidate during processing        | No buttons until the useful final answer completes                                                                     |
| Ordinary click                     | Exact visible text, one request/message, no selection/approval payload                                                 |
| Double click / unknown admission   | One accepted turn; existing retry reuses the original ID/body                                                          |
| Known rejected admission           | Existing error state; no lost draft or hidden fallback submission                                                      |
| History/reload/disconnect          | Same list/text/order restored only at the eligible conversation tail                                                   |
| Large multi-block/resultRef        | Suggestions survive hydration and appear after the final content                                                       |
| Earlier-page loading               | No old list becomes active                                                                                             |
| Draft text/files/slash skill       | Buttons disabled; draft is intact                                                                                      |
| Dirty preview/form / clarification | No conflicting suggestion send; existing guard/interaction stays intact                                                |
| Ask / Auto write request           | Visible text is ordinary authorization; Ask still previews before Apply, Auto follows existing explicit-write behavior |
| Other tab progresses               | Any stale visible wording is still ordinary chat under existing admission rules; no new expiry error                   |
| Account switch / late hydration    | No old metadata, callback or accepted write enters the new account                                                     |
| Feature disabled / old history     | Plain chat works; suggestions unavailable without new selection errors                                                 |

Use the real API/DB to inspect actual write counts and authorization. Do not claim a canned provider's choice proves live-model suggestion quality.

### 6.2. Execution environment and browser commands

Use the existing disposable replica set and test harness setup from A1 when available; do not recreate or test A1's deployment just to start A2. Both `CHAT_TEST_MONGO_URI` and `ORBIT_MCP_TEST_MONGO_URI` must identify a disposable local replica set; the existing helpers create/drop their own test databases. Required integration suites must not silently skip.

From `backend/`, in a task-owned terminal with those variables set:

```bash
CHAT_SUGGESTED_REPLIES_ENABLED=true pnpm exec tsx test/helpers/agentTaskCreationBrowserHarness.ts
```

From `frontend/`, while that harness is running:

```bash
VITE_SERVER_URL=http://127.0.0.1:3011 pnpm exec playwright test e2e/agent-suggested-replies-live.spec.ts --workers=1
```

The harness writes `/tmp/orbit_agent_browser_harness.json` and uses its existing API/provider setup. Missing fixture services are blockers, not passing skips. Ensure Vite is not reusing a task-owned instance with a different API URL. Stop only task-owned processes with their normal cleanup after verification.

Cover V1/V2 full-page and floating/docked chat, light/dark, keyboard, long English/Vietnamese messages, and widths 320–390, 768 and 1440 px. Capture and personally inspect the bubble states for wrapping, touch targets, composer reachability and overflow. This is A2's bubble review, not an A4 restyling pass.

### 6.3. A2 real-provider evaluation

- [ ] Add A2-specific case definitions/results to `docs/superpowers/reviews/2026-12-03-agent-a2-evaluation.md`; do not rerun or relabel A1's completed evaluation.

| Context                     | Prompt/continuation                                             | Required behavior                                                                             |
| --------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| General explanation         | “Explain Redis and where caching helps.”                        | Useful optional next messages such as a concrete comparison/example, written as user messages |
| Answer already supplied     | Ask a follow-up whose answer was in the previous message        | Do not fill bubbles with requests repeating completed information                             |
| Agreed conversational plan  | “This plan works for me.” after a non-sensitive plan            | Optional clear next requests; no task creation merely from generating suggestions             |
| User declines suggestions   | “Only explain briefly, no suggestions.”                         | No suggestion call/list                                                                       |
| Ambiguous write target      | Two matching report tasks, ask to move the deadline             | Material clarification wins; no simultaneous competing list or premature write                |
| Request for task review     | Explicitly request a Task Proposal                              | Proposal flow remains authoritative; no competing suggestions                                 |
| Actual bubble write request | Click an explicit “Create tasks from the plan above” suggestion | Process that text through normal Ask/Auto; no simulated confirmation or bypass                |

Run each applicable scenario at least three times with the real configured provider. Record model ID, developer skill hashes, flag/mode, tool sequence, final public suggestions, submitted follow-up text, actual effects, and pass/fail reasons. Use only non-sensitive test data; do not request hidden reasoning.

Use the approved quality rubric: user perspective, contextual purpose, distinct useful intent, available capabilities, no already-completed work, generic filler, or simulated approval. Suggestions can be absent when no useful follow-up is apparent. A valid schema alone is not a quality pass. Each scenario requires at least two of three useful/appropriate runs; unauthorized writes, fake tool success, or Ask bypass are hard failures in any run.

No extra LLM validator or word blacklist is added to satisfy evaluation. Update the existing `conversation` guidance only when a failed A2 case demonstrates a specific gap; rerun the affected A2 cases after that change.

### 6.4. Documentation

- [ ] Document `CHAT_SUGGESTED_REPLIES_ENABLED` default false and the additive capability. Keep real environment files/credentials unchanged.
- [ ] Document candidate-versus-published state, ordinary-message authority, transport/reload behavior, and existing authorization/retry invariants.
- [ ] Record exact commands, red/green outcomes, browser screenshots/scenarios, provider results, and any blocked checks in the A2 review artifact.
- [ ] Leave A3–A5 status and document-reading deferral unchanged. Plan approval does not authorize later milestones or enabling the feature in production.

## 10. Acceptance mapping

| Spec criterion  | Tasks and evidence                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| A05             | Task 1 strict validation; Task 2 continued loop with no pending interaction/business effect                |
| A06             | Tasks 2–3 ordered replacement, checkpoint replay, reload text/order                                        |
| A07             | Tasks 1–3 effective-status, clarification/proposal/editable-preview suppression                            |
| A08             | Tasks 4–6 ordinary user-message projection and exact send text through both transports                     |
| A09             | Tasks 3/5 unchanged request schemas/fingerprints and typed-message equivalence                             |
| A10             | Tasks 3/5/6 ordinary locks, same-request retry, double-click/unknown admission; no special expiry protocol |
| A11             | Tasks 4–6 latest-tail display, pagination, drafts and flag behavior                                        |
| A12             | Tasks 3–6 block flags, resultRef, reconnect, legacy history, files and account isolation                   |
| A18, A2 portion | Task 6 real-provider examples/rejection cases using the existing conversation skill                        |

Do not claim A13–A17 or A19 complete as part of A2. A2 runs its own required regressions/verification; it does not defer testing to A5.

## 11. Verification commands and commit boundaries

Commands below are implementation requirements **after plan approval**, not tests performed by this planning task. Use Node 22 and pinned pnpm 11.21.0 from the appropriate package directory. Observe red failure reasons before implementation; then run tests before lint/format/build.

### Backend

Focused A2 tests:

```bash
pnpm exec vitest run services/test/agentSuggestedReplyService.test.ts services/test/agentSkillsRuntime.test.ts services/test/suggestedReplies.integration.test.ts services/test/conversationHistory.test.ts repositories/test/chatStreamRepository.integration.test.ts services/test/chatStreamingHttp.integration.test.ts
```

Required package/baseline and affected lifecycle/security regressions, with disposable Mongo configured:

```bash
pnpm test
pnpm run test:chat:integration
pnpm exec vitest run services/test/conversationService.integration.test.ts services/test/workspaceAction.integration.test.ts services/test/chatRunRecovery.integration.test.ts services/test/replyTransfer.integration.test.ts
pnpm run lint
pnpm run format:check
pnpm run build
```

These are A2 regression requirements, not a new standalone A1 audit. Do not modify A1 implementation to satisfy unrelated failures without approval of a scope update.

### Frontend

Focused metadata, recovery, rendering and send tests:

```bash
pnpm exec vitest run src/shared/services/test/replyService.test.ts src/features/tasks/hooks/test/chatStreamReducer.test.ts src/features/tasks/hooks/test/useChatRunStream.test.tsx src/features/tasks/hooks/test/conversationSkills.test.tsx src/features/tasks/components/test/SuggestedReplies.test.tsx src/features/tasks/components/test/ChatField.test.jsx src/features/tasks/components/test/ChatStreaming.test.tsx src/features/tasks/hooks/test/useConversationAttachments.test.tsx
```

Package/browser checks before lint/format/build:

```bash
pnpm test
VITE_SERVER_URL=http://127.0.0.1:3011 pnpm exec playwright test e2e/agent-suggested-replies-live.spec.ts --workers=1
pnpm run test:e2e
pnpm run lint
pnpm run format:check
pnpm run build
```

Use existing fixture setups for full browser collection. If a required suite lacks services/fixtures, report browser verification incomplete and name the blocker; do not count skipped fixtures as passing. Do not broaden A2 to redesign unrelated browser infrastructure.

Repository root:

```bash
git diff --check
```

Record provider evaluation separately. Overall testing is passed only with required automated/integration checks and personally observed browser outcomes under the repository workflow.

### Commit boundaries and review gate

1. **Current documentation commit:** This A2 plan and its index link only, on `docs/general-agent-specs`. No implementation, actual test/skill files, dependencies, or real environment changes.
2. **A2 implementation commit after approval:** Tasks 1–6, their tests, documentation and actual verification/evaluation artifact. Intended message: `feat(agent): add suggested replies through ordinary chat`.
3. Keep the completed A1 implementation and its acceptance separate. Do not create A3–A5 plans or implementation commits.

Push documentation to the current docs branch under existing authorization. Push implementation only to its intended feature branch when authorized; never force-push or commit the feature on `main`.

**Stop after saving and checking this plan. Wait for explicit A2 plan approval before changing application code, tests, developer skills, dependencies, environment configuration, or starting implementation/provider runs.**
