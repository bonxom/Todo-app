# Mermaid Mindmap & Markdown Autolink UI Polish Plan

Implements [2026-12-27-mermaid-and-autolink-ui-polish.md](../specs/2026-12-27-mermaid-and-autolink-ui-polish.md).

## Tasks

1. **Write failing unit tests** before implementation:
   - `frontend/src/features/tasks/components/test/MermaidDiagram.test.jsx`: assert absence of the redundant `"Zoom in for a closer look"` subbar, presence of the floating zoom pill supporting zoom out below `100%` (e.g. `75%`), presence & click behavior of `Download SVG`, and `cScale0..cScale7` / `cScaleLabel0..cScaleLabel7` mindmap theme tokens passed to `mermaid.initialize`.
   - `frontend/src/features/tasks/components/test/MarkdownText.test.jsx`: assert bare `https://` URLs autolink with `target="_blank"` & `rel="noopener noreferrer"`, trailing punctuation trimming & balanced parentheses preservation, unsafe URL rejection, no autolinking inside inline/fenced code, quick-copy button beside bare URLs, and `<p>` paragraph grouping.
   Run Vitest on both files and confirm the new tests fail.
2. **Add i18n keys** (`copyLink`, `linkCopied`) in `frontend/src/shared/i18n/locales/en/agent.json` and `frontend/src/shared/i18n/locales/vi/agent.json`.
3. **Implement Option M-A** in `frontend/src/features/tasks/components/chat/MermaidDiagram.jsx` and scoped mindmap node polish in `frontend/src/styles/index.css`.
4. **Implement Option L-A** in `frontend/src/features/tasks/components/chat/MarkdownText.jsx`.
5. **Add Playwright E2E coverage** (`frontend/e2e/chat-rich-ui.spec.ts`) exercising a Mermaid mindmap + bare-URL Markdown reply in `/v2/agents` (desktop 1440px & mobile 375px, light & dark, Vietnamese), verifying computed accent link color, single header + floating zoom pill, SVG download, bare-URL clickability & copy button, zero horizontal overflow, and inspecting screenshots.
6. **Run full verification**:
   - `(cd frontend && pnpm test --maxWorkers=3)`
   - `(cd frontend && pnpm exec playwright test chat-rich-ui.spec.ts v2-agents-review.spec.ts)`
   - `(cd frontend && pnpm run lint && pnpm run format:check && pnpm run build)`
   - `(cd backend && pnpm run build && pnpm test)`
7. **Commit, push, open PR, wait for CI checks, and merge to `main`.**
