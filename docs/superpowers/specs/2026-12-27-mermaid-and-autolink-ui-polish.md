# Mermaid Mindmap & Markdown Autolink UI Polish (Option M-A + Option L-A)

## Goal

Polish two high-impact chat rendering surfaces across Orbit V2 and V1:
1. **Option M-A (`MermaidDiagram.jsx`):** Replace the double-header chrome and default rainbow mindmap colors with a single compact header (including SVG download), a floating bottom-right glass zoom pill (`50%–200%`), and a harmonized high-contrast Orbit soft mindmap palette for light and dark themes.
2. **Option L-A (`MarkdownText.jsx`):** Automatically turn safe bare `http(s)://` URLs into clickable external links with accent styling, an external-link icon, and a quick-copy button, while improving paragraph spacing rhythm and list wrapping.

## Scope & Expected Behavior

### 1. Mermaid Diagram Viewer — Option M-A (`MermaidDiagram.jsx`)
- **Single header toolbar:** Keep the `Diagram` / `Code` segmented tablist on the left and `Copy`, `Download SVG` (when diagram SVG is rendered without error), and `Expand` (or `Close` in expanded view) on the right. Remove the redundant second toolbar row and the `"Zoom in for a closer look"` helper text.
- **Floating glass zoom pill:** Anchor the zoom controls (`Zoom out diagram`, `Reset diagram zoom`, `Zoom in diagram`) as a translucent glass pill pinned to the bottom-right corner of the diagram viewport wrapper (stays visible when scrolling a zoomed diagram). Support `50%` to `200%` in `25%` increments so large diagrams can be zoomed out as well as zoomed in.
- **Orbit Soft Mindmap Palette:** Populate `cScale0..cScale7`, `cScaleLabel0..cScaleLabel7`, `cScalePeer0..cScalePeer7`, and `cScaleInv0..cScaleInv7` in `buildOrbitThemeConfig` with harmonized light/dark soft tints and high-contrast ink (`>= 4.5:1`), plus clean CSS overrides inside `.chat-diagram-canvas` to soften/hide Mermaid's jarring inverted bottom line on mindmap nodes while keeping `securityLevel: "strict"` and model override stripping intact.
- **Download SVG:** Export the rendered SVG blob as `orbit-diagram.svg` and revoke the object URL cleanly.

### 2. Markdown Bare URL Autolink & Rhythm — Option L-A (`MarkdownText.jsx`)
- **Bare URL autolink:** Detect bare `https://...` and `http://...` URLs in inline prose (outside inline code, fenced code blocks, and explicit `[label](url)` links), trim trailing sentence punctuation (`.`, `,`, `;`, `:`, `!`, `?`) and unmatched closing brackets (`)`, `]`, `}`) while preserving balanced parentheses (e.g., Wikipedia links), and validate through `safeExternalUrl`.
- **Safe link presentation:** Render both Markdown links and bare autolinks with explicit accent color (`text-[var(--v2-accent,var(--color-accent-strong))]!`), subtle `underline decoration-current/40 underline-offset-2 hover:decoration-current`, `target="_blank"`, `rel="noopener noreferrer"`, and a decorative `ExternalLink` icon (`aria-hidden="true"`).
- **Quick-copy button for bare URLs:** Render a compact accessible copy button beside each bare autolink (`aria-label={t("copyLink")}`) with temporary `Copied` (`Check`) state.
- **Paragraph & list rhythm:** Group consecutive plain text lines into `<p>` paragraphs separated by clean vertical spacing (`my-2 first:mt-0 last:mb-0`) instead of loose `<span>...<br /></span>` chains, and keep `min-w-0 break-words` on lists so long URLs/lines wrap cleanly without horizontal clipping.

### 3. Localization
- Add `copyLink` (`"Copy link"` / `"Sao chép liên kết"`) and `linkCopied` (`"Link copied"` / `"Đã sao chép liên kết"`) to `en/agent.json` and `vi/agent.json`. Reuse existing `downloadSvg`.

## Non-Goals
- No changes to `CodeBlock.jsx` (explicitly excluded by the user).
- No backend or API contract changes.
- No relaxation of `safeExternalUrl` or Mermaid `securityLevel: "strict"`.

## Acceptance Criteria
1. `MermaidDiagram` renders a single header row without `"Zoom in for a closer look"`, renders a bottom-right floating zoom pill supporting `50%–200%` (`25%` steps) and reset to `100%`, provides a working `Download SVG` button, and passes harmonized `cScale0..cScale7` & `cScaleLabel0..cScaleLabel7` tokens to `mermaid.initialize` in light and dark modes.
2. `MarkdownText` turns safe bare `https://`/`http://` URLs into clickable `target="_blank" rel="noopener noreferrer"` links, trims trailing punctuation while keeping balanced parentheses, rejects unsafe URLs (`javascript:`, credentials, `//`), ignores URLs inside inline/fenced code, and provides a working copy-link button beside bare URLs.
3. Consecutive plain text lines render inside `<p>` elements with clean paragraph spacing and lists wrap long content without horizontal overflow.
4. Verified via Vitest, Playwright (V2 Agents desktop/mobile, light/dark, EN/VI, screenshot inspection), ESLint, Prettier, frontend build, and backend baseline checks.
