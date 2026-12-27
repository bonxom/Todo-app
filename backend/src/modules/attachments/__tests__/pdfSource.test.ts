import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import type * as NodeWorkerThreads from "node:worker_threads";
import type { WorkerOptions } from "node:worker_threads";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AttachmentView } from "../attachment.types.js";
import type { DocumentRequest } from "../documents/contract.js";
import { openPdfSource } from "../documents/pdfSource.js";
import { selectWindow } from "../documents/windows.js";

async function collectAsync<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

type WorkerRequest = {
  id: number;
  type: "open" | "page" | "close";
  bytes?: ArrayBuffer;
  page?: number;
};

type WorkerReply = {
  id: number;
  total?: number;
  text?: string;
  code?: string;
};

type WorkerHandler = (
  request: WorkerRequest,
  worker: ControlledWorkerStub,
) => void;

const attachmentId = "74d41021-c164-4250-b262-3d93dba7ebcf";
const fixtureDirectory = new URL(
  "../../../../test/fixtures/attachments/",
  import.meta.url,
);
const minimalPdf = new Uint8Array([37, 80, 68, 70]);

const workerHarness = vi.hoisted(() => ({
  factory: null as
    null | ((url: URL | string, options?: WorkerOptions) => unknown),
}));

vi.mock("node:worker_threads", async (importOriginal) => {
  const actual = await importOriginal<typeof NodeWorkerThreads>();
  return {
    ...actual,
    Worker: function ControlledWorker(
      url: URL | string,
      options?: WorkerOptions,
    ) {
      return workerHarness.factory
        ? workerHarness.factory(url, options)
        : new actual.Worker(url, options);
    },
  };
});

vi.mock("worker_threads", async (importOriginal) => {
  const actual = await importOriginal<typeof NodeWorkerThreads>();
  return {
    ...actual,
    Worker: function ControlledWorker(
      url: URL | string,
      options?: WorkerOptions,
    ) {
      return workerHarness.factory
        ? workerHarness.factory(url, options)
        : new actual.Worker(url, options);
    },
  };
});

class ControlledWorkerStub extends EventEmitter {
  readonly posted: {
    message: WorkerRequest;
    transferList: readonly unknown[];
  }[] = [];
  terminateCalls = 0;
  private readonly handler: WorkerHandler;

  constructor(handler: WorkerHandler) {
    super();
    this.handler = handler;
  }

  postMessage(
    message: WorkerRequest,
    transferList: readonly unknown[] = [],
  ): void {
    this.posted.push({ message, transferList });
    queueMicrotask(() => {
      try {
        this.handler(message, this);
      } catch (error) {
        if (this.listenerCount("error") > 0) this.emit("error", error);
      }
    });
  }

  reply(reply: WorkerReply): void {
    queueMicrotask(() => this.emit("message", reply));
  }

  terminate(): Promise<number> {
    this.terminateCalls += 1;
    return Promise.resolve(0);
  }

  ref(): this {
    return this;
  }

  unref(): this {
    return this;
  }
}

function installControlledWorker(handler: WorkerHandler) {
  const instances: ControlledWorkerStub[] = [];
  const urls: Array<URL | string> = [];
  const options: unknown[] = [];
  workerHarness.factory = (url, workerOptions) => {
    urls.push(url);
    options.push(workerOptions);
    const worker = new ControlledWorkerStub(handler);
    instances.push(worker);
    return worker;
  };
  return { instances, urls, options };
}

const fileFor = (name: string, size: number): AttachmentView => ({
  id: attachmentId,
  name,
  mimeType: "application/pdf",
  size,
});

afterEach(() => {
  workerHarness.factory = null;
});

describe("openPdfSource real fixtures", () => {
  it("opens a mixed PDF and marks page 2 unreadable", async () => {
    const bytes = await readFile(new URL("mixed.pdf", fixtureDirectory));
    const signal = new AbortController().signal;
    const pdf = await openPdfSource(bytes, signal);
    try {
      expect(pdf.total).toBe(3);
      const pages = await collectAsync(pdf.units(2, signal));
      expect(pages).toHaveLength(2);
      expect(pages[0]).toMatchObject({ unit: 2, unreadable: true });
      expect(pages[1].unit).toBe(3);
      expect(pages[1].text).toContain("Deadline");
      expect(pages.some((page) => page.unit === 1)).toBe(false);
    } finally {
      await pdf.close();
    }
  });

  it("keeps search and read page numbers aligned", async () => {
    const bytes = await readFile(new URL("mixed.pdf", fixtureDirectory));
    const file = fileFor("mixed.pdf", bytes.length);
    const signal = new AbortController().signal;
    const pdf = await openPdfSource(bytes, signal);
    try {
      const readRequest: DocumentRequest = {
        tool: "read_attachment",
        args: { attachmentId, start: 1, end: 3 },
      };
      const read = await selectWindow(pdf, readRequest, file, 48_000, signal);
      expect(read.ok).toBe(true);
      if (!read.ok) throw new Error(read.code);
      expect(read.unit).toBe("page");
      expect(read.total).toBe(3);
      expect(read.unreadablePages).toEqual([2]);
      expect(read.items.map((item) => item.unit)).toEqual([1, 3]);
      expect(read.items[0].text).toContain(
        "Synthetic attachment test document",
      );
      expect(read.items[1].text).toContain("Deadline: 14 May");

      const searchRequest: DocumentRequest = {
        tool: "search_attachment",
        args: { attachmentId, query: "deadline" },
      };
      const search = await selectWindow(
        pdf,
        searchRequest,
        file,
        48_000,
        signal,
      );
      expect(search.ok).toBe(true);
      if (!search.ok) throw new Error(search.code);
      expect(search.unit).toBe("page");
      expect(search.total).toBe(3);
      expect(search.unreadablePages).toEqual([2]);
      expect(search.items.map((item) => item.unit)).toEqual([3]);
      expect(search.items[0].text.toLowerCase()).toContain("deadline");

      const pageThree: DocumentRequest = {
        tool: "read_attachment",
        args: { attachmentId, start: 3, end: 3 },
      };
      const targeted = await selectWindow(pdf, pageThree, file, 48_000, signal);
      expect(targeted.ok).toBe(true);
      if (!targeted.ok) throw new Error(targeted.code);
      expect(targeted.items.map((item) => item.unit)).toEqual([3]);
      expect(targeted.unreadablePages).toEqual([]);
      expect(targeted.items[0].text).toContain("Deadline: 14 May");
    } finally {
      await pdf.close();
    }
  });

  it("rejects an encrypted PDF with PDF_PASSWORD_REQUIRED", async () => {
    const bytes = await readFile(new URL("locked.pdf", fixtureDirectory));
    await expect(
      openPdfSource(bytes, new AbortController().signal),
    ).rejects.toMatchObject({ code: "PDF_PASSWORD_REQUIRED" });
  });

  it("returns NO_EXTRACTABLE_TEXT for a scan-only read", async () => {
    const bytes = await readFile(new URL("scan.pdf", fixtureDirectory));
    const signal = new AbortController().signal;
    const pdf = await openPdfSource(bytes, signal);
    try {
      expect(pdf.total).toBe(1);
      const request: DocumentRequest = {
        tool: "read_attachment",
        args: { attachmentId, start: 1, end: 1 },
      };
      const result = await selectWindow(
        pdf,
        request,
        fileFor("scan.pdf", bytes.length),
        48_000,
        signal,
      );
      expect(result).toMatchObject({
        ok: false,
        code: "NO_EXTRACTABLE_TEXT",
      });
    } finally {
      await pdf.close();
    }
  });

  it.each([
    ["invalid header", "not a pdf"],
    ["malformed structure", "%PDF-1.7\nnot a valid pdf structure\n%%EOF\n"],
  ])("rejects %s with ATTACHMENT_PARSE_FAILED", async (_name, contents) => {
    const bytes = new TextEncoder().encode(contents);
    await expect(
      openPdfSource(bytes, new AbortController().signal),
    ).rejects.toMatchObject({ code: "ATTACHMENT_PARSE_FAILED" });
  });
});

describe("openPdfSource worker protocol and limits", () => {
  it("launches the .mjs worker with a 128 MiB heap limit", async () => {
    const controlled = installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1 });
      } else if (request.type === "close") {
        worker.reply({ id: request.id });
      }
    });
    const bytes = minimalPdf;
    const pdf = await openPdfSource(bytes, new AbortController().signal);
    await pdf.close();

    expect(controlled.urls).toHaveLength(1);
    const url = controlled.urls[0];
    expect(url).toBeInstanceOf(URL);
    expect(String(url)).toMatch(
      /^file:\/\/.*\/attachments\/documents\/pdfWorker\.mjs$/,
    );
    expect(controlled.options[0]).toMatchObject({
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    });
    const [open] = controlled.instances[0].posted;
    expect(open.message.bytes).toBe(bytes.buffer);
    expect(open.transferList).toContain(bytes.buffer);
  });

  it.each([
    Buffer.alloc(minimalPdf.length),
    new Uint8Array(new SharedArrayBuffer(minimalPdf.length)),
  ])("copies non-dedicated PDF bytes before transfer (%#)", async (bytes) => {
    bytes.set(minimalPdf);
    const controlled = installControlledWorker((request, worker) => {
      worker.reply({ id: request.id, total: 1 });
    });
    const pdf = await openPdfSource(bytes, new AbortController().signal);
    await pdf.close();

    const [open] = controlled.instances[0].posted;
    const transferred = open.message.bytes;
    expect(transferred).not.toBe(bytes.buffer);
    if (!(transferred instanceof ArrayBuffer)) throw new Error("missing bytes");
    expect(new Uint8Array(transferred)).toEqual(minimalPdf);
    expect(open.transferList).toContain(transferred);
  });

  it("transfers an exact-length dedicated ArrayBuffer with unique IDs", async () => {
    const controlled = installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1 });
      } else if (request.type === "page") {
        worker.reply({ id: request.id, text: `page ${request.page}` });
      } else {
        worker.reply({ id: request.id });
      }
    });
    const sourceBytes = await readFile(new URL("mixed.pdf", fixtureDirectory));
    const padded = new Uint8Array(sourceBytes.length + 16);
    padded.set(sourceBytes, 8);
    const view = padded.subarray(8, 8 + sourceBytes.length);

    const pdf = await openPdfSource(view, new AbortController().signal);
    const pages = await collectAsync(
      pdf.units(1, new AbortController().signal),
    );
    await pdf.close();

    const worker = controlled.instances[0];
    const [open, page, close] = worker.posted;
    expect(open.message.type).toBe("open");
    const transferred = open.message.bytes;
    expect(transferred).toBeInstanceOf(ArrayBuffer);
    if (!(transferred instanceof ArrayBuffer)) throw new Error("missing bytes");
    expect(transferred.byteLength).toBe(sourceBytes.length);
    expect(new Uint8Array(transferred)).toEqual(new Uint8Array(sourceBytes));
    expect(open.transferList).toContain(transferred);
    expect(page.message).toMatchObject({ type: "page", page: 1 });
    expect(close.message.type).toBe("close");

    const ids = worker.posted.map(({ message }) => message.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(Number.isSafeInteger(id)).toBe(true);
      expect(id).toBeGreaterThanOrEqual(0);
    }
    expect(pages[0]).toMatchObject({ unit: 1 });
    expect(pages[0].text).toContain("page 1");
  });

  it("opens only requested pages for a targeted read", async () => {
    const controlled = installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 3 });
      } else if (request.type === "page") {
        worker.reply({ id: request.id, text: `page ${request.page}` });
      } else {
        worker.reply({ id: request.id });
      }
    });
    const bytes = minimalPdf;
    const signal = new AbortController().signal;
    const pdf = await openPdfSource(bytes, signal);
    try {
      const result = await selectWindow(
        pdf,
        {
          tool: "read_attachment",
          args: { attachmentId, start: 3, end: 3 },
        },
        fileFor("target.pdf", bytes.length),
        48_000,
        signal,
      );
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.code);
      expect(result.items.map((item) => item.unit)).toEqual([3]);
      expect(result.items[0].text).toContain("page 3");
      const pageRequests = controlled.instances[0].posted
        .filter(({ message }) => message.type === "page")
        .map(({ message }) => message.page);
      expect(pageRequests).toEqual([3]);
    } finally {
      await pdf.close();
    }
  });

  it("accepts 1,000 pages and rejects 1,001 pages", async () => {
    const bytes = minimalPdf;

    const allowed = installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1_000 });
      } else {
        worker.reply({ id: request.id });
      }
    });
    const pdf = await openPdfSource(bytes, new AbortController().signal);
    expect(pdf.total).toBe(1_000);
    await pdf.close();

    workerHarness.factory = null;
    const rejected = installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1_001 });
      } else {
        worker.reply({ id: request.id });
      }
    });
    await expect(
      openPdfSource(bytes, new AbortController().signal),
    ).rejects.toMatchObject({ code: "ATTACHMENT_LIMIT_EXCEEDED" });
    expect(rejected.instances[0].terminateCalls).toBeGreaterThan(0);
    expect(allowed.instances[0].terminateCalls).toBeGreaterThan(0);
  });

  it("rejects a giant extracted page over 1,000,000 code points", async () => {
    installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1 });
      } else if (request.type === "page") {
        worker.reply({ id: request.id, text: "a".repeat(1_000_001) });
      } else {
        worker.reply({ id: request.id });
      }
    });
    const pdf = await openPdfSource(minimalPdf, new AbortController().signal);
    try {
      await expect(
        collectAsync(pdf.units(1, new AbortController().signal)),
      ).rejects.toMatchObject({ code: "ATTACHMENT_LIMIT_EXCEEDED" });
    } finally {
      await pdf.close();
    }
  });

  it("maps a worker heap failure to ATTACHMENT_LIMIT_EXCEEDED", async () => {
    installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1 });
      } else if (request.type === "page") {
        const error = Object.assign(
          new RangeError(
            "Worker terminated due to reaching memory limit: JS heap out of memory",
          ),
          { code: "ERR_WORKER_OUT_OF_MEMORY" },
        );
        worker.emit("error", error);
      } else {
        worker.reply({ id: request.id });
      }
    });
    const pdf = await openPdfSource(minimalPdf, new AbortController().signal);
    try {
      await expect(
        collectAsync(pdf.units(1, new AbortController().signal)),
      ).rejects.toMatchObject({ code: "ATTACHMENT_LIMIT_EXCEEDED" });
    } finally {
      await pdf.close();
    }
  });

  it("rejects open when the worker exits unexpectedly", async () => {
    installControlledWorker((request, worker) => {
      if (request.type === "open") worker.emit("exit", 1);
    });
    await expect(
      openPdfSource(minimalPdf, new AbortController().signal),
    ).rejects.toMatchObject({ code: "ATTACHMENT_PARSE_FAILED" });
  });

  it("rejects pending page work when the worker exits after open", async () => {
    installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1 });
      } else if (request.type === "page") {
        worker.emit("exit", 2);
      } else {
        worker.reply({ id: request.id });
      }
    });
    const pdf = await openPdfSource(minimalPdf, new AbortController().signal);
    try {
      await expect(
        collectAsync(pdf.units(1, new AbortController().signal)),
      ).rejects.toMatchObject({ code: "ATTACHMENT_PARSE_FAILED" });
    } finally {
      await pdf.close();
    }
  });

  it("maps a worker open error reply to a rejected code", async () => {
    const controlled = installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, code: "ATTACHMENT_PARSE_FAILED" });
      }
    });
    await expect(
      openPdfSource(minimalPdf, new AbortController().signal),
    ).rejects.toMatchObject({ code: "ATTACHMENT_PARSE_FAILED" });
    expect(controlled.instances[0].terminateCalls).toBeGreaterThan(0);
  });

  it("rejects source page errors with a code", async () => {
    const controlled = installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1 });
      } else if (request.type === "page") {
        worker.reply({ id: request.id, code: "ATTACHMENT_PARSE_FAILED" });
      } else {
        worker.reply({ id: request.id });
      }
    });
    const bytes = minimalPdf;
    const signal = new AbortController().signal;
    const pdf = await openPdfSource(bytes, signal);
    try {
      await expect(collectAsync(pdf.units(1, signal))).rejects.toMatchObject({
        code: "ATTACHMENT_PARSE_FAILED",
      });
      expect(controlled.instances[0].terminateCalls).toBeGreaterThan(0);
    } finally {
      await pdf.close();
    }
  });

  it("rejects window reads when page extraction errors", async () => {
    installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1 });
      } else if (request.type === "page") {
        worker.reply({ id: request.id, code: "ATTACHMENT_PARSE_FAILED" });
      } else {
        worker.reply({ id: request.id });
      }
    });
    const bytes = minimalPdf;
    const signal = new AbortController().signal;
    const pdf = await openPdfSource(bytes, signal);
    try {
      await expect(
        selectWindow(
          pdf,
          {
            tool: "read_attachment",
            args: { attachmentId, start: 1, end: 1 },
          },
          fileFor("broken.pdf", bytes.length),
          48_000,
          signal,
        ),
      ).rejects.toMatchObject({ code: "ATTACHMENT_PARSE_FAILED" });
    } finally {
      await pdf.close();
    }
  });

  it("times out an unresponsive open and terminates the worker", async () => {
    const openRequested = Promise.withResolvers<void>();
    const controlled = installControlledWorker((request) => {
      if (request.type === "open") openRequested.resolve();
    });
    const controller = new AbortController();
    const pending = openPdfSource(minimalPdf, controller.signal);
    await openRequested.promise;
    controller.abort(new DOMException("Timed out", "TimeoutError"));
    await expect(pending).rejects.toMatchObject({ code: "ATTACHMENT_TIMEOUT" });
    const worker = controlled.instances[0];
    expect(worker.terminateCalls).toBeGreaterThan(0);
    expect(worker.listenerCount("message")).toBe(0);
    expect(worker.listenerCount("error")).toBe(0);
    expect(worker.listenerCount("exit")).toBe(0);
  });

  it("rejects open cancellation with AbortError and terminates", async () => {
    const openRequested = Promise.withResolvers<void>();
    const controlled = installControlledWorker((request) => {
      if (request.type === "open") openRequested.resolve();
    });
    const controller = new AbortController();
    const pending = openPdfSource(minimalPdf, controller.signal);
    await openRequested.promise;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(controlled.instances[0].terminateCalls).toBeGreaterThan(0);
  });

  it("times out an unresponsive page with ATTACHMENT_TIMEOUT", async () => {
    const pageRequested = Promise.withResolvers<void>();
    const controlled = installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1 });
      } else if (request.type === "page") {
        pageRequested.resolve();
      } else {
        worker.reply({ id: request.id });
      }
    });
    const pdf = await openPdfSource(minimalPdf, new AbortController().signal);
    const controller = new AbortController();
    try {
      const pending = collectAsync(pdf.units(1, controller.signal));
      await pageRequested.promise;
      controller.abort(new DOMException("Timed out", "TimeoutError"));
      await expect(pending).rejects.toMatchObject({
        code: "ATTACHMENT_TIMEOUT",
      });
      expect(controlled.instances[0].terminateCalls).toBeGreaterThan(0);
    } finally {
      await pdf.close();
    }
  });

  it("rejects cancellation with AbortError and releases the worker", async () => {
    const pageRequested = Promise.withResolvers<void>();
    const controlled = installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1 });
      } else if (request.type === "page") {
        pageRequested.resolve();
      } else {
        worker.reply({ id: request.id });
      }
    });
    const pdf = await openPdfSource(minimalPdf, new AbortController().signal);
    const controller = new AbortController();
    try {
      const pending = collectAsync(pdf.units(1, controller.signal));
      await pageRequested.promise;
      controller.abort();
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      const worker = controlled.instances[0];
      expect(worker.terminateCalls).toBeGreaterThan(0);
      expect(worker.listenerCount("message")).toBe(0);
      expect(worker.listenerCount("error")).toBe(0);
      expect(worker.listenerCount("exit")).toBe(0);
    } finally {
      await pdf.close();
    }
  });

  it("closes the worker, posts close and detaches listeners", async () => {
    const controlled = installControlledWorker((request, worker) => {
      if (request.type === "open") {
        worker.reply({ id: request.id, total: 1 });
      } else {
        worker.reply({ id: request.id });
      }
    });
    const pdf = await openPdfSource(minimalPdf, new AbortController().signal);
    await pdf.close();
    const worker = controlled.instances[0];
    const close = worker.posted.find(({ message }) => message.type === "close");
    expect(close?.message.type).toBe("close");
    expect(worker.terminateCalls).toBeGreaterThan(0);
    expect(worker.listenerCount("message")).toBe(0);
    expect(worker.listenerCount("error")).toBe(0);
    expect(worker.listenerCount("exit")).toBe(0);
  });
});
