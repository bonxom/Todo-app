# V2 Mobile Agents Chat & Virtual Keyboard UX Spec

- **Date:** 2026-11-30
- **Branch:** `fix/v2-mobile-ui`
- **Scope:** Mobile and compact tablet viewports (`320px–1023px`) for Orbit V2 shell (`V2Layout`, `V2MobileBottomNav`, `V2Topbar`, `V2AgentChatBubble`) and `/v2/agents` (`AgentsPage`, `ChatField`, `index.css`), with zero regressions on desktop (`>= 1024px`) or V1 routes.

## 1. Problem Statement

Real-device testing on Android Chrome (`orbit-todo.click/v2/agents`) with the virtual keyboard open revealed four interlocking UX defects:

1. **Bottom navigation rides above the soft keyboard + 72px dead whitespace gap + nested scroll:**
   - `V2MobileBottomNav` remains `position: fixed; bottom: 10px` while typing in a text input, consuming ~70px above the virtual keyboard.
   - `.v2-agents-workspace` uses `height: max(360px, calc(100dvh - 52px - 146px))` and `.v2-content-wrapper:has(.v2-agents)` adds `pb-[72px]`. When the soft keyboard shrinks the viewport to ~380–430px, total document height exceeds the viewport (~540px), causing outer page scrolling, scrolling the topbar/tabs off-screen, exposing a ~72px empty grid band above the bottom nav, creating double scrollbars, and leaving only 4–5 lines of conversation visible.
2. **Oversized empty-state composer clipped against keyboard edge:**
   - `.agent-start-input` retains `min-h-[76px]` on mobile, making the New Chat composer ~135–140px tall so its bottom border touches/clips against the virtual keyboard.
3. **CSS specificity bug leaves redundant assistant `[✨]` button visible on `/v2/agents`:**
   - `.v2-app:has(.v2-agents) .v2-assistant-trigger { display: none; }` is overridden by `.v2-app .v2-topbar .v2-assistant-trigger { display: inline-flex; }` later in `index.css` (equal specificity `0,3,0`).
4. **Stacked header clutter & box-in-box framing on mobile `/v2/agents`:**
   - Three stacked header layers appear before New Chat content (topbar with date subtitle, `[History] [Chat|Skills]` bar, and a redundant `"New chat"` heading directly above `"What can I help you with?"`).
   - Active mobile chat wraps a bordered composer card inside an outer bordered rounded card, wasting horizontal/vertical space.
   - Starting a new chat from an active mobile conversation requires opening the history drawer first because there is no quick `+` new chat action in the Agents sub-header.

## 2. Goals & Expected Behavior

### 2.1 Virtual Keyboard Detection & Mobile Bottom Nav Hiding
1. Add a reusable hook `useMobileViewport(isMobileNav: boolean)` that tracks:
   - `isKeyboardOpen`: `true` on `< 1024px` viewports while a text-entry control (`textarea`, text-like `input`, `[contenteditable="true"]`) has focus — unless the visual/layout viewport previously shrank by `>= 140px` and later expanded back within `80px` of baseline height (user explicitly dismissed Android keyboard without blurring). Tapping (`pointerdown`) an already-focused text input re-arms `isKeyboardOpen`. Always `false` on `>= 1024px`.
   - `viewportHeight`: synced from `window.visualViewport.height` on `< 1024px` (handling iOS Safari where `100dvh` does not shrink with the keyboard, as well as Android Chrome).
2. Add `interactive-widget=resizes-content` to `<meta name="viewport">` in `frontend/index.html` so Android Chrome resizes the layout viewport cleanly with the soft keyboard.
3. Expose `data-keyboard-open={isKeyboardOpen ? "true" : "false"}` and `--v2-viewport-height` on `.v2-app` in `V2Layout`.
4. Hide `V2MobileBottomNav` whenever `isKeyboardOpen` is `true` on mobile (`< 1024px`), and collapse `.v2-content-wrapper` bottom padding from `96px`/`74px` to `6px` (`4px` on `/v2/agents`) so there is zero dead gap above the keyboard.

### 2.2 Viewport-Locked Mobile Agents Layout (Zero Double Scroll)
1. Below `1024px`, lock `.v2-app:has(.v2-agents)` to `height: var(--v2-viewport-height, 100dvh); max-height: var(--v2-viewport-height, 100dvh); overflow: hidden; display: flex; flex-direction: column;`.
2. Thread `flex: 1; min-height: 0; display: flex; flex-direction: column;` through `.v2-shell-container`, `.v2-main-area`, `.v2-content-wrapper`, `.v2-agents`, and `.v2-agents-workspace` (`height: auto; flex: 1; min-height: 0;`), removing the hard `360px`/`400px` `min-height` clamp below `1024px`.
3. Result:
   - Only `.chat-messages` scrolls inside active conversations (never the outer document).
   - `.v2-topbar` and the Agents sub-header stay visible at the top even at short keyboard-open heights (`360×420`, `390×430`).
   - When the keyboard is closed (`390×844`), `.v2-agent-center` terminates cleanly `4–20px` above `V2MobileBottomNav`.
   - When the keyboard is open (`390×430`), `V2MobileBottomNav` is hidden and the composer terminates cleanly `4–16px` above the bottom of the viewport with maximum readable transcript height above it.

### 2.3 Compact Mobile Composer & Frameless Mobile Active Chat
1. On `< 768px`, reduce `.agent-start-input` `min-height` from `76px` to `42px` (desktop `>= 768px` keeps `76px`), and tighten `startHeading` vertical margins on mobile (`pt-2 mb-3`) and starter wrapper bottom padding (`pb-2`).
2. On `< 768px` when `data-keyboard-open="true"` and viewport height is constrained (`<= 520px`), hide the starter prompt cards wrapper (`.v2-agent-starters-wrap`) so the heading and composer remain comfortably visible with full rounded bottom borders and zero clipping. Restoring keyboard immediately reveals starters again.
3. On `< 768px`, remove the redundant outer card border/background/radius from `.v2-agent-center[data-chat-stage="active"]` and tighten inner horizontal/bottom padding so messages breathe near edge-to-edge while the Liquid Glass composer serves as the single crisp framed input surface at the bottom.
4. Keep desktop (`>= 768px`) card framing and spacing intact.

### 2.4 Topbar `[✨]` Bug Fix, Streamlined Mobile Headers, and Quick New Chat
1. Fix CSS specificity so `.v2-assistant-trigger` is hidden on `/v2/agents` across all viewports (`.v2-app:has(.v2-agents) .v2-topbar .v2-assistant-trigger`), and avoid portaling the trigger in `V2AgentChatBubble` when `isFullChatPage` is `true`.
2. On `< 768px` on `/v2/agents`, hide the date subtitle in `.v2-topbar` (`Mon, Nov 30`) so the topbar compacts cleanly to a single tight row (`<= 52px`).
3. On `< 768px` when `newChat && !project`, hide the redundant `"New chat"` title row inside `.v2-agent-center` (since `"What can I help you with?"` already heads the empty state). When a project is scoped (`project` present) or in an active conversation, keep the title bar visible and compact (`min-h-8 text-xs`).
4. In the Agents sub-header (`[History] [Chat | Skills]`), render a quick `+` New Chat icon button (`min-w-[44px] min-h-[44px]` touch target, `aria-label={tAgent("newChat")}`) on the right when `!showHistory && !newChat` so mobile users can start a fresh chat in one tap without opening the history drawer.
5. Remove the duplicate `z-10` history backdrop `div` in `AgentsPage.tsx` (keeping the accessible `v2-agents-history-backdrop` button at `z-15`).

## 3. Non-Goals

- No backend API or database changes.
- No changes to V1 routes or desktop (`>= 1024px`) navigation/sidebar behavior.
- No changes to `/v2/agents/skills` scrolling behavior (only `.v2-agents` chat workspace is viewport-locked).

## 4. Acceptance Criteria

1. **Keyboard open hides Bottom Nav & dead gap:** On `390×430` and `360×420` (simulated mobile keyboard open) with `.v2-agent-center textarea` focused:
   - `.v2-app` has `data-keyboard-open="true"`.
   - `V2MobileBottomNav` is hidden (`toHaveCount(0)`).
   - Outer document does NOT scroll (`document.documentElement.scrollHeight <= window.innerHeight + 1`).
   - `.v2-topbar`, `.v2-agents header`, `.chat-messages` (readable conversation area `>= 140px`), and `.agent-workspace-composer` (including its full bottom border) are all inside the viewport without clipping.
   - Gap between bottom of `.agent-workspace-composer` and viewport bottom is `4–24px` (no ~72px dead whitespace gap).
2. **Keyboard close restores Bottom Nav:** Blurring the textarea (or expanding `visualViewport` back after shrink) sets `data-keyboard-open="false"`, restores `V2MobileBottomNav`, and positions `.v2-agent-center` cleanly `2–24px` above `V2MobileBottomNav` at `390×844`.
3. **New Chat mobile ergonomics:** On `390×430` (keyboard open, New Chat):
   - `.agent-start-input` height is compact (`<= 56px` empty).
   - Composer bottom edge is fully inside viewport (`composerBox.y + composerBox.height <= viewportHeight - 2`), zero clipping.
   - Redundant `"New chat"` heading inside `.v2-agent-center` is hidden on `< 768px` when unscoped, while `"What can I help you with?"` is visible.
   - On `390×844` (keyboard closed), starter prompt buttons remain visible and clickable.
4. **Assistant `[✨]` trigger hidden on `/v2/agents`:** `[data-testid="v2-assistant-trigger"]` is not visible / not rendered on `/v2/agents` at `390px` and `1440px`, while remaining visible on `/v2/dashboard`, `/v2/calendar`, etc.
5. **Quick `+` New Chat button on mobile active chat:** Visible in `.v2-agents header` when history drawer is closed and an active conversation is open; tapping it starts a new chat (or opens discard dialog if draft is dirty).
6. **Zero horizontal overflow & no regressions:** `scrollWidth <= innerWidth` across `320px`, `360px`, `390px`, `768px`, and `1440px` in Light & Dark themes and EN & VI locales; all Vitest and Playwright suites pass.
