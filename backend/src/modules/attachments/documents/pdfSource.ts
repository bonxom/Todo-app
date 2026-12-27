import { isMarkedAsUntransferable, Worker } from "node:worker_threads";

import type { DocumentSource, FailureCode, SourceUnit } from "./contract.js";
import { failure } from "./contract.js";

const MAX_PAGES = 1_000;
const MAX_PAGE_CODE_POINTS = 1_000_000;
const CLOSE_TIMEOUT_MS = 50;

type CodedError = Error & { code: FailureCode };

type WorkerRequest =
  | { id: number; type: "open"; bytes: ArrayBuffer }
  | { id: number; type: "page"; page: number }
  | { id: number; type: "close" };

type WorkerReply = {
  id?: unknown;
  total?: unknown;
  text?: unknown;
  code?: unknown;
};

type PendingRequest = {
  resolve: (reply: WorkerReply) => void;
  fail: (error: Error) => void;
};

type Entry = {
  resolve: (reply: WorkerReply) => void;
  fail: (error: Error) => void;
};

const WORKER_FAILURE_CODES = new Set<FailureCode>([
  "ATTACHMENT_PARSE_FAILED",
  "PDF_PASSWORD_REQUIRED",
  "NO_EXTRACTABLE_TEXT",
  "ATTACHMENT_LIMIT_EXCEEDED",
  "ATTACHMENT_TIMEOUT",
  "ATTACHMENT_UNAVAILABLE",
]);

function codedError(code: FailureCode): CodedError {
  const error = new Error(failure(code).message) as CodedError;
  error.code = code;
  error.name = code === "ATTACHMENT_TIMEOUT" ? "TimeoutError" : "Error";
  return error;
}

function normalizeWorkerCode(code: unknown): FailureCode {
  if (
    typeof code === "string" &&
    WORKER_FAILURE_CODES.has(code as FailureCode)
  ) {
    return code as FailureCode;
  }
  return "ATTACHMENT_PARSE_FAILED";
}

function isTimeoutReason(reason: unknown): boolean {
  if (reason === "TimeoutError") return true;
  return (
    typeof reason === "object" &&
    reason !== null &&
    "name" in reason &&
    reason.name === "TimeoutError"
  );
}

function abortError(reason: unknown): Error {
  if (isTimeoutReason(reason)) return codedError("ATTACHMENT_TIMEOUT");
  if (reason instanceof Error && reason.name === "AbortError") return reason;
  return new DOMException("The operation was aborted.", "AbortError");
}

function isMemoryError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if (
    "code" in error &&
    (error.code === "ERR_WORKER_OUT_OF_MEMORY" ||
      error.code === "ERR_WORKER_RESOURCE_LIMIT")
  ) {
    return true;
  }
  if (
    "message" in error &&
    typeof error.message === "string" &&
    /out of memory|memory limit|heap|allocation failed|invalid string length/i.test(
      error.message,
    )
  ) {
    return true;
  }
  return false;
}

function workerError(error: unknown): CodedError {
  return codedError(
    isMemoryError(error)
      ? "ATTACHMENT_LIMIT_EXCEEDED"
      : "ATTACHMENT_PARSE_FAILED",
  );
}

function exceedsCodePointLimit(text: string, limit: number): boolean {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) index += 1;
    }
    count += 1;
    if (count > limit) return true;
  }
  return false;
}

function isUnreadablePage(text: string): boolean {
  return text.trim().length === 0;
}

function transferBuffer(bytes: Uint8Array): ArrayBuffer {
  const { buffer } = bytes;
  if (
    bytes.constructor === Uint8Array &&
    buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === buffer.byteLength &&
    !isMarkedAsUntransferable(buffer)
  ) {
    return buffer;
  }
  return new Uint8Array(bytes).buffer;
}

class PdfWorkerClient {
  private readonly worker: Worker;
  private nextId = 0;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly entries = new Set<Entry>();
  private tail: Promise<void> = Promise.resolve();
  private disposed = false;

  constructor() {
    this.worker = new Worker(new URL("./pdfWorker.mjs", import.meta.url), {
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    });
    this.worker.on("message", this.handleMessage);
    this.worker.on("error", this.handleError);
    this.worker.on("exit", this.handleExit);
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  hasActiveWork(): boolean {
    return this.entries.size > 0 || this.pending.size > 0;
  }

  request(
    createMessage: (id: number) => WorkerRequest,
    transferList: readonly ArrayBuffer[] = [],
    signal?: AbortSignal,
  ): Promise<WorkerReply> {
    return new Promise<WorkerReply>((resolve, reject) => {
      let settled = false;
      let activeId: number | null = null;
      const entry: Entry = {
        resolve: (reply) => {
          if (settled) return;
          settled = true;
          this.entries.delete(entry);
          if (activeId !== null) this.pending.delete(activeId);
          signal?.removeEventListener("abort", onAbort);
          resolve(reply);
        },
        fail: (error) => {
          if (settled) return;
          settled = true;
          this.entries.delete(entry);
          if (activeId !== null) this.pending.delete(activeId);
          signal?.removeEventListener("abort", onAbort);
          reject(error);
        },
      };
      const onAbort = () => {
        const error = abortError(signal?.reason);
        entry.fail(error);
        this.terminateWith(error);
      };

      this.entries.add(entry);
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });

      const run = (): void => {
        if (settled) return;
        if (this.disposed) {
          entry.fail(codedError("ATTACHMENT_PARSE_FAILED"));
          return;
        }
        const id = this.nextId;
        this.nextId += 1;
        activeId = id;
        this.pending.set(id, { resolve: entry.resolve, fail: entry.fail });
        try {
          this.worker.postMessage(createMessage(id), transferList);
        } catch {
          this.terminateWith(codedError("ATTACHMENT_PARSE_FAILED"));
        }
      };
      this.tail = this.tail.then(run, run);
    });
  }

  dispose(error?: Error): void {
    this.terminateWith(error ?? codedError("ATTACHMENT_PARSE_FAILED"));
  }

  private terminateWith(error: Error): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detach();
    const entries = [...this.entries];
    this.entries.clear();
    this.pending.clear();
    for (const entry of entries) entry.fail(error);
    try {
      const result = this.worker.terminate();
      if (result && typeof result.catch === "function") result.catch(() => {});
    } catch {
      // The worker may already be gone.
    }
  }

  private detach(): void {
    this.worker.off("message", this.handleMessage);
    this.worker.off("error", this.handleError);
    this.worker.off("exit", this.handleExit);
  }

  private readonly handleMessage = (reply: unknown): void => {
    if (this.disposed) return;
    if (typeof reply !== "object" || reply === null) return;
    if (!("id" in reply)) return;
    const id = reply.id;
    if (typeof id !== "number" || !Number.isSafeInteger(id)) return;
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    pending.resolve(reply as WorkerReply);
  };

  private readonly handleError = (error: unknown): void => {
    if (this.disposed) return;
    this.terminateWith(workerError(error));
  };

  private readonly handleExit = (): void => {
    if (this.disposed) return;
    this.terminateWith(codedError("ATTACHMENT_PARSE_FAILED"));
  };
}

async function closeClient(client: PdfWorkerClient): Promise<void> {
  if (client.isDisposed()) return;
  if (client.hasActiveWork()) {
    client.dispose();
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException("PDF worker close timed out", "TimeoutError"),
    );
  }, CLOSE_TIMEOUT_MS);
  timer.unref?.();
  try {
    await client.request(
      (id) => ({ id, type: "close" }),
      [],
      controller.signal,
    );
  } catch {
    // Close is best effort; the worker is terminated below.
  } finally {
    clearTimeout(timer);
    client.dispose();
  }
}

async function* pageUnits(
  client: PdfWorkerClient,
  total: number,
  start: number,
  signal: AbortSignal,
  isClosed: () => boolean,
): AsyncGenerator<SourceUnit> {
  if (!Number.isSafeInteger(start) || start < 1) return;
  for (let page = start; page <= total; page += 1) {
    if (isClosed()) throw codedError("ATTACHMENT_PARSE_FAILED");
    if (signal.aborted) {
      const error = abortError(signal.reason);
      client.dispose(error);
      throw error;
    }
    let reply: WorkerReply;
    try {
      reply = await client.request(
        (id) => ({ id, type: "page", page }),
        [],
        signal,
      );
    } catch (error) {
      client.dispose(
        error instanceof Error ? error : codedError("ATTACHMENT_PARSE_FAILED"),
      );
      throw error;
    }
    if (reply.code !== undefined) {
      const error = codedError(normalizeWorkerCode(reply.code));
      client.dispose(error);
      throw error;
    }
    if (typeof reply.text !== "string") {
      const error = codedError("ATTACHMENT_PARSE_FAILED");
      client.dispose(error);
      throw error;
    }
    if (exceedsCodePointLimit(reply.text, MAX_PAGE_CODE_POINTS)) {
      const error = codedError("ATTACHMENT_LIMIT_EXCEEDED");
      client.dispose(error);
      throw error;
    }
    const unit: SourceUnit = { unit: page, text: reply.text };
    if (isUnreadablePage(reply.text)) unit.unreadable = true;
    yield unit;
  }
}

export async function openPdfSource(
  bytes: Uint8Array,
  signal: AbortSignal,
): Promise<DocumentSource> {
  const client = new PdfWorkerClient();
  const buffer = transferBuffer(bytes);
  let total: number;
  try {
    const reply = await client.request(
      (id) => ({ id, type: "open", bytes: buffer }),
      [buffer],
      signal,
    );
    if (reply.code !== undefined) {
      throw codedError(normalizeWorkerCode(reply.code));
    }
    if (
      typeof reply.total !== "number" ||
      !Number.isSafeInteger(reply.total) ||
      reply.total < 1
    ) {
      throw codedError("ATTACHMENT_PARSE_FAILED");
    }
    if (reply.total > MAX_PAGES) {
      throw codedError("ATTACHMENT_LIMIT_EXCEEDED");
    }
    total = reply.total;
  } catch (error) {
    client.dispose(
      error instanceof Error ? error : codedError("ATTACHMENT_PARSE_FAILED"),
    );
    throw error;
  }

  let closing: Promise<void> | null = null;
  const source: DocumentSource = {
    unit: "page",
    total,
    units(start, unitSignal) {
      return pageUnits(
        client,
        total,
        start,
        unitSignal,
        () => closing !== null,
      );
    },
    close() {
      if (!closing) closing = closeClient(client);
      return closing;
    },
  };
  return source;
}
