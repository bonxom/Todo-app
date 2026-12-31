# Android M0 — Foundation, Design System & Authentication Review

- **Date**: 2026-12-31
- **Branch**: `feat/android-m0-foundation-auth`
- **Spec**: [2026-12-31-android-m0-foundation-auth-design.md](../specs/2026-12-31-android-m0-foundation-auth-design.md)
- **Plan**: [2026-12-31-android-m0-foundation-auth.md](../plans/2026-12-31-android-m0-foundation-auth.md)
- **Backend/Frontend changes**: None (`git diff --stat main -- backend/ frontend/` is empty)

## 1. Delivered Commits (Tasks 1–9)

| Commit | Summary |
| --- | --- |
| `037daeb` | Mobile docs (`README`, `roadmap`, `architecture`) and M0 design spec |
| `ee7fec8` | M0 implementation plan |
| `e2c1f30` | Task 1: Gradle 8.11.1 wrapper, `libs.versions.toml`, `build-logic/` convention plugins, `ktlint`, `detekt` |
| `f176bb0` | Task 2: Pure Kotlin JVM `:core:model` and `:core:common` |
| `3969baf` | Task 3: `:core:security` (Tink AEAD + Keystore), `:core:datastore`, `:core:database` (Room shell) |
| `ff65094` | Task 4: `:core:network` (strict DTOs, single-flight JWT refresh, `AUTH_SESSION_REVOKED`, `USER_0003` bypass, log redaction) |
| `c9b26ac` | Task 5: `:core:data` (`SessionCoordinator`, `AuthRepository`, `UserPreferencesRepository`, `DispatchersModule`) and `:core:testing` |
| `1b661ee` | Decoupled `SessionCoordinator` from `:core:network`'s `SessionEventSink` so `:core:testing` and `:feature:*` never leak `:core:network` |
| `9d23bcd` | Task 6: `:core:designsystem` (Orbit V2 Mint Light/Dark Material 3) and `:core:ui` (EN/VI strings, `AppLocaleManager`, state/error views) |
| `30c6388` | Task 7: `:feature:auth` (Bootstrap, Login, Register + Material 3 `DatePickerDialog`) |
| `fccfcda` | Task 8: `:feature:profile` (Settings, Edit Profile changed-fields-only, Change Password, `USER`-only Self-Delete, `ADMIN`-only Admin Console entry, Appearance) |
| `0aeb1ba` | Task 9: `:app` composition root (`OrbitApplication`, `MainActivity`, `MainShellScreen` 5-tab shell, `dev`/`prod` flavors, security configs, adaptive icon) |

## 2. Automated Verification

Command executed from `mobile/android/`:

```bash
./gradlew ktlintCheck detekt :core:model:test :core:common:test lintDebug :app:lintDevDebug testDebugUnitTest :app:testDevDebugUnitTest :app:assembleDevDebug :app:assembleProdDebug --no-daemon
```

Result: **`BUILD SUCCESSFUL in 33s`** (exit code `0`, `814 actionable tasks: 252 executed, 43 from cache, 519 up-to-date`).

### Unit & Robolectric Compose UI Test Totals (`107 passed, 0 failed, 0 errors, 0 skipped`)

| Module | Test Suite | Tests | Status |
| --- | --- | --- | --- |
| `:core:model` | `UserModelTest` | 7 | PASS |
| `:core:common` | `AppResultTest` | 4 | PASS |
| `:core:common` | `JwtExpiryParserTest` | 6 | PASS |
| `:core:security` | `EncryptedTokenStoreTest` | 4 | PASS |
| `:core:datastore` | `UserPreferencesStoreTest` | 3 | PASS |
| `:core:database` | `RoomSessionCacheCleanerTest` | 1 | PASS |
| `:core:network` | `AuthNetworkIntegrationTest` | 9 | PASS |
| `:core:network` | `OrbitErrorMapperTest` | 6 | PASS |
| `:core:network` | `SensitiveLogRedactorTest` | 4 | PASS |
| `:core:data` | `SessionCoordinatorTest` | 7 | PASS |
| `:core:data` | `AuthRepositoryImplTest` | 6 | PASS |
| `:core:designsystem` | `OrbitThemeTest` | 3 | PASS |
| `:core:ui` | `OrbitErrorMessageTest` | 4 | PASS |
| `:feature:auth` | `LoginViewModelTest` | 8 | PASS |
| `:feature:auth` | `RegisterViewModelTest` | 6 | PASS |
| `:feature:auth` | `AuthScreensUiTest` (Robolectric SDK 34) | 5 | PASS |
| `:feature:profile` | `ProfileViewModelsTest` | 13 | PASS |
| `:feature:profile` | `SettingsScreenUiTest` (Robolectric SDK 34) | 4 | PASS |
| `:app` | `ModuleBoundaryTest` | 2 | PASS |
| `:app` | `OrbitAppRootUiTest` (Robolectric SDK 34) | 5 | PASS |
| **Total** | **20 suites across 12 modules** | **107** | **PASS** |

### Built APKs

- `mobile/android/app/build/outputs/apk/dev/debug/app-dev-debug.apk` — `21M` (`click.orbittodo.android.dev`)
- `mobile/android/app/build/outputs/apk/prod/debug/app-prod-debug.apk` — `21M` (`click.orbittodo.android`)

### Static Analysis

- `ktlintCheck` across all modules and Gradle scripts: **PASS**
- `detekt` across all modules: **PASS** (0 issues)
- Android `lintDebug` (libraries) + `:app:lintDevDebug`: **PASS** (`abortOnError = true`, 0 errors)
- Full Hilt dependency graph compilation (`devDebug` & `prodDebug`): **PASS** (0 cycles, 0 missing/duplicate bindings)

## 3. Acceptance Criteria Audit

1. **Build & Static Analysis**: Satisfied (`ktlintCheck`, `detekt`, `lintDebug`, `:app:lintDevDebug`, `testDebugUnitTest`, `:app:testDevDebugUnitTest`, `assembleDevDebug`, `assembleProdDebug` all exit `0`).
2. **Module Boundaries**: Satisfied (`ModuleBoundaryTest` enforces zero `:core:network`, `:core:database`, `:core:security`, `:core:datastore`, or sibling `:feature:*` dependencies inside `:feature:auth` and `:feature:profile`; `SessionCoordinator` decoupled from `SessionEventSink` in `1b661ee`).
3. **Encrypted Token Storage & Transport**: Satisfied (Tink `AES256_GCM` + `AndroidKeysetManager` + DataStore; `allowBackup="false"`, `backup_rules.xml`, `data_extraction_rules.xml`; `prod` HTTPS-only; `SensitiveLogRedactor` redacts `Authorization` and `/api/auth` + `/api/admin` bodies).
4. **Refresh & Revocation Correctness**: Satisfied via `MockWebServer` integration tests (`5x` concurrent `401` single-flight refresh, `AUTH_SESSION_REVOKED` zero-refresh teardown, `401 USER_0003` on `/api/auth/change-password` zero-refresh session preservation, stale `sessionRevision` protection, proactive 30s refresh).
5. **UI, Theme & i18n**: Satisfied at unit & Robolectric Compose UI test level (Orbit V2 Mint Light/Dark tokens verified, EN/VI string resources verified, `AppLocaleManager` wired in `MainActivity`).
6. **Role Gating**: Satisfied (`ADMIN` sees Admin Console entry and not Self-Delete; `USER` sees Self-Delete and not Admin Console entry; `SettingsViewModel` additionally guards `selfDelete()`).

## 4. Remaining Gaps / Pending Manual Verification

- **Live Emulator / Physical Device E2E**: `adb devices -l` reported **no attached Android device or emulator**, and `/home/bonxom/Android/Sdk/emulator` is not installed on this host. Live runtime verification against the running local `backend/` (Register → Login → Cold Restart Bootstrap → Edit Profile → Change Password including `USER_0003` → Logout → Self-Delete → Revocation banner) is **pending** on an emulator or USB Android device using the steps in [local-development.md](../../android/local-development.md#6-run-on-emulator-or-physical-device).
- **Interactive Material 3 `DatePickerDialog` selection**: DOB field rendering and ISO timestamp normalization are tested, while full interactive dialog confirmation remains to be exercised on device/emulator.
- **Minor Gradle deprecation notice**: Gradle 8.11.1 reports incubating/Gradle 9.0 deprecation notices (non-blocking).
