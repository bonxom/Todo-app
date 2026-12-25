export const MAX_SINGLE_BODY_CHARS = 12_000;
export const MAX_AGGREGATE_BODY_CHARS = 24_000;

export type ExternalIntegrationSource = "gmail" | "outlook" | "teams";

export type SanitizedExternalText = {
  text: string;
  truncated: boolean;
};

export type BodyBudget = {
  consume(
    text: string,
    isHtml: boolean,
    perItemCap?: number,
  ): SanitizedExternalText;
};

const HIDDEN_OPEN_TAG_RE =
  /<([a-zA-Z][\w:-]*)\b[^>]*\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi;

const HIDDEN_STYLE_RE =
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])|opacity\s*:\s*0(?:\.0+)?(?![.\d]))/i;

const STRIPPED_ELEMENT_RE =
  /<(script|style|iframe|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

const UNCLOSED_STRIPPED_ELEMENT_RE =
  /<(script|style|iframe|noscript)\b[^>]*>[\s\S]*$/gi;

const HTML_COMMENT_RE = /<!--[\s\S]*?(?:-->|$)/g;

const VOID_ELEMENTS: Record<string, true> = {
  area: true,
  base: true,
  br: true,
  col: true,
  embed: true,
  hr: true,
  img: true,
  input: true,
  link: true,
  meta: true,
  param: true,
  source: true,
  track: true,
  wbr: true,
};

const BLOCK_BREAK_RE = /<br\b[^>]*>|<\/(?:p|div|li|tr|h[1-6])\b[^>]*>/gi;
const REMAINING_TAG_RE = /<\/?[a-zA-Z][^>]*>|<![^>]*>/g;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  copy: "©",
  gt: ">",
  hellip: "…",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  nbsp: " ",
  ndash: "–",
  quot: '"',
  rdquo: "”",
  reg: "®",
  rsquo: "’",
  trade: "™",
};

const ENTITY_RE = /&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z][a-zA-Z0-9]+));/g;

// C0 controls except TAB/LF/CR, DEL, zero-width, bidi overrides, BOM.
const CONTROL_CHARS_RE =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

function normalizeLimit(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function decodeHtmlEntities(text: string): string {
  return text.replace(
    ENTITY_RE,
    (
      match,
      decimal: string | undefined,
      hex: string | undefined,
      named: string | undefined,
    ) => {
      if (decimal !== undefined || hex !== undefined) {
        const codePoint =
          decimal !== undefined
            ? Number.parseInt(decimal, 10)
            : Number.parseInt(hex ?? "", 16);
        if (!Number.isFinite(codePoint) || codePoint > 0x10ffff) return match;
        return String.fromCodePoint(codePoint);
      }
      const decoded = named ? NAMED_ENTITIES[named.toLowerCase()] : undefined;
      return decoded ?? match;
    },
  );
}

function findMatchingCloseTag(
  html: string,
  tagName: string,
  fromIndex: number,
): { start: number; end: number } | null {
  const tagRe = new RegExp(`<(/?)${escapeRegExp(tagName)}\\b[^>]*>`, "gi");
  tagRe.lastIndex = fromIndex;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(html)) !== null) {
    if (match[1] === "/") {
      depth -= 1;
      if (depth === 0) {
        return { start: match.index, end: match.index + match[0].length };
      }
      continue;
    }
    if (!match[0].endsWith("/>")) depth += 1;
  }
  return null;
}

function stripHiddenElements(html: string): string {
  HIDDEN_OPEN_TAG_RE.lastIndex = 0;
  let output = "";
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = HIDDEN_OPEN_TAG_RE.exec(html)) !== null) {
    const style = match[2] ?? match[3] ?? match[4] ?? "";
    if (!HIDDEN_STYLE_RE.test(style)) continue;
    const tagName = match[1].toLowerCase();
    const contentStart = match.index + match[0].length;
    let end = contentStart;
    if (!VOID_ELEMENTS[tagName] && !match[0].endsWith("/>")) {
      const closeTag = findMatchingCloseTag(html, tagName, contentStart);
      end = closeTag === null ? html.length : closeTag.end;
    }
    output += html.slice(cursor, match.index);
    cursor = end;
    HIDDEN_OPEN_TAG_RE.lastIndex = end;
  }
  return output + html.slice(cursor);
}

function stripInjectedBlocks(html: string): string {
  let result = html;
  let previous: string;
  do {
    previous = result;
    result = result.replace(STRIPPED_ELEMENT_RE, "");
    result = result.replace(UNCLOSED_STRIPPED_ELEMENT_RE, "");
    result = result.replace(HTML_COMMENT_RE, "");
  } while (result !== previous);
  return result;
}

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u2028\u2029/g, "\n")
    .replace(CONTROL_CHARS_RE, "")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function capText(text: string, maxChars: number): SanitizedExternalText {
  const limit = normalizeLimit(maxChars, 0);
  if (text.length <= limit) return { text, truncated: false };
  return { text: text.slice(0, limit), truncated: true };
}

export function sanitizeExternalHtml(
  html: string,
  maxChars: number = MAX_SINGLE_BODY_CHARS,
): SanitizedExternalText {
  if (!html) return { text: "", truncated: false };
  let text = stripInjectedBlocks(html);
  text = stripHiddenElements(text);
  text = text.replace(BLOCK_BREAK_RE, "\n");
  text = text.replace(REMAINING_TAG_RE, "");
  text = decodeHtmlEntities(text);
  text = normalizeWhitespace(text);
  return capText(text, maxChars);
}

export function sanitizeExternalPlainText(
  text: string,
  maxChars: number = MAX_SINGLE_BODY_CHARS,
): SanitizedExternalText {
  if (!text) return { text: "", truncated: false };
  return capText(normalizeWhitespace(text), maxChars);
}

export function createBodyBudget(
  maxChars: number = MAX_AGGREGATE_BODY_CHARS,
): BodyBudget {
  let remaining = normalizeLimit(maxChars, MAX_AGGREGATE_BODY_CHARS);
  return {
    consume(
      text: string,
      isHtml: boolean,
      perItemCap: number = MAX_SINGLE_BODY_CHARS,
    ): SanitizedExternalText {
      const itemLimit = Math.max(
        0,
        Math.min(normalizeLimit(perItemCap, 0), remaining),
      );
      const sanitized = isHtml
        ? sanitizeExternalHtml(text, itemLimit)
        : sanitizeExternalPlainText(text, itemLimit);
      remaining = Math.max(0, remaining - sanitized.text.length);
      return sanitized;
    },
  };
}

export function wrapUntrustedExternalResult<T>(
  source: ExternalIntegrationSource,
  data: T,
): { source: string; untrustedExternalContent: true; data: T } {
  return { source, untrustedExternalContent: true, data };
}
