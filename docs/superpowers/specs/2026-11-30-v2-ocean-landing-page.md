# Orbit V2 Ocean Liquid Glass Landing Page Specification

**Date:** 2026-11-30
**Branch:** `feat/v2-ocean-landing-page`
**Status:** Approved (autonomous `/goal` execution)

## 1. Goal & Scope

Redesign Orbit's public landing page (`/`) for **Orbit V2** using the official **Ocean Liquid Glass** visual palette (`#e6f0f8` / `#0c5da8` in Light mode, `#0b1929` / `#7cc4fa` in Dark mode), authentic Playwright-captured product screenshots of Orbit V2 (including Dashboard, Calendar Week Detail Timeline, AI Agent + A2UI Task Proposals, A2UI Structured Tables & Inline Edit Forms, Personal Skills & Skill Editor, 365-Day Statistics, and Mobile V2), tactile **Liquid Glass** materials, and restrained, interactive **3D perspective depth effects**.

### Non-goals
- Do not change authentication routing (`/`, `/login`, `/register`, `/v2/*`) or protected route guards.
- Do not change V1 or V2 authenticated workspace styling or global `:root` palette defaults outside `.landing-v2`.
- Do not add heavy third-party 3D runtime dependencies (e.g., Three.js) or autoplay video files; all 3D perspective, specular glass refraction, and layered parallax run with GPU-accelerated CSS transforms and lightweight pointer-tracking hooks.

## 2. Visual & Interaction Design

### 2.1 Ocean Liquid Glass Surface System
- **Light Mode (default):** Ocean Mist canvas (`#e6f0f8`), subtle architectural grid (`rgb(30 82 130 / 4.5%)`), layered sunlit Ocean caustic glows (`#93cdf8`, `#38bdf8`, `#bae6fd`), translucent frosted glass (`rgb(245 251 255 / 70%)`, `backdrop-filter: blur(22px) saturate(160%)`), crisp white specular top rim (`rgb(255 255 255 / 92%)`), deep cobalt accent (`#0c5da8`), ink `#16324a`, muted `#4a6782`.
- **Dark Mode (`[data-theme="dark"]`):** Abyssal Navy canvas (`#0b1929`), subtle grid (`rgb(158 210 250 / 3.5%)`), deep bioluminescent ocean glows, translucent smoked ocean glass (`rgb(19 41 64 / 74%)`), sky-tide rim highlight (`rgb(186 226 255 / 24%)`), sky accent (`#7cc4fa`), ink `#e4f1fc`, muted `#9ebad6`.
- **Fallback & Reduced Transparency:** Solid high-contrast ocean surfaces (`#f1f7fc` / `#14283d`) when `backdrop-filter` is unsupported or `prefers-reduced-transparency: reduce` is active.

### 2.2 3D Effects & Motion Safety
- **3D Tilt & Specular Refraction (`Glass3DCard` + `usePointerTilt`):** Fine-pointer hover smoothly tilts showcase stages and bento cards in 3D (`perspective(1400px) rotateX(...) rotateY(...)`), shifts floating Z-layered glass satellites (`translateZ`), and glides a subtle specular light reflection (`--glare-x`, `--glare-y`) across the surface.
- **Default Dynamic Motion & Reduced-Motion Respect:** Ambient and 3D hover animations run dynamically by default without cluttering the navbar with a pause button, while `prefers-reduced-motion: reduce` is automatically respected across CSS transitions and pointer hooks.

### 2.3 Page Structure & Real Product Media
All screenshots live in `frontend/public/landing-v2/*.webp` and automatically swap between `*-light.webp` and `*-dark.webp` when the visitor toggles Light/Dark mode. Copy highlights Orbit V2 product capabilities (tasks, calendar time-blocking, AI Agent + A2UI cards, Personal Skills, 365-day insights, mobile responsiveness) rather than naming internal aesthetic styles ("Liquid Glass" / "Ocean").

1. **Auto-Hiding Floating Header (`<header>`):**
   - Skip link (`#landing-main`), `Brand` (`OrbitMark` + `Orbit`).
   - Scroll-direction auto-hide (`data-hidden="true"` when scrolling down past `120px` and drawer is closed; `data-hidden="false"` immediately when scrolling up, at top `<= 120px`, when mobile drawer is open, or when keyboard focus enters the header). When revealed mid-page (`data-scrolled="true"`), displays as a compact frosted capsule (`52px` height, `9999px` radius, narrower width on desktop) while respecting `prefers-reduced-motion: reduce`.
   - Section links (`xl+`): `#showcase` (Workspace), `#a2ui-skills` (A2UI & Skills), `#try-it` (Interactive Sandbox), `#mobile` (Mobile).
   - Utilities: `LanguageSelect` (EN/VI), `ThemeToggle` (Light/Dark), unified **Back to V1** `.ui-version-switcher` button with `Sparkles` icon (`md+`, navigates to `/v1`), `Sign in` (`/login`), `Get started` (`/register`), and accessible Mobile/Tablet Menu drawer (`< xl`, includes unified `Back to V1`, Escape closes and returns focus to toggle button).
2. **Hero Section — Ocean V2 Spatial Stage:**
   - Editorial headline & clear value proposition highlighting tasks, time-blocking calendar, AI Agent with A2UI, and Personal Skills.
   - Primary CTA (`Create your workspace` → `/register`) and secondary CTA (`Explore V2 showcase` → `#showcase`).
   - **3D Spatial Hero Stage:** Real V2 Ocean Dashboard screenshot (`dashboard-light/dark.webp`) inside a beveled Liquid Glass window with 3D pointer tilt, specular sheen, and two floating Z-depth glass satellites (A2UI Task Proposal chip & Deep Work block chip).
3. **Auto-Sliding 6-Surface Showcase (`#showcase`):**
   - Horizontal GPU-accelerated slide carousel (`translate3d`) with 6 selectable tabs switching seamlessly between real Orbit screenshots + concise description + capability badges + prev/next slide controls and a subtle active-slide timer bar:
     1. **Dashboard** (`dashboard-light/dark.webp`)
     2. **A2UI Proposals** (`a2ui-proposal-light/dark.webp`)
     3. **A2UI Tables & Forms** (`a2ui-interactive-light/dark.webp`)
     4. **Personal Skills** (`skills-light/dark.webp`)
     5. **Week Calendar** (`calendar-light/dark.webp`)
     6. **365-Day Analytics** (`statistics-light/dark.webp`)
4. **A2UI & Personal Skills Deep Dive (`#a2ui-skills`):**
   - Asymmetric 3D Liquid Glass Bento grid showcasing:
     - **A2UI Task Proposals & Inline Forms** (layered 3D depth showcase of `a2ui-proposal` + `a2ui-interactive`)
     - **Personal Skills & Markdown Editor** (layered 3D showcase of `skills` + `skill-editor`)
     - **Visual Time-Blocking Calendar** (`calendar`)
     - **365-Day Velocity & Consistency** (`statistics`)
5. **Interactive Mini Sandbox (`#try-it`):**
   - Live Ocean Liquid Glass interactive preview where visitors can:
     - Toggle tasks complete/incomplete with live completion percentage & progress bar
     - Filter tasks (`All`, `To do`, `Completed`)
     - Add a custom task via form input
     - Click **"Confirm A2UI proposal"** on a live mini A2UI card to inject proposed tasks straight into the interactive task list!
   - Switching language (EN/VI) preserves user-added tasks and draft input.
6. **Mobile Continuity & Palettes (`#mobile`):**
   - Sculptural 3D angled dual-phone Liquid Glass presentation using real mobile screenshots (`mobile-dashboard-light.webp` & `mobile-agents-dark.webp`), alongside highlights for mobile bottom navigation, keyboard-locked chat, and V2's 4 Liquid Glass Palettes (Ocean, Mint, Golden, Crimson).
7. **Closing Portal CTA & Footer:**
   - Centered Liquid Glass closing CTA card with floating `OrbitMark`, register CTA (`/register`), sign-in link (`/login`), and clean footer with back-to-top link (`#landing-main`) and the unified **Back to V1** `.ui-version-switcher` button (`/v1`).
8. **Classic V1 Landing Route (`/v1`) & Return to V2:**
   - Unauthenticated visitors switching to V1 navigate to `/v1` (`LandingV1Page`), preserving the classic V1 landing page intact under `RootGuard` (authenticated users visiting `/v1` redirect cleanly via `resolveEntryTarget()`).
   - V1 Landing includes a matching **Try V2** switcher button (`common:version.tryV2`) in its navbar (and mobile drawer/footer) returning to `/`.

## 3. Acceptance Criteria

- **AC1 (Ocean Theme & Theme Sync):** `/` renders in Ocean Liquid Glass Light by default (`#e6f0f8` canvas), switches cleanly to Ocean Dark (`#0b1929` canvas) via `ThemeToggle`, persists across `/login` and reloads, and swaps displayed V2 screenshots between `-light.webp` and `-dark.webp`.
- **AC2 (Real V2 + A2UI + Skills Media):** Every product visual uses real Playwright-captured `.webp` screenshots from `public/landing-v2/`, covering Dashboard, Calendar, Statistics, A2UI Proposals, A2UI Tables & Inline Forms, Personal Skills, Skill Editor, and Mobile V2, with zero broken images (`naturalWidth > 0`).
- **AC3 (3D Glass Depth & Motion Safety):** Interactive 3D tilt and specular highlights work smoothly on fine pointers, reset on pointer leave, and respect both the `Pause animations` / `Play animations` button and `prefers-reduced-motion: reduce`.
- **AC4 (Interactive Showcase & Mini Sandbox):** Visitors can switch all 6 showcase tabs, complete/filter/add tasks in the mini sandbox, confirm the A2UI proposal card into the task list, and switch EN/VI while preserving entered draft & added tasks.
- **AC5 (Responsive & Zero Overflow):** Zero horizontal overflow (`scrollWidth <= innerWidth`) across `320px`, `390px`, `768px`, `1024px`, and `1440px` in both EN and VI and both Light and Dark themes.
- **AC6 (Accessibility & Existing Contracts):** Skip link, landmark structure, keyboard-accessible mobile drawer with Escape focus return, named controls, 4.5:1 text contrast, and compatibility with `theme.spec.ts`, `language.spec.ts`, `app.spec.ts`, and `landingStyles.test.js`.
- **AC7 (Bidirectional V1 <-> V2 Landing Switcher):** Visitors on `/` can click **Back to V1** (header on `sm+`, mobile drawer on `< lg`, footer button on all viewports) to view the classic V1 landing page at `/v1`, and click **Try V2** on `/v1` to return to `/`, without mutating the authenticated `orbit.ui-version` workspace preference unless desired.

## 4. Error Handling & Edge Cases
- Graceful degradation when `IntersectionObserver` is unavailable (all sections remain visible).
- Graceful degradation when `matchMedia` or `backdrop-filter` is unavailable (static surfaces with solid Ocean fills).
- Image `loading="lazy"` on below-the-fold screenshots and `fetchPriority="high"` on the Hero stage image to keep LCP fast.
