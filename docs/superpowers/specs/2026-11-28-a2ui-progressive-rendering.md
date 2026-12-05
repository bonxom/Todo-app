# Progressive A2UI with durable replay

Status: implemented and verified; completion verification and compatibility decisions are recorded in the [2026-12-02 verification report](../reviews/2026-12-02-a2ui-milestone-4-verification.md). Milestone 4 of the [roadmap](2026-11-27-a2ui-evolution-roadmap.md). [Original implementation plan](../plans/2026-11-28-a2ui-progressive-rendering.md), [completion plan](../plans/2026-12-02-a2ui-milestone-4-completion.md). The report supersedes the original framing sketch where explicitly stated.

## Goal and observed baseline

Show a validated UI block before the model completes the rest of a reply, then allow coherent updates within that surface without losing user edits or focus. The same block IDs, revisions and source permissions must survive reconnect and restart.

Current `chatRunService.emit` publishes through the in-memory chatStreamBus; finalization attempts to persist accumulated events. The repository has a transactional append path and a 16 KiB payload limit, but it is not the live event writer. `A2uiHost` recreates MessageProcessor when payload identity changes, while its existing dataPatches preserve action-state updates only when payload stays stable. Streaming requires changes to both durability and processor lifecycle, not just extra SSE event names.

## Global constraints

- Preserve shared business commands, receipt authority and completed-source-turn action authorization.
- Keep pnpm@11.21.0, A2UI v0.9 and @a2ui/react and @a2ui/web_core 0.15.0; no dependency upgrades.
- Keep existing 300-second streaming deadline, run quotas and single-active-backend deployment; do not add Redis or another transport.
- Every SSE payload is at most 16 KiB; at most 20,000 events per turn and 4 MiB cumulative encoded reply-transfer data.
- Block reply limits remain 16 blocks, 8 surfaces, 512 KiB stored/public reply and 64 KiB aggregate text; per-surface limits remain unchanged.
- At most one active transfer per turn, 32 chunks per transfer, 6 KiB decoded bytes per chunk and 160 KiB decoded bytes per transfer; at most 16 revisions per surface.
- Client-owned form values, baselines, dirty flags, action state and uncertain requests are never overwritten by server display patches.

## Staged delivery

Stage P-A delivers complete validated blocks as they are emitted by milestone 2's tool; text/model work can continue afterward. Stage P-B adds `update_reply_surface` for coherent updates of an existing surface. Each stage has its own testable checkpoint in the plan. Neither stage parses incomplete model tool-argument JSON or interprets generated executable code.

A surface becomes visible only after full validation and a durable transfer commit. A placeholder can show “Preparing”; a loading placeholder is not executable UI. Previously committed blocks remain readable after later errors. Source turn status still controls mutation: Buttons cannot submit until the source turn successfully completes; failed/cancelled/interrupted turns never authorize a write. Inputs may collect local drafts after their block is ready while submit remains disabled during generation.

## Durable event ordering and snapshots

Introduce one execution-token-guarded durable writer for every active run. Text, reasoning, tool progress, reply transfers, stopping and finalization use its sequence allocator. No separate in-memory counter may publish events or claim a higher snapshot cursor. A database transaction saves a batch and its canonical snapshot effects before the bus broadcasts that exact batch. A failed commit emits nothing. Sequence IDs remain the existing monotonically increasing integers, unique per turn; preserve committed prefixes on runner recovery.

Coalesce text/reasoning callbacks, flushing at most every 100ms or 16 pending events, and flush before structural/tool checkpoints. Do not serially wait 100ms for each provider token. Bound the queue to 256 KiB; backpressure provider consumption instead of dropping text. Writer APIs are `enqueueText(messageId, text): Promise<void>` (resolves when buffered, waits only for queue capacity), `emit(event): Promise<ChatStreamEvent[]>` and `flush(): Promise<void>`; structural emit resolves only after commit. Split oversized text/reasoning into code-point-safe pieces measured after JSON serialization, including escaped characters, so ordinary large provider chunks also respect the event limit. Finalization drains the writer, commits terminal state and one terminal event, then releases the run slot. Existing best-effort event insertion is removed for these paths; push notification remains best-effort after finalization.

Track `lastEventSeq` as durable log tail and new `snapshotEventSeq` as the last event fully represented by the canonical snapshot. During a multi-chunk transfer these differ. GET snapshot exposes its represented cursor as public `lastEventSeq: snapshotEventSeq`; replay starts after that cursor. Structural chunk frames are contiguous: flush preceding text first, queue later text until the transfer commits or aborts. This prevents snapshots from skipping missing partial transfers. Existing turns without snapshotEventSeq use their existing lastEventSeq.

The live bus caches committed events/snapshots only. Reload uses canonical snapshot plus durable event replay. Existing after=seq resume is retained; the frontend ignores duplicate committed seq values. While a page remains connected its staged chunks accompany its cursor; on reload a fresh snapshot supplies a safe cursor before any incomplete transfer. Recovery marks unfinished transfers abandoned and leaves prior committed block revisions intact. No uncommitted UI becomes part of history or model context.

## Bounded transfer contract

Keep SSE data.version=1; add these named events and advertise capability `progressiveUi: true`:

```ts
type ReplyPart = {
  transferId: string;
  blockId: string;
  blockIndex: number;
  baseRevision: number;
  revision: number;
  chunkIndex: number;
  chunkCount: number;
  encoding: "base64-json";
  data: string;
};
type ReplyCommit = {
  transferId: string;
  blockId: string;
  blockIndex: number;
  baseRevision: number;
  revision: number;
  byteLength: number;
  sha256: string;
};
// event names: reply.transfer.part, reply.transfer.committed
// decoded JSON: { block: PublicReplyBlock, revision: number }
```

Initial block revision is 1 with baseRevision=0. Add optional revision to stored/public block validators, defaulting to 1 for older records. The decoded revision must match the block revision. Updates increment by one without changing blockIndex/id/surfaceId/catalog/action bindings. Text blocks are committed as complete blocks; existing assistant.delta remains for live plain-text preview and never duplicates a committed text block. Deduplicate the preview by the block's server-owned sourceMessageId when its corresponding text block commits; tool-authored text without a provider preview needs no reconciliation. At terminal hydration the canonical reply replaces provisional preview, not appends it.

Serialize UTF-8 JSON, split bytes before base64 encoding and measure the full JSON payload after encoding; reject anything over 16 KiB. A 6 KiB raw chunk is at most 8 KiB base64, leaving metadata headroom. Validate counts, safe integers, bounds, immutable transfer metadata and the aggregate budget before allocation. Duplicate identical chunks are harmless; conflicting chunk content, bad digest/length, skipped revision or wrong surface fails the transfer and triggers authoritative snapshot resync. Do not render until all chunks and commit are present and the decoded complete block passes catalog/graph validation.

The server stores only validated candidate data and commits the canonical reply revision together with the transfer-commit event. Partial events can be durable earlier, but do not advance snapshotEventSeq. Client staging stores at most one bounded transfer per turn; empty/discarded buffers are cleared on terminal/error/account switch. Catalog data is still untrusted and validated before use.

Terminal events use milestone 2's compact resultRef, never an oversized full reply. For oversized legacy no-reply results, add `resultRef: { turnId }` without replyVersion; clients hydrate the full existing result rather than assuming a block reply. Every final event goes through the same payload-size check. GET snapshot provides current blocks and surface revisions, bypassing SSE chunk limits through normal authenticated HTTP. A validated snapshot may jump to a newer revision; ordinary transfer commits require baseRevision to match current revision. New SSE events on unsupported clients are ignored and the compact terminal text/reference remains a graceful fallback.

## Surface updates and stable host

`update_reply_surface` accepts `{ surfaceId, baseRevision, components?: PresentationUiNode[], displayData?: Record<string, DisplayDataValue> }`. Both optional fields absent is invalid. Components are upserts by ID; data entries replace individual /display keys. No deletions, raw JSON Pointer, root data replacement, new actions or mutations of form/control nodes are accepted. The server constructs a full candidate from the current stored surface and validates the resulting connected graph, bindings and cumulative limits before committing. Binding IDs, action definitions, form mappings/defaults and catalog identity stay immutable. New interactions require a new block.

The tool returns `{ surfaceId, revision }`, continues the loop and counts against existing budgets. Only blocks with an actual stored surface are update targets; surface-less legacy proposal blocks remain on their existing proposal channel. Keep an emission record keyed by toolCallId so its retry returns the original committed revision instead of applying twice. Preparation/update checkpoints and event commit must agree atomically; if the lease is lost, the tool cannot acknowledge an update.

Use one MessageProcessor per sessionRevision/turnId/surfaceId/catalogId. Validate/stage each complete candidate before applying changes. On a valid update, diff component properties and `/display` values against the previous server baseline, then apply one processMessages batch containing only changed presentation components and allowed display paths. Do not replay createSurface or the original root updateDataModel on updates. Keep control components, focus, `/forms`, `/formState`, `/actionState`, `/results` and pending request state intact. Client query results are never replaced by model-generated patches.

An invalid update retains the last valid surface and shows a local update error; another block is unaffected. Processor application failure quarantines the surface, disables actions and offers snapshot reload; do not recreate an executable processor from a half-applied state. A fully validated replacement snapshot may remount after explicit recovery, reapplying account-scoped form sessions without overwriting dirty fields.

## Lifecycle, rollout and acceptance

Block metadata tracks ready/failed/interrupted state and revision separately from source turn status. Cancellation retains committed blocks, discards incomplete transfers and disables writes. Error or limit exhaustion preserves the valid prefix and offers the normal final text summary when possible. A completed task/action receipt remains authoritative even if a later turn's rendering fails; no business rollback is implied by a UI error.

`A2UI_PROGRESSIVE_ENABLED` defaults false and requires block messages. It exposes early block delivery; `A2UI_SURFACE_UPDATES_ENABLED` defaults false and additionally enables P-B. Catalog-specific interactive/forms flags still apply. Rollback disables early publication/new update tools; stored final block replies continue to render via normal history, with no reinterpretation of interactive permissions. The durable writer remains the sole event-ordering path after migration, even when progressive flags are off.

| ID  | Acceptance criterion                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | A valid UI block appears before turn.finished while the model can emit further content.                                                  |
| P2  | A UI requiring multiple chunks never exceeds 16 KiB per payload or renders before a verified commit.                                     |
| P3  | DB failure/lease loss publishes nothing uncommitted; restart preserves every acknowledged committed block and sequence prefix.           |
| P4  | Reload during a partial transfer uses a safe snapshot cursor; replay neither skips chunks nor duplicates text/blocks/actions.            |
| P5  | Cancellation/timeout retains valid content, abandons staged bytes and never enables actions from unsuccessful turns.                     |
| P6  | Valid display/component updates preserve processor identity, focus, dirty fields, baselines and frozen retries.                          |
| P7  | Invalid graph, action/form mutation, digest, revision or size fails locally and preserves the prior valid surface or quarantines safely. |
| P8  | Final resultRef, history, snapshot and replay agree; no whole-reply payload bypasses event-size validation.                              |
| P9  | Plain chat, task tools, proposals, quotas and flags keep existing behavior; queue/event/transfer limits produce bounded failure.         |

Verification requires real SSE integration, replica-set failure/restart tests and observed live browser timing/reconnect flows, not just seeded final surfaces. Non-goals: raw token-to-UI parsing, streamed executable code, action execution before turn completion, dynamic catalogs, multi-process deployment or unbounded patch history.
