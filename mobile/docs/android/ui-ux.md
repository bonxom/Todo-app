# Orbit Android UI/UX Guide

Read this before changing a Compose screen, shared control, theme token, or navigation shell in `mobile/android/`. It translates the [Orbit UI/UX guide](../../../docs/design/ui-ux.md) V2 Mint rules to native Compose and names the source files that own each rule. The Android client applies the V2 visual system to M0/M1 screens in the M1.5 alignment pass before M2 adds chat surfaces.

## 1. Visual baseline

**Before adding or changing any Android screen**, read the corresponding Web V2 source at its mobile breakpoint. Desktop layouts, screenshots and palette tokens alone are not sufficient. Start with [V2MobileBottomNav.tsx](../../../frontend/src/features/v2/components/V2MobileBottomNav.tsx) for shell navigation, [DashboardPage.tsx](../../../frontend/src/features/v2/pages/DashboardPage.tsx) and [TaskToolbar.tsx](../../../frontend/src/features/v2/components/TaskToolbar.tsx) for task grouping and controls, and [CalendarPage.tsx](../../../frontend/src/features/v2/pages/CalendarPage.tsx) for calendar layout. Follow the relevant page’s responsive components and styles. Document each intentional difference and its rationale in the milestone review (for example, native interaction, accessibility, or milestone scope).

| Area | Android owner | Rule |
| --- | --- | --- |
| Semantic colors | [`OrbitColors.kt`](../../android/core/designsystem/src/main/kotlin/click/orbittodo/android/core/designsystem/theme/OrbitColors.kt) | V2 Mint light/dark values only. `MaterialTheme.colorScheme` for canvas, ink, muted, accent, containers, and error; `OrbitTheme.semanticColors` for task status and `danger`. Never add raw feature `Color(0x…)` values. |
| Typography | [`OrbitTypography.kt`](../../android/core/designsystem/src/main/kotlin/click/orbittodo/android/core/designsystem/theme/OrbitTypography.kt) | System sans stack (`FontFamily.SansSerif`), matching `--v2-font-body` and the heading stack in [v2-palettes.css](../../../frontend/src/styles/v2-palettes.css). Use the Material theme styles: `headlineMedium` for page identity, `titleLarge` for screen titles, `titleMedium` for row titles, `bodyMedium` for metadata, `labelLarge`/`labelMedium` for controls and pills. Do not bundle a display font or hardcode `sp` sizes in features. |
| Canvas | [`MainActivity.kt`](../../android/app/src/main/kotlin/click/orbittodo/android/MainActivity.kt), [`OrbitTheme.kt`](../../android/core/designsystem/src/main/kotlin/click/orbittodo/android/core/designsystem/theme/OrbitTheme.kt) | Light canvas `#E7EFEF`, dark `#0C2233`, with the V2 radial glows and fine grid from `.v2-app` in [index.css](../../../frontend/src/styles/index.css), drawn once by the theme backdrop behind scrolling content and never animated. |
| Surfaces | [`OrbitComponents.kt`](../../android/core/designsystem/src/main/kotlin/click/orbittodo/android/core/designsystem/component/OrbitComponents.kt) | Translucent `glassFill`/`shellFill` with subtle edge highlight and hairline dividers where text stays legible, falling back to solid `surfaceCard` when transparency is reduced or unsupported. Group related content in one panel with dividers rather than stacking separate cards. Use the radius tokens defined in the [M1.5 spec](../superpowers/specs/2027-01-01-android-m1.5-v2-ui-alignment-design.md); features must not declare their own `RoundedCornerShape` constants. |
| Status | [`WorkspaceLabels.kt`](../../android/core/ui/src/main/kotlin/click/orbittodo/android/core/ui/workspace/WorkspaceLabels.kt), [`WorkspaceState.kt`](../../android/core/ui/src/main/kotlin/click/orbittodo/android/core/ui/workspace/WorkspaceState.kt) | Pending neutral, in-progress blue, completed green, given-up amber, error red, via `TaskStatus.statusColor()` and `OrbitTheme.semanticColors`. Always pair color with a label or icon; never rely on color alone. |
| Icons | `:core:designsystem` `OrbitIcons` (curated Lucide vector set per the [M1.5 spec](../superpowers/specs/2027-01-01-android-m1.5-v2-ui-alignment-design.md)) | Use one consistent stroke-based icon set at row/tab and action sizes; do not mix Material Filled/TwoTone silhouettes or add an icon dependency. Keep decorative icons `contentDescription = null`; icon-only actions take a localized name. |

## 2. Shared controls and states

Reuse the `:core:designsystem` components and `:core:ui` state views; do not fork local variants.

- **Controls**: `OrbitPrimaryButton`, `OrbitSecondaryButton`, `OrbitDangerButton`, `OrbitTextField`, `OrbitStatusBanner`, `OrbitSurfaceCard`/glass panels, segmented controls, select fields, status pills, and progress bars from the [M1.5 spec](../superpowers/specs/2027-01-01-android-m1.5-v2-ui-alignment-design.md). Primary actions use the accent treatment; secondary actions stay quiet; destructive actions use `danger` and confirmation. Loading and disabled states remain visible and block duplicate submits.
- **State skeletons**: `OrbitFullScreenLoading`, `OrbitFullScreenError`, `OrbitMilestonePlaceholder`, and shared workspace states for initial loading (layout-preserving skeletons), empty/create, filtered no-matches/reset, error/retry, loading more, stale cache with last sync, and offline. Distinguish all of them; never render a failed or partial fetch as empty. Keep usable content visible during refresh.
- **Inputs and dialogs**: errors sit with the failing field or action, drafts survive failed submits and rotation, and pending saves show progress. Dialogs keep focus and preserve M1 validation, Back, and discard-confirmation behavior.

## 3. Shell and navigation

[`MainShellScreen.kt`](../../android/app/src/main/kotlin/click/orbittodo/android/navigation/MainShellScreen.kt) owns the authenticated shell.

- A compact top header carries page identity without a desktop sidebar; keep a semantic heading for accessibility.
- Keep the five destinations (Tasks, Calendar, AI Chat, Stats, Settings) in a floating bottom tab bar inset from the screen edges and navigation bar, with translucent fill, edge highlight, selected accent tint/weight, 48 dp minimum target and localized labels.
- Hide the floating bar while the IME is open so it does not cover fields or the primary action; every form screen adds `imePadding()` and keeps its save action reachable when scrolling.
- Detail, editor, and parent routes hide the tab bar and expose Back. Keep theme and language in Appearance, sign out in the Settings danger zone, and the app version in the footer.
- Admin Console remains role-gated by `user.role == ADMIN`; no M1.5 change to routes, arguments, or entry points.

## 4. Screens

| Surface | Source | Layout rules |
| --- | --- | --- |
| Dashboard (Tasks tab) | [`TasksScreen.kt`](../../android/feature/tasks/src/main/kotlin/click/orbittodo/android/feature/tasks/TasksScreen.kt) | Horizontal projects rail (All projects + project chips with colour dot and counts from server summaries only), then one grouped panel holding the title, search, status selector and inline create action, followed by task rows with status icon/label, priority and due metadata and dividers. Do not add fabricated summary metrics, AI blocks, or statistics. |
| Task detail and editor | [`TaskDetailScreen.kt`](../../android/feature/tasks/src/main/kotlin/click/orbittodo/android/feature/tasks/TaskDetailScreen.kt), [`TaskEditorScreen.kt`](../../android/feature/tasks/src/main/kotlin/click/orbittodo/android/feature/tasks/TaskEditorScreen.kt) | Compact stacked fields in grouped sections; actions (status transitions, edit, delete) reachable on narrow widths and with the IME. Preserve M1 transitions and offline write disabling. |
| Parent screens | [`CategoriesScreen.kt`](../../android/feature/categories/src/main/kotlin/click/orbittodo/android/feature/categories/CategoriesScreen.kt), [`ProjectsScreen.kt`](../../android/feature/projects/src/main/kotlin/click/orbittodo/android/feature/projects/ProjectsScreen.kt) | List → detail with the same panel, divider, and action hierarchy. Keep summary counts, protected Uncategorized, and delete semantics unchanged. |
| Calendar | [`CalendarScreen.kt`](../../android/feature/calendar/src/main/kotlin/click/orbittodo/android/feature/calendar/CalendarScreen.kt), [`CalendarAgenda.kt`](../../android/feature/calendar/src/main/kotlin/click/orbittodo/android/feature/calendar/CalendarAgenda.kt) | Compact header with period navigation and Today, a segmented Month/Week/Timeline control, then the grid/timeline and selected-day agenda in grouped panels. Selected dates and counts stay accessible; grid keeps its horizontal reach on narrow widths. |
| Auth | [`LoginScreen.kt`](../../android/feature/auth/src/main/kotlin/click/orbittodo/android/feature/auth/login/LoginScreen.kt), `RegisterScreen.kt`, `BootstrapScreen.kt` | Centered card on the V2 canvas with brand identity, shared fields/buttons, and banners that wrap. Keep scroll, IME, and Back behavior. |
| Settings and profile | [`SettingsScreen.kt`](../../android/feature/profile/src/main/kotlin/click/orbittodo/android/feature/profile/settings/SettingsScreen.kt) and sibling screens | Grouped sections with a compact profile header, appearance controls, account actions, and dividers. Keep role gating and self-delete confirmation. |

## 5. Responsive and accessibility rules

- Minimum interactive target 48×48 dp; icon-only actions need a localized `contentDescription`. Let controls grow with font scale. On narrow screens, scroll the tab strip or the calendar grid with its weekday header horizontally rather than shrinking targets.
- Support English and Vietnamese resource parity (`values/`, `values-vi/`) in every affected module. Test `320 dp` width and enlarged font scale; labels wrap rather than clip and primary actions remain reachable.
- Text contrast targets 4.5:1 normal, 3:1 large, measured against the composited surface in light and dark. Focus, selected, and disabled states stay distinguishable without colour alone.
- Back navigation, scroll position, draft retention, refresh/load-more, and offline/stale notices must match M1 behavior; no M1.5 API, schema, or session changes.

## 6. Evidence expectations

Visual work is complete only when code, automated checks, and live comparison support it:

- Compose/Robolectric tests cover theme tokens, shared component geometry and state views, plus existing feature behavior for every screen touched.
- Live checks run the dev APK against a disposable local backend on a physical device or emulator, exercised in both themes and EN/VI at phone and narrow widths, and compared side by side with the V2 web reference (390×844) using the same disposable account data.
- Record the exact commands, device, routes/screens, states, themes, locales, and side-by-side comparison in the milestone review. Planning and screenshots without execution are not verification.

## 7. Milestone order

M1.5 ([spec](../superpowers/specs/2027-01-01-android-m1.5-v2-ui-alignment-design.md), [plan](../superpowers/plans/2027-01-01-android-m1.5-v2-ui-alignment.md)) precedes **M2 — AI Assistant Core** in the [roadmap](../roadmap.md). M2 chat, A2UI, stats, notifications, integrations, and Admin surfaces extend these rules; they do not replace them.
