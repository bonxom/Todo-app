# Milestone 4 completion verification — 2026-12-02

Status: complete and verified for the current supported catalog. Scope: progressive A2UI P-A and P-B on the current supported catalog. Implementation is on `fix/a2ui-milestone-4-completion`.

## Contract decisions

The original November 28 spec is the design baseline. The following implementation decisions supersede its framing sketch, while preserving its safety and acceptance requirements:

- Keep deployed SSE names `reply.part`, `reply.block.committed`, and `surface.updated`. A compact block may be inline; both inline and chunked delivery require SHA-256 verification before display. Complete block revision is canonical stored/public metadata, optional for old records with semantic default 1. Updates advance exactly one revision per block, independently of other blocks. The existing `replyRevision` turn field remains compatibility metadata, not surface authority.
- All frames and canonical block effects commit in one MongoDB transaction. No production transfer persists partial frames separately. Authenticated snapshots return canonical blocks and cursor from the same database read, with no later bus overlay. This makes the transaction boundary the safe replay cursor and avoids a second snapshot cursor field. A browser may receive only part of a committed batch; reload obtains either the preceding canonical snapshot or the whole committed batch.
- Keep one staged transfer, at most 32 chunks, 6 KiB decoded/chunk, 160 KiB decoded/transfer, 16 revisions/surface and 4 MiB cumulative encoded transfer payloads. Reserve the final event slot within the 20,000-event turn budget. Validate both stored and compiled public aggregate replies before publication.
- Commit update receipts with the canonical revision, so repeated tool calls acknowledge the original revision. Persist terminal state/event together and publish that exact stored event, including when stop/deadline wins or finalization repeats. Oversized legacy replies use a compact `resultRef` without `replyVersion`; authenticated hydration retains the full ordinary response.
- Client transfer corruption clears staged bytes, keeps valid blocks, and fetches an authoritative snapshot with session guards. Local form edits can continue during generation, while an availability overlay keeps submit actions disabled until completion without mutating dirty/pending state.
- Commit `c0449d4` intentionally removed agent-authored `tasks.preview` filter forms after this roadmap was written (`agentUiService.parseInteractiveOrFormUiToolInput`). This work does not reintroduce that feature. Live P6 checks the supported task-edit Input and Select; the retired preview Slider is not claimed as live coverage. Existing component/form regression suites remain included.

## Acceptance evidence

| Criterion | Evidence |
| --- | --- |
| P1 | Real local-provider barrier: complete rendered UI visible while authenticated source snapshot is processing; premature action receives 409; final IDs match. |
| P2 | Unicode multi-part transfer, per-frame size and decoded chunk bounds; no rendering before verified commit; corrupted inline/chunk digest rejected. |
| P3 | Real replica-set tests: stale lease, failed event insertion with transaction rollback/no publication, acknowledged prefix recovery. Browser SIGKILL + guarded resume restores interrupted content and allows follow-up. |
| P4 | Deterministic snapshot race test commits a block between DB snapshot read and proposal lookup; cursor cannot advance past returned blocks. Browser delays genuine response bytes after a part, disconnects, reloads and reconstructs one canonical block. Separate early-block reload test has no duplicated text or surfaces. |
| P5 | Cancel after early UI preserves content and unlocks follow-up. Staged bytes clear on terminal status. Racing completion publishes the persisted cancelled event, never a synthesized completed event. |
| P6 | Real installed MessageProcessor identity/focus/dirty/pending tests; live dirty Input and Select survive a display update after another surface was emitted; save remains disabled during generation and updates the real task after completion. |
| P7 | Graph/action/form mutation, metadata/content conflicts, excessive revisions/chunks/bytes, ID/digest mismatch, aggregate overflow and processor quarantine tests. |
| P8 | Full legacy responses remain in authenticated snapshots while terminal payloads stay <=16 KiB. Terminal sequence-gap hydration regression. History/snapshot/reload and stable block IDs exercised by live browser tests. |
| P9 | Full chat/tools/proposal/ownership/quota regressions, bounded queue and terminal event slot tests; normal browser regressions and separate flags-off live streaming check. |

The local provider is deterministic and uses no external AI credentials. Browser assertions use the actual application API, MongoDB, SSE and task mutation endpoints. The partial-delivery wrapper delays authentic response bytes; it does not synthesize SSE data. The production application has no added fault injection endpoint.

## Delivery commands

From `backend/`, with a disposable loopback replica set:

```sh
ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm test --maxWorkers=2
pnpm run lint
pnpm run format:check
pnpm run build
pnpm exec tsx scripts/reply-provider-fixture.ts serve
ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ ORBIT_REPLY_PROVIDER_FIXTURE=true CHAT_BLOCK_MESSAGES_ENABLED=true A2UI_FORMS_ENABLED=true A2UI_PROGRESSIVE_ENABLED=true A2UI_SURFACE_UPDATES_ENABLED=true pnpm exec tsx scripts/seed-interactive-action-test.ts serve
```

From `frontend/`:

```sh
pnpm test
ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.progressive.config.ts
ORBIT_LIVE_FRONTEND_PORT=5011 ORBIT_LIVE_RESUME_MODE=setup pnpm exec playwright test --config playwright.progressive.config.ts --grep 6a
ORBIT_LIVE_FRONTEND_PORT=5011 ORBIT_LIVE_RESUME_MODE=verify pnpm exec playwright test --config playwright.progressive.config.ts --grep 6b
pnpm exec playwright test e2e/chat-streaming.spec.ts e2e/ui-composition.spec.ts e2e/task-proposals.spec.ts --workers=2
pnpm run lint
pnpm run format:check
pnpm run build
```

Between setup and verify, SIGKILL only the PID recorded in the generated disposable database name, then run the same backend seed command with `resume` instead of `serve`. The fixture provider remains independent. The generated database prefix and loopback guard are mandatory.

For the separate flags-off check, launch a fresh seed server with `CHAT_BLOCK_MESSAGES_ENABLED=false A2UI_PROGRESSIVE_ENABLED=false A2UI_SURFACE_UPDATES_ENABLED=false` and run:

```sh
ORBIT_LIVE_FRONTEND_PORT=5011 ORBIT_LIVE_FLAGS_OFF=true pnpm exec playwright test --config playwright.progressive.config.ts --grep 'P9 flags-off'
```

## Results and limitations

Final verification (all required supported flows passed):

| Command group | Result |
| --- | --- |
| Backend `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm test --maxWorkers=2` | 116 files, 904 tests passed; no skipped tests. |
| Frontend `pnpm test` | 132 files, 773 tests passed; no skipped tests. |
| Progressive live Playwright | 7 ordinary flows passed; 3 mode-specific cases deliberately skipped in that invocation and each passed separately below. |
| Restart `setup` / SIGKILL / guarded `resume` / `verify` | 1 setup + 1 recovery verification passed; resume recovered 1 interrupted run. |
| Flags-off live Playwright | 1 passed with all three block/progressive/surface-update flags false. |
| Browser regressions | 12 passed (chat streaming, composition, proposals). These supplement the real-API live checks. |
| Both packages `pnpm run lint` | Passed: backend 0 errors / 22 warnings; frontend 0 errors / 0 warnings. |
| Both packages `pnpm run format:check` | Passed. |
| Both packages `pnpm run build` | Passed; includes backend TypeScript and frontend TypeScript/Vite. |
| `git diff --check` | Passed. |

Cleanup: both fixture processes stopped gracefully; generated seed metadata removed; MongoDB inspection found no remaining `orbit_` databases. The disposable Mongo container and its test volume were removed. Feature flags remain default false. No deployment, push or merge was performed.

 Backend lint has 22 pre-existing explicit-any warnings (zero errors); the frontend build reports existing large chunks. Early test attempts with an incorrectly formatted Mongo URI and a container with too-low file descriptor limits failed; reruns use a disposable Mongo container with `--ulimit nofile=65536:65536`, port 27034, rs0 and a 0.5 GiB WiredTiger cache. No product change was made to hide those environment failures. An initial CDP throughput attempt did not reliably split browser SSE delivery; the deterministic real-byte gate replaced it.

Independent final review found four important issues (snapshot cursor race, live terminal mismatch, public aggregate overflow and terminal-gap hydration). Each was reproduced and corrected with a failing-then-passing regression test. No review findings are deferred.
