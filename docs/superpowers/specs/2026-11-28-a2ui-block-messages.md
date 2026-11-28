# Block-based assistant messages

Status: proposed for review; documentation only. Milestone 2 of the [A2UI roadmap](2026-11-27-a2ui-evolution-roadmap.md). [Implementation plan](../plans/2026-11-28-a2ui-block-messages.md).

## Goal and observed baseline

One assistant reply can alternate text, a chart, explanatory text, an existing-task action surface and closing text. Each UI has an independent identity and fallback. Reload, pagination and synchronous/SSE responses reproduce the same order.

Milestone 1 is present in code: `StoredUiSurface` is a composition/interactive union, commands are shared, and `uiActionService` authorizes a single `turn.uiSurface`. Current `present_ui` and `present_interactive_ui` still end the agent loop. A `ChatTurn` has one `uiSurface`; `ChatField` selects one surface/proposal/text branch. This milestone changes the application reply representation, not A2UI v0.9.

This baseline was inspected at the start of document preparation. Concurrent block implementation changes appeared in the worktree during final review; they were preserved and were not implemented or verified by this documentation task. Re-read the current code before executing the plan, especially the final contract for surface-less legacy proposals.

## Global constraints

- A2UI remains an adapter to shared application services; presentation never grants business permission.
- Keep pnpm@11.21.0, A2UI v0.9 and @a2ui/react and @a2ui/web_core 0.15.0; no dependency upgrades.
- Preserve existing task actions, Task Proposal transactions, ownership checks, tool budgets and clarification policy.
- Shared frontend modules never import features or app modules.
- At most 16 blocks, 8 surfaces and one Task Proposal per reply; at most 512 KiB serialized stored reply and 64 KiB aggregate UTF-8 text.
- Per-surface limits remain 128 KiB, 100 nodes, depth 10 and 16 A2UI messages; interactive surfaces retain at most 10 actions.

## Decisions and alternatives

Use a versioned ordered reply rather than adding `surfaces[]` beside a single text field: an array of surfaces cannot express text between them. Avoid a framework/transport migration; existing REST and SSE remain. Keep legacy terminal presentation tools; add an explicit emit-and-continue tool for multi-block authoring.

## Stored and public contracts

Create `backend/types/IReplyBlock.ts` and matching frontend types:

```ts
type StoredReplyBlock =
  | { id: string; kind: "text"; text: string; sourceMessageId?: string }
  | {
      id: string;
      kind: "ui";
      fallbackText: string;
      surface?: StoredUiSurface;
      proposalId?: string;
    };
type StoredReply = { version: 1; blocks: StoredReplyBlock[] };
type PublicReplyBlock =
  | { id: string; kind: "text"; text: string; sourceMessageId?: string }
  | {
      id: string;
      kind: "ui";
      fallbackText: string;
      surface?: UiSurfaceEnvelope;
      actionBindings?: UiActionBinding[];
      proposal?: ProposalView;
      a2ui?: ProposalEnvelope["a2ui"];
    };
type PublicReply = { version: 1; blocks: PublicReplyBlock[] };
```

Names refer to existing surface/action/proposal types. A stored UI block requires surface or proposalId (or both for a composed proposal); a surface-less proposal reference renders through the existing legacy proposal envelope, so disabling composition does not disable ordinary Task Proposals. A UI block references at most one proposal; the existing proposal document owns its revision and outcome. UI blocks do not copy business state into a second model. fallbackText is required, non-empty and at most 8,000 characters, derived by the server from the surface/proposal fallback. Store optional `reply: StoredReply` on ChatTurn, and expose optional `reply: PublicReply` on PublicChatResult, ChatResponse and ConversationMessage. Source turnId remains explicit. Action outcomes remain receipt-backed and associate by turnId/surfaceId/actionId, never array position.

Server assigns stable block IDs and surface/action IDs. sourceMessageId, when present, is the server's provider-round message ID used to reconcile streaming text previews; the model cannot supply it. Duplicate surface IDs, duplicate block IDs, empty text blocks and invalid proposal associations are rejected. Size limits apply to stored and public serialization independently. The containing turn owns every block; an action lookup searches only validated interactive blocks in that owned turn, with legacy `uiSurface` fallback only when no stored reply exists. A malformed canonical reply must not fall through to unrelated legacy executable data.

`reply` is canonical when its version is supported. `uiSurface`, response, companionText and legacy proposal envelopes remain readable for old records. A pure adapter maps legacy text plus surface/proposal to deterministic IDs such as `${turnId}:legacy:text` and `${turnId}:legacy:ui`, preserving original surface/action IDs. It does not rewrite historical records. An unsupported reply version falls back to server-produced plain text and offers no controls.

For new block replies, old-client fields contain a plain-text concatenation of text and each UI's fallbackText, bounded to 64 KiB at UTF-8 boundaries. Do not also project one arbitrary executable surface: older clients get useful text, newer clients render reply blocks once. Missing proposal documents fall back at that block without hiding siblings.

## Agent authoring and persistence

Add `emit_reply_block` with a strict discriminated input:

```ts
type EmitReplyBlockInput =
  | { kind: "text"; text: string }
  | { kind: "readonly"; spec: SurfaceSpec }
  | { kind: "interactive"; spec: InteractiveSurfaceSpec };
```

The tool returns `{ status: "emitted", blockId, surfaceId? }` and continues the agent loop. A code-owned reply builder validates the candidate, prepares task bindings through existing services and allocates IDs once per toolCallId. Save the reply and corresponding assistant/tool messages in the same execution-token-guarded checkpoint before acknowledging the tool. Replayed checkpoints never append the block twice. Do not add block IDs or endpoints to model arguments.

Flush assistant content preceding a tool call as one text block before processing that tool; final model content becomes the final text block. A round's text is recorded once, regardless of how many streaming deltas carried it. Existing `companionText` belongs only to legacy terminal tool adaptation and is not a mandatory prefix on every new block. Adjacent text blocks may be merged only before IDs are acknowledged; acknowledged IDs and order are immutable.

Each emission counts toward existing tool attempts/provider rounds/time budgets. Near a limit, give the model its existing final text-only round; retain earlier valid blocks. Invalid block candidates return bounded validation issues and leave the previous reply unchanged. Exceeding reply limits rejects that emission without deleting earlier content. No larger budgets are introduced.

Existing `propose_tasks` remains terminal, creates at most one proposal and appends its UI block once at finalization; proposal confirmation/cancel continuation semantics remain intact. `grill_user` also remains terminal, with its existing InteractionCard below preceding blocks; its question is not duplicated as a text block. Explicit proposal turns and continuations retain their current restrictions; generic emission cannot expose interactive actions through a broader tool name. UI skill requirements are checked by emitted kind.

## HTTP, snapshots and terminal SSE

GET conversation history and GET turn snapshot compile stored blocks through existing presenters. Authorization applies to the containing conversation/turn and current task access on click. Synchronous turn responses include the full PublicReply. No new partial-rendering event is added here.

The current event append path caps payloads at 16 KiB; large replies must not be inserted into `turn.finished`. For replies using this contract, terminal payload contains a compact result with only turnId/conversationId/status and a plain response summary of at most 2 KiB, plus `resultRef: { turnId, replyVersion: 1 }`. Exclude activities, bindings, surfaces and the full reply from that event result. The frontend fetches the existing authenticated GET turn snapshot to obtain the complete reply, deduplicating by turnId and session revision. Until fetch succeeds it retains safe text and a retry control. It never treats truncated text as the authoritative block reply. This additive terminal reference also works for small replies and is reused by milestone 4. Legacy no-reply turns retain their current contract until the durable-writer milestone adds bounded references for oversized legacy results too.

Checkpoints and finalization persist the canonical reply on success or interruption. On failure/cancellation the user can read previously validated blocks, but actions are disabled unless the source turn is completed, matching milestone 1. Snapshot/finalResult/history projections agree; they must not resurrect an older singular surface.

## Frontend rendering and draft isolation

`ReplyBlocks` is a feature-level renderer that delegates text to MarkdownText and each UI to its existing domain surface adapter. `shared/A2UI` stays domain-neutral. React keys use blockId/surfaceId, not index; one block's render failure is caught at its own boundary. Clarification UI, activities and reasoning/tool progress keep their existing separate roles.

At most one Task Proposal editor exists per reply. Draft/uncertain-request state continues to use proposalId; task action state uses sessionRevision/conversationId/turnId/surfaceId/actionId. Popup/full-page handoff preserves these identities. Navigation guards aggregate dirty state across all blocks. Switching account clears drafts and cancels old-session fetch/cache effects. No draft data is written to localStorage.

## Rollout and acceptance

`CHAT_BLOCK_MESSAGES_ENABLED` defaults false. It exposes `blockMessages: true` capability and the emit tool when enabled. Flag-off hides new authoring; stored replies still project their safe plain-text fallback. This flag never bypasses A2UI composition/interactive flags or skill policy.

| ID  | Acceptance criterion                                                                                                                   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Text/UI/text/UI/text order and IDs agree across synchronous response, terminal snapshot fetch, reload and pagination.                  |
| B2  | Legacy read-only, interactive, proposal and plain-text records render exactly once with deterministic adaptation.                      |
| B3  | Emitting interactive content performs no write; only a verified stored block binding authorizes the existing action endpoint.          |
| B4  | Same toolCallId/checkpoint retry never duplicates a block; limit/validation failures retain earlier valid blocks.                      |
| B5  | One unsupported/missing-proposal UI falls back locally; other blocks and clarification UI remain usable.                               |
| B6  | At most one proposal is created, with existing subset confirm, save, cancel, dirty navigation and continuation behavior.               |
| B7  | Large replies use terminal resultRef within 16 KiB; failed snapshot fetch is recoverable and does not expose controls early.           |
| B8  | Two interactive surfaces target the correct owned resources; foreign block/surface IDs are rejected and session changes isolate state. |
| B9  | Flags, skill loading, explicit proposal restrictions and existing turn budgets remain enforced.                                        |

## Verification and non-goals

Use red-first contract/unit tests, real replica-set persistence/ownership tests and personally observed live Playwright flows. Plans specify commands and fixtures; unavailable infrastructure is incomplete verification. Non-goals: partial rendering, new form fields, more than one proposal per reply, arbitrary handlers, a new conversation store or an A2UI version upgrade.
