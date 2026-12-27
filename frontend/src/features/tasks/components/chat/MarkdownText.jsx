import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy, ExternalLink } from "lucide-react";
import CodeBlock from "./CodeBlock";
import HtmlPreview from "./HtmlPreview";
import MermaidDiagram from "./MermaidDiagram";
import SvgPreview from "./SvgPreview";
import { safeExternalUrl } from "./safeExternalUrl";

function splitTrailingUrlPunctuation(raw) {
  let candidate = raw;
  let trailing = "";

  while (candidate.length > 0) {
    const last = candidate[candidate.length - 1];
    if (/[.,;:!?]/.test(last)) {
      trailing = last + trailing;
      candidate = candidate.slice(0, -1);
      continue;
    }
    if (last === ")") {
      const opens = (candidate.match(/\(/g) || []).length;
      const closes = (candidate.match(/\)/g) || []).length;
      if (closes > opens) {
        trailing = last + trailing;
        candidate = candidate.slice(0, -1);
        continue;
      }
    }
    if (last === "]") {
      const opens = (candidate.match(/\[/g) || []).length;
      const closes = (candidate.match(/\]/g) || []).length;
      if (closes > opens) {
        trailing = last + trailing;
        candidate = candidate.slice(0, -1);
        continue;
      }
    }
    if (last === "}") {
      const opens = (candidate.match(/\{/g) || []).length;
      const closes = (candidate.match(/\}/g) || []).length;
      if (closes > opens) {
        trailing = last + trailing;
        candidate = candidate.slice(0, -1);
        continue;
      }
    }
    break;
  }

  return { candidate, trailing };
}

function BareUrlLink({ href }) {
  const { t } = useTranslation("agent");
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(href);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = href;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore copy error
    }
  };

  return (
    <span className="inline break-words">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline break-all font-medium text-[var(--md-link-color,var(--v2-accent,var(--color-accent-strong)))]! underline decoration-current/40 underline-offset-2 transition-colors hover:decoration-current"
      >
        <span>{href}</span>
        <ExternalLink
          className="ml-1 inline-block size-3.5 align-[-0.15em] opacity-75"
          aria-hidden="true"
        />
      </a>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={copied ? t("linkCopied") : t("copyLink")}
        title={copied ? t("linkCopied") : t("copyLink")}
        className="ui-focus-ring ml-1 inline-flex size-6 cursor-pointer items-center justify-center rounded-md align-[-0.25em] text-[var(--md-copy-color,var(--v2-muted,var(--color-text-muted)))]! transition-colors hover:bg-[var(--color-accent-soft)] hover:text-[var(--md-link-color,var(--v2-accent,var(--color-accent-strong)))]!"
      >
        {copied ? (
          <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
      </button>
    </span>
  );
}

const MarkdownText = ({ text }) => {
  if (!text) return null;

  // Parse inline markdown formatting: code, markdown links, bare URLs, bold, italic
  const parseMarkdown = (rawText) => {
    if (!rawText) return rawText;
    const parts = [];
    let lastIndex = 0;
    let key = 0;

    // Match inline code, link openers, bare http(s) URLs, bold, and italic.
    // Excluding nested '[' prevents rescanning long runs of unmatched openers.
    const tokenRegex =
      /(?:`([^`]+)`|\[([^[\]]+)\]\(|(https?:\/\/[^\s<>]+)|\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_)/g;
    let match;

    while ((match = tokenRegex.exec(rawText)) !== null) {
      if (match.index > lastIndex) {
        parts.push(
          <span key={key++}>{rawText.slice(lastIndex, match.index)}</span>,
        );
      }

      if (match[1] !== undefined) {
        // Inline code
        parts.push(
          <code
            key={key++}
            className="rounded border border-[var(--color-line)] bg-[var(--color-surface-muted)] px-1.5 py-0.5 font-mono text-xs text-[var(--color-accent-strong)]"
          >
            {match[1]}
          </code>,
        );
      } else if (match[2] !== undefined) {
        // Markdown Link: [label](url)
        const destinationStart = tokenRegex.lastIndex;
        let end = destinationStart;
        let depth = 1;
        while (end < rawText.length && !/\s/.test(rawText[end])) {
          const char = rawText[end];
          if (char === "(") depth++;
          if (char === ")") depth--;
          if (depth === 0) break;
          end++;
        }
        const safeUrl =
          depth === 0
            ? safeExternalUrl(rawText.slice(destinationStart, end))
            : null;
        // Consume malformed destinations too, so each URL is scanned once.
        tokenRegex.lastIndex = depth === 0 ? end + 1 : end;
        if (safeUrl) {
          parts.push(
            <a
              key={key++}
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-[var(--md-link-color,var(--v2-accent,var(--color-accent-strong)))]! underline decoration-current/40 underline-offset-2 transition-colors hover:decoration-current"
            >
              <span>{match[2]}</span>
              <ExternalLink
                className="size-3 shrink-0 opacity-70"
                aria-hidden="true"
              />
            </a>,
          );
        } else {
          parts.push(
            <span key={key++}>
              {rawText.slice(match.index, tokenRegex.lastIndex)}
            </span>,
          );
        }
      } else if (match[3] !== undefined) {
        // Bare external URL: https://... or http://...
        const { candidate, trailing } = splitTrailingUrlPunctuation(match[3]);
        const safeUrl = safeExternalUrl(candidate);
        if (safeUrl) {
          parts.push(<BareUrlLink key={key++} href={safeUrl} />);
          if (trailing) {
            parts.push(<span key={key++}>{trailing}</span>);
          }
        } else {
          parts.push(<span key={key++}>{match[3]}</span>);
        }
      } else if (match[4] !== undefined) {
        // Bold
        parts.push(
          <strong key={key++} className="font-semibold">
            {match[4]}
          </strong>,
        );
      } else if (match[5] !== undefined) {
        // Italic with *
        parts.push(
          <em key={key++} className="italic">
            {match[5]}
          </em>,
        );
      } else if (match[6] !== undefined) {
        // Italic with _
        parts.push(
          <em key={key++} className="italic">
            {match[6]}
          </em>,
        );
      }

      lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < rawText.length) {
      parts.push(<span key={key++}>{rawText.slice(lastIndex)}</span>);
    }

    return parts.length > 0 ? parts : rawText;
  };

  const lines = text.split(/\r?\n/);
  const splitRow = (line) =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/(?<!\\)\|$/, "")
      .split(/(?<!\\)\|/)
      .map((cell) => cell.trim().replace(/\\\|/g, "|"));

  const isTableAt = (pos) => {
    const line = lines[pos];
    if (!line || !line.includes("|")) return false;
    const headers = splitRow(line);
    const separator = splitRow(lines[pos + 1] ?? "");
    return (
      separator.length === headers.length &&
      separator.every((cell) => /^:?-{3,}:?$/.test(cell))
    );
  };

  const isBlockStart = (pos) => {
    const line = lines[pos];
    if (line === undefined || !line.trim()) return true;
    if (/^```\w*/.test(line)) return true;
    if (/^#{1,4}\s+.+$/.test(line)) return true;
    if (/^>\s?/.test(line)) return true;
    if (/^[-*]\s+.+$/.test(line)) return true;
    if (/^\d+\.\s+.+$/.test(line)) return true;
    if (isTableAt(pos)) return true;
    return false;
  };

  const blocks = [];
  let blockKey = 0;
  let index = 0;

  while (index < lines.length) {
    const currentLine = lines[index];

    if (!currentLine.trim()) {
      index++;
      continue;
    }

    // 1. Fenced Code Block: ```[lang]
    const codeBlockMatch = currentLine.match(/^```(\w*)/);
    if (codeBlockMatch) {
      const language = codeBlockMatch[1] || "text";
      const codeLines = [];
      index++;
      while (index < lines.length && !lines[index].startsWith("```")) {
        codeLines.push(lines[index]);
        index++;
      }
      const isClosed = index < lines.length && lines[index].startsWith("```");
      if (isClosed) {
        index++; // Skip closing ```
      }
      const codeContent = codeLines.join("\n");
      const langLower = language.toLowerCase();
      if (langLower === "html") {
        blocks.push(
          isClosed ? (
            <HtmlPreview key={blockKey++} code={codeContent} />
          ) : (
            <CodeBlock
              key={blockKey++}
              code={codeContent}
              language={language}
            />
          ),
        );
      } else if (langLower === "mermaid") {
        blocks.push(
          isClosed ? (
            <MermaidDiagram key={blockKey++} code={codeContent} />
          ) : (
            <CodeBlock
              key={blockKey++}
              code={codeContent}
              language={language}
            />
          ),
        );
      } else if (
        langLower === "svg" ||
        ((langLower === "xml" || langLower === "text" || !language) &&
          /<svg[\s>]/i.test(codeContent))
      ) {
        blocks.push(<SvgPreview key={blockKey++} code={codeContent} />);
      } else {
        blocks.push(
          <CodeBlock key={blockKey++} code={codeContent} language={language} />,
        );
      }
      continue;
    }

    // 2. Markdown Table
    if (isTableAt(index)) {
      const headers = splitRow(currentLine);
      const separator = splitRow(lines[index + 1] ?? "");
      const tableKey = blockKey++;
      const alignments = separator.map((cell) =>
        cell.endsWith(":")
          ? cell.startsWith(":")
            ? "center"
            : "right"
          : "left",
      );
      const rows = [];
      index += 2;
      while (
        index < lines.length &&
        lines[index].trim() &&
        lines[index].includes("|")
      ) {
        rows.push(splitRow(lines[index]));
        index++;
      }
      blocks.push(
        <div
          key={tableKey}
          className="my-2 max-w-full overflow-x-auto rounded-lg border border-[var(--color-line)]"
        >
          <table className="w-full border-collapse whitespace-normal text-sm">
            <thead className="bg-[var(--color-surface-muted)]">
              <tr>
                {headers.map((cell, column) => (
                  <th
                    key={column}
                    scope="col"
                    style={{ textAlign: alignments[column] }}
                    className="border-b border-[var(--color-line)] px-3 py-2 font-semibold"
                  >
                    {parseMarkdown(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr
                  key={rowIndex}
                  className="border-b border-[var(--color-line)] last:border-b-0"
                >
                  {headers.map((_, column) => (
                    <td
                      key={column}
                      style={{ textAlign: alignments[column] }}
                      className="min-w-24 px-3 py-2 align-top"
                    >
                      {parseMarkdown(row[column] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // 3. Headings: #, ##, ###, ####
    const h1Match = currentLine.match(/^#\s+(.+)$/);
    if (h1Match) {
      blocks.push(
        <h1
          key={blockKey++}
          className="my-2 text-base font-bold text-[var(--color-text)]"
        >
          {parseMarkdown(h1Match[1])}
        </h1>,
      );
      index++;
      continue;
    }

    const h2Match = currentLine.match(/^##\s+(.+)$/);
    if (h2Match) {
      blocks.push(
        <h2
          key={blockKey++}
          className="my-1.5 text-sm font-bold text-[var(--color-text)]"
        >
          {parseMarkdown(h2Match[1])}
        </h2>,
      );
      index++;
      continue;
    }

    const h3Match = currentLine.match(/^###\s+(.+)$/);
    if (h3Match) {
      blocks.push(
        <h3
          key={blockKey++}
          className="my-1 text-xs font-semibold text-[var(--color-text)]"
        >
          {parseMarkdown(h3Match[1])}
        </h3>,
      );
      index++;
      continue;
    }

    const h4Match = currentLine.match(/^####\s+(.+)$/);
    if (h4Match) {
      blocks.push(
        <h4
          key={blockKey++}
          className="my-0.5 text-xs font-semibold text-[var(--color-text-muted)]"
        >
          {parseMarkdown(h4Match[1])}
        </h4>,
      );
      index++;
      continue;
    }

    // 4. Blockquotes: > line
    if (/^>\s?/.test(currentLine)) {
      const quoteLines = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^>\s?/, ""));
        index++;
      }
      blocks.push(
        <blockquote
          key={blockKey++}
          className="my-2 border-l-2 border-[var(--color-accent)] pl-3 italic text-[var(--color-text-muted)]"
        >
          {quoteLines.map((qLine, qIdx) => (
            <span key={qIdx}>
              {parseMarkdown(qLine)}
              {qIdx < quoteLines.length - 1 && <br />}
            </span>
          ))}
        </blockquote>,
      );
      continue;
    }

    // 5. Lists: Unordered (- or *)
    if (/^[-*]\s+(.+)$/.test(currentLine)) {
      const items = [];
      while (index < lines.length && /^[-*]\s+(.+)$/.test(lines[index])) {
        const itemMatch = lines[index].match(/^[-*]\s+(.+)$/);
        if (itemMatch) items.push(itemMatch[1]);
        index++;
      }
      blocks.push(
        <ul
          key={blockKey++}
          className="my-2 ml-4 min-w-0 list-disc space-y-1 break-words text-sm"
        >
          {items.map((item, itemIdx) => (
            <li key={itemIdx} className="min-w-0 break-words">
              {parseMarkdown(item)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list: \d+\.
    if (/^\d+\.\s+(.+)$/.test(currentLine)) {
      const items = [];
      while (index < lines.length && /^\d+\.\s+(.+)$/.test(lines[index])) {
        const itemMatch = lines[index].match(/^\d+\.\s+(.+)$/);
        if (itemMatch) items.push(itemMatch[1]);
        index++;
      }
      blocks.push(
        <ol
          key={blockKey++}
          className="my-2 ml-4 min-w-0 list-decimal space-y-1 break-words text-sm"
        >
          {items.map((item, itemIdx) => (
            <li key={itemIdx} className="min-w-0 break-words">
              {parseMarkdown(item)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // 6. Regular paragraph: group consecutive plain lines until blank line or next block
    const paraLines = [];
    while (index < lines.length && !isBlockStart(index)) {
      paraLines.push(lines[index]);
      index++;
    }
    blocks.push(
      <p
        key={blockKey++}
        className="my-2 min-w-0 break-words first:mt-0 last:mb-0"
      >
        {paraLines.map((pLine, pIdx) => (
          <span key={pIdx}>
            {parseMarkdown(pLine)}
            {pIdx < paraLines.length - 1 && <br />}
          </span>
        ))}
      </p>,
    );
  }

  return <>{blocks}</>;
};

export default memo(MarkdownText);
