# Streaming latency and reply ordering fixes

Date: 2026-11-28. Scope: the three issues identified during review of the in-progress A2UI implementation. Existing unrelated worktree changes were preserved; no application credentials or environment files were changed.

## Changes

1. Provider text/reasoning callbacks now await bounded buffer acceptance through `enqueueDelta`, not a database round trip per chunk. The writer retains its durable `enqueue`/`enqueueImmediate` operations and `flush` commit barrier. It coalesces pending deltas, splits escaped Unicode safely within the event payload limit and applies backpressure at 256 KiB of queued payload. MongoDB still commits before SSE publication. Background errors remain observable by subsequent producers and flush/finalization; invalid deltas cannot leave durable waiters pending.
2. The frontend serializes received events while awaiting chunk verification. Later blocks and `turn.finished` cannot overtake an unfinished block. Subscription EOF also waits for its received-event queue to drain. Existing cancellation/generation checks discard stale work after a session or conversation switch.
3. Live preview offsets use the largest committed prefix of the shared text stream, independent of provider-round message ID. Tool/reasoning updates preserve that prefix. Reload/reconnect reconstructs the known committed prefix from server-authored text blocks once per snapshot, accounting for trimmed leading whitespace and stopping on mismatch to preserve pending text.

Related writer fixes cover concurrent immediate commits that were waiting behind the same write, persistent background failures and coalescing windows under an active commit. Existing lifecycle tests now observe committed snapshots independently from buffer acceptance. One existing pagination test received formatting-only changes to satisfy the repository formatting check; its behavior is unchanged. The surface-update test double implements the new writer method for type safety.

## Red-first evidence

Before implementation, regression tests failed for provider progress while commit was blocked, immediate-commit ordering, Unicode payload splitting, background error propagation, provider-round preview duplication, tool-progress preview duplication, asynchronous block ordering and terminal-event overtaking. Further red tests caught coalescing during an active commit, validation errors leaving waiters unresolved, and duplicate preview after a mid-turn snapshot. Each was rerun green after its corresponding fix.

## Performance measurements

Controlled A/B on the same disposable local MongoDB replica set, 30 sequential text chunks and an explicit final flush:

| Path                       | Transactions | Elapsed | Time inside database append calls |
| -------------------------- | ------------ | ------- | --------------------------------- |
| Original provider callback | 30           | 839 ms  | 381 ms                            |
| Buffered provider callback | 1            | 8 ms    | 7 ms                              |

The original writer was loaded from the preserved pre-fix copy; the fixed writer used the new production callback path. Both used separate turns in the same disposable test database. Temporary benchmark modules and that database were removed. This measures local streaming processing, not model inference, first-token latency or production network latency.

The live browser fixture emits 64 separate provider chunks, spaced 2 ms apart. In a dedicated run the real API delivered them in 4 durable text events; first-to-last text delivery was approximately 120 ms and total navigation/send/completion approximately 1.4 seconds. A repeat alongside the full frontend suite delivered 6 durable events over approximately 171 ms, with total navigation/send/completion approximately 4.2 seconds under that load. The completed message appeared once in both runs. These are local fixture observations, not production latency guarantees.

## Verification commands

From `backend/`, against a disposable loopback replica set:

```sh
ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm test
pnpm run lint
pnpm run format:check
pnpm run build
```

The full suite passed: 109 test files, 846 tests. A prior combined run found the lifecycle acceptance/commit assumption and a notification-generation timeout under simultaneous full frontend/backend load. Lifecycle assertions were corrected; the complete backend suite subsequently passed both with `--maxWorkers=4` and with the bare command above. No notification production code or timeout was changed.

From `frontend/`:

```sh
pnpm test
pnpm run lint
pnpm run format:check
pnpm run build
```

The full frontend suite passed: 125 test files, 682 tests. Lint, formatting, TypeScript check and production build were exercised. Existing jsdom test logs include CORS warnings from calls to the running development server; the production build reports existing large-chunk and mixed static/dynamic import warnings. Backend lint reports 22 pre-existing no-explicit-any warnings and zero errors.

## Personally observed live browser flows

Provider fixture, in a separate backend terminal:

```sh
pnpm exec tsx scripts/reply-provider-fixture.ts serve
```

Disposable API fixture, with all relevant flags enabled:

```sh
ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ ORBIT_REPLY_PROVIDER_FIXTURE=true CHAT_BLOCK_MESSAGES_ENABLED=true A2UI_FORMS_ENABLED=true A2UI_PROGRESSIVE_ENABLED=true A2UI_SURFACE_UPDATES_ENABLED=true pnpm exec tsx scripts/seed-interactive-action-test.ts serve
```

Normal browser scenarios, from frontend (port 5011 leaves the user's existing frontend untouched):

```sh
ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.progressive.config.ts --workers=1
```

Six scenarios pass: buffered token delivery without duplicate final text; UI visible before final completion with premature actions rejected; chunked Unicode UI over 16 KiB and reload; mid-stream reload with one committed intro; cancellation with a retained valid prefix; and dirty form/focus preservation followed by a real task update. Actual SSE/task/action requests reach the changed API; the deterministic provider replaces only the external model.

Crash recovery was exercised separately, rather than counted as a skipped test:

```sh
ORBIT_LIVE_FRONTEND_PORT=5011 ORBIT_LIVE_RESUME_MODE=setup pnpm exec playwright test --config playwright.progressive.config.ts --workers=1 --grep '6a\.'
```

After the browser observed a durable UI block, the disposable backend process listening on 4011 was identified and its script identity checked before SIGKILL. The user's development backend was not targeted. Resume used the same test URI/flags and the existing `resume` command instead of `serve`; startup reported one recovered interrupted run.

```sh
ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ ORBIT_REPLY_PROVIDER_FIXTURE=true CHAT_BLOCK_MESSAGES_ENABLED=true A2UI_FORMS_ENABLED=true A2UI_PROGRESSIVE_ENABLED=true A2UI_SURFACE_UPDATES_ENABLED=true pnpm exec tsx scripts/seed-interactive-action-test.ts resume
```

```sh
ORBIT_LIVE_FRONTEND_PORT=5011 ORBIT_LIVE_RESUME_MODE=verify pnpm exec playwright test --config playwright.progressive.config.ts --workers=1 --grep '6b\.'
```

Both crash phases passed. The recovered conversation retained its committed UI, became interrupted and accepted a subsequent successful turn. The two mode-specific tests are skipped in the normal six-scenario run because they require the explicit kill/resume boundary; they were executed successfully in their dedicated runs.

## Review and limits

An independent read-only review compared the scoped changes against pre-fix copies and reported no introduced P1/P2 findings. It separately reran writer tests (8 passing) and the final reducer/hook tests (26 passing). The review did not claim independent full-suite/browser coverage.

The fixes preserve existing action ownership, source-turn completion requirements and receipt authority. No new dependencies or schema migrations were added. External-model behavior and production network timing were not benchmarked. New fixture scenarios and regression tests are retained; temporary baseline/benchmark source modules were cleaned up.
