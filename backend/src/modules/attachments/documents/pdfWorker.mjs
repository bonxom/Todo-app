import { parentPort } from "node:worker_threads";

import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const MAX_PAGES = 1_000;
const MAX_PAGE_CODE_POINTS = 1_000_000;
const WORKER_FAILURE_CODES = new Set([
  "ATTACHMENT_PARSE_FAILED",
  "PDF_PASSWORD_REQUIRED",
  "NO_EXTRACTABLE_TEXT",
  "ATTACHMENT_LIMIT_EXCEEDED",
  "ATTACHMENT_TIMEOUT",
  "ATTACHMENT_UNAVAILABLE",
]);

let loadingTask = null;
let document = null;

function codedFailure(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function isMemoryError(error) {
  if (!error || typeof error !== "object") return false;
  if (
    error.code === "ERR_WORKER_OUT_OF_MEMORY" ||
    error.code === "ERR_WORKER_RESOURCE_LIMIT"
  ) {
    return true;
  }
  const message = typeof error.message === "string" ? error.message : "";
  return /out of memory|memory limit|heap|allocation failed|invalid string length/i.test(
    message,
  );
}

function codeForError(error) {
  if (isMemoryError(error)) return "ATTACHMENT_LIMIT_EXCEEDED";
  const code = error && typeof error.code === "string" ? error.code : null;
  if (code && WORKER_FAILURE_CODES.has(code)) return code;
  if (error && error.name === "PasswordException") {
    return "PDF_PASSWORD_REQUIRED";
  }
  return "ATTACHMENT_PARSE_FAILED";
}

function send(message) {
  try {
    parentPort?.postMessage(message);
  } catch {
    // The parent may already have terminated the worker.
  }
}

function hasPdfHeader(data) {
  if (data.length < 5) return false;
  const limit = Math.min(data.length - 5, 1_024);
  for (let index = 0; index <= limit; index += 1) {
    if (
      data[index] === 0x25 &&
      data[index + 1] === 0x50 &&
      data[index + 2] === 0x44 &&
      data[index + 3] === 0x46 &&
      data[index + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

function toBytes(bytes) {
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  if (ArrayBuffer.isView(bytes)) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return null;
}

async function destroyCurrent() {
  const task = loadingTask;
  loadingTask = null;
  document = null;
  if (!task) return;
  try {
    await task.destroy();
  } catch {
    // Ignore cleanup failures.
  }
}

function countWithinBudget(value, budget) {
  let count = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) index += 1;
    }
    count += 1;
    if (count > budget) return -1;
  }
  return count;
}

async function extractPageText(page) {
  const chunks = [];
  let codePoints = 0;
  const append = (value) => {
    if (!value) return;
    const added = countWithinBudget(value, MAX_PAGE_CODE_POINTS - codePoints);
    if (added < 0) throw codedFailure("ATTACHMENT_LIMIT_EXCEEDED");
    codePoints += added;
    chunks.push(value);
  };

  for await (const content of page.streamTextContent()) {
    const items = Array.isArray(content?.items) ? content.items : [];
    for (const item of items) {
      if (!item || typeof item.str !== "string") continue;
      append(item.str);
      if (item.hasEOL) append("\n");
    }
  }
  return chunks.join("");
}

async function handleOpen(id, bytes) {
  await destroyCurrent();
  const data = toBytes(bytes);
  if (!data || !hasPdfHeader(data)) {
    send({ id, code: "ATTACHMENT_PARSE_FAILED" });
    return;
  }

  const task = pdfjs.getDocument({
    data,
    verbosity: 0,
    isEvalSupported: false,
    useWorkerFetch: false,
    useWasm: false,
    disableFontFace: true,
    useSystemFonts: false,
    disableAutoFetch: true,
    disableStream: true,
    disableRange: true,
    stopAtErrors: true,
    enableXfa: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    fontExtraProperties: false,
  });
  loadingTask = task;
  try {
    const pdfDocument = await task.promise;
    if (
      !pdfDocument ||
      !Number.isSafeInteger(pdfDocument.numPages) ||
      pdfDocument.numPages < 1
    ) {
      throw codedFailure("ATTACHMENT_PARSE_FAILED");
    }
    if (pdfDocument.numPages > MAX_PAGES) {
      throw codedFailure("ATTACHMENT_LIMIT_EXCEEDED");
    }
    document = pdfDocument;
    send({ id, total: pdfDocument.numPages });
  } catch (error) {
    const code = codeForError(error);
    await destroyCurrent();
    send({ id, code });
  }
}

async function handlePage(id, pageNumber) {
  if (!document) {
    send({ id, code: "ATTACHMENT_PARSE_FAILED" });
    return;
  }
  if (
    !Number.isSafeInteger(pageNumber) ||
    pageNumber < 1 ||
    pageNumber > document.numPages
  ) {
    send({ id, code: "ATTACHMENT_PARSE_FAILED" });
    return;
  }
  let page = null;
  try {
    page = await document.getPage(pageNumber);
    const text = await extractPageText(page);
    send({ id, text });
  } catch (error) {
    send({ id, code: codeForError(error) });
  } finally {
    try {
      page?.cleanup();
    } catch {
      // Ignore page cleanup failures.
    }
  }
}

async function handleClose(id) {
  await destroyCurrent();
  send({ id });
}

async function handle(message) {
  if (!message || typeof message !== "object") return;
  const { id, type } = message;
  if (!Number.isSafeInteger(id) || id < 0) return;
  try {
    if (type === "open") {
      await handleOpen(id, message.bytes);
    } else if (type === "page") {
      await handlePage(id, message.page);
    } else if (type === "close") {
      await handleClose(id);
    } else {
      send({ id, code: "ATTACHMENT_PARSE_FAILED" });
    }
  } catch (error) {
    send({ id, code: codeForError(error) });
  }
}

if (parentPort) {
  let chain = Promise.resolve();
  parentPort.on("message", (message) => {
    chain = chain.then(
      () => handle(message),
      () => handle(message),
    );
  });
}
