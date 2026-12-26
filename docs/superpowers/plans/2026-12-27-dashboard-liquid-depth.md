# Dashboard Liquid Glass Depth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Surface the task list without losing dashboard controls.

**Architecture:** Keep `useDashboardModel` queries and existing `GlassPanel` materials. Derive the ring from `Stat` inside the focus panel and scope the canvas to Dashboard.

**Tech Stack:** React 19, Tailwind 4, i18next, Vitest, Playwright.

**Spec:** [Dashboard V2](../specs/2026-12-27-dashboard-liquid-depth.md)

## Global Constraints

No new API, dependency, storage, automatic chat or V1 changes. Preserve EN/VI and palette settings.

### 1. Summary and focus (paths relative to frontend/)

- [ ] In `src/features/v2/test/DashboardPage.test.tsx` assert `expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '43')` for 18/42, 0 for empty and absence on failure. Run `pnpm exec vitest run src/features/v2/test/DashboardPage.test.tsx` expecting missing progressbar.
- [ ] In `e2e/dashboard-focus.spec.ts` use `await expect(page.locator('.v2-task-row').first()).toBeInViewport({ ratio: 1 })` at 1440 × 825 before and after status filtering. Check mobile overflow and filter visibility. Run `pnpm exec playwright test e2e/dashboard-focus.spec.ts` expecting the first row below the fold.
- [ ] In `src/features/v2/components/DashboardSummary.tsx` use four labelled metrics. In `DashboardFocusStrip.tsx` use `stats ? completionRate(stats) : undefined` and render a named progressbar only for available data. Preserve status toggles, triage and plan actions. Update `src/shared/i18n/locales/{en,vi}/v2.json` together.
- [ ] In `src/features/v2/pages/DashboardPage.tsx`, `components/DashboardChatNow.tsx` and `src/styles/index.css` reduce whitespace, scope the gradient to `.v2-app:has(.v2-dashboard)`, and keep the glass fallback. At 320 px, verify pending filter lands on `Task Item 7` with `toBeInViewport()`; move focus to the results via a panel ref if it is off screen. Re-run both focused commands.

### 2. Verify

- [ ] Run `pnpm test` and `pnpm exec playwright test e2e/dashboard-focus.spec.ts e2e/frontend-v2.spec.ts e2e/frontend-v2-visual.spec.ts e2e/v2-workspace-layout.spec.ts e2e/v2-glass-consistency.spec.ts`. Inspect narrow and wide screenshots, filters, chat, dialog and keyboard navigation. Exercise task creation and status changes with Relay locally.
- [ ] Run `pnpm run lint`, `pnpm run format:check`, `pnpm run build` in frontend and `pnpm run build && pnpm test` in backend. Report failures separately.
