import http from "node:http";
import { randomUUID } from "node:crypto";

const HOST = "127.0.0.1";
const PORT = 19185;
const VISION_ANALYSIS =
  "The image contains a bright blue square on a white background.";

const state = {
  scenario: "direct-read",
  locale: "en",
  query: "Total",
  delayMs: 30000,
  released: false,
  requests: [],
  waiters: [],
};

function sendJson(res, status, value) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(value));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 4 * 1024 * 1024) reject(new Error("Payload too large"));
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function parseJson(value) {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function settleWaiters(aborted) {
  const waiters = state.waiters.splice(0, state.waiters.length);
  for (const waiter of waiters) waiter.resolve(aborted);
}

function releaseWaiters() {
  state.released = true;
  settleWaiters(false);
}

function resetState(body) {
  settleWaiters(true);
  state.scenario =
    typeof body.scenario === "string" && body.scenario.trim()
      ? body.scenario.trim()
      : "direct-read";
  state.locale = body.locale === "vi" ? "vi" : "en";
  state.query =
    typeof body.query === "string" && body.query.trim()
      ? body.query.trim()
      : "Total";
  state.delayMs =
    typeof body.delayMs === "number" && body.delayMs > 0 ? body.delayMs : 30000;
  state.released = false;
  state.requests = [];
}

function waitForRelease(req, res, delayMs) {
  if (state.released) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    let entry;
    const done = (aborted) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      res.off("close", onClose);
      req.off("aborted", onAborted);
      state.waiters = state.waiters.filter((waiter) => waiter !== entry);
      resolve(aborted);
    };
    const onClose = () => {
      if (!res.writableEnded) done(true);
    };
    const onAborted = () => done(true);
    entry = { resolve: done };
    const timer = setTimeout(() => done(false), Math.max(0, delayMs));
    state.waiters.push(entry);
    res.once("close", onClose);
    req.once("aborted", onAborted);
  });
}

function extractAttachments(messages) {
  const found = new Map();
  const scan = (value) => {
    if (typeof value === "string") {
      const objectPattern = /\{[^{}]*"id"\s*:\s*"([0-9a-f-]{36})"[^{}]*\}/gi;
      let match;
      while ((match = objectPattern.exec(value))) {
        try {
          const item = JSON.parse(match[0]);
          if (
            item &&
            typeof item.id === "string" &&
            typeof item.name === "string" &&
            typeof item.mimeType === "string"
          ) {
            found.set(item.name, item);
          }
        } catch {
          // Ignore non-metadata JSON fragments.
        }
      }
    } else if (Array.isArray(value)) {
      for (const entry of value) scan(entry);
    } else if (value && typeof value === "object") {
      for (const entry of Object.values(value)) scan(entry);
    }
  };
  scan(messages);
  return found;
}

function findAttachment(found, name) {
  const wanted = name.toLowerCase();
  for (const [key, value] of found) {
    if (key.toLowerCase() === wanted) return value;
  }
  for (const value of found.values()) {
    if (String(value.name || "").toLowerCase() === wanted) return value;
  }
  return null;
}

function findImage(found) {
  for (const value of found.values()) {
    if (String(value.mimeType || "").startsWith("image/")) return value;
  }
  return null;
}

function turnContext(messages) {
  let lastUserIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "user") {
      lastUserIndex = index;
      break;
    }
  }
  const current = lastUserIndex >= 0 ? messages.slice(lastUserIndex) : messages;
  const rawUser =
    typeof messages[lastUserIndex]?.content === "string"
      ? messages[lastUserIndex].content
      : "";
  const userText = rawUser
    .split(/\n\n(?:Attached|Earlier|Prior)[^\n]*metadata[^\n]*/i)[0]
    .trim();
  const toolCalls = current.flatMap((message) =>
    message?.role === "assistant" && Array.isArray(message.tool_calls)
      ? message.tool_calls
      : [],
  );
  const results = new Map(
    current
      .filter((message) => message?.role === "tool")
      .map((message) => [message.tool_call_id, parseJson(message.content)]),
  );
  const callsByName = (name) =>
    toolCalls.filter((call) => call?.function?.name === name);
  return {
    userText,
    toolCalls,
    hasCall: (name) => callsByName(name).length > 0,
    resultFor: (name) => {
      const call = callsByName(name).at(-1);
      return call ? results.get(call.id) : undefined;
    },
  };
}

function okResult(result) {
  return Boolean(result && result.ok === true && Array.isArray(result.items));
}

function failureCode(result) {
  if (!result) return "MISSING_RESULT";
  if (result.ok === false) return result.code || "FAILED";
  if (result.isError) return result.code || "ERROR";
  return null;
}

function extractPosition(userText, kind) {
  const pattern =
    kind === "page" ? /(?:page|trang)\s+(\d+)/i : /(?:line|dòng)\s+(\d+)/i;
  const match = pattern.exec(userText || "");
  if (match) return Number(match[1]);
  return kind === "page" ? 3 : 2;
}

function citationFromResult(result, options = {}) {
  const items = Array.isArray(result?.items) ? result.items : [];
  const item =
    items.find(
      (entry) => options.unit != null && entry.unit === options.unit,
    ) ??
    items.find(
      (entry) =>
        options.contains &&
        String(entry.text || "")
          .toLowerCase()
          .includes(String(options.contains).toLowerCase()),
    ) ??
    items[0];
  if (!item) return null;
  const lines = String(item.text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const picked =
    (options.contains &&
      lines.find((line) =>
        line.toLowerCase().includes(String(options.contains).toLowerCase()),
      )) ||
    lines[0] ||
    String(item.text ?? "").trim();
  return {
    name: result.name || "",
    unit: item.unit,
    unitKind: result.unit || "line",
    text: picked.replace(/\s+/g, " "),
  };
}

function citeText(locale, citation) {
  const kindWord =
    citation.unitKind === "page"
      ? locale === "vi"
        ? "trang"
        : "page"
      : citation.unitKind === "record"
        ? locale === "vi"
          ? "bản ghi"
          : "record"
        : locale === "vi"
          ? "dòng"
          : "line";
  return `${citation.name} — ${kindWord} ${citation.unit}: ${citation.text}`;
}

function failureText(locale, name, result) {
  const code = failureCode(result);
  return locale === "vi"
    ? `${name || "Tệp"} không đọc được (${code}).`
    : `${name || "Attachment"} could not be read (${code}).`;
}

function makeToolCall(kind, name, args) {
  return {
    id: `call_att_${kind}_${randomUUID().slice(0, 8)}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) },
  };
}

function finalOutcome(content, hold = false) {
  return { content, toolCall: null, hold };
}

function callOutcome(toolCall) {
  return { content: null, toolCall, hold: false };
}

function buildAgentOutcome(turn, found) {
  const locale = state.locale;
  const scenario = state.scenario;

  if (scenario === "direct-read") {
    const attachment = findAttachment(found, "notes.md");
    if (!attachment) {
      return finalOutcome(
        "Missing attachment metadata for notes.md in the current provider context.",
      );
    }
    if (!turn.hasCall("read_attachment")) {
      return callOutcome(
        makeToolCall("read", "read_attachment", {
          attachmentId: attachment.id,
        }),
      );
    }
    const readResult = turn.resultFor("read_attachment");
    if (!okResult(readResult)) {
      return finalOutcome(failureText(locale, attachment.name, readResult));
    }
    const line = extractPosition(turn.userText, "line");
    const citation = citationFromResult(readResult, {
      unit: line,
      contains: "Deadline",
    });
    if (!citation) {
      return finalOutcome(
        `No line ${line} was returned for ${attachment.name}.`,
      );
    }
    return finalOutcome(citeText(locale, citation));
  }

  if (scenario === "search-read") {
    const attachment = findAttachment(found, "invoice.csv");
    if (!attachment) {
      return finalOutcome(
        "Missing attachment metadata for invoice.csv in the current provider context.",
      );
    }
    if (!turn.hasCall("search_attachment")) {
      return callOutcome(
        makeToolCall("search", "search_attachment", {
          attachmentId: attachment.id,
          query: state.query,
        }),
      );
    }
    const searchResult = turn.resultFor("search_attachment");
    if (!okResult(searchResult)) {
      return finalOutcome(failureText(locale, attachment.name, searchResult));
    }
    const searchItems = searchResult.items;
    if (searchItems.length === 0) {
      if (searchResult.nextCursor) {
        return callOutcome(
          makeToolCall("search", "search_attachment", {
            attachmentId: attachment.id,
            query: state.query,
            cursor: searchResult.nextCursor,
          }),
        );
      }
      return finalOutcome(
        locale === "vi"
          ? `Không tìm thấy "${state.query}" trong ${attachment.name}.`
          : `No match for "${state.query}" in ${attachment.name}.`,
      );
    }
    const hitUnit = searchItems[0].unit;
    if (!turn.hasCall("read_attachment")) {
      return callOutcome(
        makeToolCall("read", "read_attachment", {
          attachmentId: attachment.id,
          start: hitUnit,
          end: hitUnit,
        }),
      );
    }
    const readResult = turn.resultFor("read_attachment");
    if (!okResult(readResult)) {
      return finalOutcome(failureText(locale, attachment.name, readResult));
    }
    const citation = citationFromResult(readResult, {
      unit: hitUnit,
      contains: state.query,
    });
    if (!citation) {
      return finalOutcome(
        `No record ${hitUnit} was returned for ${attachment.name}.`,
      );
    }
    return finalOutcome(citeText(locale, citation));
  }

  if (scenario === "pdf-mixed") {
    const attachment = findAttachment(found, "mixed.pdf");
    if (!attachment) {
      return finalOutcome(
        "Missing attachment metadata for mixed.pdf in the current provider context.",
      );
    }
    const page = extractPosition(turn.userText, "page");
    if (!turn.hasCall("read_attachment")) {
      return callOutcome(
        makeToolCall("read", "read_attachment", {
          attachmentId: attachment.id,
          start: page,
          end: page,
        }),
      );
    }
    const readResult = turn.resultFor("read_attachment");
    if (!okResult(readResult)) {
      return finalOutcome(failureText(locale, attachment.name, readResult));
    }
    const citation = citationFromResult(readResult, {
      unit: page,
      contains: "Deadline",
    });
    if (!citation) {
      return finalOutcome(
        `Page ${page} was not available for ${attachment.name}.`,
      );
    }
    return finalOutcome(citeText(locale, citation));
  }

  if (scenario === "pdf-scan") {
    const attachment = findAttachment(found, "scan.pdf");
    if (!attachment) {
      return finalOutcome(
        "Missing attachment metadata for scan.pdf in the current provider context.",
      );
    }
    if (!turn.hasCall("read_attachment")) {
      return callOutcome(
        makeToolCall("read", "read_attachment", {
          attachmentId: attachment.id,
        }),
      );
    }
    const readResult = turn.resultFor("read_attachment");
    if (okResult(readResult) && readResult.items.length > 0) {
      const citation = citationFromResult(readResult);
      return finalOutcome(citeText(locale, citation));
    }
    const code = okResult(readResult)
      ? "NO_EXTRACTABLE_TEXT"
      : failureCode(readResult);
    return finalOutcome(
      locale === "vi"
        ? `${attachment.name} không có lớp chữ có thể trích xuất (\`${code}\`); cần OCR và tính năng này chưa khả dụng.`
        : `${attachment.name} has no extractable text (\`${code}\`); OCR is required and is not available.`,
    );
  }

  if (scenario === "apply-write") {
    const attachment = findAttachment(found, "notes.md");
    if (!attachment) {
      return finalOutcome(
        "Missing attachment metadata for notes.md in the current provider context.",
      );
    }
    if (!turn.hasCall("read_attachment")) {
      return callOutcome(
        makeToolCall("read", "read_attachment", {
          attachmentId: attachment.id,
        }),
      );
    }
    const readResult = turn.resultFor("read_attachment");
    if (!okResult(readResult)) {
      return finalOutcome(failureText(locale, attachment.name, readResult));
    }
    const line = extractPosition(turn.userText, "line");
    const citation = citationFromResult(readResult, {
      unit: line,
      contains: "Deadline",
    });
    const title = `Follow up: ${citation?.text ?? "review attachment"}`;
    if (!turn.hasCall("orbit_create_task")) {
      return callOutcome(
        makeToolCall("write", "orbit_create_task", {
          idempotencyKey: randomUUID(),
          title,
        }),
      );
    }
    const writeResult = turn.resultFor("orbit_create_task");
    if (writeResult?.isError || writeResult?.ok === false) {
      return finalOutcome(
        `Could not create the follow-up task (${writeResult?.code || "WRITE_FAILED"}).`,
      );
    }
    const createdTitle =
      writeResult?.task?.title ??
      writeResult?.title ??
      writeResult?.data?.task?.title ??
      title;
    return finalOutcome(`Created task: ${createdTitle}`);
  }

  if (scenario === "image-analyze") {
    const attachment = findImage(found);
    if (!attachment) {
      return finalOutcome(
        "Missing image attachment metadata in the current provider context.",
      );
    }
    if (!turn.hasCall("analyze_image")) {
      return callOutcome(
        makeToolCall("vision", "analyze_image", {
          attachmentId: attachment.id,
          prompt: "Describe the visible content in this image.",
        }),
      );
    }
    const visionResult = turn.resultFor("analyze_image");
    if (visionResult?.analysis) {
      return finalOutcome(
        `${visionResult.name || attachment.name}: ${visionResult.analysis}`,
      );
    }
    return finalOutcome(
      `${attachment.name} could not be analyzed (${visionResult?.code || "VISION_FAILED"}).`,
    );
  }

  if (scenario === "delayed-read") {
    const attachment = findAttachment(found, "notes.md");
    if (!attachment) {
      return finalOutcome(
        "Missing attachment metadata for notes.md in the current provider context.",
      );
    }
    if (!turn.hasCall("read_attachment")) {
      return callOutcome(
        makeToolCall("read", "read_attachment", {
          attachmentId: attachment.id,
        }),
      );
    }
    const readResult = turn.resultFor("read_attachment");
    if (!okResult(readResult)) {
      return finalOutcome(
        failureText(locale, attachment.name, readResult),
        true,
      );
    }
    const line = extractPosition(turn.userText, "line");
    const citation = citationFromResult(readResult, {
      unit: line,
      contains: "Deadline",
    });
    return finalOutcome(
      citation
        ? citeText(locale, citation)
        : `No line ${line} was returned for ${attachment.name}.`,
      true,
    );
  }

  return finalOutcome(`Unknown fixture scenario: ${scenario}`);
}

function writeChunk(res, delta, finishReason) {
  if (res.destroyed || res.writableEnded) return;
  res.write(
    `data: ${JSON.stringify({
      id: "chatcmpl-attachment-fixture",
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "attachment-fixture",
      choices: [
        {
          index: 0,
          delta,
          finish_reason: finishReason,
          logprobs: null,
        },
      ],
    })}\n\n`,
  );
}

function sendOutcome(res, stream, outcome) {
  if (res.writableEnded || res.destroyed) return;
  const toolCall = outcome.toolCall ?? null;
  const content = outcome.content ?? null;
  if (!stream) {
    sendJson(res, 200, {
      id: "chatcmpl-attachment-fixture",
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: "attachment-fixture",
      choices: [
        {
          index: 0,
          finish_reason: toolCall ? "tool_calls" : "stop",
          message: toolCall
            ? {
                role: "assistant",
                content,
                tool_calls: [toolCall],
              }
            : { role: "assistant", content: content ?? "" },
        },
      ],
    });
    return;
  }
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  if (toolCall) {
    writeChunk(
      res,
      {
        role: "assistant",
        tool_calls: [
          {
            index: 0,
            id: toolCall.id,
            type: "function",
            function: toolCall.function,
          },
        ],
      },
      "tool_calls",
    );
  } else {
    if (content) writeChunk(res, { role: "assistant", content }, null);
    writeChunk(res, {}, "stop");
  }
  res.end("data: [DONE]\n\n");
}

async function handleChatCompletions(req, res) {
  const body = await readJsonBody(req);
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const stream = body.stream === true;
  const tools = Array.isArray(body.tools) ? body.tools : [];
  const toolNames = tools
    .map((tool) => tool?.function?.name)
    .filter((name) => typeof name === "string");
  const hasImage = messages.some(
    (message) =>
      Array.isArray(message?.content) &&
      message.content.some(
        (part) => part?.type === "image_url" || Boolean(part?.image_url),
      ),
  );
  const turn = turnContext(messages);
  state.requests.push({
    scenario: state.scenario,
    stream,
    toolNames,
    hasImage,
    userText: turn.userText.slice(0, 200),
    calledTools: turn.toolCalls
      .map((call) => call?.function?.name)
      .filter((name) => typeof name === "string"),
  });
  if (state.requests.length > 200) state.requests.shift();

  if (hasImage) {
    sendOutcome(res, stream, finalOutcome(VISION_ANALYSIS));
    return;
  }

  const found = extractAttachments(messages);
  const outcome = buildAgentOutcome(turn, found);
  if (outcome.hold) {
    const aborted = await waitForRelease(req, res, state.delayMs);
    if (aborted || res.destroyed || res.writableEnded) return;
  }
  sendOutcome(res, stream, outcome);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  try {
    if (req.method === "GET" && url.pathname === "/__test/health") {
      return sendJson(res, 200, { ok: true, scenario: state.scenario });
    }
    if (req.method === "POST" && url.pathname === "/__test/reset") {
      const body = await readJsonBody(req);
      resetState(body);
      return sendJson(res, 200, { ok: true, scenario: state.scenario });
    }
    if (req.method === "GET" && url.pathname === "/__test/requests") {
      return sendJson(res, 200, { requests: state.requests });
    }
    if (req.method === "POST" && url.pathname === "/__test/release") {
      releaseWaiters();
      return sendJson(res, 200, { released: true });
    }
    if (req.method === "GET" && url.pathname === "/v1/models") {
      return sendJson(res, 200, {
        object: "list",
        data: [{ id: "attachment-fixture", object: "model" }],
      });
    }
    if (
      req.method === "POST" &&
      (url.pathname === "/v1/chat/completions" ||
        url.pathname === "/chat/completions")
    ) {
      await handleChatCompletions(req, res);
      return;
    }
    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    if (!res.headersSent) {
      res.writeHead(400, { "Content-Type": "application/json" });
    }
    res.end(
      JSON.stringify({
        error: error instanceof Error ? error.message : "Invalid request",
      }),
    );
  }
});

server.listen(PORT, HOST, () => {
  console.log(
    JSON.stringify({
      status: "listening",
      baseUrl: `http://${HOST}:${PORT}/v1`,
    }),
  );
});

function shutdown() {
  settleWaiters(true);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
