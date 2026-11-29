# V2 Mobile-Native Responsive UX Spec

- **Date:** 2026-11-29
- **Branch:** `feat/v2-mobile-responsive-ux`
- **Scope:** All Orbit V2 routes (`/v2/dashboard`, `/v2/calendar`, `/v2/agents`, `/v2/statistics`, `/v2/settings`, `/v2/notifications`) on mobile and tablet viewports (`320px–1023px`), with zero regressions on desktop (`1024px–1440px`).

## 1. Problem Statement

While V2 pages avoid horizontal overflow on mobile, they currently behave like shrunken desktop layouts:
1. **Topbar bloat & distant navigation:** On `< 768px`, `V2Topbar` wraps 5–6 buttons (`Menu`, `EN`, `Theme`, `V1`, `Assistant`, `Notifications`) across two rows (`~115–125px`), and primary navigation is buried inside a top-left hamburger modal instead of being reachable in the thumb zone.
2. **Center-screen modals on small viewports:** `V2Dialog` floats centered with a top-right close button and non-sticky form actions, making mobile task editing and detail inspection awkward when the virtual keyboard is open.
3. **Excessive vertical scroll on Dashboard:** Mobile users must scroll through ~1,200px of vertically stacked Summary cards, 3 Focus cards, Chat Now block, and vertical Projects Rail before reaching the actual Task list.
4. **Crowded mobile Calendar:** On `< 640px`, the Calendar toolbar stacks into 4–5 rows (~210px) and Week Detail forces horizontal scrolling across 7 narrow columns (`740px` min-width).
5. **Agents & Statistics mobile friction:** The Agents history drawer lacks a tap-outside backdrop on compact screens; the 365-day Statistics heatmap opens scrolled to 12 months ago instead of the current month.

## 2. Goals & Expected Behavior

### Phase 1 — Mobile App Shell & Bottom Sheet
1. **Liquid Glass Bottom Navigation Bar (`V2MobileBottomNav`):**
   - Visible below `1024px` (`lg:hidden`), fixed cleanly at the bottom with `env(safe-area-inset-bottom)` padding and frosted glass styling matching Orbit V2.
   - Contains 5 thumb-zone destinations (`Dashboard`, `Calendar`, `Agents`, `Statistics`, `Settings`), each with `>= 44×44px` touch target, Lucide icon, short localized label, and `aria-current="page"` + accent styling for the active route.
   - `.v2-content-wrapper` reserves bottom padding (`pb-[96px]`) below `1024px` so content and footers never hide underneath.
2. **Single-Row Compact Mobile Topbar (`< 768px`):**
   - Keep `Open navigation menu` (`44×44`), compact page title + date, `Open assistant` (`44×44`, icon-only below `480px` while keeping `aria-label`), and `NotificationBell` (`44×44`) cleanly on **one single row (`<= 68px`)** even at `320px`.
   - Hide `.v2-topbar-utilities` (`EN/VI`, `Theme`, `V1` switcher) from the topbar below `768px` and surface those exact controls in a dedicated Quick Preferences bar inside the mobile navigation drawer (`V2Dialog`).
3. **`V2Dialog` Mobile Bottom Sheet (`< 768px`):**
   - Below `768px`, anchor `V2Dialog` to the bottom of the viewport (`items-end p-0`), full width with `rounded-t-[24px] rounded-b-none`, subtle top grab handle, `max-h-[90dvh]`, and scrollable inner content (`overflow-y-auto`).
   - In `TaskEditor`, pin `.v2-form-actions` (`Cancel / Save`) sticky at the bottom of the dialog on mobile so primary submit actions stay reachable.

### Phase 2 — Dashboard & Calendar Mobile-Native
1. **Dashboard Mobile Density (`< 768px`):**
   - `DashboardSummary`: compact 2×2 metric cards on mobile (`< 640px` hides verbose sub-captions while retaining metric label, big number, badge, and progress bar).
   - `DashboardFocusStrip`: below `768px`, render the 3 focus buckets as a **horizontal snap carousel** (`flex overflow-x-auto snap-x snap-mandatory`, each card `min-w-[82%] sm:min-w-[68%] snap-start`), cutting height from ~420px to ~150px.
   - `DashboardChatNow`: below `640px`, hide verbose subtitle and render starter prompt pills as a compact single-row horizontal scroll strip.
   - `DashboardProjectsRail`: below `768px`, switch from a tall vertical project list to a sleek **horizontal scrollable project chip rail** (`[All projects (N)] [● Project 3/5] ... [+ Add]`) directly above the Tasks panel.
2. **Calendar Mobile Toolbar & 1-Day / 3-Day Timeline (`< 640px`):**
   - Compress Calendar toolbar on `< 640px` into **2 crisp rows** (`~86px` total):
     - Row 1: compact `[<]` `periodLabel` `[>]` + `Today` + `+ New task` (compact icon+label or concise CTA).
     - Row 2: View switcher (`Week | Month | Timeline`) + compact icon-only (with accessible `aria-label`) `Detail | Agenda` toggle in Week mode.
   - In `WeekDetailGrid` on `< 640px`:
     - Show a **7-day horizontal tap strip (`CN..T7`)** at the top of the grid to pick the focused day (`selectedMobileDay`, defaulting to Today if in the week or first day of week) plus a compact **`1d | 3d`** switcher pill (default **`1d`**!).
     - In `1d` mode, render 1 full-width day column beside the `52px` time gutter (zero horizontal scroll, full readable task titles, working-hours shading, Now line, tap empty slot to create).
     - In `3d` mode, render 3 contiguous days around the focused day fitting cleanly in `100%` width without horizontal scrolling.
     - On `>= 640px`, render the full 7-day grid unchanged.
   - In Month view on `< 640px`, tighten cell height (`min-h-[48px]`, preserving `>= 44px` full-cell touch targets) so the selected day's task panel sits immediately visible below the compact month grid.

### Phase 3 — Agents & Statistics Mobile Polish
1. **Agents Mobile Drawer Backdrop & Height:**
   - When `compact && showHistory` on `AgentsPage`, render a translucent click-outside backdrop behind `#v2-agents-history` so tapping anywhere outside closes the history drawer cleanly.
   - Size the mobile Agents workspace height cleanly above the bottom navigation bar without double scrolling.
2. **Statistics Mobile Ergonomics:**
   - `StatisticsActivity`: automatically scroll the 365-day heatmap container horizontally to the **rightmost edge (current month)** on mount when `scrollWidth > clientWidth`.
   - `StatisticsTrend`: arrange custom `From / To` date inputs in a crisp 2-column grid (`grid-cols-2 gap-2 w-full`) on `< 600px` with stacked compact labels so controls stay neat and the chart appears quickly.

## 3. Non-Goals

- No backend API changes.
- No changes to desktop (`>= 1024px`) navigation architecture (hover-expandable sidebar stays intact).
- No changes to V1 routes.

## 4. Acceptance Criteria

1. `V2MobileBottomNav` renders below `1024px` with 5 accessible links (`>= 44px` touch targets, active `aria-current="page"`) and is hidden at `>= 1024px`.
2. On `320px` and `390px`, `.v2-topbar` fits on **1 row (`<= 76px` height)** with zero overlapping or clipped buttons, all visible buttons `>= 44px` tall, and utilities (`EN/VI`, `Theme`, `V1`) accessible inside the mobile drawer.
3. On `< 768px`, `V2Dialog` docks as a Bottom Sheet anchored at the bottom edge of the viewport with zero horizontal overflow.
4. On `390px` Dashboard, `DashboardFocusStrip` and `DashboardProjectsRail` use horizontal scrolling strips, cutting vertical height above Tasks dramatically without page overflow.
5. On `390px` Calendar Week Detail, mobile defaults to full-width **1-Day** timeline with a 7-day tap strip + `1d | 3d` toggle and zero horizontal grid scroll; switching to `3d` displays 3 columns cleanly; desktop (`>= 640px`) continues rendering 7 columns.
6. On `390px` Agents, opening History shows a click-outside backdrop that closes the drawer when tapped.
7. On `390px` Statistics, the 365-day heatmap starts scrolled to the most recent month on the right.
8. Zero horizontal document overflow (`scrollWidth <= innerWidth`) across all 5 V2 routes at `320px`, `390px`, `768px`, `1024px`, and `1440px` in Light & Dark themes and EN & VI locales.
9. All existing Vitest + Playwright regression suites pass alongside new mobile UX tests.
