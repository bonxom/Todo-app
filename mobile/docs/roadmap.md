# Orbit Mobile Roadmap

Orbit mobile delivers native clients with full feature parity to Orbit Web (including AI Chat, A2UI v3, external OAuth connectors, and Admin Console), starting with **Native Android** (`mobile/android/`, Kotlin + Jetpack Compose) for Google Play release, followed later by **Native iOS** (`mobile/ios/`, Swift + SwiftUI).

## Guiding Decisions

- **Android stack**: Pure Kotlin + Jetpack Compose (Material 3) in `mobile/android/`.
- **UI baseline**: Orbit V2 Mint light/dark per the [Android UI/UX guide](android/ui-ux.md) and shared [Orbit UI/UX guide](../../docs/design/ui-ux.md); M1.5 aligns the M0/M1 screens to the V2 mobile reference before M2 adds chat surfaces.
- **Publishing target**: Google Play Store (`applicationId = click.orbittodo.android`, `minSdk = 26`, `compileSdk = targetSdk = 36`).
- **Data strategy**: Online-first with Room read-through cache and optimistic UI for personal workspace data; **Admin Console data is strictly in-memory only** and never written to disk.
- **Backend compatibility**: Reuse existing REST + SSE endpoints wherever possible; extend `backend/` only where native mobile platforms require native mechanisms (FCM push notifications in M4, Android App Links OAuth callbacks in M5).

## Android Milestones (M0–M6, including M1.5 alignment)

| Milestone | Scope | Backend Changes | Exit Gate |
| --- | --- | --- | --- |
| **M0 — Foundation & Auth** | Gradle multi-module setup (`:app`, `:core:*`, `:feature:*`), `build-logic/` + `libs.versions.toml`, Orbit V2 Material 3 theme (light/dark) + VI/EN i18n, Tink/Keystore token storage, single-flight JWT refresh & `AUTH_SESSION_REVOKED`, Login/Register/Bootstrap, Profile/Security/Appearance, 5-tab navigation shell + role-gated Admin entry | None | Spec + plan + unit/UI tests + `ktlint`/`detekt`/`lint` + live emulator auth E2E |
| **M1 — Core Workspace** | `:feature:tasks`, `:feature:calendar`, `:feature:categories`, `:feature:projects`, Room read-cache (`:core:database`), optimistic task mutations with rollback, IANA `timeZone` calendar scheduling, task search/filters | None | Full task/category/project/calendar CRUD verified against local backend + offline read-cache tests |
| **M1.5 — V2 UI Alignment** | Native Compose alignment of M0/M1 to V2 Mint light/dark: semantic tokens, glows/grid, translucent-edged surfaces with solid fallback, shared controls and state skeletons, compact header + floating 5-tab IME-aware shell, Dashboard projects rail/search/status/inline create, task detail/editor, parent screens, calendar segmented/grid/agenda, auth, settings/profile. No new product metrics, AI/stats surfaces, or API changes. See [M1.5 spec](superpowers/specs/2027-01-01-android-m1.5-v2-ui-alignment-design.md) and [plan](superpowers/plans/2027-01-01-android-m1.5-v2-ui-alignment.md). | None | Retain M1 behavior; Gradle tests + static analysis; live comparison against V2 web with same disposable data, both themes, EN/VI, physical device evidence in [M1.5 verification](superpowers/reviews/2027-01-01-android-m1.5-v2-ui-alignment-review.md) |
| **M2 — AI Assistant Core** | `:feature:chat`, `:feature:skills`, SSE streaming + `Last-Event-ID` run recovery, Markdown + Mermaid viewer, file/image attachments (picker, upload, preview), suggested replies, docked clarification, personal skills & quota UX | None | Streaming recovery, cancellation, attachment upload, and skill management verified end-to-end |
| **M3 — Native A2UI** | `:feature:a2ui` native Compose renderer for `urn:orbit:a2ui:interactive:v3` (task proposals, slide/list previews, focused editable forms, 9 workspace actions, receipts, truthful retry/error states) | None | Contract parity tests against A2UI v3 fixtures + live chat action verification |
| **M4 — Statistics & Notifications (FCM)** | `:feature:stats` (productivity summaries, charts, heatmaps with canonical semantic colors), `:feature:notifications` (history, mark read, delete all), native **Firebase Cloud Messaging (FCM)** push delivery when app is closed/backgrounded | Extend `backend/src/modules/notifications` to store/revoke FCM device tokens and deliver via FCM alongside existing `web-push` | Background push delivery verified on device/emulator + backend Vitest suites passing |
| **M5 — Integrations, Platform & Admin Console** | `:feature:integrations` (Gmail, Outlook Mail, Microsoft Teams OAuth via Chrome Custom Tabs + Android App Links), announcements/support/entitlements UX, `:feature:admin` + `:core:admin-data` (overview, users, detail, transactional access actions, audit; **in-memory only**, live capability gating) | Extend `/api/integrations` callback to support allowlisted Android App Links return URIs | OAuth round-trip via Custom Tabs + Admin Console capability/revocation & zero-disk-persistence verification |
| **M6 — Release Hardening & Google Play** | R8/ProGuard rules, Baseline Profiles, release signing config, crash/ANR audit, Play Store privacy/data safety alignment, release `.aab` build & internal testing track checklist | None (verify production HTTPS + `assetlinks.json`) | Signed release `.aab` verified on physical Android device & Play Console pre-launch report clean |

## Future iOS Direction

Once Android reaches stable parity, `mobile/ios/` will mirror the same milestone structure using Swift + SwiftUI against the same backend REST, SSE, APNs/FCM, and Universal Links contracts.
