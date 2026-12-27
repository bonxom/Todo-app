# Chat Attachment UI Polish (Option A + Option I-A)

## Goal

Upgrade how sent chat attachments (documents and images) render in Orbit chat across V2 (full-page Agents workspace, docked assistant, floating popup) and V1 chat panels, using the approved **Option A** (detached glass file cards above the user bubble) and **Option I-A** (detached media gallery with interactive lightbox above the user bubble).

## Scope & Expected Behavior

- **Detached placement for user messages (`ChatField.jsx`):**
  - When a user message includes `attachments`, render `<AttachmentList align="end" />` directly above the solid-accent user text bubble inside a right-aligned column wrapper so short prompts (e.g., `"Tóm tắt đi"`) keep a compact bubble width instead of stretching to match long filenames.
  - When a user message has attachments without visible text, render the attachments and timestamp without an empty message bubble.
  - Right-align user message timestamps and use legible `11px` sizing.
  - Non-user messages with attachments continue to render `<AttachmentList align="start" />` cleanly with the same card and gallery components.
- **Document cards (`AttachmentList.tsx` — Option A):**
  - Non-image attachments render as full-card `<button>` controls (`min-h-[48px]`, `cursor-pointer`, visible keyboard focus ring) styled with Orbit's semantic surface/glass tokens (`--v2-input-fill`, `--v2-border`, `--v2-ink`, `--v2-muted`, `--v2-accent` with V1 `--color-*` fallbacks).
  - No text underline on filenames or file sizes.
  - Three-part layout: semantic Lucide file-type icon tile on the left (`PDF`, `CSV`, `MD`, `TXT`, generic `FILE`), two-line metadata in the center (truncated `file.name` with `title` tooltip + non-truncating `{TYPE} · {SIZE}` subtitle formatted in `KB` or `MB`), and a download affordance (`Download` icon) on the right.
  - While downloading, keep the filename visible and swap only the right-side icon to a spinner (`Loader2`) so the card does not shift layout.
  - Preserve `aria-label={t("downloadFile", { name: file.name })}` on the download button.
- **Image gallery & Lightbox (`AttachmentList.tsx` — Option I-A):**
  - Separate image attachments (`image/png`, `image/jpeg`, `image/gif`, `image/webp`) from document attachments when both exist in the same message: images render in a gallery above document cards.
  - Single image renders as a rounded glass-bordered tile (`max-w-[280px]`, `max-h-[210px]`). Multiple images render in a compact 2-column grid (`aspect-[4/3]`, `object-cover`).
  - Show a bounded loading placeholder before the private blob URL resolves to avoid layout shift, and preserve `AbortController` + `URL.revokeObjectURL` cleanup on unmount.
  - Remove the raw underlined filename link below images. Provide hover/focus-revealed (and touch-visible) overlay actions for **Preview** (`Maximize2`) and **Download** (`Download` / `Loader2`, preserving `aria-label={t("downloadFile", { name: file.name })}`).
  - Clicking an image tile (or its Preview action) opens an accessible Lightbox modal (`role="dialog"`, `aria-modal="true"`) portaled into the nearest `.v2-app` container (falling back to `document.body`) so it inherits V2 palette and theme tokens without clipping inside scroll/overflow panels.
  - Lightbox displays the full image (`object-contain`), filename + metadata, a Download button, and a Close button. Supports `Escape` (stopping propagation so outer chat popups stay open), backdrop click, focus trapping, and returning focus to the trigger on close.
- **Error handling:**
  - Failed image loads render an inline `role="alert"` fallback card with localized error copy and a `Try again` button.
  - Failed downloads render an inline `role="alert"` message with a `Try again` button.
- **Localization:**
  - Add new UI strings (`previewImage`, `imagePreview`, `closeImagePreview`, `download`, `loadingImage`) to both `en/agent.json` and `vi/agent.json`.

## Non-Goals

- No backend, API, attachment upload limit, or storage contract changes.
- No changes to `AttachmentComposer` (pre-send draft attachment chips) or attachment tool execution.

## Acceptance Criteria

1. User messages with document attachments render detached glass file cards above the compact user text bubble, with file icon, separated filename and `{TYPE} · {SIZE}` metadata, no underline, full-card clickable button (`>= 44px` height), and no filename replacement during download loading.
2. Large file sizes (`>= 1 MiB`) format in `MB` (e.g., `2.4 MB`); smaller files format in `KB` (e.g., `369 KB`).
3. User messages with 1 image render a single clean image tile above the text bubble; 2+ images render in a 2-column grid; mixed image + PDF renders the image gallery above the PDF card.
4. Clicking an image opens an accessible Lightbox dialog with full preview, Download, and Close; pressing `Escape` or clicking Close/backdrop closes it and restores focus without closing the chat panel.
5. Private image fetching still uses `attachmentService.get` with `AbortController` and revokes blob URLs on unmount; existing download flow (`Download <filename>`) continues to work and shows retry UI on failure.
6. Layout passes cleanly in English and Vietnamese, light and dark themes, and mobile (`320–390px`), tablet (`768px`), and desktop (`1440px`) viewports with no horizontal overflow or clipped overlays.
