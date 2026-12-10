# V2 Add More Reference Creation Implementation Plan

**Goal:** Create category/project from the last Add more dropdown option and automatically select it in the preserved task draft.

**Spec:** ../specs/2026-12-10-v2-inline-task-references.md

**Architecture:** Reuse CustomSelect action options and the existing AddCategoryForm/AddProjectForm. Keep the parent TaskEditor mounted but inactive while a sibling V2 creation dialog is shown. Reuse existing mutation hooks and ownership/API contracts.

## Global constraints

Frontend only; pinned pnpm; preserve existing worktree changes and V1 behavior. No dependency or real environment-file changes. Use existing V2 tokens, localization and field controls. The final interaction follows the user's explicit Add more correction.

## Tasks and verification

- [x] Write failing TaskEditor reference tests for creation/selection, preserved fields, cancel/focus, failure/retry, pending duplicates and initial project selection. Confirm missing behavior fails before implementation.
- [x] Add the final `__add_more__` option to both selects; branch without updating the selected ID and reuse existing creation forms in V2Dialog.
- [x] Report dirty/pending form state with an optional callback; lock duplicate submissions, disable controls while pending, retain values after failures and validate/trim names.
- [x] Keep locally created options as a fallback until fetched lists contain them. On success change only the relevant ID; on cancel retain the previous selection and task draft.
- [x] Suspend background dialog keyboard/assistive-technology interaction while creating a reference. Extract the existing router navigation guard for reuse; only the foreground form owns the router blocker.
- [x] Pass the selected active Dashboard project into TaskEditor's initial draft. Calendar reuses the same editor without a project filter.
- [x] Run `pnpm test` in frontend and the focused browser spec `pnpm exec playwright test e2e/v2-inline-task-references.spec.ts --workers=1`. Inspect screenshots of dropdown/form/mobile states.
- [x] Run frontend `pnpm run lint`, `pnpm run format:check`, `pnpm run build`; run backend `pnpm run build` and `pnpm test --maxWorkers=2` for the baseline.
- [x] Check docs formatting and `git diff --check`; record exact commands/results/gaps and leave changes uncommitted for review.
