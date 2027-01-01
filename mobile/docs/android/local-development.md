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
# Use http://127.0.0.1:<PORT> with `adb -s <SERIAL> reverse tcp:<PORT> tcp:<PORT>` on a USB device,
# or your machine LAN IP (e.g. http://192.168.1.10:<PORT>).
ORBIT_API_BASE_URL=http://10.0.2.2:3001
```

## 3. Build Flavors

| Flavor | Application ID | Default `API_BASE_URL` | Cleartext HTTP |
| --- | --- | --- | --- |
| `dev` | `click.orbittodo.android.dev` | `http://10.0.2.2:3001` (or `ORBIT_API_BASE_URL`) | Allowed (`src/dev/res/xml/network_security_config.xml`) |
| `prod` | `click.orbittodo.android` | `https://orbit-todo.click` | Denied (`src/main/res/xml/network_security_config.xml`) |

`dev` and `prod` can be installed side by side on the same device. The workspace cache uses `orbit.db` schema v2; `MIGRATION_1_2` is registered without destructive fallback.

## 4. Start the Local Orbit Backend

From the repository root:

```bash
cd backend
pnpm run dev
```

`backend/.env` sets `PORT=4000` in the current checkout (other environments may use `3001`). Verify the backend is reachable before launching the app:

```bash
curl -fsS http://127.0.0.1:4000/healthz
```

Use a disposable test account and backend data for live M1 checks.

## 5. Gradle Commands (run from `mobile/android/`)

| Purpose | Command |
| --- | --- |
| Full M0 baseline (ktlint, detekt, lint, tests, both APKs) | `./gradlew ktlintCheck detekt :core:model:test :core:common:test lintDebug :app:lintDevDebug testDebugUnitTest :app:testDevDebugUnitTest :app:assembleDevDebug :app:assembleProdDebug` |
| Full M1 baseline (JVM and Android unit/Compose tests, static analysis, both APKs) | `./gradlew ktlintCheck detekt :core:model:test :core:common:test lintDebug :app:lintDevDebug testDebugUnitTest :app:testDevDebugUnitTest :app:assembleDevDebug :app:assembleProdDebug` |
| Auto-format Kotlin files | `./gradlew ktlintFormat` |
| Pure JVM module tests | `./gradlew :core:model:test :core:common:test` |
| Android unit & Robolectric Compose UI tests | `./gradlew testDebugUnitTest :app:testDevDebugUnitTest` |
| Cache/session/data layer | `./gradlew :core:database:testDebugUnitTest :core:data:testDebugUnitTest :core:network:testDebugUnitTest` |
| Tasks feature | `./gradlew :feature:tasks:testDebugUnitTest` |
| Calendar feature | `./gradlew :feature:calendar:testDebugUnitTest` |
| Categories / Projects features | `./gradlew :feature:categories:testDebugUnitTest :feature:projects:testDebugUnitTest` |
| Workspace features together | `./gradlew :feature:tasks:testDebugUnitTest :feature:calendar:testDebugUnitTest :feature:categories:testDebugUnitTest :feature:projects:testDebugUnitTest` |
| Focused module check | `./gradlew :core:network:testDebugUnitTest :core:network:ktlintCheck :core:network:detekt` |
| App shell/module-boundary tests | `./gradlew :app:testDevDebugUnitTest` |
| Build debug APKs | `./gradlew :app:assembleDevDebug :app:assembleProdDebug` |

Built APK paths:
- `mobile/android/app/build/outputs/apk/dev/debug/app-dev-debug.apk`
- `mobile/android/app/build/outputs/apk/prod/debug/app-prod-debug.apk`

## 6. Run on Emulator or Physical Device

Run the `adb` commands from the repository root so the `mobile/android/…` APK paths resolve. List attached targets and select a serial for every command:

```bash
adb devices
```

Replace `<SERIAL>` with the target serial returned above (for example `emulator-5554` or a USB device serial). Always pass `-s <SERIAL>` to `adb` commands; with more than one target attached, omitting it is ambiguous.

### Android Emulator

1. Ensure `ORBIT_API_BASE_URL` is unset or set to `http://10.0.2.2:3001` (or the emulator-reachable host URL for your backend port), then rebuild `:app:assembleDevDebug` if you changed it.
2. Start your AVD and confirm its serial appears in `adb devices`.
3. Install and launch:
   ```bash
   adb -s <SERIAL> install -r mobile/android/app/build/outputs/apk/dev/debug/app-dev-debug.apk
   adb -s <SERIAL> shell am start -n click.orbittodo.android.dev/click.orbittodo.android.MainActivity
   ```

### Physical Android Device (USB)

1. Check `PORT` in `backend/.env` (for example `3001` or `4000`). Set `ORBIT_API_BASE_URL=http://127.0.0.1:<PORT>` in `mobile/android/local.properties` and rebuild `:app:assembleDevDebug`.
2. Forward that port over USB and install/launch:
   ```bash
   adb -s <SERIAL> reverse tcp:<PORT> tcp:<PORT>
   adb -s <SERIAL> install -r mobile/android/app/build/outputs/apk/dev/debug/app-dev-debug.apk
   adb -s <SERIAL> shell am start -n click.orbittodo.android.dev/click.orbittodo.android.MainActivity
   ```
3. Optional: while the dev app is running, count matching log lines without printing header values:
   ```bash
   pid=$(adb -s <SERIAL> shell pidof -s click.orbittodo.android.dev) &&
     adb -s <SERIAL> logcat -d --pid="$pid" | grep -cE 'FATAL EXCEPTION|AndroidRuntime|Bearer '
   ```

## 7. Live M1 Workspace Checks

These are the implemented surfaces to exercise against the local backend on a signed-in account. Use a disposable account and note exact outcomes; do not treat the M1 spec or plan as verification evidence.

### Tasks and shared task editor

- Open **Tasks** (replaces the M1 placeholder). Search (submit from IME), switch status chips, switch project/standalone chips, clear filters, create a task, load more, and retry failed pages.
- Create/edit a task from Tasks, Calendar day prefill, a project, or a category. Verify title/description/priority validation, optional category/project, optional start/due (including due-only and unscheduled), explicit field clearing, dirty-form discard confirmation, and no duplicate submit while saving.
- Open a task from Tasks or Calendar; verify shared detail fields and allowed transitions: pending → **Start**; in-progress → **Finish** or **Give up**; completed/given-up → **Restore**. Confirm delete requires the dialog. Seed a pending task in the local database/API if needed to exercise Start.
- Verify an offline established session still displays cached Tasks/Calendar/Categories/Projects with stale/last-sync notices while edit/create/delete/status/reschedule controls are disabled. A cold offline launch should remain on Bootstrap with Retry/Sign Out.

### Categories and Projects

- Tasks → Manage → Categories: list, create, open detail, edit, delete, and load linked tasks. Verify `Uncategorized` is protected, duplicate names show inline errors, and deleting another category leaves its tasks present (reassigned to the default or null).
- Tasks → Manage → Projects: list, create with `#RRGGBB` color, open detail, edit, complete/reopen, delete, and load linked tasks. Verify completion eligibility comes from the server summary; deletion unlinks tasks instead of deleting them, and completed projects are excluded for new task assignments but an existing link remains.

### Calendar

- Open **Calendar** (replaces the M1 placeholder). Exercise Month, Week, and Timeline, previous/next period, Today, day selection, create-for-day, and opening the shared task detail/editor.
- Move/reschedule a scheduled task with the move sheet and confirm the destination day and shared Tasks view agree. Check month/year boundaries, `Asia/Ho_Chi_Minh` and `America/New_York` DST days, due-only moves, tasks beyond 100 rows, and failed later pages preserve the prior snapshot and show incomplete coverage rather than zero tasks. Resizing/clearing times uses the task editor’s explicit date/time pickers; nonexistent local times show a correction prompt.

### Language, state, and cache checks

- Switch **Settings → Language** between System, English, and Tiếng Việt; verify Tasks, Calendar, Categories, Projects, navigation, validation, and offline notices update live and survive logout.
- Check loading, empty, no-match, error/retry, stale-cache, pending save, and offline states instead of conflating them with zero tasks.
- Log out, sign in as another disposable account, then sign back in; verify the first account’s Tasks/Calendar/Categories/Projects do not reappear. A cold restart while online may reuse only the same authenticated owner’s cache; a cold offline restart must not infer identity from Room.
- Upgrade an existing M0 install with a v1 `orbit.db` fixture if needed; verify existing `sync_metadata` survives `MIGRATION_1_2` and the app opens without destructive reset.

## 8. Limitations (M1)

- Workspace data is personal and online-first. Offline support is read-only cache browsing; there is **no offline write queue, background sync, recurring events, multi-client realtime guarantee, chat/A2UI, statistics, notifications, integrations, or Admin Console**.
- AI Chat, Stats, and Admin Console tabs/routes are still milestone placeholders (M2/M4/M5).
- M1 does not add backend endpoints; it uses existing authenticated `/api/tasks`, `/api/categories`, and `/api/projects` contracts.
- Live verification requires a reachable local backend and a signed-in test account. Automated tests use JVM, MockWebServer, Room/Robolectric, and Compose; passing them does not by itself prove live backend behavior.

## 9. Security & Architecture Reminders

- `android:allowBackup="false"` and explicit `backup_rules.xml` / `data_extraction_rules.xml` block token/cache backup.
- `Authorization` headers, `/api/auth` + `/api/admin` bodies, and workspace request bodies/search values are redacted by `SensitiveLogRedactor` in `dev` builds and disabled completely in `prod`.
- `:feature:*` modules must never depend on `:core:network`, `:core:database`, `:core:security`, `:core:datastore`, or sibling `:feature:*` modules (enforced by `ModuleBoundaryTest`).
- Workspace cache rows, observations, reads, optimistic overlays, and writes are scoped to `(ownerId, sessionRevision)`. Logout, self-delete, and terminal revocation clear Room/overlays through `SessionCacheCleaner`; cleanup failure blocks cache reuse and new authentication until it succeeds.
