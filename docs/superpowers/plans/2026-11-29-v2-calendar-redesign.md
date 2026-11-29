# V2 Calendar UI/UX Redesign Implementation Plan

- **Spec:** [2026-11-29-v2-calendar-redesign.md](../specs/2026-11-29-v2-calendar-redesign.md)
- **Date:** 2026-11-29

## Ordered Tasks

1. **Create pure smart-scroll & timing utility**
   - File: `frontend/src/features/v2/calendar/weekDetailScroll.ts`
   - Exports:
     - `WORK_START_MINUTE = 8 * 60`
     - `WORK_END_MINUTE = 18 * 60`
     - `DEFAULT_SCROLL_MINUTE = 7 * 60 + 30`
     - `computeSmartScrollMinute({ earliestTaskMinute, nowMinute, isCurrentWeek, visibleMinutes, totalMinutes })`
     - `buildQuickSlotRange(date, rawMinute)` (snaps to 30-min slot, sets +60 min end clamped to `23:59`)

2. **Write failing unit tests (TDD)**
   - File: `frontend/src/features/v2/test/weekDetailScroll.test.ts` (new): tests for default `07:30` anchor, early-morning task pull-up, afternoon/evening current-time adjustment, late-night guard (`02:00` stays at `07:30` when no overnight tasks), viewport clamping, and quick-slot range snapping.
   - File: `frontend/src/features/v2/test/CalendarPage.test.tsx` (update + add):
     - Update pixel expectations from `36px` slot (`1.2px/min`) to `24px` slot (`0.8px/min`).
     - Add tests verifying: unified toolbar structure inside `.v2-calendar-panel`, `48px/h` (`24px` slot) layout, working-hours off-hours bands, current-time indicator on today's column, smart initial scroll (`scrollTop > 0`), Today button re-scroll trigger, compact single-row rendering on short 30-min blocks, and clicking an empty Week Detail slot to open `TaskEditor` pre-filled with slot times.
   - Run `pnpm exec vitest run src/features/v2/test/weekDetailScroll.test.ts src/features/v2/test/CalendarPage.test.tsx` and confirm the new tests fail before implementation.

3. **Implement `weekDetailScroll.ts` and redesign `WeekDetailGrid.tsx` + `CalendarTaskCard.tsx`**
   - Update `WeekDetailGrid.tsx`:
     - `SLOT_HEIGHT = 24` (`48px/hour`, `PIXELS_PER_MINUTE = 0.8`, `TOTAL_HEIGHT = 1152`).
     - Viewport-fitted scroll container (`flex-1 min-h-0 overflow-auto`) replacing `max-h-[560px]`.
     - Differentiated `:00` vs `:30` gridlines and sticky left time gutter hiding `00:00`.
     - Non-interactive `.v2-timeline-off-hours` bands (`00:00–08:00` and `18:00–24:00`) + subtle working-hours boundary markers.
     - Accent-circle Today date badge in sticky day headers + delicate Today column wash.
     - Live current-time indicator line + dot on Today's column + live time pill in gutter (60s interval).
     - Smart auto-scroll on mount, week change, initial task load (when user hasn't scrolled), and `scrollResetNonce` (Today click), with `requestAnimationFrame` safety check.
     - Click-on-empty-slot callback `onCreateAtSlot(date, startMinute, endMinute)` guarded against task clicks / drag / resize.
   - Update `CalendarTaskCard.tsx`:
     - Support `compactTimeline` prop (when block height `<= 32px`) for crisp single-row `Title + Time` display.
     - Refined left status accent border & readable typography for `48px/h` timeline cards.

4. **Implement unified toolbar & viewport-fitted canvas in `CalendarPage.tsx`, `CalendarTimeline.tsx`, `index.css`, and i18n**
   - Consolidate the external `<header>` and internal `.v2-calendar-toolbar` into one clean, balanced toolbar inside `.v2-calendar-panel` for Month/Week (and clean unified sticky header for Timeline).
   - Wire `scrollResetNonce` on `Today` click and `quickSlotRange` state for `TaskEditor` when clicking an empty Week Detail slot.
   - Update `frontend/src/styles/index.css`:
     - Scope tighter `.v2-content-wrapper:has(.v2-calendar)` padding on desktop so the calendar maximizes space without touching other pages.
     - Add `.v2-timeline-off-hours`, `.v2-timeline-now-line`, `.v2-timeline-now-badge`, `.v2-timeline-grid-lines`, and compact timeline card styles with light/dark, reduced-transparency, and forced-colors support.
     - Keep `.v2-calendar-panel` glass material tokens identical to `.v2-workspace-panel`.
   - Add any new user-facing copy (e.g. aria labels / hint text) to both `en/v2.json` and `vi/v2.json`.

5. **Run unit tests, lint, format, and build**
   - `(cd frontend && pnpm test)`
   - `(cd frontend && pnpm run lint)`
   - `(cd frontend && pnpm run format:check)`
   - `(cd frontend && pnpm run build)`

6. **Write & run Playwright E2E verification + real-user visual audit**
   - Add `frontend/e2e/v2-calendar-redesign.spec.ts` covering:
     - Desktop `1440×900` & `1280×800` (Light & Dark, EN & VI): unified toolbar, Week Detail height > 660px, `48px/h` slot geometry, working-hours shading, smart auto-scroll (`scrollTop > 0`, not at `00:00`, adapts to evening time and early tasks), live Now line, click empty slot → `TaskEditor` prefilled, Month view spaciousness, docked Assistant chat compatibility.
     - Mobile `390×844` & `320×844` + Tablet `768×1024`: no horizontal overflow, sticky gutter, touch targets `>= 44px`, Vietnamese labels intact.
   - Run existing regression Playwright suites:
     - `v2-calendar-redesign.spec.ts`
     - `v2-calendar-timeline.spec.ts`
     - `v2-glass-consistency.spec.ts`
     - `v2-workspace-layout.spec.ts`
     - `frontend-v2-polish.spec.ts`
   - Capture screenshots of Month, Week Detail (Light & Dark, Desktop & Mobile, Docked Chat, Day Panel, Slot Quick-Create) and inspect every screenshot visually as a real user; polish any imperfections until proud.

7. **Final baseline checks**
   - `(cd frontend && pnpm test && pnpm run lint && pnpm run format:check && pnpm run build)`
   - `(cd backend && pnpm run build)` (confirm repo baseline remains green; no backend files touched)
