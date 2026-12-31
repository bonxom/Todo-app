# Android M1 — Core Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a personal workspace with Tasks, Calendar, Categories and Projects, cached reads and reversible online task actions.

**Architecture:** `:app` connects typed feature graphs. `:core:data` joins authenticated REST, confirmed Room snapshots and a session-bound optimistic overlay. UI observes immutable state and never accesses transport or storage directly.

**Tech Stack:** Existing Gradle wrapper, Kotlin/JVM 17 on JDK 21, Compose Material 3, Hilt, Coroutines/Flow, Retrofit/OkHttp, kotlinx.serialization, Room, JUnit4, Turbine, MockWebServer, Robolectric Compose.

**Spec:** [Android M1 Core Workspace design](../specs/2026-12-31-android-m1-core-workspace-design.md). **Status:** Implemented on the feature branch.

Gates for Tasks 1–12 ran in grouped TDD batches. Commit subjects below are suggestions. See the [Android M1 review](../reviews/2026-12-31-android-m1-review.md) for actual commands and commit hashes.

## Global Constraints

- Keep M0's Kotlin/Compose Material 3 stack, minSdk 26, compile/target 36, dev/prod separation, Mint light/dark and EN/VI.
- Features depend only on core model/common/data/ui/designsystem and test-only testing. Screens and ViewModels stay internal. Only routes and graph registration are public feature entry points.
- No backend or web changes. Do not weaken owner checks, M0 bootstrap, refresh or revocation. No offline writes, background queue or admin cache.
- Run from `mobile/android/`. Read [architecture](../../android/architecture.md) and [local setup](../../android/local-development.md). Use existing version catalog and convention plugins.
- Each numbered change starts with the listed failing test, then the minimum implementation. A missing SDK or broken fixture is not a valid red result. Run the exact same command after the change, require green, review the scoped diff and commit only that unit. Stop if a live contract differs; update both documents before proceeding.

## File map and order

Paths below use `M/file.kt` for `<module>/src/main/kotlin/click/orbittodo/android/<module>/file.kt` where `M` is `core/model`, `core/network`, `core/database`, `core/data`, `core/testing`, `core/ui` or `feature/<name>`. For `app` omit the second `app/`. Test names resolve under `src/test/kotlin` with the same package root. Gradle, resource and manifest paths are literal. New Kotlin files are named below; existing files are marked **edit**.

1–2 define portable models, date math and REST. 3–5 establish safe persistence, session boundaries and reads. 6–7 implement writes. 8–12 deliver user flows. 13 verifies the integrated app. Do not ship intermediate mixed-version screens.

### Task 1 — Domain and scheduling rules (A2–A4)

**Files:** `core/model/{WorkspaceModels,TaskRules,CalendarWindow}.kt`; tests `TaskRulesTest.kt`, `CalendarWindowTest.kt`.

- [x] Test four task statuses, three priorities, active/completed projects, missing IDs, all field limits and invalid assignments. Pin the spring and autumn days below, HCM midnight, leap February, New Year, due-only move, midnight start, overlaps, gaps and reversed dates.

```kotlin
val zone = ZoneId.of("America/New_York")
val day = LocalDate.of(2026, 3, 8)
val range = calendarWindow(day, day.plusDays(1), zone)
assertEquals(23L * 3_600_000, range.endInclusive.toEpochMilli() - range.start.toEpochMilli() + 1)
val autumn = calendarWindow(LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 2), zone)
assertEquals(25L * 3_600_000, autumn.endInclusive.toEpochMilli() - autumn.start.toEpochMilli() + 1)
```

- [x] RED: `./gradlew :core:model:test` — missing domain rules.
- [x] Define immutable `Task`, `Category`, `Project`, `ProjectSummary` using spec §2–3, ID strings and nullable `Instant` timestamps. Define `TaskQuery(search:String?,status:TaskStatus?,projectId:String?,categoryId:String?,window:CalendarWindow?,zoneId:String?)`, with null defaults and exclusive category scope. Define `Page<T>(data:List<T>,pageNo:Int,pageSize:Int,totalCount:Int,totalPage:Int)` and `TaskAction` for Start/Finish/GiveUp/Restore. `allowedActions(status:TaskStatus):Set<TaskAction>` follows §2A. Model edits with unchanged, set and clear, not one nullable default.
- [x] Implement `calendarWindow(first:LocalDate,after:LocalDate,zone:ZoneId):CalendarWindow` as `CalendarWindow(first.atStartOfDay(zone).toInstant(), after.atStartOfDay(zone).toInstant().minusMillis(1))`. Use `zone.rules.getValidOffsets(local)` for explicit overlap/gap decisions and shift local dates, not durations, for day moves.
- [x] GREEN: rerun `./gradlew :core:model:test`; commit `feat(android): define workspace and calendar rules`.

### Task 2 — Authenticated REST and privacy (A1–A5)

**Files:** `core/network/api/WorkspaceApi.kt`, `core/network/dto/{WorkspaceDtos,WorkspacePayloads}.kt`; **edit** `core/network/{di/NetworkModule,logging/SensitiveLogRedactor,auth/AuthInterceptor,error/OrbitErrorMapper}.kt`, `core/model/OrbitError.kt`. Tests `WorkspaceApiTest.kt`, **edit** `SensitiveLogRedactorTest.kt`, `AuthNetworkIntegrationTest.kt`.

- [x] Mock each route in spec §3. Exercise arrays, direct documents, wrappers, page metadata, `_id`, populated/scalar/null references, absent optional dates, summary and unknown fields. Assert omitted vs null, escaped search, no accidental owner/status on create. Check that debug logs contain neither query text nor bodies and a stale pre-tagged request cannot use a newer session.

```kotlin
listOf("tasks", "categories", "projects").forEach { resource ->
    assertTrue(SensitiveLogRedactor.isSensitivePath("/api/$resource/123"))
}
```

- [x] RED: `./gradlew :core:network:testDebugUnitTest` — workspace redaction and route fixtures fail.
- [x] Register `WorkspaceApi` using the authenticated client and normalized base URL. Use `@Tag RequestSessionTag` carrying initiating revision, check it before and after token resolution, preserve M0 behavior for untagged calls. For writes prevent automatic transport replay of ambiguous POSTs; keep the existing single authenticated retry for explicit refreshable 401s. Add workspace paths to sensitive logging and suppress query values. Map validation, duplicate, not-found and transition errors using backend codes without displaying raw payloads.
- [x] Provide `WorkspaceApi` suspend methods `tasks`, `categoryTasks`, `task`, `categories`, `category`, `projects`, `project`, `createTask`, `updateTask`, `start`, `finish`, `giveUp`, `deleteTask`, `createCategory`, `updateCategory`, `deleteCategory`, `createProject`, `updateProject`, `deleteProject`. First argument is the tag; remaining path IDs are strings, query values follow §3 and write bodies use allowlisted `JsonObject` built inside network. Return typed page/list/document/envelope DTOs by route. Explicit null example: `buildJsonObject { put("projectId", JsonNull) }`. Expose domain-facing mappers so data need not import serialization internals.
- [x] GREEN: rerun `./gradlew :core:network:testDebugUnitTest`; commit `feat(android): add authenticated workspace transport`.

### Task 3 — Room v2 and confirmed snapshots (A1, A4, A5)

**Files:** `core/database/{WorkspaceEntities,WorkspaceDao,WorkspaceMigration}.kt`; **edit** `core/database/{OrbitDatabase,DatabaseModule}.kt`, `core/database/build.gradle.kts`; tests `WorkspaceMigrationTest.kt`, `WorkspaceDaoTest.kt`, **edit** `RoomSessionCacheCleanerTest.kt`.

- [x] Create a real v1 SQLite fixture using M0's schema (schema export was disabled), insert metadata, close and reopen via the production builder. Exercise a query twice, identical IDs for two owners, empty vs absent, cancelled transaction, eviction on query 21 and cleanup.

```sql
CREATE TABLE IF NOT EXISTS sync_metadata (resource_key TEXT NOT NULL, last_synced_at_epoch_ms INTEGER NOT NULL, PRIMARY KEY(resource_key));
INSERT INTO sync_metadata VALUES ('v1-fixture', 42);
PRAGMA user_version = 1;
```

- [x] RED: `./gradlew :core:database:testDebugUnitTest` — upgrade cannot access v2 tables.
- [x] Bump version to 2, register `MIGRATION_1_2` on the injected builder. Add owner-scoped tasks, categories, projects with embedded summary, query pages and ordered members per §4. Index `(ownerId,taskId)` for reverse lookup. Keep entity types storage-only. Expose `WorkspaceDao` with `observePage(owner:String,key:String,page:Int):Flow<CachedPage?>`, `replacePage(owner:String,key:String,page:CachedPage)` (suspend), and transactional range replacement, detail upsert/invalidation, parent collection replacement and pruning. `CachedPage` holds ordered task rows, page metadata, last sync and stale flag. Use left joins or a separate header query so empty pages survive. Keep Room transactions inside database; no destructive migration.
- [x] GREEN: rerun `./gradlew :core:database:testDebugUnitTest`; commit `feat(android): migrate workspace cache to Room v2`.

### Task 4 — Session fence and cleanup (A5)

**Files:** `core/data/session/WorkspaceSession.kt`, **edit** `core/data/session/SessionCoordinator.kt`, `core/data/di/DataModule.kt`, `core/database/RoomSessionCacheCleaner.kt`; tests **edit** `SessionCoordinatorTest.kt`, add `WorkspaceSessionTest.kt`.

- [x] Suspend a read before commit, sign out, log back in as the same user then another user, release it. Test out-of-order completion, cleaner failure, token rotation and terminal revocation. Assert the old revision cannot publish or repopulate cache.

```kotlin
val old = WorkspaceSession("a", 1)
assertNotEquals(old, WorkspaceSession("a", 2))
assertNotEquals(old, WorkspaceSession("b", 1))
```

- [x] RED: `./gradlew :core:data:testDebugUnitTest :core:database:testDebugUnitTest` — missing commit fence.
- [x] Define `WorkspaceSession(owner:String,revision:Long)` from authenticated state only. Add an internal `commitIfCurrent(session:WorkspaceSession, write:suspend () -> Unit):Boolean` sharing the coordinator teardown mutex; check state inside lock and perform only short local writes there. Never hold it during requests or await jobs needing the mutex during teardown. Cancel per-session jobs and clear overlays before cleaners. Add `core/datastore/WorkspaceCleanupStore.kt` for a cleanup-required flag outside Room, set before teardown and clear only after successful wipe. Test flag persistence in `core/datastore/WorkspaceCleanupStoreTest.kt` with `./gradlew :core:datastore:testDebugUnitTest` before and after the change. Retry before cache reuse including after restart, never retain tokens because a cleaner failed. Preserve language/theme.
- [x] GREEN: rerun `./gradlew :core:data:testDebugUnitTest :core:database:testDebugUnitTest`; commit `feat(android): fence workspace reads and commits by session`.

### Task 5 — Read path, pagination and reconnect (A1, A4, A5)

**Files:** `core/data/repository/{WorkspaceRepository,WorkspaceRepositoryImpl,WorkspaceMappers,WorkspaceConnectivity}.kt`, **edit** `core/data/di/DataModule.kt`, `app/src/main/AndroidManifest.xml`; `core/testing/FakeWorkspaceRepository.kt`; tests `WorkspaceReadTest.kt`, `CalendarPagingTest.kt`.

- [x] Use coroutine test dispatchers, a controlled network fake and cache fake. Assert cache-first emission, query isolation, cancellation, stale page failure, retry, reconnect, deduplication and calendar commit only after all pages. Include 101 rows, duplicate page IDs, inconsistent totals, and failed page 2.

```kotlin
assertNotEquals(TaskQuery(projectId = "standalone"), TaskQuery())
assertNotEquals(TaskQuery(search = "one"), TaskQuery(search = "two"))
```

- [x] RED: `./gradlew :core:data:testDebugUnitTest :core:testing:assembleDebug` — missing repository reads.
- [x] Define `Snapshot<T>(value:T?,syncedAt:Long?,stale:Boolean,loading:Boolean,error:OrbitError?)`. Expose `observeTasks(query:TaskQuery):Flow<Snapshot<List<Task>>>`, `observeTask(id:String):Flow<Snapshot<Task>>`, `observeCategories():Flow<Snapshot<List<Category>>>`, `observeProjects():Flow<Snapshot<List<Project>>>`, `refresh(query:TaskQuery):AppResult<Unit>`, `loadMore(query:TaskQuery):AppResult<Unit>`, `refreshTask(id:String):AppResult<Unit>` and `refreshParents():AppResult<Unit>` (all refresh/load methods suspend). For parent detail expose `refreshCategory(id:String)` and `refreshProject(id:String)` with the same result. Derive detail from the refreshed collection by ID. Fake these in core testing.
- [x] Normalize trimmed query and hash a deterministic length-delimited encoding including scope, zone, range and page size. Use `flatMapLatest` for session/query changes and a request generation for obsolete writes. Fetch 20-row list pages on demand or stage 100-row calendar pages until complete. Refresh page 1 invalidates stale continuations. Keep cached coverage on failure. Observe connectivity with `ACCESS_NETWORK_STATE`, unregister callbacks on cancellation, treat actual I/O as authoritative (local backend may lack public Internet). Revalidate active queries on reconnect/resume without retry loops.
- [x] GREEN: rerun `./gradlew :core:data:testDebugUnitTest :core:testing:assembleDebug`; commit `feat(android): serve paged workspace snapshots and cached reads`.

### Task 6 — Optimistic task mutations (A2, A4, A5)

**Files:** `core/data/repository/TaskOverlay.kt`, `core/model/TaskChange.kt`; **edit** `core/data/repository/{WorkspaceRepository,WorkspaceRepositoryImpl}.kt`, `core/testing/FakeWorkspaceRepository.kt`; tests `TaskMutationTest.kt`.

- [x] Interleave edits on A and B, succeed B, fail A; test double-tap, create reconciliation, status conflict, delete, clear due date, cross-month move, late refresh, timeout after POST, saved-but-stale and offline refusal. Observe both list and calendar flows, not just return values.

```kotlin
assertEquals(setOf(TaskAction.Start), allowedActions(TaskStatus.Pending))
assertEquals(setOf(TaskAction.Restore), allowedActions(TaskStatus.GivenUp))
```

- [x] RED: `./gradlew :core:data:testDebugUnitTest --tests '*TaskMutationTest'` — changes not reflected across observers.
- [x] Add sealed `TaskChange` variants Create(draft), Edit(id,patch), Transition(id,action), Delete(id) using §2A fields. Expose `suspend fun mutate(change:TaskChange):AppResult<Unit>`. Track UUID operation IDs per session/task. Combine confirmed snapshots with matching overlays, avoiding false page totals. Fence stale refreshes; commit server rows or delete and invalidate under task 4's fence. Remove only the matching overlay on completion. Reconcile unknown outcomes before retry, never auto-repeat a create. Return confirmed success independently of subsequent refresh errors.
- [x] GREEN: `./gradlew :core:data:testDebugUnitTest --tests '*TaskMutationTest'` then `./gradlew :core:data:testDebugUnitTest :core:testing:assembleDebug`; commit `feat(android): reconcile optimistic task changes across views`.

### Task 7 — Parent commands and dependent views (A3)

**Files:** `core/model/ParentChange.kt`; **edit** `core/data/repository/{WorkspaceRepository,WorkspaceRepositoryImpl}.kt`, `core/testing/FakeWorkspaceRepository.kt`, `core/database/WorkspaceDao.kt`; tests `ParentMutationTest.kt`, `WorkspaceDaoTest.kt`.

- [x] Test protected category, duplicate, missing default, unlink vs delete, concurrent task edit, stale completion eligibility, completed project restrictions and reopen. Pin the difference between eligibility and percentage.

```kotlin
// Feed the repository a project summary with one completed and one given-up task.
val project = repository.observeProjects().first { it.value?.size == 1 }.value!!.single()
assertTrue(project.summary.canComplete)
assertEquals(50, project.summary.completionRate)
```

- [x] RED: `./gradlew :core:data:testDebugUnitTest :core:database:testDebugUnitTest` — parent mutation contract absent.
- [x] Add `suspend fun mutateParent(change:ParentChange):AppResult<Unit>` with category/project create, edit, delete and project status variants. Validate §2B, lock duplicate submissions, await server before changing confirmed state. On success invalidate affected task detail, memberships, parent selectors and project summaries transactionally; remove stale selectable links, then reload visible scopes. Ignore older reads and refresh eligibility after rejected completion. Never cascade-delete tasks locally.
- [x] GREEN: rerun `./gradlew :core:data:testDebugUnitTest :core:database:testDebugUnitTest`; commit `feat(android): reconcile category and project lifecycle`.

### Task 8 — Tasks list, routes and module boundaries (A1, A6)

**Files:** **edit** `settings.gradle.kts`, `app/build.gradle.kts`, `app/navigation/{MainShellScreen,OrbitAppRoot}.kt`, app tests `ModuleBoundaryTest.kt`, `OrbitAppRootUiTest.kt`. Create `feature/tasks/build.gradle.kts`, `feature/tasks/{navigation/TasksGraph,TasksScreen,TasksViewModel}.kt`, `core/ui/WorkspaceState.kt`, `feature/tasks/src/main/res/{values,values-vi}/strings.xml`; tests `TasksViewModelTest.kt`, `TasksScreenTest.kt`.

- [x] First replace the app test's Tasks expectation with an injected workspace test graph, assert no milestone copy. Make boundary tests enumerate all feature directories and reject any sibling or forbidden core dependency in both Gradle notations. RED: `./gradlew :app:testDevDebugUnitTest`.
- [x] Register `:feature:tasks` with `orbit.android.feature` and the profile module's Compose testing dependencies. Provide public `TasksRoute` and `NavGraphBuilder.tasksGraph(onTask:(String)->Unit,onCreate:()->Unit,onCategories:()->Unit,onProjects:()->Unit)`; wire callbacks in `:app` as destinations land, hiding unavailable actions until wired. Key the authenticated subtree by owner and revision. Keep remaining tab state and auth/profile tests intact.
- [x] Test submitted search vs draft, clear filters, standalone, load-more retry, rapid filter changes, empty/no matches/offline and returning scroll. RED: `./gradlew :feature:tasks:testDebugUnitTest`.

```kotlin
composeRule.onNodeWithTag("task-search").performTextInput("report")
composeRule.onNodeWithTag("task-search").performImeAction()
composeRule.onNodeWithTag("task-clear-filters").assertIsDisplayed()
```

- [x] Implement saved filter state, lifecycle collection, stable task keys and state components from §2D. Keep the selected project visible, submit page 1 on changes and append only for current filters. Add EN/VI labels and semantics with each screen.
- [x] GREEN: `./gradlew :feature:tasks:testDebugUnitTest :app:testDevDebugUnitTest`; commit `feat(android): replace Tasks tab with searchable workspace`.

### Task 9 — Shared task detail, editor and actions (A2)

**Files:** `feature/tasks/{TaskDetailScreen,TaskEditorScreen,TaskEditorViewModel}.kt`; **edit** `feature/tasks/navigation/TasksGraph.kt`, `app/navigation/MainShellScreen.kt`, task resource pairs. Tests `TaskEditorViewModelTest.kt`, `TaskDetailScreenTest.kt`.

- [x] Test §2A transitions, prefilled day/parent, invalid range, cleared vs omitted fields, read-only offline, conflict, rotation, dirty back, retry and deleting an open item. Seed one pending task and verify Start is the only transition.

```kotlin
composeRule.onNodeWithTag("task-start").assertIsDisplayed()
composeRule.onNodeWithTag("task-give-up").assertDoesNotExist()
```

- [x] RED: `./gradlew :feature:tasks:testDebugUnitTest`.
- [x] Export `TaskDetailRoute(id:String)` and `TaskEditorRoute(id:String?=null,day:String?=null,categoryId:String?=null,projectId:String?=null)` plus `NavGraphBuilder.taskEditorGraph(onBack:()->Unit,onEdit:(String)->Unit)`. Register outside tab roots, hide bottom bar in editors, handle system Back and close to caller. Derive controls from task 1, build minimal changes, keep draft in scoped ViewModel, surface errors, confirm delete and prevent double submission. Bind create and detail callbacks.
- [x] GREEN: `./gradlew :feature:tasks:testDebugUnitTest :app:testDevDebugUnitTest`; commit `feat(android): add shared task detail and editor`.

### Task 10 — Category management (A3)

**Files:** `feature/categories/build.gradle.kts`, `feature/categories/{navigation/CategoriesGraph,CategoriesScreen,CategoryEditor,CategoriesViewModel}.kt`, `feature/categories/src/main/res/{values,values-vi}/strings.xml`; **edit** `settings.gradle.kts`, `app/build.gradle.kts`, `app/navigation/MainShellScreen.kt`; tests `CategoriesScreenTest.kt`, `CategoriesViewModelTest.kt`, app `OrbitAppRootUiTest.kt`.

- [x] Add a failing Manage → Categories navigation test: `./gradlew :app:testDevDebugUnitTest`. Register `:feature:categories` with `orbit.android.feature` and Robolectric Compose tests. Seed default and custom categories; test create, edit, duplicate, guarded delete, linked tasks beyond page 1 and prefilled task creation.

```kotlin
composeRule.onNodeWithTag("category-default").performClick()
composeRule.onNodeWithTag("category-delete").assertDoesNotExist()
```

- [x] RED: `./gradlew :feature:categories:testDebugUnitTest`.
- [x] Export `CategoriesRoute` and `NavGraphBuilder.categoriesGraph(onBack:()->Unit,onTask:(String)->Unit,onCreateTask:(String)->Unit)`. Connect Manage and shared task routes via app callbacks. Use `TaskQuery(categoryId=id)` only, protect default before translation, show reassignment confirmation, invalidate selected scope after success and keep failed drafts editable.
- [x] GREEN: `./gradlew :feature:categories:testDebugUnitTest :app:testDevDebugUnitTest`; commit `feat(android): manage workspace categories`.

### Task 11 — Projects and progress (A3)

**Files:** `feature/projects/build.gradle.kts`, `feature/projects/{navigation/ProjectsGraph,ProjectsScreen,ProjectEditor,ProjectsViewModel}.kt`, `feature/projects/src/main/res/{values,values-vi}/strings.xml`; **edit** `settings.gradle.kts`, `app/build.gradle.kts`, `app/navigation/MainShellScreen.kt`; tests `ProjectsScreenTest.kt`, `ProjectsViewModelTest.kt`, app `OrbitAppRootUiTest.kt`.

- [x] Assert Manage → Projects and linked task back navigation: `./gradlew :app:testDevDebugUnitTest` must fail first. Register `:feature:projects` with `orbit.android.feature` and Robolectric Compose tests. Test color input, duplicate, empty/incomplete/stale eligibility, 50% but completable, reopen, unlink and filter reset.

```kotlin
composeRule.onNodeWithTag("project-completion-rate").assertTextContains("50%")
composeRule.onNodeWithTag("project-complete").assertIsEnabled()
```

- [x] RED: `./gradlew :feature:projects:testDebugUnitTest`.
- [x] Export `ProjectsRoute` and `NavGraphBuilder.projectsGraph(onBack:()->Unit,onTask:(String)->Unit,onCreateTask:(String)->Unit)`. Hook app callbacks, render summary separately from `TaskQuery(projectId=id)` rows, use active-only create context and preserve existing links. Show unlink confirmation, inline errors, pending states and refresh on conflict.
- [x] GREEN: `./gradlew :feature:projects:testDebugUnitTest :app:testDevDebugUnitTest`; commit `feat(android): manage projects and server progress`.

### Task 12 — Calendar and cross-tab behavior (A2, A4, A6)

**Files:** `feature/calendar/build.gradle.kts`, `feature/calendar/{navigation/CalendarGraph,CalendarScreen,CalendarViewModel,CalendarAgenda,MoveTaskSheet}.kt`, `feature/calendar/src/main/res/{values,values-vi}/strings.xml`; **edit** `settings.gradle.kts`, `app/build.gradle.kts`, `app/navigation/MainShellScreen.kt`, `core/ui/src/main/res/{values,values-vi}/strings.xml`; tests `CalendarViewModelTest.kt`, `CalendarScreenTest.kt`, app `OrbitAppRootUiTest.kt`.

- [x] Replace Calendar placeholder assertions with a failing Tasks → Calendar → same task → Back test: `./gradlew :app:testDevDebugUnitTest`. Register `:feature:calendar` with `orbit.android.feature` and Robolectric Compose tests. Test clock/zone changes, all three modes, midnight, selection, day prefill, move, resize, clearing dates, failed page 2 and rollback across both tabs.

```kotlin
composeRule.onNodeWithTag("calendar-day-2026-12-31").performClick()
composeRule.onNodeWithTag("calendar-add").performClick()
composeRule.onNodeWithTag("task-due-day").assertTextContains("31")
```

- [x] RED: `./gradlew :feature:calendar:testDebugUnitTest`.
- [x] Export `CalendarRoute` and `NavGraphBuilder.calendarGraph(onTask:(String)->Unit,onCreateForDay:(String)->Unit)`. Use M0 `TimeProvider`, task 1 windows and task 5 snapshots. Query displayed days including adjacent month cells. Group by local due date, sort by instant then ID and preserve selection on return. Use day shift for Move and shared editor for exact times. Refresh at midnight/zone change/resume. Remove only dead Tasks/Calendar milestone strings and imports. Check parent routes, bottom bar, AI/Stats placeholders and settings.
- [x] GREEN: `./gradlew :feature:calendar:testDebugUnitTest :feature:tasks:testDebugUnitTest :app:testDevDebugUnitTest`; commit `feat(android): schedule workspace tasks in Calendar`.

### Task 13 — Integrated release gate and evidence (A1–A6)

**Files:** create `mobile/docs/superpowers/reviews/2026-12-31-android-m1-review.md` if executed on that date (otherwise use actual review date); update `mobile/docs/README.md`, `mobile/docs/android/architecture.md` and `mobile/docs/android/local-development.md` to match delivered behavior.

**Execution notes:** See the [M1 verification review](../reviews/2026-12-31-android-m1-review.md) for results and evidence. On each of two API 33 targets, use the device serial in place of `SERIAL` below. The run used `adb install -r` for the Dev APK and mapped device port 4000 to the isolated backend on host port 43971. Device assertions covered both targets; the midnight rollover assertion used an injected clock rather than waiting for midnight.

- [x] From `mobile/android/`, run in order. Require exit 0 for each, report test totals from XML without double-counting variants. Inspect lint reports and failures; add a failing regression before any correction and rerun affected gates.

```bash
./gradlew :core:model:test :core:common:test testDebugUnitTest :app:testDevDebugUnitTest
./gradlew ktlintCheck detekt lintDebug :app:lintDevDebug
./gradlew :app:assembleDevDebug :app:assembleProdDebug
```

- [x] From `backend/` run `pnpm run dev` with isolated local test storage. Follow [device setup](../../android/local-development.md). For dev URL `http://127.0.0.1:4000`, run from `mobile/android/`:

```bash
adb devices
adb -s SERIAL reverse tcp:4000 tcp:43971
adb -s SERIAL install -r app/build/outputs/apk/dev/debug/app-dev-debug.apk
adb -s SERIAL shell am start -n click.orbittodo.android.dev/click.orbittodo.android.MainActivity
```

- [x] Use disposable A and B. As A, create a project/category and tasks, verify search/page 2 and standalone, edit and clear fields. Exercise Start on a pending fixture, Finish, Restore, Give up, completion/reopen, duplicate errors and both parent deletes. Check task IDs survive, linked views converge and completed projects reject new assignments.
- [x] Populate 101 scheduled tasks in one test month. Check week/month/timeline and move Dec 31 → Jan 1, resize, clear, delete, failed write and recovery in both tabs. Switch zones and check local midnight. Use deterministic fixture tests for failure cases not reproducible live; label them separately.
- [x] Interrupt backend connectivity after warming cache. Check read-only stale data, missing vs empty, disabled writes, reconnect and cold offline BootstrapError. Restore connectivity, sign out, switch to B, then revoke B and verify isolation. Exercise M0 profile, EN/VI, both themes, 320 dp width, enlarged text, TalkBack, IME, rotation and Back. Check sanitized logs. Remove disposable data and restore device settings.
- [x] Record commands, device/API level, screenshots without personal data, A1–A6 results, blocked flows and warnings. Do not mark complete on missing live evidence. Run `git diff --check` from repo root; commit `docs(android): record M1 workspace verification` only with actual results.
