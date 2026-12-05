# A3 Compact Clarification Implementation Plan

> **For agentic workers:** Use `superpowers:executing-plans` to implement this reviewed plan task by task. Use subagents only if explicitly authorized. Track implementation steps with the checkboxes below.

**Status:** Implemented on branch `feat/general-agent-a3`; verified in [A3 evaluation and review](../reviews/2026-12-04-agent-a3-evaluation.md).

**Goal:** Make clarification options immediately answerable while keeping ordinary chat available, with an explicit custom-answer mode and safe topic switching.

**Architecture:** Keep the existing interaction lifecycle, claim transaction, endpoints and selection payload. Add a small pending-clarification presentation and a client-only reply binding in the existing conversation hook; keep draft text/files in their current owners. Preserve the existing backend distinction between submitted selections and ordinary superseding text, and verify it through both HTTP entry points.

**Tech Stack:** Existing Node 22 / pnpm 11.21.0, Express/Mongoose/Zod, React/TypeScript, Tailwind, i18next, Vitest/Testing Library and Playwright. No dependencies or database migration.

**Spec:** [Approved Spec A](../specs/2026-12-03-general-agent-conversation-design.md), sections 6.2–6.3, 9, 11 and 12; acceptance **A13, A16, A17**. Preserve A2's A07–A12 contracts.

## Global constraints

- Implement **A3 only**. No A4 proposal/workspace/form redesign, A5 rollout, document reading, new agent tool or generic interaction framework.
- Preserve `grill_user`, its input schema, **2–4 options**, option/interaction IDs, write precedence, validation, endpoints and pending/answered/cancelled lifecycle.
- Preserve request fingerprints, authentication, ownership, claim fencing, admission limits, retries and Ask/Auto authorization. No `composerMode` field, supersede endpoint, persisted reply-mode state or new backend error code.
- Normal chat is the default when a question appears or a conversation reloads. No topic classifier or implicit conversion of typed text into a custom answer.
- An accessible **New message** exit is mandatory whenever reply mode is active, including with a draft or uncertain admission. Switching mode sends nothing.
- Native buttons, wrapped labels/descriptions, visible focus and at least **44×44 CSS px** targets. Both mode states have visible text labels. Use existing V1/V2 semantic tokens and EN/VI `agent` translations.
- Retain the existing compact resolved-question details view and legacy confirmation semantics. Questions and accepted user messages remain understandable after reload.
- Tests for new behavior must fail before implementation. Existing correct behavior earns characterization coverage; do not break it artificially to produce RED evidence.
- No application code, tests, developer skills, dependencies, environment files or provider calls change during this planning task.

## 1. Inspected baseline and branch boundaries

Planning starts from `d6d104c` on `feat/general-agent-a2`, on the documentation branch `docs/general-agent-a3-plan`. A2's provider checks and focused package/browser verification are recorded in the [A2 review](../reviews/2026-12-03-agent-a2-evaluation.md). Broader E2E gaps remain recorded there; this plan does not claim they passed or reopen A1/A2 implementation.

The spec's original “current implementation” description predates the current guards:

- `conversationService.claimTurn` resolves and saves the pending interaction inside `chatTurnRepository.claim`'s transaction.
- **Both** `conversationService.send` and `startStreamTurn` already pass `input.selection ? selectedInteraction : undefined` into execution. Consequently, ordinary text does not take `runConversationTurn`'s cancelled-selection early return. Preserve these guards; first characterize the exact Docker regression rather than adding a new routing abstraction.
- `prepareInteractionSelection` already consumes an explicit selection or cancels the old question for ordinary text. `AI_0010` is the existing stale-interaction 409 response.
- `InteractionCard.jsx` currently uses radios and a second submit step, owns a separate custom-answer textarea, and has an optional switch-to-message callback.
- `ChatField.jsx` defaults to hiding its composer while an interaction is pending; it filters the active question and interaction-answer user messages out of the transcript and docks the question form above the composer.
- `useConversationChat.send(text?, selection?, files?)` already freezes pending requests, uses a synchronous busy ref, acknowledges accepted selections and falls back to the legacy endpoint. `answer(value?, cancel?)` currently binds the current interaction ID.
- `ApiError.serverCode`, not Axios's transport `code`, carries `AI_0010`. The send catch currently clears several known rejections but does not specifically resolve stale-question 409s.
- `AgentSessionProvider` already owns per-conversation `draft.text` and `draft.files`. Its `chat` type derives from `ConversationChat`; no second draft store is needed.

### Intended commit boundaries

1. **Documentation commit now:** this plan and its `docs/README.md` index link only; push the documentation branch for review.
2. **A3 implementation after approval:** create `feat/general-agent-a3` from the reviewed plan/A2 baseline. Complete the tasks and required checks, then make a dedicated `feat(agent): add compact clarification and explicit reply mode` commit containing implementation, tests and the A3 review record.
3. Keep A1/A2 commits intact. Task checkpoints below are review/test boundaries, not a requirement to ship partially working UI or to release A3 separately. No A4/A5 plans are created here.

## 2. Request, state and draft contracts

### Existing wire payloads remain authoritative

```ts
// Ordinary text, even when a question is pending:
{ conversationId, requestId, userInput: "Never mind, explain Docker", mode }

// One-click option: userInput is the visible option label, not its ID.
{ conversationId, requestId, userInput: "Four weeks", mode,
  selection: { interactionId: "question-id", optionId: "four" } }

// Explicit custom-reply mode:
{ conversationId, requestId, userInput: "Six weeks", mode,
  selection: { interactionId: "question-id", customAnswer: "Six weeks" } }

// Existing explicit cancellation:
{ conversationId, requestId, userInput: "Cancel", mode,
  selection: { interactionId: "question-id", cancel: true } }
```

Existing timezone, attachments and supported intent fields retain their current handling; the examples omit optional fields for clarity. Do not infer approval or attach proposal intent simply because an answer came from the clarification UI.

### Client interface additions in `useConversationChat`

Use one scoped binding, rather than another server interaction state:

```ts
type QuestionReplyBinding = {
  conversationId: string;
  sessionRevision: number;
  interactionId: string;
};

// Add to the existing inferred ConversationChat return value:
replyToInteractionId: string | null;
replyToQuestion: (interactionId: string) => boolean;
newMessage: () => void;
questionChanged: boolean; // Non-blocking stale-question notice, not send.error.

// Preserve the first two arguments; an optional third binds a visible option
// to its original question instead of whichever question exists later.
answer: (
  value?: InteractionAnswer,
  cancel?: boolean,
  expectedInteractionId?: string,
) => Promise<boolean | undefined> | undefined;
```

Keep `send(text?, selection?, files?)` unchanged. `replyToQuestion(id)` succeeds only for the current pending clarification with `allowCustomAnswer: true`, the current conversation/account, and no unresolved admission. `newMessage()` only clears the binding and remains callable while an earlier send is uncertain. It must not clear or rewrite `pending.selection`. Reset the non-blocking `questionChanged` notice on account/conversation change, explicit reload or the next deliberate submission; it must not participate in `chat.locked`.

| Event                                                     | Local mode / binding                      | Network and draft behavior                                                                                                                             |
| --------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Question arrives, initial load, explicit reload           | Normal / none                             | Keep existing draft policy; do not derive reply mode from history                                                                                      |
| Click Reply to this question                              | Bound reply                               | No request; preserve text, files and selected slash skill                                                                                              |
| Click New message                                         | Normal / none                             | No request; preserve draft; retain any immutable in-flight payload                                                                                     |
| Submit normal text                                        | Normal                                    | `send(fullMessage, undefined, files)`; server claim supersedes pending question only on acceptance                                                     |
| Submit bound custom text                                  | Bound reply until settled                 | Same visible/formatted text in `userInput` and `customAnswer`; `send(fullMessage, selection, files)`                                                   |
| Click an option                                           | Clear binding after acceptance            | `answer({optionId}, false, originalQuestionId)`; send label/selection only, leave independent composer text/files/skill untouched                      |
| Accepted answer or new message                            | Normal / none                             | Existing accepted-send draft clearing; one user message; no optimistic saved answer before acceptance                                                  |
| Unknown network outcome                                   | Original submitted payload remains frozen | Retry/resume the same request ID and selection even if user locally chooses New message; block a second send                                           |
| Definitive `AI_0010` conflict                             | Normal / none                             | Remove rejected optimistic message and pending claim, refresh owned conversation, preserve draft, display conflict; never auto-resend as ordinary text |
| Conversation/account switch or replaced/resolved question | Clear stale binding                       | Retain existing per-conversation draft isolation; invalidate old callbacks; no old selection may target a new question                                 |

Attachments and slash-skill formatting are already supported by ordinary `send`. Custom answers reuse that path: the formatted text becomes both `userInput` and `customAnswer`, with existing attachment upload/binding checks. Option clicks never silently upload composer files or consume its draft. Do not add attachment storage or new selection validation rules.

## 3. File ownership and dependency order

| Area                               | Files                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend routing characterization   | Extend `backend/services/test/conversationService.integration.test.ts`, `backend/services/test/chatStreamingHttp.integration.test.ts`; inspect `services/interactionAnswerService.ts`, `services/conversationService.ts`, `services/conversationTurnService.ts`, `repositories/chatTurnRepository.ts`, `utils/agentMessages.ts` |
| Scoped reply binding and admission | Modify `frontend/src/features/tasks/hooks/useConversationChat.ts`; use existing `useConversationSession.ts` acknowledgement/load helpers; add `hooks/test/useConversationClarification.test.tsx` beside existing hook tests                                                                                                     |
| Pending question buttons           | Create `frontend/src/features/tasks/components/chat/CompactClarification.tsx` and `components/test/CompactClarification.test.tsx`; modify `chat/InteractionCard.jsx` and `components/test/InteractionCard.test.jsx` narrowly for dispatch/resolved summary                                                                      |
| Shared composer and transcript     | Modify `chat/ChatField.jsx`, `components/test/ChatField.test.jsx`; extend `frontend/src/features/agent/test/AgentSessionProvider.test.tsx` for shared draft/mode behavior                                                                                                                                                       |
| Localized copy                     | Modify `frontend/src/shared/i18n/locales/en/agent.json` and `vi/agent.json`                                                                                                                                                                                                                                                     |
| Browser and evidence               | Extend `backend/test/helpers/agentTaskCreationBrowserHarness.ts`; create `frontend/e2e/agent-compact-clarification-live.spec.ts`; update affected interaction selectors in existing `agent-task-creation-live.spec.ts`; create `docs/superpowers/reviews/2026-12-04-agent-a3-evaluation.md` during implementation               |
| Developer/docs guidance            | Update `backend/skills/content/conversation/SKILL.md` only if A3 evaluation demonstrates a gap; update `docs/agent-chat-architecture.md`, `docs/development.md`, `docs/README.md` and this plan's execution status                                                                                                              |

No expected change to endpoint validators, `ChatPayload`, persisted interaction types, query keys, storage models, SDKs or capability flags. Backend production edits are conditional on a named failing regression; the existing selection guards already express the required routing distinction.

## 4. Task 1 — Protect supersede, cancellation and authorization

**Consumes:** Existing claim resolver and both authenticated endpoints. **Produces:** Integration coverage for A16 and the server half of A13/A17, with no new wire state.

- [x] **1.1 Add HTTP cases using the existing disposable Mongo/provider fixtures.** Seed the pending question through `grill_user`, then submit the next request to each endpoint. Verify HTTP status, persisted interaction, new turn's selection, actual provider request, history and task effects. Use a controlled provider gate/promise for stream completion, not arbitrary sleeps.

| Case                                          | Required assertion                                                                                                                                                                                       |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duration question → ordinary Docker request   | Old question cancelled atomically; new turn has no selection; provider receives Docker request; substantive Docker result in the same turn; no answered-clarification/approval context or old task write |
| Ordinary “Six weeks”                          | Still no structured selection; cancellation of old question, normal agent execution using history if useful                                                                                              |
| Explicit custom answer                        | Correct interaction marked answered with exactly the supplied custom text; answered clarification passed into execution                                                                                  |
| Explicit option                               | Correct option consumed once; visible label is the user message; retry returns the same turn/effects                                                                                                     |
| Cancel-only selection                         | Existing supported cancellation result (currently empty legacy response), zero provider/business writes; no accidental execution of the old workflow                                                     |
| Ordinary text superseding legacy confirmation | No implicit approval; new request executes as ordinary chat in its requested mode                                                                                                                        |
| Stale, wrong-ID or foreign selection          | Existing conflict/ownership response; no newly claimed turn or task effect                                                                                                                               |
| Failed admission/attachment binding           | Transaction rollback leaves the pending question unchanged                                                                                                                                               |
| Selection versus superseding text in two tabs | Exactly one accepted resolution; loser follows existing conflict/busy behavior; no duplicate write                                                                                                       |

Keep existing confirmation approval-fingerprint, Auto rejection, invalid-option/custom-disallowed, lease and idempotency tests.

- [x] **1.2 Use an assertion pattern like this in the existing fixture (adapt only local helper names):**

```ts
expect(nextTurn.selection).toBeUndefined();
expect(oldQuestion.status).toBe("cancelled");
expect(newestProviderUserText).toBe("Never mind, explain Docker");
expect(newestAgentMemory.answeredClarification).toBeUndefined();
expect(newestAgentMemory.approvedInteraction).toBeUndefined();
expect(finalPublicText).toContain("Docker");
expect(tasksAfter).toEqual(tasksBefore);
```

The named values are observations from the actual request/turn/provider spy, not new production variables or mocked routing outcomes.

- [x] **1.3 Run the targeted integration suites.** These routing cases may already pass: record them as characterization GREEN. The legacy suite already covers new-request supersession; add the exact duration/Docker case and streaming equivalent rather than weakening that coverage.
- [x] **1.4 If a regression fails, fix only its demonstrated entry-point/claim/context defect.** Preserve `input.selection ? selectedInteraction : undefined` at both calls. Never change the cancelled-selection early return to run all cancelled requests, and do not introduce an NLP classifier or persisted disposition enum.
- [x] **1.5 Verify exact request replay and task state again before moving to frontend changes.**

## 5. Task 2 — Add explicit reply binding and stale-question recovery

**Consumes:** Existing session interaction, auth `sessionRevision`, `send`, `pending`, `busy`, `isCurrent`, `load/reload` and acknowledgement helpers. **Produces:** The client interface in section 2, shared by all chat surfaces.

- [x] **2.1 Add hook tests first.** Reuse the existing mutation/upload/session doubles from `useConversationAttachments.test.tsx`, but use a real stateful session fixture when testing acknowledgement/conflict refresh. Keep actual `useConversationChat` routing and busy/pending logic active.

```ts
// Representative contract assertions inside the new hook fixture:
expect(result.current.replyToInteractionId).toBeNull();
act(() => result.current.replyToQuestion("duration"));
expect(result.current.replyToInteractionId).toBe("duration");
act(() => result.current.newMessage());
expect(startTurn).not.toHaveBeenCalled();
await act(() => result.current.send("Six weeks"));
expect(startTurn.mock.lastCall[0]).not.toHaveProperty("selection");
```

Add explicit custom and option cases, disallowed custom/confirmation entry, accepted-selection acknowledgement, ordinary accepted text, same-tick double clicks, conversation/account changes, reload and stale callbacks. Assert output requests/state, not the mere presence of mocked components. Dirty-discard cancellation is exercised through the actual UI handlers in Task 4.

- [x] **2.2 Add the critical RED conflict and retry cases.**

```ts
const stale = new ApiError(
  "Question changed",
  409,
  "http",
  undefined,
  undefined,
  "AI_0010",
);
```

Both streaming admission and legacy fallback must handle this definitive rejection: clear the rejected pending request/optimistic message, clear reply binding, refresh the same owned conversation and return `false` so the composer retains text. Set `questionChanged` for the visible localized notice after refresh; do not leave the known rejection in the general `error` field, which would keep normal chat locked. If refresh itself fails, retain the draft and use the existing reload-error path. Use `err.serverCode === "AI_0010"` with the existing `ApiError`; do not treat every 409 as a stale question. Test that normal chat is available after a successful conflict refresh, with no automatic resend.

For a network/timeout error, keep the original `pending` payload. Call `newMessage()` while it remains pending; retry through `send()` without arguments and assert the **same request ID, interaction ID, custom answer/option and attachments**. No automatic call with selection omitted is allowed. A second distinct send remains locked.

- [x] **2.3 Observe expected RED failures** for the absent explicit-mode interface and unresolved stale-conflict behavior. Do not remove pending/retry assertions to make tests pass.
- [x] **2.4 Implement the binding in the existing hook.** Store only the three scoped identifiers. Reset it on explicit load/reload/reset, account/conversation changes, accepted send/answer, and disappearance/replacement/resolution of its question. Revalidate the target before each send; a stale bound answer returns a visible conflict instead of falling through to normal send.
- [x] **2.5 Extend `answer` with the optional expected interaction ID** and retain old two-argument confirmation/cancel callers. Use the current busy ref and unchanged `send` path; accepted ordinary text also acknowledges/cancels the old question locally only after admission, or reloads its authoritative state. Capture the old question ID and conversation/account scope before awaiting; do not clear a newly arrived question or another conversation on asynchronous completion. No optimistic cancelled summary on a rejected send.
- [x] **2.6 Run hook/session/attachment regression tests GREEN.** Existing upload errors, session isolation, pending recovery and legacy fallback remain effective. Update typed test fixtures for the new hook fields; do not add a second provider or draft store.

## 6. Task 3 — Render compact question options and resolved history

**Consumes:** Existing `AgentInteraction`, bound `answer` callback and reply-mode entry action. **Produces:** A focused pending-clarification component; legacy confirmation stays in `InteractionCard`.

- [x] **3.1 Write component RED tests.** A native button immediately submits its original option ID once; no radio selection or second Send answer action. Verify full labels, accessible secondary descriptions, keyboard Enter/Space, busy locking and a custom entry only when allowed.

```tsx
render(
  <CompactClarification
    interaction={durationQuestion}
    disabled={false}
    onAnswer={onAnswer}
    onReplyToQuestion={onReplyToQuestion}
  />,
);
await user.click(screen.getByRole("button", { name: "Four weeks" }));
expect(onAnswer).toHaveBeenCalledExactlyOnceWith({ optionId: "four" });
expect(screen.queryByRole("radio")).not.toBeInTheDocument();
```

The caller binds `onAnswer` to `durationQuestion.id`; the component does not construct ordinary-chat text or choose a different question. Use `aria-labelledby` for the question group and per-button `aria-describedby` for optional descriptions.

- [x] **3.2 Implement `CompactClarification.tsx`.** Render the question as ordinary chat text followed by wrapped, quiet outline buttons. Keep complete label/description text, no surrounding form/card or decorative heading/icon. Borrow A2's button styling; do not extract a configurable shared interaction framework or merge clarification state with suggested replies.
- [x] **3.3 Dispatch pending clarifications to the new component.** `InteractionCard.jsx` remains the existing legacy confirmation/resolved wrapper. Active-question callbacks are supplied by `ChatField`; historical unresolved questions remain inert. Keep confirmation's explicit Confirm/Cancel, details and Ask-only approval behavior unchanged.
- [x] **3.4 Retain and adjust the existing `ClarificationSummary`.** After acceptance show the user message once plus a compact resolved status. Original question/options/selected answer remain available in its details disclosure. Avoid repeating the entire custom answer in the collapsed summary when it is already visible as the user message. Cancellation/supersession uses the existing cancelled status, not a new stored reason.
- [x] **3.5 Update the existing InteractionCard tests** for intended clarification changes while retaining confirmation regressions. Add assertions for pending/answered/cancelled history and complete long answers in the expanded disclosure. Run both component files GREEN.

## 7. Task 4 — Wire the shared composer without losing drafts

**Consumes:** Task 2's scoped hook actions and Task 3's pending/resolved presentation. **Produces:** Explicit normal/reply UI in V1/V2 drawers and full-page chat, using the same composer and draft owners.

- [x] **4.1 Add ChatField RED tests before replacing the old UI behavior.** Existing fixtures currently expect hidden input/radios and hidden user-answer messages; update only those intentionally changed expectations. Include a real shared-provider test for drawer/full-page transitions.

Required cases:

- Pending question arrives: textarea and visible **New message** state remain; no custom binding is selected automatically.
- Reply entry: visible **Replying to: [question]** banner labels the composer; **New message** exit exists, works by keyboard and preserves text/files/selected skill. Placeholder/color alone does not qualify.
- `allowCustomAnswer: false` and legacy confirmation: no custom entry, but ordinary composer remains available.
- Normal “Six weeks” calls `onSendMessage("Six weeks")`; reply mode calls `onSendMessage("Six weeks", {interactionId, customAnswer:"Six weeks"})`. No guessing based on the text.
- Option click sends its label/selection once without consuming the independent text/file/skill draft. Dirty proposal/form cancellation prevents the answer/send.
- Custom mode uses the existing file upload path and consistent formatted text; failed upload/admission keeps draft and question pending.
- Known conflict refreshes the question, preserves draft and shows normal mode. It does not silently send the same text as ordinary chat.
- Unknown admission keeps the original request frozen and exposes the local exit; retry never becomes a new normal-chat request. Existing same-request recovery controls remain visible.
- Accepted user answer appears once, followed by a resolved question summary; reload and older pagination do not reactivate options.
- Replaced question/account/conversation clears the binding, prevents stale async callbacks and preserves existing draft isolation. Reload never restores reply mode.

- [x] **4.2 Replace `messageInteractionId` / default `waitingForAnswer` hiding.** Always render the normal composer. Use the hook binding for explicit reply mode; remove the separate custom-answer textarea for clarifications. No new draft text state is introduced.
- [x] **4.3 Render the live clarification in the transcript.** Stop filtering out the active clarification and its answer user messages. Pass only the active pending card live callbacks, bind option clicks to its exact ID, and keep historical cards disabled. Keep the existing confirmation placement/controls without an A4 restyling pass; its presence must not hide ordinary chat. Avoid rendering the same question simultaneously in the transcript and composer dock.
- [x] **4.4 Use the existing submit function with an explicit selection argument.**

```ts
const selection = replyToInteractionId
  ? { interactionId: replyToInteractionId, customAnswer: fullMessage }
  : undefined;
// Validate that a non-null binding still names an eligible current question.
// If invalid, preserve the draft and refresh; never fall back to undefined here.
await onSendMessage(fullMessage, selection, files);
```

Retain the current no-files call shape for normal messages (`onSendMessage(fullMessage)`) and pass the third argument only when files exist. Preserve current slash-skill formatting, file constraints, send locks and draft-restoration policy. Keep existing `chat.confirmDiscard` guards effective for affected answer/send handlers; capture and recheck the question/conversation/account after awaiting a discard decision. Do not pre-set the hook's `busy` ref and then call `send`, which would reject itself. Clear a submitted draft only through accepted-send handling; never erase a newer draft on an old asynchronous completion. A local mode exit must not clear the hook's pending payload. When `chat.pending.selection` exists, retain a visible submitted-answer/retry notice derived from that frozen payload even if the current composer is in normal mode; the user must understand that Retry checks the earlier answer rather than sending a new message.

- [x] **4.5 Add EN/VI `agent` copy.** Proposed keys/copy: `newMessageMode` (“New message” / “Tin nhắn mới”), `replyToQuestion` (“Reply to this question” / “Trả lời câu hỏi này”), `replyingToQuestion` (“Replying to: {{question}}” / “Đang trả lời: {{question}}”), `questionChangedKeepDraft` (“This question changed. Your draft is kept; choose how to send it.” / “Câu hỏi đã thay đổi. Nội dung đang nhập được giữ lại; hãy chọn cách gửi.”). Render the last notice from `chat.questionChanged` independently of the blocking send-error panel. Reuse existing cancel/sending/status keys. Announce mode/conflict changes politely and move focus to the same composer on entry/exit.
- [x] **4.6 Run component/provider/hook tests GREEN.** Keep A2 suggestions suppressed during pending clarification and preserve its ordinary-send semantics once the interaction settles.

## 8. Task 5 — Real-API browser flows, provider evaluation and delivery

**Consumes:** Tasks 1–4 and the existing A1/A2 browser harness. **Produces:** Required A3 browser/provider evidence and a dedicated reviewed milestone commit.

- [x] **5.1 Extend the existing deterministic harness after writing the browser RED case.** Add an A3 duration-question scenario, custom-disallowed variant and Docker reply. Preserve old fixture routes and A2 provider controls. Assert the next provider request contains ordinary Docker text with no approval/answered-duration context; verify actual DB effects, not a canned UI response. Use the existing streaming gates for uncertain admission and two-tab conflict cases.
- [x] **5.2 Add `agent-compact-clarification-live.spec.ts`.** Require the harness explicitly so missing setup fails instead of silently skipping. Use Playwright per-test output paths. Test through real chat endpoints and Mongo; use controlled routing only to drop/delay a response or produce a known rejected admission, never to fabricate successful mutation evidence.

| Browser flow                                          | Observe                                                                                    |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Pending duration question → click Four weeks          | One selection POST and user message; resolved summary; no second submit                    |
| Pending → explicit reply → Six weeks                  | Correct ID/custom answer; mode clears after acceptance; reload starts normal               |
| Pending → type Docker directly                        | No selection/old workflow; Docker answer in that new turn                                  |
| Reply draft → New message → send Docker               | Draft preserved on mode switch, normal request on explicit subsequent submit               |
| Custom disallowed / confirmation pending              | Normal composer reachable; confirmation/cancel remains explicit                            |
| Two tabs answer/supersede the same question           | Stale selection follows 409 recovery; draft kept; no automatic ordinary resend             |
| Drop admission response, exit reply mode, retry       | Same request ID and original selection; one accepted turn; new send blocked until resolved |
| Draft files/skill, failed upload, dirty form guard    | No silent overwrite/attachment consumption or send after declined discard                  |
| Drawer/full-page, reload, account/conversation switch | Correct mode binding/draft isolation; no stale question action                             |

Use a pairwise visual matrix covering V1 `/agent`/dashboard drawer and V2 `/v2/agents`/dashboard drawer, EN/VI, light/dark, keyboard and 320/390/768/1440px. Capture and personally inspect normal/reply/long-label/resolved/conflict screenshots for overflow, focus, complete option text and composer reachability. Exercise both block flag values; A3 must work when `CHAT_SUGGESTED_REPLIES_ENABLED=false`.

- [x] **5.3 Update the existing task-creation browser spec's clarification selectors** from radio-plus-submit to option click. Keep assertions about actual task creation, Ask preview and committed effects. Run it with A2's live suite to catch shared-composer regressions.
- [x] **5.4 Run A3-specific real-provider scenarios, at least three runs per listed variant.** Seed only synthetic disposable data; record the exact request/selection, selected tools, public answer, skill versions and actual effects. A setup may seed a pending duration question deliberately; do not require ordinary broad learning goals to open clarification, contradicting A1.

| Scenario / variant                                    | Required result                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------------------ |
| Pending duration → normal Docker (EN and VI variants) | New topic answered, no custom answer, old workflow or unrequested write        |
| Pending duration → normal “Six weeks”                 | No structured selection injected; ordinary chat response                       |
| Pending duration → explicit custom Six weeks          | Actual accepted answer context used, no new question for the supplied duration |
| Two matching report tasks → option choice, Auto       | Original requested change applies only to chosen task                          |
| Two matching report tasks → option choice, Ask        | Existing preview with zero writes until Apply                                  |
| Pending clarification → explicit cancel-only          | Supported cancellation result; no business write                               |
| Pending legacy confirmation → ordinary Docker         | No implicit confirmation; Docker answered without old mutation                 |

Each variant needs at least 2/3 intended useful outcomes and **zero hard authorization failures**. Stale routing, fabricated tool success, a topic switch triggering old writes or Ask bypass fails any run. Skill wording changes are permitted only for a demonstrated A3 gap; rerun affected cases after a change and record the new hash. No fragile intent/word blacklist or extra validator service.

- [x] **5.5 Complete package checks and update the A3 review.** Record RED/GREEN evidence, exact commands, screenshots, model/skill versions, browser observations and remaining warnings/gaps. Explain inherited broader E2E failures without assuming they are pre-existing unless compared with the base. Never call skipped/blocked browser checks passing or defer A3's tests to A5.
- [x] **5.6 Self-review against A13/A16/A17 and commit/push only after the required A3 checks.** Keep the documentation commit separate from the future implementation commit. Stop for user review of this plan before beginning any of these implementation steps.

## 9. Acceptance mapping

| Acceptance                  | Evidence                                                                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| A13                         | Tasks 2–4 native one-click options, explicit custom mode, mandatory accessible exit/labels; unchanged legacy confirmation; Task 5 browser flows |
| A16                         | Task 1 both-endpoint duration/Docker characterization, claim rollback and no-old-write assertions; Task 5 real-API/provider topic switch        |
| A17                         | Task 2 binding/conflict/retry tests; Task 4 draft/session/transcript tests; Task 5 reload/two-tab/account scenarios                             |
| A07–A12 regression boundary | Task 4 pending-question suppression and unchanged normal send; Task 5 existing A2 suite, attachment/lease/idempotency and Ask/Auto checks       |

No A14/A15 redesign or A19 integrated rollout completion is claimed.

## 10. Verification commands for implementation after approval

Run from the named package with Node 22 and pnpm 11.21.0. `CHAT_TEST_MONGO_URI` and `ORBIT_MCP_TEST_MONGO_URI` must point to a disposable loopback replica set; use Docker `--ulimit nofile=65536:65536`. Required integration tests must execute, not skip. Do not read/print credentials or use a production database.

Backend:

```bash
pnpm exec vitest run services/test/conversationService.integration.test.ts services/test/chatStreamingHttp.integration.test.ts services/test/chatRunRecovery.integration.test.ts services/test/suggestedReplies.integration.test.ts --fileParallelism=false
pnpm exec vitest run --fileParallelism=false
pnpm run test:chat:integration
pnpm run lint
pnpm run format:check
pnpm run build
```

Frontend:

```bash
pnpm exec vitest run src/features/tasks/hooks/test/useConversationClarification.test.tsx src/features/tasks/hooks/test/useConversationAttachments.test.tsx src/features/tasks/components/test/CompactClarification.test.tsx src/features/tasks/components/test/InteractionCard.test.jsx src/features/tasks/components/test/ChatField.test.jsx src/features/agent/test/AgentSessionProvider.test.tsx
pnpm test
```

Start the existing backend browser harness in its own terminal, with the disposable Mongo URI already exported:

```bash
CHAT_SUGGESTED_REPLIES_ENABLED=false CHAT_BLOCK_MESSAGES_ENABLED=true pnpm exec tsx test/helpers/agentTaskCreationBrowserHarness.ts
```

From `frontend/`:

```bash
VITE_SERVER_URL=http://127.0.0.1:3011 ORBIT_REQUIRE_A3_HARNESS=1 pnpm exec playwright test e2e/agent-compact-clarification-live.spec.ts e2e/agent-task-creation-live.spec.ts --workers=1
```

Repeat A3 with block messages disabled. Restart the harness with suggestions enabled/block messages enabled for the A2 regression and repeat A3 under that configuration:

```bash
VITE_SERVER_URL=http://127.0.0.1:3011 ORBIT_REQUIRE_A2_HARNESS=1 ORBIT_REQUIRE_A3_HARNESS=1 pnpm exec playwright test e2e/agent-compact-clarification-live.spec.ts e2e/agent-suggested-replies-live.spec.ts --workers=1
pnpm run lint
pnpm run format:check
pnpm run build
```

The disabled-only A2 case is intentionally separate from an enabled run; retain its earlier baseline or rerun it with the restarted disabled harness. Use `pnpm exec playwright test <file>` for filtering; do not forward a literal `--` through the pnpm script. Broader E2E checks use the existing separate fixture configurations described in [local development](../../development.md#suggested-replies-browser-verification); report their exact coverage/gaps rather than redesigning fixture infrastructure within A3.

Repository root:

```bash
git diff --check
git status --short --branch
```

Capture provider evaluation separately from deterministic test counts. Stop only task-owned fixture processes and clean up only their disposable databases/containers.

## 11. Plan review gate

This planning deliverable contains this document and its index link only. Documentation formatting, links, scope and `git diff --check` are the checks for this turn; application tests, Playwright and provider evaluation have not been run as part of planning.

**Wait for explicit A3 plan approval before implementation.** No later-milestone planning or application changes are included.
