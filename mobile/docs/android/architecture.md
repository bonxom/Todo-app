# Orbit Android Architecture

Read this before creating or modifying modules in `mobile/android/`. Orbit Android follows Google's **Now in Android** architecture adapted to Orbit's domain boundaries and security invariants.

## 1. Platform Configuration

- **Language & UI**: Kotlin + Jetpack Compose (Material 3, edge-to-edge)
- **Application ID**: `click.orbittodo.android` (`dev` flavor appends `.dev`)
- **SDK Levels**: `minSdk = 26`, `compileSdk = 36`, `targetSdk = 36`
- **Build System**: Gradle Kotlin DSL with `build-logic/` convention plugins and `gradle/libs.versions.toml`
- **DI**: Hilt (`dagger.hilt.android`)
- **Async**: Kotlin Coroutines + `StateFlow` / `SharedFlow`
- **Networking**: OkHttp + Retrofit + `kotlinx.serialization`
- **Persistence**:
  - Encrypted auth tokens: Android Keystore + Google Tink AEAD + DataStore (`:core:security`)
  - Non-sensitive user preferences: Jetpack Preferences DataStore (`:core:datastore`); includes theme, language, and the workspace cleanup-required marker
  - Workspace read-cache: Room (`:core:database`, database `orbit.db`, schema version 2 with `MIGRATION_1_2` and no destructive fallback)

## 2. Module Graph & Dependency Rules

```text
:app (composition root, MainActivity, typed NavHost, Hilt root, dev/prod flavors)
 ├── :feature:auth          (bootstrap, login, register)
 ├── :feature:profile       (settings, edit profile, change password)
 ├── :feature:tasks         (task list, detail, create/edit)
 ├── :feature:calendar      (month, week, timeline, move/reschedule)
 ├── :feature:categories    (category list, detail, editor)
 ├── :feature:projects      (project list, detail, editor, lifecycle)
 │   (future: chat, a2ui, stats, notifications, integrations, admin)
 └── :core:*
      ├── :core:ui            (shared Compose components, state views, i18n)
      ├── :core:designsystem  (Orbit V2 Material 3 theme, semantic colors, typography)
      ├── :core:data          (repositories, session coordinator, workspace read/mutation engines)
      ├── :core:network       (OkHttp, Retrofit, kotlinx.serialization, JWT refresh, SSE base)
      ├── :core:security      (Keystore + Tink AEAD encrypted token store)
      ├── :core:datastore     (Preferences DataStore: theme, language, cleanup marker)
      ├── :core:database      (Room v2 DB, DAO, migration, SessionCacheCleaner)
      ├── :core:model         (pure Kotlin JVM domain models, query rules and OrbitError)
      ├── :core:common        (Dispatchers, ApplicationScope, Clock/TimeZoneProvider, AppResult)
      └── :core:testing       (shared JUnit rules, fakes, test fixtures)
```

```text
:app
 ├── :feature:* ───────► :core:ui, :core:designsystem, :core:data,
 │                        :core:model, :core:common
 └── :core:*
      ├── :core:data ───► :core:network, :core:database, :core:security,
      │                   :core:datastore, :core:model, :core:common
      ├── :core:network ─► :core:model, :core:common, :core:security
      ├── :core:database ─► :core:common
      ├── :core:security ─► :core:model, :core:common
      ├── :core:datastore ─► :core:model, :core:common
      ├── :core:ui ──────► :core:designsystem, :core:model, :core:common
      ├── :core:common ──► :core:model
      ├── :core:model ──► (pure JVM, no Android dependencies)
      └── :core:testing ─► :core:model, :core:common, :core:security,
                            :core:datastore, :core:database, :core:data
```

### Strict Unidirectional Dependency Invariants

1. **`:app`** is the composition root and may depend on `:feature:*` and `:core:*`. M1 registers six feature modules: `auth`, `profile`, `tasks`, `calendar`, `categories`, and `projects`.
2. **`:feature:*`** modules may depend only on `:core:ui`, `:core:designsystem`, `:core:data`, `:core:model`, and `:core:common` (plus `:core:testing` in test scopes).
   - Feature modules **MUST NEVER** depend on another `:feature:*` module.
   - Feature modules **MUST NEVER** depend directly on `:core:network`, `:core:database`, `:core:security`, or `:core:datastore`.
   - Inside each `:feature:*` module, `Screen` composables and `ViewModel`s are `internal`. Only type-safe navigation routes and `NavGraphBuilder` registration extensions are `public`.
   - `ModuleBoundaryTest` enumerates every `feature/` directory, verifies its registration in `settings.gradle.kts`, and checks its build file for forbidden core and sibling-feature dependencies.
3. **`:core:data`** is the single layer that coordinates `:core:network`, `:core:database`, `:core:security`, `:core:datastore`, `:core:model`, and `:core:common`. Workspace features call `WorkspaceRepository`; they do not access Retrofit, OkHttp, Room, DataStore, or the token store directly.
4. **`:core:model`** and **`:core:common`** are pure Kotlin JVM modules with zero Android framework dependencies.
5. **Admin Isolation Rule (enforced from M5)**: `:feature:admin` depends on `:core:admin-data` (which depends only on `:core:network`, `:core:model`, `:core:common`) and **MUST NEVER** depend on `:core:database` or `:core:datastore`. Admin responses are held in actor- and `sessionRevision`-scoped memory only and cleared immediately on logout, account switch, suspension, or privilege loss.

## 3. UI State & Unidirectional Data Flow (UDF)

Every feature screen follows strict UDF:
- `Screen` renders an immutable `UiState` collected with `collectAsStateWithLifecycle()`.
- User actions invoke `ViewModel` methods or sealed `Event`s.
- One-off events (navigation triggers, transient snackbars) emit via buffered `Channel` exposed as `Flow`.
- UI components never call Retrofit, OkHttp, Room, or TokenStore directly.
- `:app` wires typed feature graphs through `OrbitWorkspaceGraphs`; feature callbacks pass IDs or local day keys, never full entities. `OrbitAppRoot` re-creates the authenticated shell with `key(user.id, sessionRevision)`, so user-bound navigation and view-model state are discarded on identity or session changes.
- M1 replaces the placeholder screens for the **Tasks** and **Calendar** tabs. The Tasks tab hosts task search/filter/create, detail, task editor, and management routes for Categories and Projects. Calendar hosts Month, Week, and Timeline views and opens the same task detail/editor. **AI Chat** (M2), **Stats** (M4), and **Admin Console** (M5) remain placeholders.

## 4. Workspace Reads, Cache and Mutations (M1)

### Owner- and revision-scoped cache

- `WorkspaceSession(owner, revision)` is derived from `SessionState.Authenticated`. Room rows are owner-scoped; observations, read tokens, optimistic overlay entries, and writes are bound to both owner and revision.
- Room v2 tables (`workspace_tasks`, `workspace_categories`, `workspace_projects`, `workspace_query_pages`, `workspace_query_members`, `workspace_collection_state`, and retained `sync_metadata`) key workspace data by `(owner_id, …)`. Lists preserve server order through per-page membership rows; calendar queries store one deduplicated snapshot sorted by due instant then ID.
- Query cache keys are SHA-256 hashes of canonicalized query fields (page size, search, status, project/category, range bounds, and zone); raw search text is not stored in the key. Each page records total/page metadata, sync time, and a stale flag, so a cached empty page is distinguishable from an absent cache entry.
- Room keeps the 20 most recently refreshed query keys per owner and prunes task rows no longer referenced by a remaining page after query eviction. The DAO also exposes an explicit retain-ID prune operation for callers that need to keep open details. Parent category/project snapshots are replaced atomically per owner and collection; project rows embed the server summary.
- `WorkspaceObservation` observes only the current owner’s Room flows on `WorkspaceSession` changes. `WorkspaceReadState` tracks per-session read generations so an older response cannot overwrite a newer refresh; `commitIfCurrent` fences final cache writes.

### Read paths and offline behavior

- `WorkspaceRepository` exposes owner-scoped task lists/details, categories, projects, `online`, refresh/load-more, and task/parent mutations. Features depend on this interface only.
- Reads are online-first, cache-backed: list pages use 20 items, calendar reads follow all pages at 100 items per page, validate page metadata, deduplicate IDs, and stage the complete calendar snapshot before replacing a good cache. A failed calendar page keeps the prior snapshot and marks it incomplete rather than showing zero tasks.
- Task details, categories, and projects load from cache and revalidate on entry, pull-to-refresh, screen resume, and reconnect; Calendar revalidates active queries on reconnect, foreground return, and time-zone/midnight changes. Calendar windows are computed in the current IANA zone with `java.time`: a range is `[local start, next local start)`, converted to REST’s inclusive end by subtracting 1 ms.
- **Offline is read-only**: an established session can browse previously fetched Room data, with stale/last-sync notices. `WorkspaceMutations` rejects writes when `online` is false (`OFFLINE_MUTATION_MESSAGE`); editor/detail/calendar actions disable writes and explain why. A cold offline launch remains on M0 `BootstrapError` with Retry/Sign Out; the app never infers identity from Room. No offline write queue, background sync, recurring events, or multi-client realtime guarantees exist.

### Optimistic task mutations and parent writes

- `TaskOverlay` keeps one in-memory pending operation per task per `WorkspaceSession`. Task create/edit/status/schedule/delete are applied to both Tasks and Calendar observers while pending; creates use temporary `pending-…` IDs and are shown as pending, not authoritative page counts. Status changes update visible rows and mark affected project summaries stale.
- `TaskOperations` validates drafts, diffs edits to changed fields only, serializes per-item locks, sends the REST call once, and commits only while the originating session/revision remains current. On success it replaces the pending entry and revalidates active reads; on failure only that operation is removed, preserving other successful mutations. Timeouts and conflicts trigger reconciliation refreshes rather than automatic replay.
- `ParentMutations` waits for server confirmation for category/project create/edit/delete and project status changes, invalidates the affected collection and related task/summary cache state, then revalidates active reads. Category and project validation preserves protected `Uncategorized` behavior, duplicate-name errors, project color/status rules, and deletion semantics (mutation, not task deletion).
- Reconnect triggers revalidation of active observers; stale data and incomplete calendar coverage are surfaced through `Snapshot.stale`, `error`, and `WorkspaceNotice`.

## 5. Session, Security & Fencing

- **Single-flight JWT rotation**: Concurrent `401` responses share a single `Mutex`-guarded refresh call via an unauthenticated OkHttp client. Both rotated `accessToken` and `refreshToken` are persisted atomically before retrying the original request once. `retryOnConnectionFailure(false)` prevents implicit replay of ambiguous workspace writes.
- **Request session tags**: Workspace REST calls carry `RequestSessionTag(revision)`. `AuthInterceptor` checks the current revision before and after token resolution; stale requests fail before reaching the server.
- **Terminal revocation**: `401` with server code `AUTH_SESSION_REVOKED` (or `401`/`403` from `/api/auth/refresh`) never retries; it triggers `SessionCoordinator.handleTerminalAuthFailure(expectedRevision)`.
- **Session revision isolation**: `sessionRevision` increments on login, register, logout, self-delete, and terminal revocation (never on token rotation or profile refresh). Read commits and mutations use `commitIfCurrent(session)`; in-flight failures from an older revision cannot clear or write over a newer session.
- **Cache teardown**: Logout, self-delete, and terminal revocation invoke all registered `SessionCacheCleaner` hooks (clearing all Room tables, including workspace rows) and wipe `:core:security`, while preserving `:core:datastore` (theme and language). `WorkspaceCleanupStore` marks cleanup required before cleanup and clears the marker only after all cleaners succeed; pending cleanup is retried at bootstrap and fails closed by refusing cached reuse or new authentication if it cannot complete.
- **Backup & transport**: `android:allowBackup="false"`; cleartext HTTP is allowed only in the `dev` debug build; `prod` enforces HTTPS only. In `dev` builds, logging redacts sensitive headers (`Authorization`) and suppresses `/api/auth`, `/api/admin`, and workspace request/response bodies and query values; `prod` disables the redacting logger.

## 6. Localization and Shared Workspace UI

- Supported in-app locales are **English (`en`)** and **Vietnamese (`vi`)**, configured through `localeConfig` and applied with `AppLocaleManager` (`SYSTEM`/`EN`/`VI`). Language can be changed from Settings and is preserved across session teardown.
- Workspace labels, status/priority names, notices, validation errors, and empty/loading/error/offline states are localized through `:core:ui` and each feature’s `values`/`values-vi` resources. Shared semantic colors and status/priority labels come from `:core:designsystem` and `:core:ui`.

## 7. UI Composition Rules

The visual system is owned by `:core:designsystem` and shared state/controls by `:core:ui`; the full rules, screen map, and evidence expectations live in the [Android UI/UX guide](ui-ux.md). In short:

- Features compose `OrbitSurfaceCard`, shared buttons/fields/banners, and shared state views; they do not define local palettes, typography, or ad-hoc card radii.
- Theme colors are V2 Mint semantic tokens (`MaterialTheme.colorScheme` plus `OrbitTheme.semanticColors`); the canvas glow/grid and translucent-surface with solid fallback live in `:core:designsystem`, not in feature screens.
- `:app`'s `MainShellScreen` owns the compact header and floating five-tab bar, including IME hiding and keyboard insets; feature screens add `imePadding()` and keep primary actions reachable on narrow widths and large font scales.
- Every UI-affecting change keeps M1 behavior (state skeletons, offline/read-only, 48 dp targets, EN/VI, Back, scroll) and is verified by both automated tests and live device comparison before a review claims it.

## 8. Quality & Verification Commands

From `mobile/android/`:

```bash
./gradlew :core:model:test :core:common:test testDebugUnitTest :app:testDevDebugUnitTest
./gradlew ktlintCheck detekt lintDebug :app:lintDevDebug
./gradlew :app:assembleDevDebug :app:assembleProdDebug
```

Focused M1 checks (tests only): the first command covers three core modules, the second covers four workspace feature modules.

```bash
./gradlew :core:database:testDebugUnitTest :core:data:testDebugUnitTest :core:network:testDebugUnitTest
./gradlew :feature:tasks:testDebugUnitTest :feature:calendar:testDebugUnitTest :feature:categories:testDebugUnitTest :feature:projects:testDebugUnitTest
```

All milestones require passing unit tests, Compose UI tests, static analysis, and live emulator/device verification against the local backend. Treat M1 implementation as present only where code, tests, and live checks support it; planning documents are not completion evidence.

M1.5 ([spec](../superpowers/specs/2027-01-01-android-m1.5-v2-ui-alignment-design.md), [plan](../superpowers/plans/2027-01-01-android-m1.5-v2-ui-alignment.md)) precedes M2 and changes only native UI; it adds no API, persistence, or session behavior. Milestone order and exit gates are in the [roadmap](../roadmap.md).
