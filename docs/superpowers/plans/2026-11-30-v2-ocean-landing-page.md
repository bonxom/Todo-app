# Orbit V2 Ocean Liquid Glass Landing Page Implementation Plan

**Spec:** [2026-11-30-v2-ocean-landing-page.md](../specs/2026-11-30-v2-ocean-landing-page.md)
**Branch:** `feat/v2-ocean-landing-page`

## Ordered Tasks

### Task 1: Asset Cleanup & Verification
- Keep only used Playwright-captured `.webp` screenshots in `frontend/public/landing-v2/` (remove any unused `agents-light.webp` / `agents-dark.webp` if superseded by `a2ui-proposal-*` and `a2ui-interactive-*`, or keep if used).
- Verify total asset footprint is compact (~1.1 MB total across 16 WebP images, each 40–95 KB).

### Task 2: Localization Keys (EN & VI)
- Add structured `landingV2` keys to `frontend/src/shared/i18n/locales/en/account.json` and `frontend/src/shared/i18n/locales/vi/account.json` covering navbar, hero, 6 showcase tabs, A2UI & Personal Skills bento, interactive sandbox, mobile showcase, closing CTA, and footer.
- Preserve existing `account.json` keys used by login/register/other components.

### Task 3: Failing Unit & E2E Tests (TDD)
- Update `frontend/src/features/landing/test/LandingPage.test.jsx` to test the V2 Ocean landing page:
  - Skip link, hero headline, `/register` and `/login` links without `IntersectionObserver`.
  - 6 Showcase tab switches updating the real V2 screenshot (`dashboard`, `a2ui-proposal`, `a2ui-interactive`, `skills`, `calendar`, `statistics`).
  - Interactive mini sandbox: task completion updates progress %, status filtering, adding a custom task, and confirming an A2UI proposal card into the list.
  - Motion pause/play toggle sets `data-motion="paused"`.
  - `usePointerTilt` static on coarse pointer and sets/resets `--tilt-x`, `--tilt-y`, `--glare-x`, `--glare-y` on fine pointer.
- Update `frontend/src/features/landing/test/language.test.jsx` to verify EN/VI language switching preserves draft input & added tasks in the new interactive sandbox.
- Update `frontend/e2e/landing.spec.ts` to assert Ocean Light (`rgb(230, 240, 248)`) and Ocean Dark (`rgb(11, 25, 41)`) canvas colors, theme-synced screenshot switching (`-light.webp` <-> `-dark.webp`), all showcase tabs, A2UI proposal sandbox interaction, mobile nav Escape dismissal, zero horizontal overflow across `320`, `390`, `768`, `1024`, `1440px`, reduced-motion, and motion pause toggle.
- Run Vitest on landing tests and confirm they fail before implementation.

### Task 4: 3D Pointer Tilt & Liquid Glass Components
- Enhance `frontend/src/features/landing/hooks/usePointerTilt.js` to also compute `--glare-x` and `--glare-y` percentages for specular Liquid Glass light reflection while keeping full backward compatibility.
- Create reusable landing components in `frontend/src/features/landing/components/`:
  - `Glass3DCard.tsx`: Reusable 3D tilt + specular Ocean Liquid Glass card container (`perspective`, `transform-style: preserve-3d`, glare overlay, reduced-motion & paused-motion safe).
  - `OceanShowcaseStage.tsx`: Interactive 6-tab real V2 Ocean screenshot showcase with Light/Dark theme sync, 3D glass bezel, and smooth depth transitions.
  - `A2uiSkillsBento.tsx`: Asymmetric 3D Liquid Glass bento grid highlighting A2UI Proposals & Inline Forms, Personal Skills & Editor, Calendar Week Timeline, and 365-Day Statistics.
  - `OceanInteractiveSandbox.tsx`: Compact Ocean Liquid Glass interactive task & A2UI proposal confirmation widget.
  - `MobileContinuityShowcase.tsx`: 3D angled dual-phone showcase with real V2 mobile captures (`mobile-dashboard-light.webp`, `mobile-agents-dark.webp`) + 4 V2 Palette preview pills.
- Rebuild `frontend/src/features/landing/LandingPage.tsx` (updating `routes.tsx` / `index.ts` and removing dead unused V1 landing files if not imported elsewhere).

### Task 5: Ocean Liquid Glass Landing Styles (`frontend/src/styles/index.css`)
- Scope all landing tokens and 3D Liquid Glass utilities under `.landing-v2` (and `.landing-page`), ensuring zero leakage into V1/V2 app routes and passing `landingStyles.test.js`.
- Support Light Ocean (`#e6f0f8`), Dark Ocean (`#0b1929`), `@supports (backdrop-filter: ...)`, `@media (prefers-reduced-motion: reduce)`, `@media (prefers-reduced-transparency: reduce)`, and `[data-motion="paused"]`.

### Task 6: Visual Audit & Refinement with Playwright
- Capture full-page and section screenshots of the new `/` Landing Page at `1440×900`, `768×1024`, `390×844`, and `320×800` in Light & Dark and EN & VI.
- Visually inspect every screenshot via `read_file` and iterate on spacing, contrast, 3D framing, typography hierarchy, and mobile polish until spotless.

### Task 7: Full Verification
- `cd frontend && pnpm test`
- `cd frontend && pnpm exec playwright test e2e/landing.spec.ts e2e/theme.spec.ts e2e/language.spec.ts e2e/app.spec.ts`
- `cd frontend && pnpm run lint && pnpm run format:check && pnpm run build`
- `cd backend && pnpm run build && pnpm test` (if any baseline check needed; confirm clean repo).

### Task 8: V1 Classic Landing Fallback (`/v1`) & Bidirectional V1 <-> V2 Switcher
- **Affected files:**
  - `frontend/src/features/landing/LandingV1Page.jsx` (restored classic V1 landing page with `Try V2` button in desktop navbar, mobile menu, and footer linking back to `/`)
  - `frontend/src/features/landing/LandingPage.tsx` (add `Back to V1` button in header controls `sm+`, mobile drawer `< lg`, and subtle `View classic V1 landing` button in footer navigating to `/v1`)
  - `frontend/src/features/landing/routes.tsx` (register `/v1` lazy route under `RootGuard`)
  - `frontend/src/shared/i18n/locales/en/account.json` & `vi/account.json` (add `landingV2.footer.switchToV1`; reuse `common:version.backToV1` and `common:version.tryV2`)
  - `frontend/src/features/landing/test/LandingPage.test.jsx` & `frontend/e2e/landing.spec.ts`
- **Verification commands:**
  - `cd frontend && pnpm exec vitest run src/features/landing/test/`
  - `cd frontend && pnpm test`
  - `cd frontend && pnpm exec playwright test e2e/landing.spec.ts e2e/theme.spec.ts e2e/language.spec.ts e2e/app.spec.ts`
  - `cd frontend && pnpm run lint && pnpm run format:check && pnpm run typecheck && pnpm run build`
