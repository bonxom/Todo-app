# V2 Mobile Agents Chat & Virtual Keyboard UX Implementation Plan

- **Date:** 2026-11-30
- **Branch:** `fix/v2-mobile-ui`
- **Spec:** [2026-11-30-v2-mobile-agents-keyboard-ux.md](../specs/2026-11-30-v2-mobile-agents-keyboard-ux.md)

## Ordered Tasks

### Task 1 — Failing Automated Tests (Vitest & Playwright)
1. Add unit tests for `useMobileViewport` and `V2Layout` keyboard behavior in `frontend/src/features/v2/test/V2Layout.test.tsx`:
   - Focusing a text input on mobile (`max-width: 1023px`) sets `data-keyboard-open="true"` and hides `v2-mobile-bottom-nav`.
   - Blurring restores `data-keyboard-open="false"` and `v2-mobile-bottom-nav`.
   - Expanding `visualViewport.height` back after a `>= 140px` shrink clears `data-keyboard-open` even if the input remains focused; `pointerdown` re-opens it.
   - Desktop (`>= 1024px`) never sets `data-keyboard-open="true"`.
2. Add unit tests in `frontend/src/features/v2/test/AgentsPage.test.tsx`:
   - Quick `+` new chat button appears in header when active conversation is open and history is closed, and invokes `startNewChat(null)`.
   - `V2AgentChatBubble` does not render its topbar trigger when `triggerContainer` is provided on `/v2/agents`.
3. Add Playwright E2E tests in `frontend/e2e/v2-mobile-ux.spec.ts` covering:
   - Active chat with simulated mobile soft keyboard (`390×430` & `360×420`, Light & Dark): hides bottom nav, zero page scroll, topbar + subheader stay visible, composer sits `4–24px` from viewport bottom with zero clipping, readable transcript height `>= 140px`, `[✨]` trigger absent.
   - New chat with simulated mobile soft keyboard (`390×430`): compact composer (`<= 56px` textarea), composer fully within viewport, redundant `"New chat"` title hidden, `[✨]` trigger absent; blurring and restoring `390×844` restores bottom nav and starters.
   - Quick `+` new chat button on mobile active chat starts a fresh chat.
4. Run targeted Vitest & Playwright tests to verify they fail before implementation.

### Task 2 — Mobile Viewport & Keyboard Hook + HTML Meta
1. Update `frontend/index.html` viewport meta tag to include `interactive-widget=resizes-content`.
2. Create `frontend/src/features/v2/hooks/useMobileViewport.ts` implementing text-input focus + `visualViewport` shrink/dismiss detection and height sync.
3. Wire `useMobileViewport(isMobileNav)` into `frontend/src/features/v2/layouts/V2Layout.tsx`:
   - Set `data-keyboard-open={isKeyboardOpen ? "true" : "false"}` and `--v2-viewport-height` (when mobile and height available) on `.v2-app`.
   - Conditionally render `V2MobileBottomNav` only when `isMobileNav && !isKeyboardOpen`.

### Task 3 — Hide Redundant Assistant Trigger & Streamline AgentsPage / ChatField
1. Update `frontend/src/features/v2/components/V2AgentChatBubble.tsx` to skip portaling `trigger` when `isFullChatPage` is `true` (and handle `/v2/agents` cleanly).
2. Update `frontend/src/features/v2/pages/AgentsPage.tsx`:
   - Replace hardcoded mobile `h-[max(...)]` on `.v2-agents-workspace` with flex sizing below `1024px` (`min-h-0 flex-1 lg:flex-none lg:h-[max(470px,calc(100dvh_-_var(--v2-current-topbar-height,76px)_-_98px))]`).
   - Add quick `+` New Chat button in header when `!showHistory && !newChat`.
   - Hide redundant `"New chat"` title row on `< 768px` when `newChat && !project`; keep active/project title compact on mobile.
   - Remove outer card border/background/radius on `< 768px` active chat (`max-md:border-0 max-md:bg-transparent max-md:rounded-none`) and tighten mobile padding (`px-0.5 pb-1 md:px-4 md:pb-3`).
   - Remove duplicate `z-10` history backdrop `div`.
3. Update `frontend/src/features/tasks/components/chat/ChatField.jsx`:
   - Tighten mobile margins on `startHeading` and wrap `starters` in `.v2-agent-starters-wrap` with compact mobile padding (`mt-3 pb-2 md:mt-4 md:pb-8`).

### Task 4 — Liquid Glass Mobile CSS & Specificity Fixes
1. Update `frontend/src/styles/index.css`:
   - Fix `.v2-assistant-trigger` hiding specificity on `.v2-app:has(.v2-agents)` AFTER the `.v2-app .v2-topbar .v2-assistant-trigger` rule.
   - Lock `.v2-app:has(.v2-agents)` to `var(--v2-viewport-height, 100dvh)` with flex column chain below `1024px` (removing the `360px` clamp and nested scroll).
   - Collapse `.v2-content-wrapper` bottom padding when `.v2-app[data-keyboard-open="true"]`.
   - Compact `.v2-topbar` on mobile `/v2/agents` (hide date subtitle below `768px`).
   - Compact `.agent-start-input` (`min-h-[42px]`) and `.agent-active-input` (`min-h-[34px]`) below `768px`, and hide `.v2-agent-starters-wrap` on short keyboard-open mobile viewports (`max-width: 767px` and `max-height: 520px`).
2. Update `frontend/e2e/frontend-v2-polish.spec.ts` to assert that the redundant `Open assistant` trigger is absent on `/v2/agents` instead of clicking it.

### Task 5 — Verification, Visual Audit & Regression Checks
1. Run focused Vitest tests, then full `cd frontend && pnpm test`.
2. Run Playwright specs (`v2-mobile-ux.spec.ts`, `v2-agents-review.spec.ts`, `frontend-v2-polish.spec.ts`, `frontend-v2-visual.spec.ts`, `v2-workspace-layout.spec.ts`, `v2-glass-consistency.spec.ts`, `v2-chat-two-modes.spec.ts`, `agent-chat-workspace.spec.ts`).
3. Visually inspect captured screenshots across mobile keyboard-open (active + new chat, Light & Dark), mobile keyboard-closed (active + new chat + history), small `320px`, `768px`, and `1440px` desktop.
4. Run `cd frontend && pnpm run lint && pnpm run format:check && pnpm run build`.
