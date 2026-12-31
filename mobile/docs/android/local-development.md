# Orbit Android Local Development Guide

Guide for setting up, building, testing, and running the native Android app under `mobile/android/`.

## 1. Prerequisites

- **JDK 21** (compiles Java/Kotlin bytecode targeting JVM 17)
- **Android SDK** with `platforms;android-36` and `build-tools;36.0.0` (minimum supported runtime `minSdk = 26`, `targetSdk = 36`)
- **`ANDROID_HOME`** pointing to your Android SDK directory (e.g. `/home/<user>/Android/Sdk`)
- **Gradle Wrapper**: included in `mobile/android/gradlew` (Gradle `8.11.1`) — do not rely on a globally installed Gradle
- *(Optional for live testing)* Android Emulator AVD or physical Android device with USB debugging (`adb`)

## 2. Configure `local.properties`

`mobile/android/local.properties` is gitignored. Create it with your local SDK path and optional backend URL override for the `dev` flavor:

```properties
sdk.dir=/home/<user>/Android/Sdk
# Optional: override the dev flavor API base URL (default: http://10.0.2.2:3001)
# Match the PORT configured in backend/.env (for example 3001 or 4000).
# Use http://127.0.0.1:<PORT> with `adb reverse tcp:<PORT> tcp:<PORT>` on a USB device,
# or your machine LAN IP (e.g. http://192.168.1.10:<PORT>).
ORBIT_API_BASE_URL=http://10.0.2.2:3001
```

## 3. Build Flavors

| Flavor | Application ID | Default `API_BASE_URL` | Cleartext HTTP |
| --- | --- | --- | --- |
| `dev` | `click.orbittodo.android.dev` | `http://10.0.2.2:3001` (or `ORBIT_API_BASE_URL`) | Allowed (`src/dev/res/xml/network_security_config.xml`) |
| `prod` | `click.orbittodo.android` | `https://orbit-todo.click` | Denied (`src/main/res/xml/network_security_config.xml`) |

`dev` and `prod` can be installed side by side on the same device.

## 4. Start the Local Orbit Backend

From the repository root:

```bash
cd backend
pnpm run dev
```

Verify it is reachable on `http://127.0.0.1:3001/healthz` before launching the app.

## 5. Gradle Commands (run from `mobile/android/`)

| Purpose | Command |
| --- | --- |
| Full M0 baseline (ktlint, detekt, lint, tests, both APKs) | `./gradlew ktlintCheck detekt :core:model:test :core:common:test lintDebug :app:lintDevDebug testDebugUnitTest :app:testDevDebugUnitTest :app:assembleDevDebug :app:assembleProdDebug` |
| Auto-format Kotlin files | `./gradlew ktlintFormat` |
| Pure JVM module tests | `./gradlew :core:model:test :core:common:test` |
| Android unit & Robolectric Compose UI tests | `./gradlew testDebugUnitTest :app:testDevDebugUnitTest` |
| Focused module check | `./gradlew :core:network:testDebugUnitTest :core:network:ktlintCheck :core:network:detekt` |
| Build debug APKs | `./gradlew :app:assembleDevDebug :app:assembleProdDebug` |

Built APK paths:
- `mobile/android/app/build/outputs/apk/dev/debug/app-dev-debug.apk`
- `mobile/android/app/build/outputs/apk/prod/debug/app-prod-debug.apk`

## 6. Run on Emulator or Physical Device

### Android Emulator
1. Ensure `ORBIT_API_BASE_URL` is unset or set to `http://10.0.2.2:3001`.
2. Start your AVD and confirm it appears in `adb devices`.
3. Install and launch:
   ```bash
   adb install -r mobile/android/app/build/outputs/apk/dev/debug/app-dev-debug.apk
   adb shell am start -n click.orbittodo.android.dev/click.orbittodo.android.MainActivity
   ```

### Physical Android Device (USB)
1. Check `PORT` in `backend/.env` (e.g. `3001` or `4000`). Set `ORBIT_API_BASE_URL=http://127.0.0.1:<PORT>` in `mobile/android/local.properties` and rebuild `:app:assembleDevDebug`.
2. Forward that port over USB:
   ```bash
   adb reverse tcp:<PORT> tcp:<PORT>
   adb install -r mobile/android/app/build/outputs/apk/dev/debug/app-dev-debug.apk
   adb shell am start -n click.orbittodo.android.dev/click.orbittodo.android.MainActivity
   ```

## 7. Security & Architecture Reminders

- `android:allowBackup="false"` and explicit `backup_rules.xml` / `data_extraction_rules.xml` block token/cache backup.
- `Authorization` headers and `/api/auth` + `/api/admin` bodies are redacted by `SensitiveLogRedactor` in `dev` builds and disabled completely in `prod`.
- `:feature:*` modules must never depend on `:core:network`, `:core:database`, `:core:security`, `:core:datastore`, or sibling `:feature:*` modules (enforced by `ModuleBoundaryTest`).
