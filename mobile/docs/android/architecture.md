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
  - Non-sensitive user preferences: Jetpack Preferences DataStore (`:core:datastore`)
  - Personal workspace read-cache: Room (`:core:database`, populated from M1)

## 2. Module Graph & Dependency Rules

```text
:app (composition root, MainActivity, NavHost, Hilt root, dev/prod flavors)
 ├── :feature:*          (auth, profile; M1+: tasks, calendar, chat, a2ui, stats, notifications, integrations, admin)
 └── :core:*
      ├── :core:ui            (shared Compose components, state views, i18n)
      ├── :core:designsystem  (Orbit V2 Material 3 theme, semantic colors, typography)
      ├── :core:data          (Repositories + SessionCoordinator)
      ├── :core:network       (OkHttp, Retrofit, kotlinx.serialization, JWT refresh, SSE base)
      ├── :core:security      (Keystore + Tink AEAD encrypted token store)
      ├── :core:datastore     (Preferences DataStore: theme, language, UI toggles)
      ├── :core:database      (Room DB + SessionCacheCleaner)
      ├── :core:model         (pure Kotlin JVM domain models & OrbitError)
      ├── :core:common        (Dispatchers, ApplicationScope, Clock/TimeZoneProvider, AppResult)
      └── :core:testing       (shared JUnit rules, fakes, test fixtures)
```

### Strict Unidirectional Dependency Invariants

1. **`:app`** is the composition root and may depend on `:feature:*` and `:core:*`.
2. **`:feature:*`** modules may depend only on `:core:ui`, `:core:designsystem`, `:core:data`, `:core:model`, and `:core:common` (plus `:core:testing` in test scopes).
   - Feature modules **MUST NEVER** depend on another `:feature:*` module.
   - Feature modules **MUST NEVER** depend directly on `:core:network`, `:core:database`, `:core:security`, or `:core:datastore`.
   - Inside each `:feature:*` module, `Screen` composables and `ViewModel`s are `internal`. Only type-safe navigation routes and `NavGraphBuilder` registration extensions are `public`.
3. **`:core:data`** is the single layer that coordinates `:core:network`, `:core:database`, `:core:security`, and `:core:datastore`.
4. **`:core:model`** and **`:core:common`** are pure Kotlin JVM modules with zero Android framework dependencies.
5. **Admin Isolation Rule (enforced from M5)**: `:feature:admin` depends on `:core:admin-data` (which depends only on `:core:network`, `:core:model`, `:core:common`) and **MUST NEVER** depend on `:core:database` or `:core:datastore`. Admin responses are held in actor- and `sessionRevision`-scoped memory only and cleared immediately on logout, account switch, suspension, or privilege loss.

## 3. UI State & Unidirectional Data Flow (UDF)

Every feature screen follows strict UDF:
- `Screen` renders an immutable `UiState` collected with `collectAsStateWithLifecycle()`.
- User actions invoke `ViewModel` methods or sealed `Event`s.
- One-off events (navigation triggers, transient snackbars) emit via buffered `Channel` exposed as `Flow`.
- UI components never call Retrofit, OkHttp, Room, or TokenStore directly.

## 4. Session & Security Invariants

- **Single-flight JWT rotation**: Concurrent `401` responses share a single `Mutex`-guarded refresh call via an unauthenticated OkHttp client. Both rotated `accessToken` and `refreshToken` are persisted atomically before retrying the original request once.
- **Terminal revocation**: `401` with server code `AUTH_SESSION_REVOKED` (or `401`/`403` from `/api/auth/refresh`) never retries; it triggers `SessionCoordinator.handleTerminalAuthFailure(expectedRevision)`.
- **Session revision isolation**: `sessionRevision` increments on login, register, logout, self-delete, and terminal revocation (never on token rotation or profile refresh). In-flight failures from an older `sessionRevision` must never clear a newer session.
- **Cache teardown**: Logout, self-delete, and terminal revocation invoke all registered `SessionCacheCleaner` hooks (clearing Room and in-memory caches) and wipe `:core:security`, while preserving `:core:datastore` (theme and language).
- **Backup & transport**: `android:allowBackup="false"`; cleartext HTTP is allowed only in the `dev` debug build; `prod` enforces HTTPS only. Sensitive headers (`Authorization`) and `/api/auth` + `/api/admin` bodies are redacted from logs in all builds.

## 5. Quality & Verification Commands

From `mobile/android/`:

```bash
./gradlew :core:model:test :core:common:test testDebugUnitTest :app:testDevDebugUnitTest
./gradlew ktlintCheck detekt lintDebug :app:lintDevDebug
./gradlew :app:assembleDevDebug :app:assembleProdDebug
```

All milestones require passing unit tests, Compose UI tests, static analysis, and live emulator/device verification against the local backend.
