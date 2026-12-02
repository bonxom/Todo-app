# Milestone 4 completion plan

Execute inline, without parallel implementers. User authorized finishing milestone 4 after the repository audit.

**Spec:** ../specs/2026-11-28-a2ui-progressive-rendering.md

**Design:** Preserve the existing SSE event names (`reply.part`, `reply.block.committed`, `surface.updated`) for compatibility. Add per-block revision metadata to canonical stored/public replies. Enforce the spec budgets and coherent replay on both ends. All frames of a block remain one atomic database batch; therefore no partially persisted production transfer exists, and its snapshot cursor remains the preceding transaction until the entire block commits. This satisfies safe snapshot/replay without adding a separately advancing snapshot cursor. Tests must cover transaction failure and recovery of the acknowledged prefix.

**Constraints:** pnpm 11.21.0, A2UI v0.9/runtime 0.15.0; flags default false; authenticated snapshots and completed-source-turn write authorization unchanged. Maximum 16 KiB payload, 20,000 events, 4 MiB cumulative encoded transfer data, one active transfer, 32 parts, 6 KiB decoded per part, 160 KiB per transfer, 16 revisions per surface. Never overwrite local form state.

- [x] Task 1: RED tests for conflicting chunk metadata/content, transfer/count/bytes bounds, digest and ID mismatch, revision gaps, aggregate reply validation and snapshot resync. Implement client validation/staging and serialized verification for inline and chunked blocks. Keep valid content on failure; clear staging on terminal/session reset.
- [x] Task 2: RED tests for independent surface revisions, sequential updates, retry acknowledgment and budget overflow. Add optional canonical revision (legacy defaults to 1), immutable candidate checks and bounded server encoding. Persist cumulative transfer bytes atomically. Keep turn-level replyRevision as legacy snapshot metadata only.
- [x] Task 3: Run disposable MongoDB integration tests, extend real-provider browser fixtures and run early UI, reload/reconnect, cancel, form preservation/submit and SIGKILL/resume checks. Record timing and observed outcomes.
- [x] Task 4: Run full backend/frontend Vitest, required browser regressions, lint, format and builds. Review final diff. Update roadmap/spec/plan evidence to actual results; do not claim completion with skipped required paths.

## Evidence and rulings

Ruling: retain deployed event names and atomic transfer batches instead of renaming events and persisting partial frames — compatibility and a simpler durable snapshot invariant. A block batch that exceeds a budget fails before publication.

Verification commands and final results are recorded in the linked report: backend 904/904, frontend 773/773, 10 live Playwright cases across modes, 12 browser regressions, lint/format/build passed.

Ruling: `tasks.preview` was intentionally removed by c0449d4 after the roadmap. Keep that removal; live P6 verifies supported Input/Select controls. This does not authorize restoring the retired query Slider.

Review fixes: snapshot cursor race, live terminal payload mismatch, public aggregate overflow and sequence-gap result hydration were each reproduced RED and fixed GREEN. The final browser check also exposed an enabled Save during generation; a form-action availability overlay fixes it while preserving edits. The full acceptance and command record is in [verification report](../reviews/2026-12-02-a2ui-milestone-4-verification.md).
