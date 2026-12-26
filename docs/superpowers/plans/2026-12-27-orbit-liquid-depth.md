# Orbit Liquid Glass Depth rollout

Follow the [approved scope and acceptance criteria](../specs/2026-12-27-orbit-liquid-depth.md).

1. Add `frontend/e2e/orbit-depth.spec.ts`. Run `pnpm exec playwright test orbit-depth.spec.ts` before changing styles. Check real computed materials, translations, target geometry, keyboard/selection states, narrow screens and legal document layout.
2. Promote Dashboard tokens in `src/styles/{index,v2-palettes}.css` and reuse them from V2 controls, the focus ring and statistics. Correct section names in `V2Topbar`. Integrate notifications, settings navigation, calendar actions and the Agents/Skills tabs without changing requests or form state.
3. Apply shared V1 canvas, panel and control treatment to the workspace and visitor shells. Check year-spanning calendar labels, narrow phone navigation, sticky header stability and the standalone `OrbitDemo` sample. Update `AuthLayout`, landing, `ErrorPage` and `LegalDocumentLayout` with the same hierarchy, responsive reading widths and fallback styles.
4. Run the new Playwright suite plus dashboard, calendar, statistics, settings, notifications, chat, skills, public and V1 regressions. Inspect screenshots and navigate the disposable local workspace via OMP Relay. Use a clean Vite instance if the shared server has stale modules.
5. From `frontend/` run `pnpm test --maxWorkers=3`, `pnpm run lint`, `pnpm run format:check`, `pnpm run build`. From `backend/` run `pnpm run build && pnpm test`. Review changes before publishing; merge only the tested PR head after all CI checks pass.
