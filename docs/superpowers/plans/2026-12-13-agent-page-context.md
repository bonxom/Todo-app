# Page context plan

See [spec](../specs/2026-12-13-agent-page-context.md).

1. Exercise the missing turn contract and calendar attachment in validation and browser tests.
2. Normalize typed context at admission, claim and retry. Inject only into the current provider request.
3. Register page bindings and route typed results through the shared bubble. Migrate the skill editor and expose project, calendar and task references.
4. Exercise opt-in, detach, revision safety, navigation and existing editor workflows. Run pnpm test, pnpm run lint, pnpm run format:check and pnpm run build in both packages, plus focused pnpm run test:e2e.
