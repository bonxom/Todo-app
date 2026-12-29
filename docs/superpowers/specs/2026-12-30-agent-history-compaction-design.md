# Agent history compaction

Date: 2026-12-30 · Branch: `fix/agent-history-compaction` · Language: English

## 1. Problem and scope

Long Orbit conversations can appear to forget facts the user already supplied. The visible defect is a follow-up receiving an unrelated answer, or a message edit changing the latest turn while old context remains absent. The present history builder stops at the first stored turn that does not fit its 60,000-character limit. In-turn history is requested newest first, so one large older turn can prevent every turn before it from reaching the model. Bulky task reads and repeated tool payloads consume the same budget; large tool results can therefore crowd out ordinary conversation text.

The exact cause of a reported live conversation has not been verified against a captured provider request. Code inspection establishes the cutoff behavior, not that this behavior caused a particular deployed incident. Implementation tests must reproduce the request-level loss with a fake provider before claiming the live cause is fixed. This design does not infer production frequency, model behavior, or provider limits from the defect report.

This change affects only the prior-turn context sent to the existing model provider. It adds no model call, persisted summary, database field, API response, or UI change. MongoDB and the visible conversation history remain unmodified. The model still needs current tool data before acting: historical context is neither authorization nor a guarantee that a task is unchanged.

## 2. Approaches considered

1. **Raise the window or character limit.** Simple, but leaves the first-overflow stop and lets large tool payloads crowd out dialogue. A larger fixed limit postpones loss and increases request cost.
2. **Ask the model to summarize, or persist generated summaries.** Can compress prose well, but adds cost, latency, nondeterminism, prompt-injection and privacy exposure, plus migration, invalidation after message edits, and UI/API choices. It is disproportionate for extracting an already stored request and final answer.
3. **Deterministic receipts, extractive fallback, and selective full turns (chosen).** First remove safe tool bulk, keep complete recent exchanges within the existing budget, then replace otherwise-dropped turns with bounded extracts of the user's request and final answer. Continue reviewing older turns after a turn is skipped instead of stopping. This needs no AI call, persistence, or new user-visible state, and its output can be tested exactly.

## 3. History contract

### 3.1 Input, ordering, and preservation

`prepareHistory(turns, preserveNewest = false, onMetrics?)` remains the history API at `backend/src/modules/chat/utils/agentMessages.ts`. The server continues to request at most **20** previous turns, newest first. Output remains chronological and is a fresh array containing fresh message objects wherever a message changes.

- Ignore turns whose stored status is `awaiting_user`; they are neither replayed nor counted as dropped history. Other terminal and interrupted statuses remain eligible under the existing rules.
- Process newest to oldest. Keep assistant tool calls and their tool results only as complete, valid pairs, including calls with multiple results and results out of order. Retain existing synthetic “execution outcome unknown due to interruption” results for calls with no stored result. Drop malformed tool messages or broken non-recoverable pairs rather than exposing an unpaired result; never turn an uncertain or missing write outcome into success, a failure, or permission to repeat it.
- Apply existing sanitation before budgeting: document/tool argument and result receipts from `compactDocumentMessages`, skill-loader metadata without instruction bodies, external-connector metadata without external content, and interruption uncertainty. Then apply the tool compaction in §4 within each turn. Never reconstruct removed document, skill, or external content. User questions and final visible answers may contain text the user was shown.
- Do not mutate stored turn arrays, messages, tool calls, attachments, or result objects. Malformed content is passed through the safe fallback paths below, not thrown at the provider request.
- `preserveNewest` identifies the special first turn (proposal continuation). Apply existing privacy sanitation and §4 receipts first, then keep that whole resulting turn, including an otherwise oversized one, without summarizing or shortening it. The 60,000-unit budget describes ordinary history; this explicit exception may exceed it. Do not reorder it behind older turns.

### 3.2 Existing budget and safe cutoff

After §4, use `JSON.stringify(history).length` in UTF-16 code units for the **48,000** threshold before adding a candidate. A full turn or summary fits if `JSON.stringify(combinedHistory).length <= 60000`, where `combinedHistory` is the single chronological message array including the candidate. Only `inputChars` sums separate source arrays. Never split a turn or assistant/tool pair to fit.

The first/newest eligible turn with meaningful visible text must not be silently dropped: keep its full sanitized turn when it fits, otherwise use its bounded summary (§5). Regardless of which turn was retained first, older full turns are added while they fit. If an older turn does not fit, consider its summary if eligible; if it still cannot contribute, skip it and continue considering older turns. One oversized or empty turn must not stop the loop. The exception in §3.1 takes precedence over these decisions.

### 3.3 Automatic extraction

Use no extra model call and store no generated text. `summarizeHistoryTurn` extracts a request from a visible user message, falling back to stored `userInput`, and a final answer from the last visible assistant answer without a tool call, falling back to stored `response`; either part may be absent. For an older ordinary turn, automatic extraction requires both a request and a final answer: do not synthesize a user-only turn into a summary. Extract only rendered text, not reasoning, tool arguments, tool results, intermediate tool-call narration, activities, or hidden fields. Do not duplicate a response already represented by an existing failure assistant message.

Start automatic extraction in either case:

- the full eligible turn would exceed the remaining 60,000-unit budget; or
- at least **48,000** units are already used, so remaining older eligible turns are considered for extraction instead of adding complete turns.

Once the 48,000 threshold is reached, extraction is the normal choice for older eligible turns, even if a small full turn would technically fit. Keep full turns when the threshold is not reached and they fit. Still continue past turns that cannot fit. There is no minimum amount of free space that stops the search.

An ordinary older turn with only a user message and no visible or stored answer is not synthesized into a summary; keep it whole if it fits, otherwise drop it. This preserves the existing expectation that an old lone oversized user message is omitted when newer valid turns already occupy the context. The first/newest eligible turn with meaningful text is never dropped for size: use a full turn if it fits, otherwise retain the bounded extract of the text it actually has (including a request without an answer). An empty or contentless turn is dropped rather than represented by invented prose.

## 4. Tool-result receipts and read deduplication

Add `compactHistoryTools(messages)` in `backend/src/modules/chat/utils/historyToolReceipts.ts`. Change only result content, without mutating inputs. Preserve order, call IDs, valid pairs and their raw tool arguments as received after sanitation. Only the existing sanitizer reduces protected skill, document and external-connector content; do not expand its scope.

Each receipt has `compacted: true`, `tool` and a top-level `status` of `succeeded`, `partial`, `failed` or `unknown`. Retain only facts supported by the result:

- `orbit_create_task`, `orbit_update_task`, `orbit_delete_task`: keep ID, title and task status under `structuredContent.task`, including `structuredContent.task.id`. Deletion requires explicit `deleted: true`.
- `orbit_apply_workspace`: preserve `structuredContent.outcome` (`succeeded` or `partial`) and completed steps in `structuredContent.results` with keys, actions, resource IDs, available titles/names/statuses and explicit deletions. Retain a failed step's key and allowlisted error code. Never promote partial success.
- Use `failed` for explicit failure, optionally with an allowlisted code, and `unknown` for malformed, truncated or insufficient evidence. Never infer success, a committed ID or a retry from an error or uncertain outcome.
- `orbit_list_tasks`, `orbit_get_task`, `orbit_list_projects`, `orbit_list_categories`, `orbit_get_me`: reduce bulky reads to bounded sets of resource IDs and statuses, not full lists or descriptions. Within one turn, if the same read tool returns identical parsed JSON, later receipts use `duplicateOf` with the first call ID instead of repeating data. Compare only strictly parsed results, never shortened receipts. Reads are historical hints, not current state or authorization.

Other tool types, proposal results, interactive UI outcomes, skill results, document receipts, and external-connector results keep their existing handling. Receipt text and summaries must fit the budget like any other content. Compaction is deterministic for the same messages; no timestamp or randomness enters receipts.

## 5. Extractive turn summary

Add `summarizeHistoryTurn(turn) -> ChatCompletionMessageParam[]` in `backend/src/modules/chat/utils/historySummary.ts`. It is deterministic, synchronous, and read-only. It returns only chronological user/assistant text messages, with no tool calls, tool results, system messages, reasoning, links to attachments, or inferred answer.

- Extract the request from the first visible user text, falling back to stored `userInput`; extract the final answer from the last visible assistant text without a tool call, falling back to stored `response`. Ignore empty/whitespace-only and non-text parts. Never use stored tool traces as answer prose.
- Prefix the request with `[Earlier request]` and the answer with `[Earlier answer]`. Append `[shortened]` to each truncated part.
- Require `JSON.stringify(summary).length <= 4000` UTF-16 code units, including message structure, escaping, labels and markers. Reserve space for each nonempty part, omit absent parts and never split a surrogate pair.
- Summary order is request then answer. A summary of one turn stays inside that turn's slot in the chronological output; older summaries precede newer full turns. Summary text is ordinary untrusted model context and grants no authority.

## 6. Metrics

`prepareHistory` accepts an optional `onMetrics` callback invoked **once per successful history preparation**, after the final output is known. `conversationTurnService.ts` supplies it and calls `console.info({ event: "agent_history_metrics", ...metrics })` once per turn, including proposal-continuation and edit-generated turns. No other layer emits these fields, and failed preparation before the callback emits none.

All metric values are finite non-negative integers; no turn/message text, IDs, model output, or error content is included.

| Field             | Definition                                                                                                                                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inputTurns`      | Stored turns passed into `prepareHistory`, before ignoring `awaiting_user`.                                                                                                                                                        |
| `includedTurns`   | Turns represented by retained complete messages, a summary, or the preserved special turn. Each counts once.                                                                                                                       |
| `summarizedTurns` | Included turns represented by a generated extractive summary (not full preserved turns).                                                                                                                                           |
| `droppedTurns`    | Eligible, non-preserved turns represented neither fully nor by a summary. Ignored `awaiting_user` turns are not dropped turns.                                                                                                     |
| `inputChars`      | Sum of `JSON.stringify(turn.messages).length` over all input turns' source message arrays, before sanitation, compaction, or extraction. Malformed serialization must use a defined deterministic empty-array fallback, not throw. |
| `outputChars`     | `JSON.stringify(returnedHistory).length` for the final output actually sent as prior history, including the oversized preserved exception.                                                                                         |

`backend/src/modules/chat/conversations/services/conversationTurnService.ts` is the sole caller supplying the callback and logger. Callers not supplying `onMetrics` retain the array API. Metrics describe one request preparation and are never persisted or derived from replaying stored summaries.

## 7. Failure handling and security

- Ordinary full turns are preferred while below 48,000 units and they fit; tool receipts and summaries are progressively more lossy, so do not summarize text that fits under those conditions. Skipping one turn never implies all older turns are unusable.
- Truncated JSON, missing fields, unexpected types, errors, interruption, cancellation, timeouts, and partial workspace batches never become success. Retain the existing uncertainty wording and require a fresh read before a write. Historical task state is never treated as authorization to mutate anything.
- Existing owner checks, tool schemas, write gating, proposal rules, document/external privacy, and skill restrictions are unchanged. Summaries and receipts never execute tools or grant access, and cannot override system instructions.
- Extracts exclude reasoning and tool traces; quoted material in visible questions or answers remains visible text. Full turns retain existing reasoning handling. Result receipts omit raw descriptions and error messages.
- If no usable extract exists, omit the turn rather than manufacture content. The newest meaningful turn still survives through its bounded extract when oversized. Preserve complete pairs and explicit uncertainty even when a malformed neighbor is dropped.
- The model's answer may still be imperfect, provider tokenization can count differently, and stored history can change after an edit. This contract controls serialized history characters, not provider token accounting or factual truth.

## 8. Affected contracts and tests

No public HTTP, database, SSE, frontend state, or UI contract changes. The only exported behavior changes are `prepareHistory`'s optional metrics callback and the two history-only utilities, consumed by `conversationTurnService`. Existing backend module boundaries and `index.js` imports apply.

Tests are specified as design requirements; they are not part of this document edit.

- `backend/src/modules/chat/__tests__/historyBudget.test.ts`: whole-turn chronological output, newest preservation, exact 60,000 equality, one unit over, automatic summary on overflow and at 48,000, continued search past a skipped turn, newest oversized survival, `preserveNewest` exception, ignored `awaiting_user`, complete pairs and interruption uncertainty, input immutability, deterministic output, Unicode-safe labeled truncation, fallback fields, no tool/reasoning leakage, and old lone oversized user omission. Verify retained skills/documents/external privacy and that a stored proposal can still resolve with its actual task IDs.
- `backend/src/modules/chat/__tests__/historyToolReceipts.test.ts`: successful task create/update/delete with preserved task ID/status/title, workspace success and explicit partial/deleted steps, failure codes, malformed/truncated/error payloads remaining unknown or failed, no guessed success, valid pairs, bulky reads shrunk and equal reads deduplicated, no mutation, deterministic receipts, and protected tool families unchanged.
- `backend/src/modules/chat/__tests__/historyMetrics.test.ts`: callback once, absent callback, numeric-only logger fields, exact definitions for input/included/summarized/dropped counts around 48,000 and 60,000 boundaries, preserved turns, awaiting turns, edit and proposal paths, source-array `inputChars`, final `outputChars`, and no text/ID leakage.
- Backend local-replica harness: extend `backend/test/helpers/agentTaskCreationBrowserHarness.ts` with a disposable MongoDB replica and a fake provider that captures the real provider request and exposes it for assertions. Run the actual chat HTTP/turn entry point, not just `prepareHistory`: seed enough prior turns to force extraction, confirm the next request contains the bounded labeled earlier request/answer and valid task IDs but no raw tool/secret traces; edit an earlier turn through the real API and confirm the next provider request lacks every truncated message/tool trace while retaining valid history pairs.
- Browser: add `frontend/e2e/agent-history-live.spec.ts` using that harness, a local replica database, and captured fake-provider prompts. In the browser, create a long conversation, send a follow-up that depends on an earlier fact, and observe the provider request includes the labeled extracted fact; edit the earlier message and observe downstream UI turns are removed and the subsequent provider request omits their content. Confirm normal visible history remains intact and there are no console errors.
- Documentation: update `docs/ai/conversation-memory.md` to replace “No automatic summarization yet” with deterministic extractive history, receipts, and the unchanged persistence boundary.

## 9. Acceptance criteria

1. A conversation with long earlier turns causes the next provider request to contain a bounded labeled extract of the user request and final visible answer, rather than silently losing everything before the first overflow; no generated summary is persisted or shown as chat history.
2. Ordinary turns fit whole while their serialized total is at most 60,000 UTF-16 units and below the extraction threshold. At exactly 60,000 the full turn is eligible; at 60,001 it is not. Once 48,000 units are used, older eligible turns are considered for summaries instead of adding full text or breaking.
3. The first/newest eligible turn with meaningful text is never lost to an oversized older turn or an empty newer turn. Skipping one older turn still allows still-older turns to be considered. `preserveNewest` retains its entire first sanitized turn after §4 receipts even above the ordinary limit, without summarization or shortening.
4. Ignored waiting turns never reach the model. Chronological order, whole valid assistant/tool pairs, existing interruption uncertainty, and the read-only nature of all inputs hold in every path.
5. An older oversized user-only turn is omitted, while the newest oversized turn with meaningful text is retained. Successful task and workspace write receipts retain real IDs, titles/names, statuses, deletion facts, and partial outcomes; failures remain failures, and malformed or truncated results cannot imply success. Bulky reads are bounded and repeated read payloads are deduplicated without losing genuinely committed task references.
6. Existing skill, document and external-connector sanitation and proposal resolution remain effective. Extracts contain no tool traces or hidden reasoning.
7. One `agent_history_metrics` record is emitted per prepared turn with exactly the numeric fields defined in §6, including the final serialized history length; no conversation content or identifiers are logged.
8. The real backend request test and browser Playwright flow demonstrate, through the fake provider’s captured request, that prior content survives extraction and that an edited message truly removes truncated downstream content. The implementation reports the unverified live incident separately from these deterministic checks.
