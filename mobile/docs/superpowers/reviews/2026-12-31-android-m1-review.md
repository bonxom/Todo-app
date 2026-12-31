# Android M1 — Core Workspace Review

- **Date**: 2026-12-31
- **Branch**: `feat/android-m1-core-workspace` (from `d692277`)
- **Spec**: [2026-12-31-android-m1-core-workspace-design.md](../specs/2026-12-31-android-m1-core-workspace-design.md)
- **Plan**: [2026-12-31-android-m1-core-workspace.md](../plans/2026-12-31-android-m1-core-workspace.md)
- **Scope**: Android only; no backend or web changes.

## 1. Delivered Commits

| Commit | Summary |
| --- | --- |
| `f9c0e03` | Align mobile workflow docs and define M1 core workspace contracts |
| `f50f7a3` | Establish M1 workspace contracts, session fence and Room v2 |
| `b5da31d` | Synchronize workspace reads and optimistic changes by session |
| `94f70ca` | Register four workspace features for Compose testing |
| `d8e375e` | Integrate tasks, calendar, categories and projects with fenced refreshes |
| `ce0506e` | Preserve unscheduled tasks and distinguish unavailable calendars |

Implementation and regression tests ran in grouped red/green batches rather than one commit per plan task.

## 2. Automated Verification

From `mobile/android/`, the three plan commands were run in order, each exiting `0`:

```bash
./gradlew :core:model:test :core:common:test testDebugUnitTest :app:testDevDebugUnitTest
./gradlew ktlintCheck detekt lintDebug :app:lintDevDebug
./gradlew :app:assembleDevDebug :app:assembleProdDebug
```

### Tests (JUnit XML): 411 passed, 0 failed, 0 errors, 0 skipped

| Module | Tests |
| --- | ---: |
| `:core:data` | 69 |
| `:core:network` | 49 |
| `:core:model` | 34 |
| `:core:database` | 16 |
| `:core:ui` | 10 |
| `:core:common` | 10 |
| `:core:datastore` | 6 |
| `:core:security` | 4 |
| `:core:designsystem` | 3 |
| `:feature:tasks` | 64 |
| `:feature:calendar` | 29 |
| `:feature:projects` | 35 |
| `:feature:categories` | 29 |
| `:feature:profile` | 17 |
| `:feature:auth` | 19 |
| `:app` | 17 |
| **Total** | **411** |

### Static Analysis

- Android Lint: **64 warnings** (57 dependency/AGP), **2 informational notices**, **0 errors**.
- `ImplicitSamInstance` is a value-equal `LockKey` data class; no suppression added.
- `ktlintCheck`, `detekt`, and both debug APK builds passed.

## 3. Live E2E Setup

- Backend: from `backend/`, `pnpm run dev` against a disposable `mongo:7` replica set; REST on port `43971`.
- Forwarding: `adb -s SERIAL reverse tcp:4000 tcp:43971`.
- From repo root: `adb -s SERIAL install -r mobile/android/app/build/outputs/apk/dev/debug/app-dev-debug.apk`, then `adb -s SERIAL shell am start -W -n click.orbittodo.android.dev/click.orbittodo.android.MainActivity`.
- Devices: Samsung Galaxy `SM-N986U1` (API 33) and an API 33 AVD (two API 33 devices total). `adb -s SERIAL` targeted each device; nothing was deployed to production.
- **M0 upgrade** retained the existing signed-in account on both devices.
- Final fixes were retested on the API 33 AVD only.

## 4. Observed Flows

### A1/A2 — Tasks, search, pagination, CRUD

- Submitted `December` from Gboard. Page 2 ended at December 034, matching REST. Verified the Standalone filter, creation and editing, including clearing description, project and start time. [Page 2](assets/android-m1/pagination.webp)
- On the Galaxy, a pending fixture went through Start → Finish → Restore → Give up. On the AVD, confirmed task deletion and checked the API and agenda.

### A3 — Categories and projects

- Created, edited and deleted Studio East and Launch A. Duplicate names (Studio East and Orbit test) produced inline errors. Uncategorized stayed protected. REST confirmed that deleting the project cleared the project link and deleting the category reassigned its task to Uncategorized. Both task IDs survived. [Linked task](assets/android-m1/linked.webp)
- Launch A reached 100%, completed and reopened. Orbit test, containing only a given-up task, qualified at 0%. The editor excluded completed projects from new assignments. [Project completion](assets/android-m1/project-complete.webp)

### A4 — Calendar

- Summed 101 scheduled tasks across 35 December grid cells, checked the selected week and timeline. [Month and agenda after edits](assets/android-m1/month.webp)
- Moved Dec 31 → Jan 1, preserving 08:00–09:00 UTC+07. New York showed Dec 31 at 21:00. Changed the end to 10:00 UTC+07.
- Removed the AVD reverse mapping before moving to Jan 2. The UI rolled back to Jan 1, matching REST. Restored the mapping, refreshed and confirmed the original times in detail. Clearing both dates then removed the item from Calendar but kept it in Tasks. [Move error](assets/android-m1/move-error.webp)
- A past-day create exposed the server's omitted-start default. After the fix, creating from Dec 2 preserved midnight UTC+07 with no start. An unscheduled create had neither date.

### A5 — Offline, cache and session isolation

- Cached offline detail disabled actions. A missing March calendar showed no empty state; after reconnect a genuine empty calendar appeared. ([uncached](assets/android-m1/uncached.webp), [offline](assets/android-m1/cold-offline.webp))
- Cold offline launch showed M0 BootstrapError with Retry.
- Logout from A then sign-in as B showed an empty workspace. Incrementing B's `sessionVersion` in the disposable Mongo revoked B; Back returned no workspace. ([revocation](assets/android-m1/revocation.webp), [empty account](assets/android-m1/empty-account.webp))
- The authenticated client now expires idle connections before the local server's keep-alive timeout. After idle, the Galaxy loaded the calendar without the earlier spurious network error. Automatic write replay remains disabled.

### A6 — M0, accessibility, themes, i18n

- On the Galaxy, opened the M0 profile editor and used Back to return to Settings. Signed out of the disposable account and manually restored `adb -s SERIAL reverse tcp:4000 tcp:4000`.
- [Save reachable with the keyboard open](assets/android-m1/ime.webp)
- EN/VI, dark/light, 320 dp width at 1.3 font scale, horizontal scroll to Sunday, Gboard Save, landscape draft preservation and discard all passed. ([Vietnamese tasks](assets/android-m1/tasks-vi.webp), [compact](assets/android-m1/compact.webp))
- TalkBack: bound focus from Calendar → Add verified via Tab; no audio judgment is claimed.

### Logs and cleanup

- Sampled logcat: all 322 `Authorization` values were redacted; no query/test-content matches and no emulator crashes.
- The AVD was removed, services stopped and Mongo removed.

## 5. Gaps and Warnings

- Deterministic midnight/DST/late-session/cleanup-failure cases were unit-tested only, not reproduced live.
- TalkBack was verified only for focus traversal and labels; no listening test.
- Final fixes were retested on the API 33 AVD, not the physical Galaxy.
- Lint reports 64 warnings (see above), no errors.
