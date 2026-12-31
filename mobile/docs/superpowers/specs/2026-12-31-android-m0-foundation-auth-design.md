# Android M0 — Foundation, Design System & Authentication Spec

- **Status**: Proposed (pending review)
- **Date**: 2026-12-31
- **Milestone**: M0 (first milestone of [Orbit Mobile Roadmap](../../roadmap.md))
- **Target workspace**: `mobile/android/`
- **Backend changes**: None (consumes existing `/api/auth/*` endpoints)

## 1. Goal

Establish a production-ready native Android foundation under `mobile/android/` following Google's Now in Android multi-module architecture, delivering Orbit's V2 visual language on Material 3, bilingual English/Vietnamese localization, hardened JWT session management, full authentication and account profile/security flows, and the authenticated 5-tab navigation shell ready for M1–M6 feature modules.

## 2. Scope

### In Scope (M0)

1. **Multi-module Gradle project & quality tooling (`mobile/android/`)**:
   - `applicationId = click.orbittodo.android` (`dev` flavor uses `.dev` suffix), `minSdk = 26`, `compileSdk = 36`, `targetSdk = 36`.
   - `gradle/libs.versions.toml` version catalog + `build-logic/` Gradle convention plugins (Android application, Android library, Android Compose library, Android feature, Hilt, JVM library, static analysis).
   - Modules: `:app`, `:core:model`, `:core:common`, `:core:security`, `:core:datastore`, `:core:database`, `:core:network`, `:core:data`, `:core:designsystem`, `:core:ui`, `:core:testing`, `:feature:auth`, `:feature:profile`.
   - Build flavors: `dev` (configurable `ORBIT_API_BASE_URL`, default `http://10.0.2.2:3001`, cleartext allowed in debug only) and `prod` (default `https://orbit-todo.click`, HTTPS-only).
   - Static analysis & test tooling: `ktlint`, `detekt`, Android Lint, JUnit, Coroutines Test, Turbine, MockWebServer, Compose UI Test.
   - Local development guide at `mobile/docs/android/local-development.md`.
2. **Security, Session & Networking**:
   - Encrypted token persistence (`accessToken`, `refreshToken`) via Google Tink AEAD (`AndroidKeysetManager` backed by Android Keystore) + DataStore (`:core:security`).
   - Preferences DataStore (`:core:datastore`) for theme mode (`SYSTEM`, `LIGHT`, `DARK`) and language (`SYSTEM`, `EN`, `VI`).
   - Room database shell (`:core:database`) implementing `SessionCacheCleaner` so M1 tables plug in cleanly without changing session teardown.
   - Retrofit + OkHttp + `kotlinx.serialization` client with separate `publicClient` and `authenticatedClient`, plus `sseClient` base configuration for M2.
   - Single-flight JWT refresh (`Mutex` + OkHttp `Authenticator` + proactive 30s expiry refresh), `sessionRevision` staleness guard, and terminal `401 AUTH_SESSION_REVOKED` handling.
   - Normalized `OrbitError` mapping backend `{ code, message, details? }`, `Retry-After`, network offline, and timeouts.
   - `android:allowBackup="false"`, explicit `data_extraction_rules.xml` / `backup_rules.xml`, and log redaction for `Authorization` and `/api/auth` + `/api/admin`.
3. **Orbit Design System & Localization**:
   - Material 3 `OrbitTheme` implementing Orbit V2 Mint Light & Dark palettes and canonical task-status semantic colors.
   - Edge-to-edge layout (`enableEdgeToEdge()`) with proper safe-area and `imePadding()` handling.
   - Full English (`values/strings.xml`) and Vietnamese (`values-vi/strings.xml`) copy for all M0 screens, with runtime language switching via `AppCompatDelegate.setApplicationLocales`.
4. **User Flows & Screens**:
   - **Bootstrap / Splash**: Hydrates persisted session via `GET /api/auth/me` before entering protected routes; handles offline bootstrap gracefully with Retry and Sign Out actions.
   - **Login** (`POST /api/auth/login`): Email/password validation, password visibility toggle, server error & field error display, revoked-session banner when redirected by `AUTH_SESSION_REVOKED`.
   - **Register** (`POST /api/auth/register`): Name, email, password (min 6), Date of Birth (Material 3 `DatePickerDialog`), optional nationality, validation & server error mapping.
   - **Authenticated 5-Tab Shell**: Bottom navigation bar (`Tasks`, `Calendar`, `AI Chat`, `Stats`, `Settings`) with clean milestone placeholder screens for the 4 non-M0 tabs and a top-level/Settings entry for `Admin Console` visible **only** when `user.role == ADMIN` (pointing to an M5 placeholder screen in M0).
   - **Settings & Profile (`:feature:profile`)**:
     - View & update account info (`PUT /api/auth/update-info`: name, email, dob, nationality, avatarUrl).
     - Change password (`PUT /api/auth/change-password`: currentPassword, newPassword ≥ 6).
     - Sign out (`POST /api/auth/logout`, clearing local session in `finally` even if network fails).
     - Delete own account (`DELETE /api/auth/self-delete`) with explicit confirmation dialog — visible and enabled **only** for `USER` accounts (matching backend invariant where `ADMIN` receives `403 AUTH_0009`).
     - Appearance controls: Theme (`System` / `Light` / `Dark`) and Language (`English` / `Tiếng Việt`).
     - App version & active build flavor display.

### Non-Goals (Deferred to M1–M6)

- Tasks, Categories, Projects, Calendar screens and Room entity tables (M1).
- AI Chat SSE streaming, attachments, personal skills (M2) and A2UI renderer (M3).
- Statistics charts and Notification history / FCM push delivery (M4).
- External OAuth connectors (Gmail/Outlook/Teams), Announcements/Support, and Admin Console screens/API (M5).
- Play Store release signing, R8/ProGuard production tuning, and Baseline Profiles (M6).
- Biometric app lock and offline mutation queueing.

## 3. API & Data Contracts

All endpoints match [auth.routes.ts](../../../../backend/src/modules/auth/auth.routes.ts), [auth.validation.ts](../../../../backend/src/modules/auth/auth.validation.ts), and [auth.controller.ts](../../../../backend/src/modules/auth/auth.controller.ts). Because backend Zod schemas use `.strict()`, Android request DTOs must serialize **only** the allowlisted fields (omit optional null/unchanged fields on `PUT /update-info` when absent).

| Endpoint | Auth | Request Payload | Success Response |
| --- | --- | --- | --- |
| `POST /api/auth/login` | Public | `{ email, password }` | `200`: `{ message, user, accessToken, refreshToken, token }` |
| `POST /api/auth/register` | Public | `{ email, password, name, dob, nationality? }` | `201`: `{ message, user, accessToken, refreshToken, token }` |
| `POST /api/auth/refresh` | Public | `{ refreshToken }` | `200`: `{ message, accessToken, refreshToken, token }` |
| `POST /api/auth/logout` | Public | `{ refreshToken? }` | `200`: `{ message }` |
| `GET /api/auth/me` | Bearer | — | `200`: `User` |
| `PUT /api/auth/update-info` | Bearer | `{ email?, name?, dob?, nationality?, avatarUrl? }` (at least one field) | `200`: `{ message, user }` |
| `PUT /api/auth/change-password` | Bearer | `{ currentPassword, newPassword }` | `200`: `{ message }` |
| `DELETE /api/auth/self-delete` | Bearer (`USER` only) | — | `200`: `{ message }` |

### Domain Models (`:core:model`)

- `User`: `id: String` (deserialized from `_id` or `id`), `email: String`, `name: String`, `dob: String?`, `nationality: String?`, `role: UserRole` (`USER`, `ADMIN`), `avatarUrl: String`, `createdAt: String?`, `updatedAt: String?`.
- `AuthTokens`: `accessToken: String`, `refreshToken: String`.
- `SessionState`:
  - `Checking`
  - `BootstrapError(error: OrbitError)` — tokens exist locally, but `GET /api/auth/me` failed due to transient network/timeout/5xx error (allows Retry or Sign Out without losing tokens).
  - `Unauthenticated(reason: UnauthenticatedReason?)` — `NONE`, `LOGGED_OUT`, `ACCOUNT_DELETED`, `SESSION_REVOKED`, `SESSION_EXPIRED`.
  - `Authenticated(user: User, sessionRevision: Long)`
- `OrbitError` (sealed interface):
  - `Validation(message: String, fieldErrors: Map<String, String>, serverCode: String?)`
  - `Unauthorized(message: String, serverCode: String?)`
  - `SessionRevoked(message: String)` (`code == "AUTH_SESSION_REVOKED"`)
  - `Forbidden(message: String, serverCode: String?)`
  - `QuotaExceeded(message: String, retryAfterSeconds: Long?, serverCode: String?)`
  - `Network(message: String)`
  - `Timeout(message: String)`
  - `Server(httpStatus: Int, message: String, serverCode: String?)`
  - `Unknown(message: String)`

## 4. Behavioral Requirements & Edge Cases

### 4.1 Session Bootstrap
1. On app start, `SessionCoordinator.bootstrap()` reads tokens from `:core:security`.
2. If no tokens are stored, state transitions immediately to `Unauthenticated(NONE)`.
3. If tokens exist, `AuthRepository.getMe()` is invoked (going through `authenticatedClient`, so an expired access token with a valid refresh token automatically rotates once during bootstrap).
4. On `200`, state transitions to `Authenticated(user, sessionRevision)`.
5. On terminal auth failure (`AUTH_SESSION_REVOKED` or failed refresh `401`/`403`), session and caches are cleared and state transitions to `Unauthenticated(SESSION_REVOKED or SESSION_EXPIRED)`.
6. On transient network/timeout/5xx failure, tokens are **preserved** and state transitions to `BootstrapError(error)` with **Retry** and **Sign Out** actions.

### 4.2 Single-Flight Token Rotation & Staleness Protection
1. `AuthInterceptor` inspects the JWT `exp` claim locally; if expiring within `30_000 ms`, it acquires the refresh `Mutex` and refreshes before sending.
2. When `authenticatedClient` receives HTTP `401`:
   - If the response body contains `code == "USER_0003"` on `PUT /api/auth/change-password` (`CURRENT_PASSWORD_INCORRECT`), this is a credential validation failure — **not** an expired or revoked session. Return `null` from `Authenticator` without calling `/api/auth/refresh` and without clearing the session; surface the error directly to the Change Password screen.
   - If the response body contains `code == "AUTH_SESSION_REVOKED"`, do **not** call `/api/auth/refresh`; invoke `SessionCoordinator.handleTerminalAuthFailure(expectedRevision, SESSION_REVOKED)` and return `null` from `Authenticator`.
   - If the request has already been retried once (`X-Orbit-Auth-Retry` internal tag or OkHttp retry count ≥ 1), do not loop; treat as terminal failure.
   - Otherwise acquire `refreshMutex`:
     - Re-read current `sessionRevision` and stored `accessToken`.
     - If `sessionRevision != requestRevision`, abort without clearing the newer session.
     - If stored `accessToken != failedRequestToken` and is not expired, another coroutine already rotated tokens — retry the request using the new token without another `/refresh` call.
     - Otherwise call `POST /api/auth/refresh` via `publicClient`.
     - On success, verify `sessionRevision` and stored `refreshToken` are unchanged, persist rotated `(accessToken, refreshToken)` atomically to `:core:security` (without incrementing `sessionRevision`), and retry the original request once with the new Bearer token.
     - On `401`/`403` from `/refresh`, invoke `SessionCoordinator.handleTerminalAuthFailure(expectedRevision, reason)` (mapping `AUTH_SESSION_REVOKED` → `SESSION_REVOKED`, others → `SESSION_EXPIRED`).
     - On transient network/5xx error during `/refresh`, fail the caller request with `Network`/`Server` error without wiping stored tokens.

### 4.3 Logout, Self-Delete & Cache Teardown
1. **Logout**: calls `POST /api/auth/logout` with `{ refreshToken }` via `publicClient` (best-effort; network failure must not trap the user logged in), and in a `finally` block runs all `SessionCacheCleaner.clear()` hooks, clears `:core:security`, increments `sessionRevision`, preserves `:core:datastore`, and transitions to `Unauthenticated(LOGGED_OUT)`.
2. **Self-Delete**: only shown for `user.role == USER`. Requires explicit confirmation dialog. Calls `DELETE /api/auth/self-delete`. On success, executes full cache & token teardown and transitions to `Unauthenticated(ACCOUNT_DELETED)`. On `403`, displays localized forbidden error without clearing session. On `AUTH_SESSION_REVOKED`, transitions via standard terminal auth handler.

### 4.4 Orbit V2 Visual Tokens (`:core:designsystem`)

| Token | Mint Light | Mint Dark |
| --- | --- | --- |
| Background / Canvas | `#E7EFEF` | `#0C2233` |
| Surface Solid | `#F2F8F7` | `#1C3439` |
| On-Surface / Ink | `#213D43` | `#E4F3EF` |
| On-Surface Variant / Muted | `#526C72` | `#ADC5C8` |
| Primary / Accent | `#14675F` | `#A3E4CE` |
| On-Primary / Accent Ink | `#FFFFFF` | `#123D35` |
| Status Pending / Total | `#667085` | `#A7B8CD` |
| Status In-Progress | `#456B8C` | `#80B4D4` |
| Status Completed / Success | `#23735C` | `#A3E4CE` |
| Status Given-Up / Warning | `#835815` | `#EAC889` |
| Error / Danger | `#B25547` | `#F0A99E` |

### 4.5 Profile & Form Edge Cases
- `PUT /api/auth/update-info` only submits changed fields (or validates that at least one field changed before sending, avoiding `USER_0005 NO_FIELDS_TO_UPDATE`).
- Preserves form drafts on failed submissions and highlights per-field backend validation messages (`details[].fieldName`).
- `ChangePassword` validates client-side that `currentPassword` is non-empty, `newPassword.length >= 6`, `newPassword == confirmPassword`, and `newPassword != currentPassword`, while still mapping backend `CURRENT_PASSWORD_INCORRECT` / `NEW_PASSWORD_SAME_AS_CURRENT`.
- Switching Theme or Language takes effect immediately and survives app restarts and logouts.
- Admin Console menu item in Settings is rendered **only** when `user.role == ADMIN` and hidden immediately if `user` updates or signs out.

## 5. Acceptance Criteria

1. **Build & Static Analysis**: `./gradlew ktlintCheck detekt lintDebug testDebugUnitTest assembleDevDebug` exits `0` from `mobile/android/`.
2. **Module Boundaries**: `:feature:auth` and `:feature:profile` have zero Gradle dependencies on `:core:network`, `:core:database`, `:core:security`, `:core:datastore`, or each other.
3. **Encrypted Token Storage**: Tokens are stored encrypted via Tink AEAD + Keystore; `allowBackup="false"` is configured; sensitive auth headers/bodies are redacted in logs.
4. **Auth Flows E2E**: Register, Login, Bootstrap on cold restart, Update Info, Change Password, Logout, and Self-Delete (for `USER`) all work against the real local Orbit backend (`http://10.0.2.2:3001`).
5. **Refresh & Revocation Correctness**: Automated `MockWebServer` tests prove:
   - N concurrent `401 AUTH_0003` requests trigger `/api/auth/refresh` **exactly once** and all N requests succeed on retry.
   - `401 AUTH_SESSION_REVOKED` triggers **zero** `/api/auth/refresh` calls, invokes all `SessionCacheCleaner` hooks, wipes `:core:security`, preserves `:core:datastore`, and transitions to `Unauthenticated(SESSION_REVOKED)`.
   - `401 USER_0003` (`CURRENT_PASSWORD_INCORRECT`) on `PUT /api/auth/change-password` triggers **zero** `/api/auth/refresh` calls and **keeps** the active user session intact.
   - Stale `401` responses from an older `sessionRevision` never clear a newer authenticated session.
6. **UI, Theme & i18n**: All M0 screens support Light/Dark/System themes and English/Vietnamese runtime switching with readable contrast and no horizontal clipping on standard Android phone viewports (e.g., 360×800 dp).
7. **Role Gating**: `ADMIN` sees the Admin Console placeholder entry in Settings and does not see Self-Delete; `USER` sees Self-Delete and does not see the Admin Console entry.

## 6. Testing & Verification Plan

| Layer | Coverage | Tooling |
| --- | --- | --- |
| `:core:network` | Auth DTO strictness, `OrbitError` mapping, proactive refresh, concurrent 401 single-flight refresh, `AUTH_SESSION_REVOKED`, stale `sessionRevision` | JUnit + `MockWebServer` + Coroutines Test |
| `:core:security` | AEAD encrypt/decrypt round-trip, clear tokens, corrupted ciphertext recovery (clears safely instead of crashing) | JUnit + Tink test keyset |
| `:core:data` | `SessionCoordinator` state transitions, `BootstrapError` retry/logout, `SessionCacheCleaner` execution, DataStore preservation | JUnit + Turbine + Fakes (`:core:testing`) |
| `:feature:auth` & `:feature:profile` | Login/Register/Profile/ChangePassword/SelfDelete/Appearance ViewModel UDF tests & Compose UI tests | JUnit + Turbine + Compose UI Test (Robolectric/Instrumented) |
| Live Integration | Emulator or physical device connected to local Orbit `backend/` exercising full auth + profile + restart + revocation flows | Android Emulator (`adb`) + local `backend` |
