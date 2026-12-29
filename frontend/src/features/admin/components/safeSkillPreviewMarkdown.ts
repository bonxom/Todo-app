/**
 * Preview-only Markdown: images are reduced to their alt text, and raw HTML,
 * SVG and Mermaid fences are rendered as escaping text code blocks rather than
 * active previews. MarkdownText renders every other value as React text nodes.
 */
export function safeSkillPreviewMarkdown(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/^```.*$/gm, "```plain");
}
