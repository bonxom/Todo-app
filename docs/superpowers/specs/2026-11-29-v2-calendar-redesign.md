# V2 Calendar UI/UX Redesign Spec

- **Date:** 2026-11-29
- **Route:** `/v2/calendar`
- **Owner:** Frontend V2 Workspace (`frontend/src/features/v2/`)

## 1. Problem Statement

The current `/v2/calendar` workspace suffers from three core usability and visual density issues:

1. **Cramped viewport budget:** Two stacked toolbars (an external right-aligned action header above `.v2-calendar-panel` plus an internal `.v2-calendar-toolbar`) eat ~240px of vertical height before the calendar grid begins. Worse, `WeekDetailGrid` hard-codes `max-h-[560px]`, locking the timeline inside a small scroll box even on tall desktop monitors and causing nested scrollbars.
2. **Oversized hourly spacing in Week Detail:** `SLOT_HEIGHT = 36px` per 30-minute slot (`72px/hour`) shows barely ~7 hours in the 560px viewport, making it impossible to scan a full workday without constant scrolling. Hour (`:00`) and half-hour (`:30`) gridlines also share identical visual weight.
3. **Weak initial time orientation:** The 24-hour grid gives equal visual treatment to overnight hours (`00:00–08:00`) and working hours (`08:00–18:00`), relies on a one-shot mount-only scroll (`START_SCROLL_MINUTE = 8 * 60`) that does not adjust to current time, early tasks, header height, or week navigation, and lacks a live current-time ("Now") indicator.

## 2. Goals & Expected Behavior

### 2.1 Unified Single-Row Toolbar & Full-Viewport Canvas
- Consolidate calendar navigation (`Today`, `Previous`, `Next`), period heading (`h2`), view mode switcher (`Week`, `Month`, `Timeline`), week sub-layout toggle (`Detail`, `Agenda`), task count, and primary `+ New task` CTA into **one cohesive toolbar**.
  - In **Month** and **Week** modes, the unified toolbar lives at the top of `.v2-calendar-panel` with navigation controls directly adjacent to the period heading (`Today`, `< >`, `periodLabel`).
  - In **Timeline** mode, the unified toolbar renders cleanly at the top (sticky on desktop `md+`), hides `Previous` / `Next` period arrows, keeps `Today` visible (scrolling back to top / refreshing past midnight), and preserves `Timeline` as the `h2` heading.
- Preserve `.v2-calendar-panel` glass material parity with `.v2-workspace-panel` across light and dark themes (`v2-glass-consistency.spec.ts`).
- Remove redundant double-border / inner-padding bloat around the Month and Week Detail grids so the calendar canvas sits flush inside `.v2-calendar-panel`.
- Reduce `.v2-content-wrapper` top/bottom chrome padding specifically when displaying `.v2-calendar` so the calendar maximizes vertical screen real estate.
- Replace hard-coded `max-h-[560px]` in Week Detail with a viewport-fitted flex container (`h-[calc(100dvh_-_112px)] min-h-[540px]` on desktop `>= 900px`, responsive height on smaller viewports) so `.v2-timeline-scroll` expands naturally with the screen and eliminates double scrollbars.
- Give Month view cells comfortable desktop height that scales cleanly on larger screens while preserving mobile 320px/390px touch targets (`>= 44px`, full-cell hit area, `aria-current="date"`, `aria-pressed`).

### 2.2 Ergonomic 24h Time Scale (`48px/hour`) & Visual Hierarchy
- Keep the full 24-hour axis (`00:00` – `23:30`, 48 half-hour slots).
- Change `SLOT_HEIGHT` from `36px` to **`24px`** (`48px/hour`, `PIXELS_PER_MINUTE = 0.8`, `TOTAL_HEIGHT = 1152px`), revealing ~13–15 hours simultaneously on a 1440×900 desktop viewport.
- Establish clear gridline hierarchy:
  - Full-hour lines (`:00`): crisp `1px solid var(--v2-border)`.
  - Half-hour lines (`:30`): subtle divider (`color-mix(in srgb, var(--v2-border) 38%, transparent)`).
- Hide the clipped `00:00` label at `y = 0` in the left gutter; keep `01:00`–`23:00` crisp and tabular-aligned.
- Make the time gutter horizontally sticky (`sticky left-0`) when narrow viewports scroll horizontally.
- Upgrade `CalendarTaskCard` (`variant="timeline"`):
  - Compact single-row inline layout (`Title` + `Time`) for short blocks (`height <= 32px`, e.g. 30-min tasks) so text never clips vertically.
  - Multi-line stacked layout (`Title` + time range) for taller blocks (`height > 32px`).
  - Subtle left status/accent indicator (`3px`) and crisp hover/focus elevation.
- Highlight Today's date number in the sticky Week Detail day header with a solid accent circle (`--v2-accent` fill, `--v2-accent-ink` text) plus a soft column wash on Today's day column.

### 2.3 Working Hours Shading (`08:00 – 18:00`)
- Visually distinguish active working hours (`08:00 – 18:00`) from off-hours (`00:00 – 08:00` and `18:00 – 24:00`) across all 7 columns:
  - Working hours stay bright and clean so daytime blocks have maximum contrast.
  - Off-hours bands (`00:00–08:00` and `18:00–24:00`) receive a subtle, non-interactive translucent tint (`.v2-timeline-off-hours`) tuned for both light and dark modes (including all 4 V2 palettes and reduced-transparency / forced-colors).
  - Subtle boundary hairlines mark `08:00` and `18:00`.

### 2.4 Smart Auto-Scroll & Live Current-Time Indicator
- Extract pure helper `computeSmartScrollMinute(params)` in `frontend/src/features/v2/calendar/weekDetailScroll.ts`:
  - Working hours: `08:00` (`480`) to `18:00` (`1080`).
  - Default anchor: **`07:30`** (`450` min), giving 30 minutes of visual lead-in above `08:00`.
  - **Early-morning task awareness:** If the displayed week has placed tasks starting before `07:30` and either (a) the earliest task is in `[05:00, 07:30)` or (b) all tasks in the week fall before `07:30`, pull the scroll target up to `Math.max(0, earliestStart - 30)` so early tasks are immediately visible.
  - **Current-time awareness:** When viewing the current week and `nowMinute >= 06:00`, if `nowMinute` would otherwise sit near or below the bottom fold (`nowMinute > target + visibleMinutes - 90`), gently advance `target` to `Math.max(target, nowMinute - Math.floor(visibleMinutes * 0.6))` so the current time is comfortably inside the viewport.
  - **Late-night guard:** If `nowMinute < 06:00` and there are no overnight tasks, keep the anchor at `07:30` instead of stranding the user at `00:00`.
  - Clamp target to `[0, maxScrollMinute]` based on viewport height.
- Apply smart auto-scroll reliably:
  - On mount, on navigating to another week, and when clicking `Today` (even if already on the current week, via a `scrollResetNonce`).
  - When tasks finish loading for the displayed week if the user has not manually scrolled yet during this week view.
  - Use `useLayoutEffect` plus a `requestAnimationFrame` fallback if `scrollTop` was clamped before container height settled.
- Add a **live Current-Time Indicator ("Now line")** when Today is visible in the displayed week:
  - A `2px` accent horizontal line with an `8px` dot on Today's column at `nowMinute * PIXELS_PER_MINUTE`, plus a compact live time pill (`HH:MM`) in the left gutter.
  - Updates every 60 seconds cleanly via `setInterval` (cleared on unmount).

### 2.5 Quick-Create From Empty Time Slot
- Clicking an empty time slot on a Week Detail day column (ignoring clicks on task blocks, resize handles, or immediately after a drag/resize) opens `TaskEditor` pre-filled with that exact day, snapped 30-minute start time, and +60-minute due time (clamped to `23:59`).
- Selecting a day cell in Month view and clicking `+ New task` continues to pre-fill `00:00` to `23:59` (preserving existing contract).

## 3. Non-Goals

- No backend API or database schema changes.
- No changes to Settings schema (working hours default to `08:00–18:00`; customizable settings can be added in a follow-up).
- No changes to V1 Calendar (`/calendar`).
- No removal of existing drag-and-drop, edge resizing, keyboard accessibility, or Timeline infinite scroll behavior.

## 4. Acceptance Criteria

1. **Unified Toolbar:** Month and Week views render a single consolidated toolbar inside `.v2-calendar-panel` with `< Today >` adjacent to the `h2` period heading, view tabs, week layout toggle (in Week mode), task count, and `+ New task`. No floating double-header row above `.v2-calendar-panel`.
2. **Viewport-Fitted Space:** On `1440×900` desktop, `.v2-timeline-scroll` height is `>= 660px` (exceeding the legacy `560px` cap) and the page has zero horizontal overflow (`scrollWidth <= innerWidth`) across `320px`, `390px`, `768px`, `1024px`, `1280px`, and `1440px`, including with the assistant dock open.
3. **48px/hour Scale:** Each 30-minute slot is `24px` tall (`48px/hour`, total body height `1152px`), allowing `>= 12` hours visible at once on desktop `1440×900`.
4. **Working Hours Shading:** Off-hours bands (`00:00–08:00` and `18:00–24:00`) are visibly tinted across the 24h grid without obstructing pointer events, drag-and-drop, or readability in light and dark themes.
5. **Smart Auto-Scroll:** Opening Week Detail never strands the viewport at `00:00` when there are no midnight tasks; it lands at `07:30` (or adapts to early tasks / current afternoon-evening time) and re-centers when clicking `Today`.
6. **Now Indicator:** When Today is in the active week, a current-time line + gutter time badge renders at the exact minute position on Today's column.
7. **Quick Slot Creation:** Clicking an empty time slot in Week Detail opens `TaskEditor` with the clicked date and snapped start/due times.
8. **Regression Parity:** All existing Vitest calendar tests (updated for `48px/h` geometry) and Playwright suites (`v2-glass-consistency`, `v2-workspace-layout`, `v2-calendar-timeline`, `frontend-v2-polish`) pass, plus new dedicated E2E coverage for the redesigned Calendar UX.

## 5. Edge Cases & Error Handling

- **Drag/resize precision:** `PIXELS_PER_MINUTE = 0.8` with `SNAP_MINUTES = 15` (`12px` per 15-min snap step); ensure `useTimelineResize` and drop coordinate calculation use the new constant consistently.
- **Short 15–30 min tasks & overlapping lanes:** Compact single-row card prevents text clipping; `lane` / `laneCount` horizontal splitting still works cleanly.
- **Task spanning midnight or date-only midnight start:** Preserves existing point-in-time due-only logic (`explicitStart > 0 && explicitStart < endMinute`).
- **Reduced motion & reduced transparency:** No forced smooth scroll when `prefers-reduced-motion: reduce`; off-hours tint and surfaces remain crisp when `prefers-reduced-transparency: reduce` or `forced-colors: active`.
- **Vietnamese long labels:** All toolbar controls and pills wrap gracefully without clipping or horizontal overflow at `320px` and `768px`, and with docked chat at `1440px`.
