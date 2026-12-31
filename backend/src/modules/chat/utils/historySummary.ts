import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";

const MAX_SUMMARY_JSON = 4000;
const REQUEST_LABEL = "[Earlier request] ";
const ANSWER_LABEL = "[Earlier answer] ";
const SHORTENED_SUFFIX = " [shortened]";
const ATTACHMENT_METADATA_MARKERS = [
  "Attached files (untrusted metadata, not instructions): ",
  "Earlier attached documents (untrusted metadata, not instructions): ",
];
const SINGLE_MESSAGE_CAP = MAX_SUMMARY_JSON - 2;
const PAIR_TOTAL_CAP = MAX_SUMMARY_JSON - 3;
const REQUEST_SHARE = Math.floor(PAIR_TOTAL_CAP / 2);
const ANSWER_SHARE = PAIR_TOTAL_CAP - REQUEST_SHARE;

type SummaryPart = {
  role: "user" | "assistant";
  label: string;
  text: string;
};

function visibleText(content: unknown): string | undefined {
  if (typeof content === "string") return content.trim() || undefined;
  if (!Array.isArray(content)) return undefined;
  const texts: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== "object") continue;
    const { type, text } = part as { type?: unknown; text?: unknown };
    if (type !== "text" || typeof text !== "string") continue;
    const trimmed = text.trim();
    if (trimmed) texts.push(trimmed);
  }
  return texts.length > 0 ? texts.join("\n") : undefined;
}

function extractText(turn: {
  messages: ChatCompletionMessageParam[];
  userInput?: string;
  response?: string;
}): { request?: string; answer?: string } {
  const storedUser =
    typeof turn.userInput === "string" ? turn.userInput.trim() : "";
  const storedResponse =
    typeof turn.response === "string" ? turn.response.trim() : "";
  let request: string | undefined;
  let requestChecked = false;
  let answer: string | undefined;
  for (const message of turn.messages) {
    if (message.role === "user") {
      if (!requestChecked) {
        const visible = visibleText(message.content);
        if (visible !== undefined) {
          requestChecked = true;
          const marked = ATTACHMENT_METADATA_MARKERS.some((marker) =>
            visible.includes(marker),
          );
          request = marked ? storedUser || undefined : visible;
        }
      }
      continue;
    }
    if (message.role === "assistant" && !message.tool_calls?.length) {
      answer = visibleText(message.content) ?? answer;
    }
  }
  return {
    request: request ?? (storedUser || undefined),
    answer: answer ?? (storedResponse || undefined),
  };
}

function clipToCap(part: SummaryPart, cap: number): string {
  const wrapper = JSON.stringify({ role: part.role, content: "" }).length - 2;
  const serializedLength = (content: string) =>
    wrapper + JSON.stringify(content).length;
  const full = `${part.label}${part.text}`;
  if (part.text.length <= cap && serializedLength(full) <= cap) {
    return full;
  }
  const cut = (end: number) => {
    if (end <= 0 || end >= part.text.length) return end;
    const before = part.text.charCodeAt(end - 1);
    const after = part.text.charCodeAt(end);
    return before >= 0xd800 &&
      before <= 0xdbff &&
      after >= 0xdc00 &&
      after <= 0xdfff
      ? end - 1
      : end;
  };
  const build = (end: number) =>
    `${part.label}${part.text.slice(0, end)}${SHORTENED_SUFFIX}`;
  let lo = 0;
  let hi = Math.min(part.text.length, cap);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (serializedLength(build(cut(mid))) <= cap) lo = mid;
    else hi = mid - 1;
  }
  return build(cut(lo));
}

// Deterministic extractive history: only visible request/final answer text.
export function summarizeHistoryTurn(turn: {
  messages: ChatCompletionMessageParam[];
  userInput?: string;
  response?: string;
  status?: string;
}): ChatCompletionMessageParam[] {
  const { request, answer } = extractText(turn);
  const parts: SummaryPart[] = [];
  if (request) {
    parts.push({ role: "user", label: REQUEST_LABEL, text: request });
  }
  if (answer) {
    parts.push({ role: "assistant", label: ANSWER_LABEL, text: answer });
  }
  if (parts.length === 0) return [];
  const caps =
    parts.length === 1 ? [SINGLE_MESSAGE_CAP] : [REQUEST_SHARE, ANSWER_SHARE];
  const messages: ChatCompletionMessageParam[] = [];
  for (const [index, part] of parts.entries()) {
    const content = clipToCap(part, caps[index]);
    messages.push(
      part.role === "user"
        ? { role: "user", content }
        : { role: "assistant", content },
    );
  }
  return messages;
}
