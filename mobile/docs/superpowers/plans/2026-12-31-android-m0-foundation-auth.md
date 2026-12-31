# Android M0 — Foundation, Design System & Authentication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Orbit's native Android M0 foundation under `mobile/android/` with Now in Android multi-module architecture, Orbit V2 Material 3 design system, EN/VI localization, Tink/Keystore encrypted JWT session rotation, full authentication & profile/security flows, and the 5-tab authenticated navigation shell.

**Architecture:** Gradle Kotlin DSL multi-module project (`:app`, `:core:*`, `:feature:*`) with strict unidirectional dependencies enforced at compile time (`:feature:*` depends only on `:core:ui`, `:core:designsystem`, `:core:data`, `:core:model`, `:core:common`). `:core:data` mediates `:core:network` (Retrofit/OkHttp/Kotlinx Serialization + single-flight JWT refresh), `:core:security` (Keystore + Tink AEAD + DataStore), `:core:datastore` (theme/language), and `:core:database` (Room shell with `SessionCacheCleaner`).

**Tech Stack:** Kotlin `2.1.20`, AGP `8.9.2`, Gradle `8.11.1`, Jetpack Compose BOM `2025.04.01` (Material 3), Navigation Compose `2.8.9`, Hilt `2.56.1` (KSP `2.1.20-2.0.0`), Coroutines `1.10.1`, OkHttp `4.12.0`, Retrofit `2.11.0`, `kotlinx.serialization` `1.8.0`, Tink `1.16.0`, DataStore `1.1.4`, Room `2.7.0`, Coil 3 `3.1.0`, AppCompat `1.7.0`, JUnit `4.13.2`, Turbine `1.2.0`, MockWebServer `4.12.0`, Robolectric `4.14.1`, Ktlint `12.2.0`, Detekt `1.23.8`.

**Spec:** [2026-12-31-android-m0-foundation-auth-design.md](../specs/2026-12-31-android-m0-foundation-auth-design.md)

## Global Constraints

- `applicationId = "click.orbittodo.android"` (`dev` flavor appends `.dev`), `minSdk = 26`, `compileSdk = 36`, `targetSdk = 36`, Java 17 bytecode target on JDK 21 toolchain.
- `:feature:*` modules MUST NEVER depend on `:core:network`, `:core:database`, `:core:security`, `:core:datastore`, or another `:feature:*` module. Screens and ViewModels inside `:feature:*` are `internal`; only type-safe routes and `NavGraphBuilder` extensions are `public`.
- `:core:model` and `:core:common` are pure Kotlin JVM modules (zero Android dependencies).
- Backend Zod schemas use `.strict()`: request DTOs must serialize only allowlisted fields; response decoders use `ignoreUnknownKeys = true`.
- `401 USER_0003` (`CURRENT_PASSWORD_INCORRECT`) on `PUT /api/auth/change-password` MUST NOT trigger `/api/auth/refresh` and MUST NOT clear the active session.
- `401 AUTH_SESSION_REVOKED` MUST NOT trigger `/api/auth/refresh`; it immediately clears `:core:security` and runs all `SessionCacheCleaner` hooks while preserving `:core:datastore`.
- `DELETE /api/auth/self-delete` is shown and enabled ONLY for `UserRole.USER`; Admin Console placeholder entry in Settings is shown ONLY for `UserRole.ADMIN`.
- `android:allowBackup="false"`; cleartext HTTP is allowed ONLY in `dev` debug builds; `Authorization` headers and `/api/auth` + `/api/admin` bodies are redacted from logs in all builds.
- Baseline verification from `mobile/android/`: `./gradlew ktlintCheck detekt lintDebug :app:lintDevDebug testDebugUnitTest :app:testDevDebugUnitTest :app:assembleDevDebug :app:assembleProdDebug`.

---

## File Structure Overview

```text
mobile/android/
├── gradlew, gradlew.bat, gradle/wrapper/*
├── settings.gradle.kts, build.gradle.kts, gradle.properties, .editorconfig
├── config/detekt/detekt.yml
├── gradle/libs.versions.toml
├── build-logic/convention/                     # Shared Gradle convention plugins
├── core/
│   ├── model/                                  # Pure JVM domain models & OrbitError
│   ├── common/                                 # Pure JVM dispatchers, AppResult, TimeProvider, JwtExpiryParser
│   ├── security/                               # Tink AEAD + Keystore + DataStore TokenStore
│   ├── datastore/                              # Preferences DataStore (ThemeMode, AppLanguage)
│   ├── database/                               # Room shell + RoomSessionCacheCleaner
│   ├── network/                                # Retrofit AuthApi, DTOs, ErrorMapper, RefreshAuthenticator, SSE client
│   ├── data/                                   # SessionCoordinator, AuthRepository, UserPreferencesRepository
│   ├── designsystem/                           # OrbitTheme (V2 Mint Light/Dark), semantic colors, shared widgets
│   ├── ui/                                     # EN/VI strings, AppLocaleManager, state & error views
│   └── testing/                                # MainDispatcherRule, fakes for unit & UI tests
├── feature/
│   ├── auth/                                   # Bootstrap, Login, Register (internal UI/VM; public nav graph)
│   └── profile/                                # Settings, Edit Profile, Change Password, Self-Delete, Appearance
└── app/                                        # OrbitApplication, MainActivity, 5-tab shell, flavors, manifests
```

---

### Task 1: Gradle Workspace, Version Catalog, Convention Plugins & Static Analysis

**Files:**
- Modify: `.gitignore` (ignore Android build outputs and `mobile/android/local.properties`)
- Create: `mobile/android/settings.gradle.kts`
- Create: `mobile/android/build.gradle.kts`
- Create: `mobile/android/gradle.properties`
- Create: `mobile/android/.editorconfig`
- Create: `mobile/android/config/detekt/detekt.yml`
- Create: `mobile/android/gradle/libs.versions.toml`
- Create: `mobile/android/gradle/wrapper/gradle-wrapper.properties` (plus generated `gradlew`, `gradlew.bat`, `gradle-wrapper.jar`)
- Create: `mobile/android/build-logic/settings.gradle.kts`
- Create: `mobile/android/build-logic/convention/build.gradle.kts`
- Create: `mobile/android/build-logic/convention/src/main/kotlin/OrbitJvmLibraryConventionPlugin.kt`
- Create: `mobile/android/build-logic/convention/src/main/kotlin/OrbitAndroidLibraryConventionPlugin.kt`
- Create: `mobile/android/build-logic/convention/src/main/kotlin/OrbitAndroidComposeConventionPlugin.kt`
- Create: `mobile/android/build-logic/convention/src/main/kotlin/OrbitAndroidHiltConventionPlugin.kt`
- Create: `mobile/android/build-logic/convention/src/main/kotlin/OrbitAndroidFeatureConventionPlugin.kt`
- Create: `mobile/android/build-logic/convention/src/main/kotlin/OrbitAndroidApplicationConventionPlugin.kt`
- Create: `mobile/android/build-logic/convention/src/main/kotlin/OrbitQualityConventionPlugin.kt`

**Interfaces:**
- Produces: Gradle convention plugin IDs `orbit.jvm.library`, `orbit.android.library`, `orbit.android.compose`, `orbit.android.hilt`, `orbit.android.feature`, `orbit.android.application`, `orbit.quality`, and centralized `libs` catalog aliases.

- [ ] **Step 1: Update root `.gitignore` for Android artifacts**

Append to `.gitignore`:
```gitignore
# Android
mobile/android/.gradle/
mobile/android/local.properties
mobile/android/**/build/
mobile/android/.idea/
mobile/android/*.iml
```

- [ ] **Step 2: Create `mobile/android/gradle/libs.versions.toml`**

```toml
[versions]
agp = "8.9.2"
kotlin = "2.1.20"
ksp = "2.1.20-2.0.0"
hilt = "2.56.1"
composeBom = "2025.04.01"
navigation = "2.8.9"
hiltNavigationCompose = "1.2.0"
lifecycle = "2.8.7"
activityCompose = "1.10.1"
appcompat = "1.7.0"
coreKtx = "1.16.0"
coroutines = "1.10.1"
serializationJson = "1.8.0"
okhttp = "4.12.0"
retrofit = "2.11.0"
datastore = "1.1.4"
room = "2.7.0"
tink = "1.16.0"
coil = "3.1.0"
junit4 = "4.13.2"
turbine = "1.2.0"
robolectric = "4.14.1"
androidxTestCore = "1.6.1"
androidxTestExtJunit = "1.2.1"
ktlintPlugin = "12.2.0"
detekt = "1.23.8"

[libraries]
android-gradlePlugin = { module = "com.android.tools.build:gradle", version.ref = "agp" }
kotlin-gradlePlugin = { module = "org.jetbrains.kotlin:kotlin-gradle-plugin", version.ref = "kotlin" }
compose-gradlePlugin = { module = "org.jetbrains.kotlin:compose-compiler-gradle-plugin", version.ref = "kotlin" }
ksp-gradlePlugin = { module = "com.google.devtools.ksp:com.google.devtools.ksp.gradle.plugin", version.ref = "ksp" }
ktlint-gradlePlugin = { module = "org.jlleitschuh.gradle:ktlint-gradle", version.ref = "ktlintPlugin" }
detekt-gradlePlugin = { module = "io.gitlab.arturbosch.detekt:detekt-gradle-plugin", version.ref = "detekt" }

androidx-core-ktx = { module = "androidx.core:core-ktx", version.ref = "coreKtx" }
androidx-appcompat = { module = "androidx.appcompat:appcompat", version.ref = "appcompat" }
androidx-activity-compose = { module = "androidx.activity:activity-compose", version.ref = "activityCompose" }
androidx-lifecycle-runtime-compose = { module = "androidx.lifecycle:lifecycle-runtime-compose", version.ref = "lifecycle" }
androidx-lifecycle-viewmodel-compose = { module = "androidx.lifecycle:lifecycle-viewmodel-compose", version.ref = "lifecycle" }
androidx-navigation-compose = { module = "androidx.navigation:navigation-compose", version.ref = "navigation" }
androidx-hilt-navigation-compose = { module = "androidx.hilt:hilt-navigation-compose", version.ref = "hiltNavigationCompose" }

androidx-compose-bom = { module = "androidx.compose:compose-bom", version.ref = "composeBom" }
androidx-compose-ui = { module = "androidx.compose.ui:ui" }
androidx-compose-ui-graphics = { module = "androidx.compose.ui:ui-graphics" }
androidx-compose-ui-tooling = { module = "androidx.compose.ui:ui-tooling" }
androidx-compose-ui-tooling-preview = { module = "androidx.compose.ui:ui-tooling-preview" }
androidx-compose-ui-test-junit4 = { module = "androidx.compose.ui:ui-test-junit4" }
androidx-compose-ui-test-manifest = { module = "androidx.compose.ui:ui-test-manifest" }
androidx-compose-material3 = { module = "androidx.compose.material3:material3" }
androidx-compose-material-icons-extended = { module = "androidx.compose.material:material-icons-extended" }

hilt-android = { module = "com.google.dagger:hilt-android", version.ref = "hilt" }
hilt-compiler = { module = "com.google.dagger:hilt-android-compiler", version.ref = "hilt" }
hilt-core = { module = "com.google.dagger:hilt-core", version.ref = "hilt" }
javax-inject = { module = "javax.inject:javax.inject", version = "1" }

kotlinx-coroutines-core = { module = "org.jetbrains.kotlinx:kotlinx-coroutines-core", version.ref = "coroutines" }
kotlinx-coroutines-android = { module = "org.jetbrains.kotlinx:kotlinx-coroutines-android", version.ref = "coroutines" }
kotlinx-coroutines-test = { module = "org.jetbrains.kotlinx:kotlinx-coroutines-test", version.ref = "coroutines" }
kotlinx-serialization-json = { module = "org.jetbrains.kotlinx:kotlinx-serialization-json", version.ref = "serializationJson" }

okhttp = { module = "com.squareup.okhttp3:okhttp", version.ref = "okhttp" }
okhttp-logging = { module = "com.squareup.okhttp3:logging-interceptor", version.ref = "okhttp" }
okhttp-sse = { module = "com.squareup.okhttp3:okhttp-sse", version.ref = "okhttp" }
okhttp-mockwebserver = { module = "com.squareup.okhttp3:mockwebserver", version.ref = "okhttp" }
retrofit = { module = "com.squareup.retrofit2:retrofit", version.ref = "retrofit" }
retrofit-kotlinx-serialization = { module = "com.squareup.retrofit2:converter-kotlinx-serialization", version.ref = "retrofit" }

androidx-datastore-preferences = { module = "androidx.datastore:datastore-preferences", version.ref = "datastore" }
tink-android = { module = "com.google.crypto.tink:tink-android", version.ref = "tink" }

androidx-room-runtime = { module = "androidx.room:room-runtime", version.ref = "room" }
androidx-room-ktx = { module = "androidx.room:room-ktx", version.ref = "room" }
androidx-room-compiler = { module = "androidx.room:room-compiler", version.ref = "room" }
androidx-room-testing = { module = "androidx.room:room-testing", version.ref = "room" }

coil-compose = { module = "io.coil-kt.coil3:coil-compose", version.ref = "coil" }
coil-network-okhttp = { module = "io.coil-kt.coil3:coil-network-okhttp", version.ref = "coil" }

junit4 = { module = "junit:junit", version.ref = "junit4" }
turbine = { module = "app.cash.turbine:turbine", version.ref = "turbine" }
robolectric = { module = "org.robolectric:robolectric", version.ref = "robolectric" }
androidx-test-core = { module = "androidx.test:core", version.ref = "androidxTestCore" }
androidx-test-ext-junit = { module = "androidx.test.ext:junit", version.ref = "androidxTestExtJunit" }

[plugins]
android-application = { id = "com.android.application", version.ref = "agp" }
android-library = { id = "com.android.library", version.ref = "agp" }
kotlin-android = { id = "org.jetbrains.kotlin.android", version.ref = "kotlin" }
kotlin-jvm = { id = "org.jetbrains.kotlin.jvm", version.ref = "kotlin" }
kotlin-compose = { id = "org.jetbrains.kotlin.plugin.compose", version.ref = "kotlin" }
kotlin-serialization = { id = "org.jetbrains.kotlin.plugin.serialization", version.ref = "kotlin" }
ksp = { id = "com.google.devtools.ksp", version.ref = "ksp" }
hilt = { id = "com.google.dagger.hilt.android", version.ref = "hilt" }
ktlint = { id = "org.jlleitschuh.gradle.ktlint", version.ref = "ktlintPlugin" }
detekt = { id = "io.gitlab.arturbosch.detekt", version.ref = "detekt" }
```

- [ ] **Step 3: Create root Gradle files, `.editorconfig`, and `config/detekt/detekt.yml`**

Create `mobile/android/settings.gradle.kts` including `build-logic` and declaring all 13 modules (registering each module progressively or creating empty `build.gradle.kts` stubs only as tasks create them — keep `settings.gradle.kts` referencing modules as they are added, starting with `build-logic` in Task 1 and appending each `include(...)` in its owning task so `./gradlew` stays green at every single commit!).

Create `mobile/android/gradle.properties`:
```properties
org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
org.gradle.parallel=true
org.gradle.caching=true
android.useAndroidX=true
android.nonTransitiveRClass=true
kotlin.code.style=official
```

Create `mobile/android/.editorconfig` (disabling Compose-unfriendly `ktlint_function_naming_ignore_when_annotated_with=Composable`) and `mobile/android/config/detekt/detekt.yml` (enabling default rules, ignoring `TooManyFunctions` on Compose screens, and allowing `@Composable` PascalCase naming).

- [ ] **Step 4: Create `build-logic/` convention plugins**

Create `mobile/android/build-logic/settings.gradle.kts`, `build-logic/convention/build.gradle.kts`, and the 7 convention plugins:
- `orbit.jvm.library`: applies `org.jetbrains.kotlin.jvm`, sets JVM target 17, applies `orbit.quality`.
- `orbit.android.library`: applies `com.android.library` + `org.jetbrains.kotlin.android`, sets `compileSdk = 36`, `minSdk = 26`, Java/Kotlin 17, `testOptions.unitTests.isIncludeAndroidResources = true`, applies `orbit.quality`.
- `orbit.android.compose`: applies `org.jetbrains.kotlin.plugin.compose`, enables `buildFeatures.compose = true`, adds Compose BOM + `ui`, `material3`, `ui-tooling-preview`, `debugImplementation(ui-tooling)`.
- `orbit.android.hilt`: applies `com.google.devtools.ksp` + `com.google.dagger.hilt.android`, adds `hilt-android` + `ksp(hilt-compiler)`.
- `orbit.android.feature`: applies `orbit.android.library`, `orbit.android.compose`, `orbit.android.hilt`, `org.jetbrains.kotlin.plugin.serialization`, and adds `:core:ui`, `:core:designsystem`, `:core:data`, `:core:model`, `:core:common`, `navigation-compose`, `hilt-navigation-compose`, `lifecycle-runtime-compose`.
- `orbit.android.application`: applies `com.android.application`, `org.jetbrains.kotlin.android`, `orbit.android.compose`, `orbit.android.hilt`, `orbit.quality`, configures `compileSdk = 36`, `minSdk = 26`, `targetSdk = 36`, flavors `dev` / `prod`.
- `orbit.quality`: applies `org.jlleitschuh.gradle.ktlint` and `io.gitlab.arturbosch.detekt` configured with `rootProject.file("config/detekt/detekt.yml")`.

- [ ] **Step 5: Bootstrap Gradle Wrapper (`8.11.1`) and verify**

Download Gradle 8.11.1 distribution to a temporary directory, run `gradle wrapper --gradle-version 8.11.1` inside `mobile/android/`, clean up the temp directory, and run:
```bash
cd mobile/android && ./gradlew tasks --quiet
```
Expected: Exit code `0` with `build-logic` compiled cleanly.

- [ ] **Step 6: Commit Task 1**

```bash
git add .gitignore mobile/android/
git commit -m "chore(android): scaffold Gradle workspace, version catalog, convention plugins, and quality checks"
```

---

### Task 2: `:core:model` and `:core:common` (Domain Models, `OrbitError`, `AppResult`, `JwtExpiryParser`)

**Files:**
- Modify: `mobile/android/settings.gradle.kts` (add `:core:model`, `:core:common`)
- Create: `mobile/android/core/model/build.gradle.kts`
- Create: `mobile/android/core/model/src/main/kotlin/click/orbittodo/android/core/model/User.kt`
- Create: `mobile/android/core/model/src/main/kotlin/click/orbittodo/android/core/model/AuthModels.kt`
- Create: `mobile/android/core/model/src/main/kotlin/click/orbittodo/android/core/model/OrbitError.kt`
- Create: `mobile/android/core/model/src/main/kotlin/click/orbittodo/android/core/model/UserPreferences.kt`
- Create: `mobile/android/core/common/build.gradle.kts`
- Create: `mobile/android/core/common/src/main/kotlin/click/orbittodo/android/core/common/AppResult.kt`
- Create: `mobile/android/core/common/src/main/kotlin/click/orbittodo/android/core/common/OrbitDispatchers.kt`
- Create: `mobile/android/core/common/src/main/kotlin/click/orbittodo/android/core/common/TimeProvider.kt`
- Create: `mobile/android/core/common/src/main/kotlin/click/orbittodo/android/core/common/JwtExpiryParser.kt`
- Test: `mobile/android/core/model/src/test/kotlin/click/orbittodo/android/core/model/UserModelTest.kt`
- Test: `mobile/android/core/common/src/test/kotlin/click/orbittodo/android/core/common/JwtExpiryParserTest.kt`

**Interfaces:**
- Produces (`:core:model`):
  - `enum class UserRole { USER, ADMIN }`
  - `data class User(val id: String, val email: String, val name: String, val dob: String?, val nationality: String?, val role: UserRole, val avatarUrl: String, val createdAt: String?, val updatedAt: String?)`
  - `data class AuthTokens(val accessToken: String, val refreshToken: String)`
  - `enum class UnauthenticatedReason { NONE, LOGGED_OUT, ACCOUNT_DELETED, SESSION_REVOKED, SESSION_EXPIRED }`
  - `sealed interface SessionState { data object Checking; data class BootstrapError(val error: OrbitError); data class Unauthenticated(val reason: UnauthenticatedReason = UnauthenticatedReason.NONE); data class Authenticated(val user: User, val sessionRevision: Long) }`
  - `sealed interface OrbitError` (`Validation`, `Unauthorized`, `SessionRevoked`, `Forbidden`, `QuotaExceeded`, `Network`, `Timeout`, `Server`, `Unknown`)
  - `enum class ThemeMode { SYSTEM, LIGHT, DARK }`, `enum class AppLanguage { SYSTEM, EN, VI }`, `data class UserPreferences(val themeMode: ThemeMode, val language: AppLanguage)`
- Produces (`:core:common`):
  - `sealed interface AppResult<out T> { data class Success<T>(val data: T); data class Failure(val error: OrbitError) }`
  - `interface TimeProvider { fun nowEpochMillis(): Long; fun defaultZoneId(): String }`
  - `object JwtExpiryParser { fun isExpiringWithin(token: String, nowEpochMillis: Long, leewayMillis: Long = 30_000L): Boolean }`

- [ ] **Step 1: Register `:core:model` and `:core:common` in `settings.gradle.kts` and create their `build.gradle.kts`**

Apply `orbit.jvm.library` (pure Kotlin JVM — zero Android dependencies). Add `kotlinx-coroutines-core` and `javax-inject` to `:core:common`, `junit4` to test scopes.

- [ ] **Step 2: Write failing unit tests for `JwtExpiryParser` and `User` helpers**

```kotlin
class JwtExpiryParserTest {
    @Test
    fun `returns true when exp is within 30 second leeway`() {
        // payload: {"exp": 1700000020} -> base64url
        val token = "eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3MDAwMDAwMjB9.sig"
        assertTrue(
            JwtExpiryParser.isExpiringWithin(
                token = token,
                nowEpochMillis = 1_700_000_000_000L,
                leewayMillis = 30_000L,
            ),
        )
    }

    @Test
    fun `returns false when exp is more than leeway in the future`() {
        val token = "eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3MDAwMDAxMjB9.sig"
        assertFalse(
            JwtExpiryParser.isExpiringWithin(
                token = token,
                nowEpochMillis = 1_700_000_000_000L,
                leewayMillis = 30_000L,
            ),
        )
    }

    @Test
    fun `returns false for malformed token without throwing`() {
        assertFalse(JwtExpiryParser.isExpiringWithin("not-a-jwt", 1_700_000_000_000L))
    }
}
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd mobile/android && ./gradlew :core:common:test :core:model:test`
Expected: FAIL with unresolved symbols (`JwtExpiryParser`, `User`, etc.).

- [ ] **Step 4: Implement `:core:model` and `:core:common` production files**

Implement all models verbatim matching the Interfaces block above. Use `java.util.Base64.getUrlDecoder()` inside `JwtExpiryParser` (available on JVM & Android API 26+) to parse `"exp":<number>` safely without pulling Android framework classes.

- [ ] **Step 5: Run tests and static analysis**

Run: `cd mobile/android && ./gradlew :core:model:test :core:common:test :core:model:ktlintCheck :core:common:ktlintCheck :core:model:detekt :core:common:detekt`
Expected: PASS.

- [ ] **Step 6: Commit Task 2**

```bash
git add mobile/android/settings.gradle.kts mobile/android/core/model mobile/android/core/common
git commit -m "feat(android): add pure Kotlin :core:model and :core:common modules"
```

---

### Task 3: `:core:security`, `:core:datastore`, and `:core:database`

**Files:**
- Modify: `mobile/android/settings.gradle.kts` (add `:core:security`, `:core:datastore`, `:core:database`)
- Create: `mobile/android/core/security/build.gradle.kts`
- Create: `mobile/android/core/security/src/main/kotlin/click/orbittodo/android/core/security/TokenStore.kt`
- Create: `mobile/android/core/security/src/main/kotlin/click/orbittodo/android/core/security/EncryptedTokenStore.kt`
- Create: `mobile/android/core/security/src/main/kotlin/click/orbittodo/android/core/security/SecurityModule.kt`
- Test: `mobile/android/core/security/src/test/kotlin/click/orbittodo/android/core/security/EncryptedTokenStoreTest.kt`
- Create: `mobile/android/core/datastore/build.gradle.kts`
- Create: `mobile/android/core/datastore/src/main/kotlin/click/orbittodo/android/core/datastore/UserPreferencesStore.kt`
- Create: `mobile/android/core/datastore/src/main/kotlin/click/orbittodo/android/core/datastore/DataStoreModule.kt`
- Test: `mobile/android/core/datastore/src/test/kotlin/click/orbittodo/android/core/datastore/UserPreferencesStoreTest.kt`
- Create: `mobile/android/core/database/build.gradle.kts`
- Create: `mobile/android/core/database/src/main/kotlin/click/orbittodo/android/core/database/SessionCacheCleaner.kt`
- Create: `mobile/android/core/database/src/main/kotlin/click/orbittodo/android/core/database/OrbitDatabase.kt`
- Create: `mobile/android/core/database/src/main/kotlin/click/orbittodo/android/core/database/DatabaseModule.kt`
- Test: `mobile/android/core/database/src/test/kotlin/click/orbittodo/android/core/database/RoomSessionCacheCleanerTest.kt`

**Interfaces:**
- Consumes: `AuthTokens`, `UserPreferences`, `ThemeMode`, `AppLanguage` from `:core:model`.
- Produces:
  - `interface TokenStore { suspend fun readTokens(): AuthTokens?; suspend fun saveTokens(tokens: AuthTokens); suspend fun clearTokens() }`
  - `interface UserPreferencesStore { val preferences: Flow<UserPreferences>; suspend fun setThemeMode(mode: ThemeMode); suspend fun setLanguage(language: AppLanguage) }`
  - `interface SessionCacheCleaner { suspend fun clear() }` (bound into Hilt `@IntoSet` so multiple cleaners — Room, future memory caches, M5 Admin memory cache — plug in cleanly).

- [ ] **Step 1: Register modules and write failing unit tests**

Write `EncryptedTokenStoreTest` (using real Tink `AeadConfig.register()` + `KeysetHandle.generateNew(PredefinedAeadParameters.AES256_GCM)` + temp DataStore file):
1. `saveTokens` writes ciphertext (raw file bytes MUST NOT contain plaintext access or refresh token strings) and `readTokens` returns the exact `AuthTokens`.
2. `clearTokens` removes stored tokens so `readTokens` returns `null`.
3. Corrupted ciphertext in DataStore causes `readTokens` to clear corrupted entries and return `null` instead of crashing.

Write `UserPreferencesStoreTest`:
1. Defaults to `ThemeMode.SYSTEM` and `AppLanguage.SYSTEM`.
2. Persists `ThemeMode.DARK` and `AppLanguage.VI` across reads.

Write `RoomSessionCacheCleanerTest` (using Robolectric + `Room.inMemoryDatabaseBuilder`):
1. `clear()` empties `SyncMetadataEntity` rows in `OrbitDatabase` cleanly without throwing.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd mobile/android && ./gradlew :core:security:testDebugUnitTest :core:datastore:testDebugUnitTest :core:database:testDebugUnitTest`
Expected: FAIL with missing classes.

- [ ] **Step 3: Implement `:core:security`, `:core:datastore`, and `:core:database`**

- In `EncryptedTokenStore`: encrypt serialized `accessToken` / `refreshToken` with Tink `Aead.encrypt(plaintext, associatedData = "orbit:auth:tokens:v1".toByteArray())`, Base64-encode into a dedicated Preferences DataStore (`orbit_secure_tokens.preferences_pb`). On `GeneralSecurityException` or decode error, clear corrupted keys and return `null`.
- In `SecurityModule`: initialize Tink `AeadConfig.register()` and build `Aead` via `AndroidKeysetManager.Builder().withKeyTemplate(KeyTemplates.get("AES256_GCM")).withSharedPref(context, "orbit_tink_keyset", "orbit_tink_prefs").withMasterKeyUri("android-keystore://orbit_master_key").build().keysetHandle.getPrimitive(RegistryConfiguration.get(), Aead::class.java)`.
- In `OrbitDatabase`: define minimal M0 `SyncMetadataEntity` (`@Entity(tableName = "sync_metadata")`) so Room compiles and generates valid schema, with `RoomSessionCacheCleaner` invoking `database.clearAllTables()` on `Dispatchers.IO`.

- [ ] **Step 4: Run tests and quality checks**

Run: `cd mobile/android && ./gradlew :core:security:testDebugUnitTest :core:datastore:testDebugUnitTest :core:database:testDebugUnitTest :core:security:ktlintCheck :core:datastore:ktlintCheck :core:database:ktlintCheck :core:security:detekt :core:datastore:detekt :core:database:detekt`
Expected: PASS.

- [ ] **Step 5: Commit Task 3**

```bash
git add mobile/android/settings.gradle.kts mobile/android/core/security mobile/android/core/datastore mobile/android/core/database
git commit -m "feat(android): add Tink encrypted token store, preferences datastore, and Room database shell"
```

---

### Task 4: `:core:network` (Retrofit Auth API, Strict DTOs, Error Normalization, Single-Flight Refresh & `AUTH_SESSION_REVOKED` / `USER_0003`)

**Files:**
- Modify: `mobile/android/settings.gradle.kts` (add `:core:network`)
- Create: `mobile/android/core/network/build.gradle.kts`
- Create: `mobile/android/core/network/src/main/kotlin/click/orbittodo/android/core/network/api/AuthApi.kt`
- Create: `mobile/android/core/network/src/main/kotlin/click/orbittodo/android/core/network/dto/AuthDtos.kt`
- Create: `mobile/android/core/network/src/main/kotlin/click/orbittodo/android/core/network/error/OrbitErrorMapper.kt`
- Create: `mobile/android/core/network/src/main/kotlin/click/orbittodo/android/core/network/auth/SessionEventSink.kt`
- Create: `mobile/android/core/network/src/main/kotlin/click/orbittodo/android/core/network/auth/TokenRefresher.kt`
- Create: `mobile/android/core/network/src/main/kotlin/click/orbittodo/android/core/network/auth/AuthInterceptor.kt`
- Create: `mobile/android/core/network/src/main/kotlin/click/orbittodo/android/core/network/auth/TokenRefreshAuthenticator.kt`
- Create: `mobile/android/core/network/src/main/kotlin/click/orbittodo/android/core/network/logging/SensitiveLogRedactor.kt`
- Create: `mobile/android/core/network/src/main/kotlin/click/orbittodo/android/core/network/di/NetworkModule.kt`
- Test: `mobile/android/core/network/src/test/kotlin/click/orbittodo/android/core/network/AuthNetworkIntegrationTest.kt`
- Test: `mobile/android/core/network/src/test/kotlin/click/orbittodo/android/core/network/OrbitErrorMapperTest.kt`
- Test: `mobile/android/core/network/src/test/kotlin/click/orbittodo/android/core/network/SensitiveLogRedactorTest.kt`

**Interfaces:**
- Consumes: `TokenStore` (`:core:security`), `OrbitError`, `AuthTokens`, `User`, `UnauthenticatedReason` (`:core:model`), `TimeProvider`, `JwtExpiryParser` (`:core:common`).
- Produces:
  - `interface SessionEventSink { fun currentSessionRevision(): Long; suspend fun onTerminalAuthFailure(expectedRevision: Long, reason: UnauthenticatedReason) }`
  - `interface PublicAuthApi` (`login`, `register`, `refresh`, `logout`) and `interface AuthenticatedAuthApi` (`getMe`, `updateInfo`, `changePassword`, `selfDelete`)
  - `object OrbitErrorMapper { fun fromHttp(statusCode: Int, rawBody: String?, retryAfterHeader: String?): OrbitError; fun fromThrowable(error: Throwable): OrbitError }`
  - Hilt-qualified OkHttpClients: `@PublicClient`, `@AuthenticatedClient`, `@SseClient` (unlimited read timeout for M2).

- [ ] **Step 1: Write failing `MockWebServer` and unit tests covering every auth & error invariant**

In `AuthNetworkIntegrationTest` (using `MockWebServer` + real OkHttp/Retrofit + `TokenRefresher` + `AuthInterceptor` + `TokenRefreshAuthenticator` + in-memory `TokenStore` + fake `SessionEventSink`):
1. **Concurrent 401 single-flight refresh**: Launch 5 concurrent `getMe()` coroutines while server responds `401 {"code":"AUTH_0003","message":"Access token has expired"}` to the old token, `200 {"accessToken":"newA","refreshToken":"newR","token":"newA"}` to `/api/auth/refresh`, and `200` user JSON to requests carrying `Bearer newA`. Assert all 5 succeed AND `/api/auth/refresh` was hit **exactly 1 time** AND `TokenStore` holds `("newA", "newR")`.
2. **`AUTH_SESSION_REVOKED` terminal failure**: Server returns `401 {"code":"AUTH_SESSION_REVOKED","message":"Your session is no longer valid"}`. Assert `/api/auth/refresh` hit count is **0** and `SessionEventSink.onTerminalAuthFailure(expectedRevision, SESSION_REVOKED)` is invoked once.
3. **`401 USER_0003` on `PUT /api/auth/change-password`**: Server returns `401 {"code":"USER_0003","message":"Current password is incorrect"}`. Assert `/api/auth/refresh` hit count is **0**, `onTerminalAuthFailure` hit count is **0**, and `OrbitErrorMapper` produces `OrbitError.Unauthorized(..., serverCode = "USER_0003")`.
4. **Stale `sessionRevision` guard**: Request tagged with revision `1` gets `401 AUTH_SESSION_REVOKED` after `currentSessionRevision()` moved to `2`. Assert `onTerminalAuthFailure` receives `expectedRevision = 1` (and does not trigger refresh).
5. **Strict request DTO serialization**: `UpdateInfoRequestDto(name = "New Name")` serializes strictly to `{"name":"New Name"}` with no extra null fields (`encodeDefaults = false`, `explicitNulls = false`).
6. **Proactive 30s expiry refresh**: Stored access token expiring in 10s triggers refresh before hitting `GET /api/auth/me`.

In `OrbitErrorMapperTest`:
- Maps `400` `{ code: "INVALID_PAYLOAD", message: "...", details: [{ fieldName: "email", message: "Valid email is required" }] }` → `OrbitError.Validation` with `fieldErrors["email"]`.
- Maps `429` with `Retry-After: 45` → `OrbitError.QuotaExceeded(retryAfterSeconds = 45)`.
- Maps `SocketTimeoutException` → `OrbitError.Timeout`, `IOException` → `OrbitError.Network`.

In `SensitiveLogRedactorTest`:
- Verifies `Authorization` header value is masked and `/api/auth/*` + `/api/admin/*` bodies are omitted from logs.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd mobile/android && ./gradlew :core:network:testDebugUnitTest`
Expected: FAIL with missing classes.

- [ ] **Step 3: Implement `:core:network`**

Implement all DTOs, `PublicAuthApi`, `AuthenticatedAuthApi`, `OrbitErrorMapper`, `TokenRefresher` (single `Mutex`, double-checked stored token rotation, `sessionRevision` verification before persisting rotated pair), `AuthInterceptor` (tags each request with `RequestSessionTag(revision)` and refreshes proactively if expiring within 30s), `TokenRefreshAuthenticator` (peeks bounded response body via `response.peekBody(8192)` to inspect `code`; bypasses `USER_0003` on `/api/auth/change-password`; terminates immediately on `AUTH_SESSION_REVOKED`; retries at most once), `SensitiveLogRedactor`, and `NetworkModule`.

- [ ] **Step 4: Run tests and quality checks**

Run: `cd mobile/android && ./gradlew :core:network:testDebugUnitTest :core:network:ktlintCheck :core:network:detekt`
Expected: PASS (all `MockWebServer` concurrency & revocation tests green).

- [ ] **Step 5: Commit Task 4**

```bash
git add mobile/android/settings.gradle.kts mobile/android/core/network
git commit -m "feat(android): implement :core:network with single-flight JWT refresh, revocation handling, and error mapping"
```

---

### Task 5: `:core:testing` and `:core:data` (`SessionCoordinator`, `AuthRepository`, `UserPreferencesRepository`)

**Files:**
- Modify: `mobile/android/settings.gradle.kts` (add `:core:testing`, `:core:data`)
- Create: `mobile/android/core/testing/build.gradle.kts`
- Create: `mobile/android/core/testing/src/main/kotlin/click/orbittodo/android/core/testing/MainDispatcherRule.kt`
- Create: `mobile/android/core/testing/src/main/kotlin/click/orbittodo/android/core/testing/FakeStores.kt`
- Create: `mobile/android/core/testing/src/main/kotlin/click/orbittodo/android/core/testing/TestFixtures.kt`
- Create: `mobile/android/core/data/build.gradle.kts`
- Create: `mobile/android/core/data/src/main/kotlin/click/orbittodo/android/core/data/session/SessionCoordinator.kt`
- Create: `mobile/android/core/data/src/main/kotlin/click/orbittodo/android/core/data/repository/AuthRepository.kt`
- Create: `mobile/android/core/data/src/main/kotlin/click/orbittodo/android/core/data/repository/AuthRepositoryImpl.kt`
- Create: `mobile/android/core/data/src/main/kotlin/click/orbittodo/android/core/data/repository/UserPreferencesRepository.kt`
- Create: `mobile/android/core/data/src/main/kotlin/click/orbittodo/android/core/data/di/DataModule.kt`
- Test: `mobile/android/core/data/src/test/kotlin/click/orbittodo/android/core/data/SessionCoordinatorTest.kt`
- Test: `mobile/android/core/data/src/test/kotlin/click/orbittodo/android/core/data/AuthRepositoryImplTest.kt`

**Interfaces:**
- Consumes: `:core:model`, `:core:common`, `:core:security`, `:core:datastore`, `:core:database`, `:core:network`.
- Produces (consumed by `:feature:*` and `:app`):
  - `interface SessionCoordinator : SessionEventSink`:
    - `val sessionState: StateFlow<SessionState>`
    - `suspend fun bootstrap()`
    - `suspend fun establishSession(user: User, tokens: AuthTokens)`
    - `fun syncUser(user: User)`
    - `suspend fun clearLocalSession(reason: UnauthenticatedReason)`
  - `interface AuthRepository`:
    - `suspend fun login(email: String, password: String): AppResult<User>`
    - `suspend fun register(name: String, email: String, password: String, dob: String, nationality: String?): AppResult<User>`
    - `suspend fun refreshProfile(): AppResult<User>`
    - `suspend fun updateInfo(email: String?, name: String?, dob: String?, nationality: String?, avatarUrl: String?): AppResult<User>`
    - `suspend fun changePassword(currentPassword: String, newPassword: String): AppResult<Unit>`
    - `suspend fun logout(): AppResult<Unit>`
    - `suspend fun selfDelete(): AppResult<Unit>`
  - `interface UserPreferencesRepository`:
    - `val preferences: Flow<UserPreferences>`
    - `suspend fun setThemeMode(mode: ThemeMode)`
    - `suspend fun setLanguage(language: AppLanguage)`

- [ ] **Step 1: Write failing unit tests for `SessionCoordinator` and `AuthRepositoryImpl`**

In `SessionCoordinatorTest`:
1. `bootstrap()` with empty `TokenStore` transitions `Checking` → `Unauthenticated(NONE)`.
2. `bootstrap()` with stored tokens and `getMe` success transitions `Checking` → `Authenticated(user, revision)`.
3. `bootstrap()` with stored tokens and `Network` failure preserves tokens in `TokenStore` and transitions to `BootstrapError(Network)`.
4. `onTerminalAuthFailure(expectedRevision, SESSION_REVOKED)` runs every `SessionCacheCleaner`, clears `TokenStore`, increments `sessionRevision`, preserves `UserPreferencesStore`, and emits `Unauthenticated(SESSION_REVOKED)`.
5. `onTerminalAuthFailure` with a stale `expectedRevision` (< current) is ignored and keeps `Authenticated`.
6. `syncUser(updatedUser)` updates `user` inside `Authenticated` without incrementing `sessionRevision`.

In `AuthRepositoryImplTest`:
1. `logout()` calls `/api/auth/logout`, and even when the network call throws `IOException`, clears local session in `finally` and emits `Unauthenticated(LOGGED_OUT)`.
2. `selfDelete()` clears local session with `ACCOUNT_DELETED` on `200`, and keeps session intact on `403`.
3. `changePassword()` returning `401 USER_0003` returns `AppResult.Failure(OrbitError.Unauthorized(..., "USER_0003"))` without clearing session.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd mobile/android && ./gradlew :core:data:testDebugUnitTest`
Expected: FAIL with missing classes.

- [ ] **Step 3: Implement `:core:testing` and `:core:data`**

Implement `SessionCoordinator` (thread-safe `Mutex` for teardown so concurrent terminal failures run teardown once per revision), `AuthRepositoryImpl`, `UserPreferencesRepositoryImpl`, and Hilt bindings in `DataModule` (including binding `SessionCoordinator` as `SessionEventSink` for `:core:network`).

- [ ] **Step 4: Run tests and quality checks**

Run: `cd mobile/android && ./gradlew :core:data:testDebugUnitTest :core:testing:ktlintCheck :core:data:ktlintCheck :core:data:detekt`
Expected: PASS.

- [ ] **Step 5: Commit Task 5**

```bash
git add mobile/android/settings.gradle.kts mobile/android/core/testing mobile/android/core/data
git commit -m "feat(android): add :core:testing and :core:data with SessionCoordinator and AuthRepository"
```

---

### Task 6: `:core:designsystem` and `:core:ui` (Orbit V2 Material 3 Theme, Semantic Colors, Shared Components & EN/VI Strings)

**Files:**
- Modify: `mobile/android/settings.gradle.kts` (add `:core:designsystem`, `:core:ui`)
- Create: `mobile/android/core/designsystem/build.gradle.kts`
- Create: `mobile/android/core/designsystem/src/main/kotlin/click/orbittodo/android/core/designsystem/theme/OrbitColors.kt`
- Create: `mobile/android/core/designsystem/src/main/kotlin/click/orbittodo/android/core/designsystem/theme/OrbitTypography.kt`
- Create: `mobile/android/core/designsystem/src/main/kotlin/click/orbittodo/android/core/designsystem/theme/OrbitTheme.kt`
- Create: `mobile/android/core/designsystem/src/main/kotlin/click/orbittodo/android/core/designsystem/component/OrbitComponents.kt`
- Create: `mobile/android/core/ui/build.gradle.kts`
- Create: `mobile/android/core/ui/src/main/res/values/strings.xml`
- Create: `mobile/android/core/ui/src/main/res/values-vi/strings.xml`
- Create: `mobile/android/core/ui/src/main/kotlin/click/orbittodo/android/core/ui/locale/AppLocaleManager.kt`
- Create: `mobile/android/core/ui/src/main/kotlin/click/orbittodo/android/core/ui/error/OrbitErrorMessage.kt`
- Create: `mobile/android/core/ui/src/main/kotlin/click/orbittodo/android/core/ui/state/OrbitStateViews.kt`
- Test: `mobile/android/core/designsystem/src/test/kotlin/click/orbittodo/android/core/designsystem/OrbitThemeTest.kt`
- Test: `mobile/android/core/ui/src/test/kotlin/click/orbittodo/android/core/ui/OrbitErrorMessageTest.kt`

**Interfaces:**
- Produces (`:core:designsystem`):
  - `@Composable fun OrbitTheme(darkTheme: Boolean, content: @Composable () -> Unit)`
  - `data class OrbitSemanticColors(val pending: Color, val inProgress: Color, val completed: Color, val givenUp: Color, val danger: Color, val surfaceCard: Color, val borderSubtle: Color)` exposed via `OrbitTheme.semanticColors`
  - `OrbitSurfaceCard`, `OrbitPrimaryButton`, `OrbitSecondaryButton`, `OrbitDangerButton`, `OrbitTextField` (48dp+ min touch targets, inline `errorText`), `OrbitStatusBanner`
- Produces (`:core:ui`):
  - `object AppLocaleManager { fun apply(language: AppLanguage) }` (delegates to `AppCompatDelegate.setApplicationLocales`)
  - `@Composable fun OrbitError.toLocalizedMessage(): String`
  - `OrbitFullScreenLoading`, `OrbitFullScreenError`, `OrbitMilestonePlaceholder`

- [ ] **Step 1: Write failing unit tests for Orbit V2 color tokens & error message mapping**

In `OrbitThemeTest`: assert Light and Dark `OrbitColorScheme` + `OrbitSemanticColors` match exact spec hex tokens (`#E7EFEF`, `#F2F8F7`, `#14675F`, `#0C2233`, `#1C3439`, `#A3E4CE`, `#23735C`, `#835815`, `#B25547`, `#456B8C`, `#80B4D4`, `#EAC889`, `#F0A99E`).
In `OrbitErrorMessageTest`: verify every `OrbitError` variant resolves to non-blank localized copy (including `USER_0003`, `USER_0004`, `USER_0002`, `AUTH_SESSION_REVOKED`, `Network`, `Timeout`, `QuotaExceeded`).

- [ ] **Step 2: Run tests to verify failure**

Run: `cd mobile/android && ./gradlew :core:designsystem:testDebugUnitTest :core:ui:testDebugUnitTest`
Expected: FAIL.

- [ ] **Step 3: Implement `:core:designsystem` and `:core:ui` (including full EN & VI string tables)**

Add complete English (`values/strings.xml`) and Vietnamese (`values-vi/strings.xml`) string resources covering Bootstrap, Login, Register, 5-tab labels, milestone placeholders, Profile, Edit Profile, Change Password, Self-Delete confirmation, Appearance (Theme & Language), Admin Console entry, and all error messages.

- [ ] **Step 4: Run tests and quality checks**

Run: `cd mobile/android && ./gradlew :core:designsystem:testDebugUnitTest :core:ui:testDebugUnitTest :core:designsystem:ktlintCheck :core:ui:ktlintCheck :core:designsystem:detekt :core:ui:detekt`
Expected: PASS.

- [ ] **Step 5: Commit Task 6**

```bash
git add mobile/android/settings.gradle.kts mobile/android/core/designsystem mobile/android/core/ui
git commit -m "feat(android): add Orbit V2 Material 3 design system and EN/VI UI foundation"
```

---

### Task 7: `:feature:auth` (Bootstrap, Login & Register Flows)

**Files:**
- Modify: `mobile/android/settings.gradle.kts` (add `:feature:auth`)
- Create: `mobile/android/feature/auth/build.gradle.kts`
- Create: `mobile/android/feature/auth/src/main/kotlin/click/orbittodo/android/feature/auth/navigation/AuthNavigation.kt`
- Create: `mobile/android/feature/auth/src/main/kotlin/click/orbittodo/android/feature/auth/login/LoginViewModel.kt`
- Create: `mobile/android/feature/auth/src/main/kotlin/click/orbittodo/android/feature/auth/login/LoginScreen.kt`
- Create: `mobile/android/feature/auth/src/main/kotlin/click/orbittodo/android/feature/auth/register/RegisterViewModel.kt`
- Create: `mobile/android/feature/auth/src/main/kotlin/click/orbittodo/android/feature/auth/register/RegisterScreen.kt`
- Create: `mobile/android/feature/auth/src/main/kotlin/click/orbittodo/android/feature/auth/bootstrap/BootstrapScreen.kt`
- Test: `mobile/android/feature/auth/src/test/kotlin/click/orbittodo/android/feature/auth/LoginViewModelTest.kt`
- Test: `mobile/android/feature/auth/src/test/kotlin/click/orbittodo/android/feature/auth/RegisterViewModelTest.kt`
- Test: `mobile/android/feature/auth/src/test/kotlin/click/orbittodo/android/feature/auth/AuthScreensUiTest.kt`

**Interfaces:**
- Consumes: `AuthRepository`, `SessionCoordinator` (`:core:data`), `:core:ui`, `:core:designsystem`, `:core:model`, `:core:common`. (ZERO dependency on `:core:network`, `:core:database`, `:core:security`, `:core:datastore`.)
- Produces:
  - `@Serializable data object LoginRoute`, `@Serializable data object RegisterRoute`
  - `fun NavGraphBuilder.authGraph(unauthenticatedReason: UnauthenticatedReason, onNavigateToRegister: () -> Unit, onNavigateToLogin: () -> Unit)`
  - `@Composable fun OrbitBootstrapScreen(isChecking: Boolean, error: OrbitError?, onRetry: () -> Unit, onSignOut: () -> Unit)`

- [ ] **Step 1: Write failing ViewModel & Compose UI tests**

In `LoginViewModelTest`:
- Rejects blank/invalid email or empty password client-side without calling `AuthRepository.login`.
- Emits loading → clears error on success.
- Maps `OrbitError.Validation(fieldErrors = mapOf("email" to ...))` to field error state and preserves typed email/password draft.
- Maps `AUTH_0010` (`INVALID_CREDENTIALS`) to banner error without losing form input.

In `RegisterViewModelTest`:
- Validates required `name`, valid `email`, `password.length >= 6`, required `dob` (ISO `YYYY-MM-DD`), optional `nationality` (omitted as `null` if blank).
- Maps `USER_0002` (`EMAIL_EXISTED`) and field errors cleanly.

In `AuthScreensUiTest` (Robolectric + Compose UI Test):
- Login screen renders revoked-session banner when `reason == UnauthenticatedReason.SESSION_REVOKED`.
- Login screen toggles password visibility and triggers submit callback.
- Bootstrap error screen renders Retry and Sign Out buttons and invokes callbacks.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd mobile/android && ./gradlew :feature:auth:testDebugUnitTest`
Expected: FAIL.

- [ ] **Step 3: Implement `:feature:auth`**

Keep `LoginViewModel`, `LoginScreen`, `RegisterViewModel`, `RegisterScreen` `internal`. Use Material 3 `DatePickerDialog` in `RegisterScreen` to pick `dob` and format as `YYYY-MM-DD`. Ensure `imePadding()` and vertical scrolling so the submit button stays reachable with soft keyboard open.

- [ ] **Step 4: Run tests and quality checks**

Run: `cd mobile/android && ./gradlew :feature:auth:testDebugUnitTest :feature:auth:ktlintCheck :feature:auth:detekt`
Expected: PASS.

- [ ] **Step 5: Commit Task 7**

```bash
git add mobile/android/settings.gradle.kts mobile/android/feature/auth
git commit -m "feat(android): implement :feature:auth with Bootstrap, Login, and Register flows"
```

---

### Task 8: `:feature:profile` (Settings, Profile Edit, Change Password, Self-Delete, Appearance & Role-Gated Admin Entry)

**Files:**
- Modify: `mobile/android/settings.gradle.kts` (add `:feature:profile`)
- Create: `mobile/android/feature/profile/build.gradle.kts`
- Create: `mobile/android/feature/profile/src/main/kotlin/click/orbittodo/android/feature/profile/navigation/ProfileNavigation.kt`
- Create: `mobile/android/feature/profile/src/main/kotlin/click/orbittodo/android/feature/profile/settings/SettingsViewModel.kt`
- Create: `mobile/android/feature/profile/src/main/kotlin/click/orbittodo/android/feature/profile/settings/SettingsScreen.kt`
- Create: `mobile/android/feature/profile/src/main/kotlin/click/orbittodo/android/feature/profile/edit/EditProfileViewModel.kt`
- Create: `mobile/android/feature/profile/src/main/kotlin/click/orbittodo/android/feature/profile/edit/EditProfileScreen.kt`
- Create: `mobile/android/feature/profile/src/main/kotlin/click/orbittodo/android/feature/profile/password/ChangePasswordViewModel.kt`
- Create: `mobile/android/feature/profile/src/main/kotlin/click/orbittodo/android/feature/profile/password/ChangePasswordScreen.kt`
- Test: `mobile/android/feature/profile/src/test/kotlin/click/orbittodo/android/feature/profile/ProfileViewModelsTest.kt`
- Test: `mobile/android/feature/profile/src/test/kotlin/click/orbittodo/android/feature/profile/SettingsScreenUiTest.kt`

**Interfaces:**
- Consumes: `AuthRepository`, `UserPreferencesRepository`, `SessionCoordinator` (`:core:data`), `:core:ui`, `:core:designsystem`, `:core:model`, `:core:common`. (ZERO dependency on `:core:network`, `:core:database`, `:core:security`, `:core:datastore`, or `:feature:auth`.)
- Produces:
  - `@Serializable data object SettingsRoute`, `@Serializable data object EditProfileRoute`, `@Serializable data object ChangePasswordRoute`
  - `fun NavGraphBuilder.profileGraph(appVersionLabel: String, onOpenAdminConsole: () -> Unit, onNavigateToEditProfile: () -> Unit, onNavigateToChangePassword: () -> Unit, onNavigateBack: () -> Unit)`

- [ ] **Step 1: Write failing ViewModel & Compose UI tests**

In `ProfileViewModelsTest`:
1. `EditProfileViewModel`: submits **only changed fields** to `AuthRepository.updateInfo(...)`; if nothing changed, does not call network and reports no-changes info.
2. `ChangePasswordViewModel`: validates `newPassword.length >= 6`, `newPassword == confirmPassword`, `newPassword != currentPassword`; on `USER_0003` (`CURRENT_PASSWORD_INCORRECT`) sets inline error on `currentPassword` while keeping session active.
3. `SettingsViewModel`: updates `ThemeMode` and `AppLanguage` via `UserPreferencesRepository`, invokes `logout()` and `selfDelete()` (guarding that `selfDelete()` is blocked when `user.role == ADMIN`).

In `SettingsScreenUiTest` (Robolectric + Compose UI Test):
1. When `user.role == USER`: Self-Delete button IS displayed; Admin Console entry is NOT displayed.
2. When `user.role == ADMIN`: Admin Console entry IS displayed; Self-Delete button is NOT displayed.
3. Clicking Delete Account opens confirmation dialog before invoking `onConfirmDelete`.
4. Theme and Language selectors emit selected values.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd mobile/android && ./gradlew :feature:profile:testDebugUnitTest`
Expected: FAIL.

- [ ] **Step 3: Implement `:feature:profile`**

Implement `SettingsScreen` (grouped sections: Account Profile card with Coil avatar fallback initials, Security actions, Appearance Theme + Language segmented/radio controls, Admin Console row for `ADMIN` only, Danger Zone Self-Delete for `USER` only, App Version & flavor badge), `EditProfileScreen` (with `DatePickerDialog` for `dob`), and `ChangePasswordScreen`. Keep all ViewModels/Screens `internal`.

- [ ] **Step 4: Run tests and quality checks**

Run: `cd mobile/android && ./gradlew :feature:profile:testDebugUnitTest :feature:profile:ktlintCheck :feature:profile:detekt`
Expected: PASS.

- [ ] **Step 5: Commit Task 8**

```bash
git add mobile/android/settings.gradle.kts mobile/android/feature/profile
git commit -m "feat(android): implement :feature:profile with Settings, Edit Profile, Change Password, Self-Delete, and role gating"
```

---

### Task 9: `:app` Composition Root (MainActivity, Hilt Root, 5-Tab Shell, Flavors, Security Config)

**Files:**
- Modify: `mobile/android/settings.gradle.kts` (add `:app`)
- Create: `mobile/android/app/build.gradle.kts`
- Create: `mobile/android/app/src/main/AndroidManifest.xml`
- Create: `mobile/android/app/src/main/res/xml/backup_rules.xml`
- Create: `mobile/android/app/src/main/res/xml/data_extraction_rules.xml`
- Create: `mobile/android/app/src/main/res/xml/network_security_config.xml` (HTTPS-only default)
- Create: `mobile/android/app/src/dev/res/xml/network_security_config.xml` (cleartext allowed for `dev` debug/local backend)
- Create: `mobile/android/app/src/main/res/xml/locales_config.xml` (declares `en`, `vi` for Android 13+ per-app language settings)
- Create: `mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml` + vector foreground/background icons matching Orbit identity
- Create: `mobile/android/app/src/main/kotlin/click/orbittodo/android/OrbitApplication.kt`
- Create: `mobile/android/app/src/main/kotlin/click/orbittodo/android/MainActivity.kt`
- Create: `mobile/android/app/src/main/kotlin/click/orbittodo/android/MainViewModel.kt`
- Create: `mobile/android/app/src/main/kotlin/click/orbittodo/android/di/AppConfigModule.kt`
- Create: `mobile/android/app/src/main/kotlin/click/orbittodo/android/navigation/OrbitAppRoot.kt`
- Create: `mobile/android/app/src/main/kotlin/click/orbittodo/android/navigation/MainShellScreen.kt`
- Test: `mobile/android/app/src/test/kotlin/click/orbittodo/android/OrbitAppRootUiTest.kt`
- Test: `mobile/android/app/src/test/kotlin/click/orbittodo/android/ModuleBoundaryTest.kt`

**Interfaces:**
- Consumes: `:feature:auth`, `:feature:profile`, `:core:*`.
- Produces: Installable Android APK (`devDebug` with `applicationId = click.orbittodo.android.dev`, `prodDebug`/`prodRelease` with `applicationId = click.orbittodo.android`), providing `BuildConfig.API_BASE_URL` and `BuildConfig.IS_DEV` to `:core:network` via `AppConfigModule`.

- [ ] **Step 1: Write failing app-level UI & module-boundary tests**

In `OrbitAppRootUiTest` (Robolectric + Compose UI Test):
1. `SessionState.Checking` renders Bootstrap loading state.
2. `SessionState.Unauthenticated(SESSION_REVOKED)` renders Login screen with revoked banner.
3. `SessionState.Authenticated(user)` renders 5-tab Bottom Navigation (`Tasks`, `Calendar`, `AI Chat`, `Stats`, `Settings`) and switching tabs shows the corresponding milestone placeholder or Settings screen.
4. Clicking Admin Console entry as `ADMIN` navigates to the Admin Console M5 placeholder and back cleanly.

In `ModuleBoundaryTest`:
- Parses `feature/auth/build.gradle.kts` and `feature/profile/build.gradle.kts` and asserts neither references `:core:network`, `:core:database`, `:core:security`, `:core:datastore`, or another `:feature:*` module.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd mobile/android && ./gradlew :app:testDevDebugUnitTest`
Expected: FAIL.

- [ ] **Step 3: Implement `:app`**

- Configure `dev` flavor (`applicationIdSuffix = ".dev"`, `ORBIT_API_BASE_URL` read from `local.properties` or fallback `"http://10.0.2.2:3001"`) and `prod` flavor (`"https://orbit-todo.click"`).
- `MainActivity` extends `AppCompatActivity` (required for `AppCompatDelegate.setApplicationLocales` on API 26–32), calls `enableEdgeToEdge()`, and observes `MainViewModel` (`SessionState` + `UserPreferences`) applying `OrbitTheme` and `AppLocaleManager.apply(prefs.language)`.
- `AndroidManifest.xml`: `android:allowBackup="false"`, `android:dataExtractionRules="@xml/data_extraction_rules"`, `android:fullBackupContent="@xml/backup_rules"`, `android:networkSecurityConfig="@xml/network_security_config"`, `android:localeConfig="@xml/locales_config"`, `android:windowSoftInputMode="adjustResize"`.
- `MainShellScreen`: Material 3 `Scaffold` + `NavigationBar` with 5 tabs (`Tasks`, `Calendar`, `AI Chat`, `Stats`, `Settings`), preserving tab state cleanly via `saveState = true` / `restoreState = true`.

- [ ] **Step 4: Run full `:app` tests and APK build**

Run: `cd mobile/android && ./gradlew :app:testDevDebugUnitTest :app:assembleDevDebug :app:assembleProdDebug`
Expected: PASS and `app-dev-debug.apk` + `app-prod-debug.apk` produced.

- [ ] **Step 5: Commit Task 9**

```bash
git add mobile/android/settings.gradle.kts mobile/android/app
git commit -m "feat(android): wire :app composition root, 5-tab shell, flavors, and security configs"
```

---

### Task 10: Local Development Guide, Full Quality Verification & M0 Review Evidence

**Files:**
- Create: `mobile/docs/android/local-development.md`
- Modify: `mobile/docs/README.md` (link `local-development.md` and this plan)
- Create: `mobile/docs/superpowers/reviews/2026-12-31-android-m0-review.md`

**Interfaces:**
- Produces: Complete developer setup & verification documentation and recorded M0 verification evidence.

- [ ] **Step 1: Write `mobile/docs/android/local-development.md` and update `mobile/docs/README.md`**

Document:
- Required JDK 21 & Android SDK 36 (`ANDROID_HOME`).
- Configuring `mobile/android/local.properties` (`sdk.dir`, optional `ORBIT_API_BASE_URL` for physical device LAN IP or `http://127.0.0.1:3001` with `adb reverse tcp:3001 tcp:3001`).
- Starting local Orbit `backend/` (`cd backend && pnpm run dev`).
- Running unit tests, Compose Robolectric UI tests, `ktlintCheck`, `detekt`, `lintDebug`, and building `devDebug` / `prodDebug` APKs.
- Installing and running live E2E checks on an emulator or USB Android device.

- [ ] **Step 2: Run the complete verification pipeline across all Android modules**

Run:
```bash
cd mobile/android && ./gradlew ktlintCheck detekt lintDebug :app:lintDevDebug testDebugUnitTest :app:testDevDebugUnitTest :app:assembleDevDebug :app:assembleProdDebug
```
Expected: Exit code `0` with zero ktlint/detekt/lint errors and all unit & Compose UI tests passing.

- [ ] **Step 3: Check live device/emulator availability and run E2E smoke test if available**

Run: `adb devices`
- If a device or emulator is attached: install `app/build/outputs/apk/dev/debug/app-dev-debug.apk`, configure `adb reverse tcp:3001 tcp:3001` (for USB device), start local backend, exercise Register → Login → Cold Restart Bootstrap → Edit Profile → Change Password (including wrong current password `USER_0003` check) → Logout, and record results.
- If no emulator/device is installed or connected in this environment: explicitly record live device verification as **pending physical device / emulator** in `mobile/docs/superpowers/reviews/2026-12-31-android-m0-review.md` with exact commands for the user to run on their device/Android Studio.

- [ ] **Step 4: Write `mobile/docs/superpowers/reviews/2026-12-31-android-m0-review.md` and commit**

```bash
git add mobile/docs/
git commit -m "docs(android): add local development guide and M0 verification review"
```
