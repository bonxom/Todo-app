# V2 Mobile-Native Responsive UX Implementation Plan

- **Spec:** [2026-11-29-v2-mobile-responsive-ux.md](../specs/2026-11-29-v2-mobile-responsive-ux.md)
- **Branch:** `feat/v2-mobile-responsive-ux`
- **Date:** 2026-11-29

## Ordered Tasks

1. **Write failing unit tests (TDD)**
   - Update `frontend/src/features/v2/test/V2Layout.test.tsx`: assert `V2MobileBottomNav` renders 5 links with `aria-current="page"` and mobile drawer includes quick utilities (`EN/VI`, theme, version switcher).
   - Add pure helper tests in `frontend/src/features/v2/test/mobileCalendarDays.test.ts`: tests for computing the visible 1-day or 3-day slice from a 7-day week around the active day (start edge, middle, end edge).
   - Add mobile Week Detail test in `frontend/src/features/v2/test/CalendarPage.test.tsx` verifying 1-day/3-day mode switching on mobile viewport (`matchMedia("(max-width: 639px)")`).
   - Run Vitest and confirm new tests fail before implementation.

2. **Phase 1: Mobile App Shell, Compact Topbar & Bottom Sheet**
   - Create `frontend/src/features/v2/components/V2MobileBottomNav.tsx` (floating Liquid Glass bottom tab bar `< 1024px`).
   - Update `frontend/src/features/v2/components/V2Topbar.tsx` + `V2Layout.tsx` + `V2AgentChatBubble.tsx`:
     - Hide `.v2-topbar-utilities` below `768px` (render them cleanly inside the mobile drawer above `V2Sidebar`).
     - Hide `.v2-assistant-trigger-label` below `480px` so Topbar fits cleanly on 1 single row even at `320px`.
     - Mount `V2MobileBottomNav` in `V2Layout.tsx` and add bottom clearance on `< 1024px` in `index.css`.
   - Update `frontend/src/features/v2/components/V2Dialog.tsx` + `TaskEditor.tsx` + `index.css`:
     - Bottom Sheet presentation below `768px` with top grab pill, scrollable body, and sticky footer actions in `TaskEditor`.

3. **Phase 2: Dashboard & Calendar Mobile-Native**
   - Update `DashboardSummary.tsx`, `DashboardFocusStrip.tsx`, `DashboardChatNow.tsx`, and `DashboardProjectsRail.tsx` for compact mobile cards, horizontal snap Focus carousel, compact Chat Now strip, and horizontal Projects chip rail.
   - Create `frontend/src/features/v2/calendar/mobileCalendarDays.ts` (`pickMobileVisibleDays(weekDays, activeDayKey, span)`).
   - Update `WeekDetailGrid.tsx` and `CalendarPage.tsx`:
     - Detect compact mobile (`(max-width: 639px)`) via `matchMedia`.
     - Render 7-day tap strip + `1d | 3d` toggle on mobile, defaulting to full-width 1-Day timeline (and full 7-day grid on `>= 640px`).
     - Tighten mobile Calendar toolbar to 2 compact rows.
     - Tighten mobile Month cells (`min-h-[48px]`, `>= 44px` tap buttons) for clean split-view feel with Day Panel below.

4. **Phase 3: Agents & Statistics Mobile Polish**
   - Update `AgentsPage.tsx`: add click-outside backdrop when compact history drawer is open; adjust mobile workspace height above bottom nav.
   - Update `StatisticsActivity.tsx`: auto-scroll heatmap horizontally to the latest month (`scrollLeft = scrollWidth - clientWidth`) on mount when overflowing.
   - Update `StatisticsTrend.tsx`: 2-column compact date-input grid on `< 600px`.
   - Add i18n strings (`en/v2.json`, `vi/v2.json`) for mobile navigation, `1d`/`3d` timeline toggle, and quick drawer controls.

5. **Run unit tests, lint, format, and build**
   - `(cd frontend && pnpm test && pnpm run lint && pnpm run format:check && pnpm run build)`

6. **Playwright E2E + Full Real-User Visual Audit across ALL V2 pages on Mobile**
   - Add `frontend/e2e/v2-mobile-ux.spec.ts` covering `390×844` (Light & Dark, VI), `320×844` (VI), `768×1024`, and `1440×900` across Dashboard, Calendar (1-Day, 3-Day, Month split), Agents (History backdrop), Statistics (Heatmap right-aligned), and Bottom Sheet `TaskEditor`.
   - Run all affected Playwright regression suites (`v2-mobile-ux`, `v2-calendar-redesign`, `v2-workspace-layout`, `v2-topbar-notifications`, `frontend-v2-polish`, `v2-glass-consistency`, `v2-statistics`).
   - Open and inspect EVERY mobile screenshot visually, polish any rough edges, and rerun checks.
