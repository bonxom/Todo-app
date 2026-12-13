# Bubble skill authoring plan

See [spec](../specs/2026-12-13-bubble-skill-authoring.md).

1. Reproduce missing proposal tool in personalSkillsRuntime and missing editor action in Playwright.
2. Extend stream validation, turn claim/replay, agent runtime and completed public snapshots. Test bounds and scope.
3. Connect the shared bubble, editor and chat cards through scoped draft state. Cover manual edits, undo, detaching, mobile and a new copy.
4. In both packages run pnpm test, pnpm run lint, pnpm run format:check and pnpm run build. Run pnpm run test:e2e with the affected frontend specs.
