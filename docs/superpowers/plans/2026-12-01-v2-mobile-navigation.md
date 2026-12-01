# V2 mobile navigation cleanup plan

Spec: [V2 mobile navigation](../specs/2026-12-01-v2-mobile-navigation.md).

1. Update V2Layout and Settings tests; reproduce missing menu removal and Profile sign out.
2. Delete drawer state/rendering and drawer-only topbar/sidebar API, styles and translations. Preserve desktop hover/focus behavior and mobile keyboard-aware bottom tabs.
3. Add a V2 Profile footer via a SettingsWorkspace slot. Use V2Dialog and the existing logout mutation, with pending protection and EN/VI copy.
4. Update mobile Playwright coverage, including title/date alignment, assistant, notifications, Settings Profile confirmation and Appearance switching. Capture and inspect mobile/tablet/desktop screenshots in both themes.
5. Run frontend Vitest, Playwright relevant specs, lint, formatting and build; run backend build/tests per repository baseline. Record gaps and pre-existing warnings. Commit, push branch, and create PR against main; do not merge.

## Verification results

Used pnpm 11.21.0. All selected scenarios are verified; browser requests used API fixtures rather than a live backend.

- Frontend `pnpm test`: 132 files / 760 tests passed.
- Frontend `pnpm exec vitest run src/features/v2/test/V2Layout.test.tsx src/features/settings/test/SettingsPage.test.tsx src/features/v2/test/StatisticsNavigation.test.tsx src/features/auth/api/test/authMutations.test.tsx`: 4 files / 27 tests passed on the final code, including pending, cancel/Escape, EN/VI, logout failure and desktop sidebar behavior.
- Frontend `pnpm run lint`, `pnpm run format:check`, `pnpm run build`: passed. After the last workspace test update, `pnpm exec eslint e2e/v2-workspace-layout.spec.ts` and `pnpm exec prettier --check e2e/v2-workspace-layout.spec.ts` also passed.
- Frontend `pnpm exec playwright test e2e/v2-mobile-navigation.spec.ts e2e/v2-mobile-ux.spec.ts e2e/settings.spec.ts e2e/v2-workspace-layout.spec.ts e2e/v2-glass-consistency.spec.ts --workers=2`: 44 passed; identified an outdated drawer interaction and a machine-specific screenshot path. Both tests were corrected.
- Final browser command `pnpm exec playwright test e2e/v2-mobile-navigation.spec.ts e2e/v2-glass-consistency.spec.ts e2e/v2-workspace-layout.spec.ts --workers=2 --grep 'V2 navigation and Profile sign out|sign out remains available|Assistant bubble keeps|Mobile preserves navigation'`: 15 passed, covering both corrected tests and all 13 navigation/Profile scenarios. Together these runs verify all 46 selected scenarios.
- Browser coverage includes 320, 390, 768, 1023, 1024 and 1440px; light/dark themes; EN/VI; all five bottom tabs; title/date alignment; assistant and notifications; Profile sign out/cancellation; Appearance language/theme/version switching; V1 Settings; profile-load failure; live breakpoint transitions; mobile keyboard behavior; glass and workspace regressions. Captured screenshots in `frontend/test-results/v2-mobile-navigation/` and personally inspected mobile Dashboard, Profile, confirmation, tablet confirmation and desktop Dashboard states. Final destructive buttons use white text on red for contrast in both themes.
- Backend `pnpm run build && pnpm test`: passed; 93 files / 722 tests passed, 23 files / 171 tests skipped by suite configuration.
- Non-blocking diagnostics: Vite reports chunks over 500 kB; Vitest logs JSDOM network/navigation diagnostics. No test failures remain in the selected scenarios.
- `git diff --check`: passed.
