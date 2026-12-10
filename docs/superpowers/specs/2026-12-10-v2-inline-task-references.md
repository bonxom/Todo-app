# V2 task reference creation through Add more

The user's final interaction is explicit: Category and Project dropdowns end with an **Add more** action (Vietnamese: **Thêm mới**). Selecting it opens the established category/project creation form. Saving selects the created entity and returns to the unchanged task draft. No extra creation buttons or expanding quick-entry fields appear beside the dropdowns.

## Acceptance criteria

- Reuse CustomSelect's existing action-option styling and AddCategoryForm/AddProjectForm, including project color controls.
- The action is always the last option. Opening/canceling it never assigns the sentinel option to the task or changes the prior selection.
- Preserve title, description, priority, dates (including unfinished date input), and the other reference while the creation form is open.
- A successful child save creates one entity, refreshes/merges options, selects its ID, closes only that form, and returns focus to the original select. It never submits the task.
- Failure retains child input and permits retry. Pending saves block duplicate writes, child dismissal and field edits. Dirty cancel asks to discard the child only.
- Only the foreground dialog is interactive and exposed to assistive technology. Escape/Tab do not act on the background task dialog. Navigation still protects task and reference drafts.
- New tasks inherit an active selected Dashboard project. Calendar has no project filter; the same task form supports Add more there.
- Preserve V1 form compatibility, existing API contracts, ownership checks, worktree changes, date format and localization. No new dependency or real env changes.

## Scope and verification

Frontend only. The independent reversed-date validation and standalone project-dialog review findings are outside this request. Write regression tests before implementation; verify selection, preserved draft, error/retry, pending/duplicate handling and project inheritance. Run full frontend Vitest, focused Playwright, lint, formatting, build and backend baseline build/tests. Check the accepted Add more interaction in EN/light and VI/dark on desktop/tablet/mobile with fixture APIs; disclose live-backend gaps.
