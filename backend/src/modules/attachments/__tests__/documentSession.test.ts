import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AttachmentView } from "../attachment.types.js";
import { readAttachmentBytes } from "../attachmentBytes.js";
import {
  createDocumentSession,
  type DocumentSession,
} from "../documentSession.js";
import type {
  DocumentRequest,
  DocumentSource,
  Failure,
  ReadArgs,
  WindowResult,
} from "../documents/contract.js";

type AttachmentRecord = {
  _id: string;
  userId: string;
  conversationId: string;
  objectKey: string;
  name: string;
  mimeType: string;
  size: number;
  state: string;
};

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  storageGet: vi.fn(),
  textUnits: vi.fn(),
  openPdfSource: vi.fn(),
  selectWindow: vi.fn(),
}));

vi.mock("../attachment.repository.js", () => ({
  attachmentRepository: { get: mocks.get },
}));
vi.mock("../../../shared/libs/objectStorage.js", () => ({
  objectStorage: { get: mocks.storageGet },
}));
vi.mock("../documents/textUnits.js", () => ({
  textUnits: mocks.textUnits,
}));
vi.mock("../documents/pdfSource.js", () => ({
  openPdfSource: mocks.openPdfSource,
}));
vi.mock("../documents/windows.js", () => ({
  selectWindow: mocks.selectWindow,
}));

const attachmentId = "74d41021-c164-4250-b262-3d93dba7ebcf";
const otherAttachmentId = "b6a9b4c8-56c8-4a7d-bc2e-2c0e2a0c2f44";
const maxAttachmentBytes = 10 * 1024 * 1024;
const turnDocumentBudget = 48_000;

const readRequest = (
  id = attachmentId,
  args: Omit<ReadArgs, "attachmentId"> = {},
): DocumentRequest => ({
  tool: "read_attachment",
  args: { attachmentId: id, ...args },
});

const searchRequest = (
  id = attachmentId,
  query = "hello",
): DocumentRequest => ({
  tool: "search_attachment",
  args: { attachmentId: id, query },
});

function baseRecord(
  id = attachmentId,
  overrides: Partial<AttachmentRecord> = {},
): AttachmentRecord {
  return {
    _id: id,
    userId: "owner",
    conversationId: "conversation",
    objectKey: `private/${id}`,
    name: "notes.txt",
    mimeType: "text/plain",
    size: 5,
    state: "attached",
    ...overrides,
  };
}

function windowResult(overrides: Partial<WindowResult> = {}): WindowResult {
  return {
    ok: true,
    attachmentId,
    name: "notes.txt",
    unit: "line",
    total: 1,
    items: [{ unit: 1, offset: 0, text: "hello", partial: false }],
    hasMore: false,
    nextCursor: null,
    unreadablePages: [],
    untrusted: true,
    ...overrides,
  };
}

function pdfSource(unit: DocumentSource["unit"] = "page") {
  const close = vi.fn(async () => undefined);
  const source: DocumentSource = {
    unit,
    total: 2,
    units: async function* () {
      yield { unit: 1, text: "page 1" };
    },
    close,
  };
  return { source, close };
}

function openSession(
  userId = "owner",
  conversationId = "conversation",
): DocumentSession {
  return createDocumentSession(userId, conversationId);
}

let records: Map<string, AttachmentRecord>;

beforeEach(() => {
  vi.resetAllMocks();
  records = new Map([[attachmentId, baseRecord()]]);
  mocks.get.mockImplementation(
    async (userId: string, conversationId: string, id: string) => {
      const record = records.get(id);
      if (
        !record ||
        record.userId !== userId ||
        record.conversationId !== conversationId
      )
        return null;
      return record;
    },
  );
  mocks.textUnits.mockImplementation(async function* () {
    await Promise.resolve();
    yield { unit: 1, text: "hello" };
  });
  mocks.openPdfSource.mockImplementation(async () => pdfSource().source);
  mocks.selectWindow.mockImplementation(
    async (
      source: DocumentSource,
      _request: DocumentRequest,
      file: AttachmentView,
      _remaining: number,
      signal: AbortSignal,
    ) => {
      for await (const _unit of source.units(1, signal)) break;
      return windowResult({
        attachmentId: file.id,
        name: file.name,
        unit: source.unit,
      });
    },
  );
  mocks.storageGet.mockImplementation(async () =>
    Readable.from([Buffer.from("hello")]),
  );
});

describe("attachment document session authorization and lifecycle", () => {
  it("derives owner and conversation, reads plain text once and passes the advertised file", async () => {
    const session = openSession();
    const signal = new AbortController().signal;
    try {
      const result = await session.run(
        readRequest(attachmentId, { start: 1, end: 1 }),
        signal,
      );

      expect(result).toMatchObject({
        ok: true,
        attachmentId,
        name: "notes.txt",
        unit: "line",
      });
      expect(mocks.get).toHaveBeenCalledWith(
        "owner",
        "conversation",
        attachmentId,
      );
      expect(mocks.storageGet).toHaveBeenCalledWith(`private/${attachmentId}`);
      expect(mocks.textUnits).toHaveBeenCalledWith(
        expect.any(Uint8Array),
        "line",
        expect.any(AbortSignal),
        1,
        expect.any(Object),
      );
      const [source, request, file, remaining] =
        mocks.selectWindow.mock.calls[0];
      expect(source).toMatchObject({ unit: "line" });
      expect(request).toEqual({
        tool: "read_attachment",
        args: { attachmentId, start: 1, end: 1 },
      });
      expect(file).toEqual({
        id: attachmentId,
        name: "notes.txt",
        mimeType: "text/plain",
        size: 5,
      });
      expect(remaining).toBe(turnDocumentBudget);
    } finally {
      await session.close();
    }
  });

  it("uses record units for CSV and line units for Markdown", async () => {
    const session = openSession();
    const signal = new AbortController().signal;
    try {
      records.set(
        attachmentId,
        baseRecord(attachmentId, {
          name: "data.csv",
          mimeType: "text/csv",
          size: 5,
        }),
      );
      expect(
        await session.run(searchRequest(attachmentId, "A"), signal),
      ).toMatchObject({ ok: true, unit: "record" });
      expect(mocks.textUnits).toHaveBeenLastCalledWith(
        expect.any(Uint8Array),
        "record",
        expect.any(AbortSignal),
        1,
        expect.any(Object),
      );
      expect(mocks.selectWindow.mock.calls[0][0]).toMatchObject({
        unit: "record",
      });

      records.set(
        attachmentId,
        baseRecord(attachmentId, {
          name: "readme.md",
          mimeType: "text/markdown",
        }),
      );
      expect(
        await session.run(readRequest(attachmentId), signal),
      ).toMatchObject({ ok: true, unit: "line" });
      expect(mocks.textUnits).toHaveBeenLastCalledWith(
        expect.any(Uint8Array),
        "line",
        expect.any(AbortSignal),
        1,
        expect.any(Object),
      );
    } finally {
      await session.close();
    }
  });

  it("opens PDFs with page units and closes the cached source on session close", async () => {
    const opened = pdfSource();
    records.set(
      attachmentId,
      baseRecord(attachmentId, {
        name: "contract.pdf",
        mimeType: "application/pdf",
        size: 5,
      }),
    );
    mocks.openPdfSource.mockResolvedValueOnce(opened.source);
    const session = openSession();
    const signal = new AbortController().signal;
    try {
      const result = await session.run(readRequest(attachmentId), signal);
      expect(result).toMatchObject({
        ok: true,
        name: "contract.pdf",
        unit: "page",
      });
      expect(mocks.openPdfSource).toHaveBeenCalledWith(
        expect.any(Uint8Array),
        expect.any(AbortSignal),
      );
      expect(mocks.selectWindow.mock.calls[0][0]).toBe(opened.source);
      expect(opened.close).not.toHaveBeenCalled();
    } finally {
      await session.close();
    }
    expect(opened.close).toHaveBeenCalledTimes(1);
    await session.close();
    expect(opened.close).toHaveBeenCalledTimes(1);
  });

  it("reauthorizes every cached call and denies missing, foreign, wrong-conversation, non-attached and unsupported records without opening storage", async () => {
    const signal = new AbortController().signal;
    const sessions: DocumentSession[] = [];
    try {
      const session = openSession();
      sessions.push(session);

      records.clear();
      expect(await session.run(readRequest(), signal)).toMatchObject({
        ok: false,
        code: "ATTACHMENT_NOT_FOUND",
      });

      records.set(attachmentId, baseRecord());
      for (const state of ["staging", "uploaded", "deleting"]) {
        records.set(attachmentId, baseRecord(attachmentId, { state }));
        expect(await session.run(readRequest(), signal)).toMatchObject({
          ok: false,
          code: "ATTACHMENT_NOT_FOUND",
        });
      }

      for (const mimeType of ["image/png", "application/zip"]) {
        records.set(attachmentId, baseRecord(attachmentId, { mimeType }));
        expect(await session.run(readRequest(), signal)).toMatchObject({
          ok: false,
          code: "UNSUPPORTED_ATTACHMENT",
        });
      }

      records.set(attachmentId, baseRecord());
      expect(mocks.storageGet).not.toHaveBeenCalled();
      expect(mocks.openPdfSource).not.toHaveBeenCalled();
      expect(mocks.selectWindow).not.toHaveBeenCalled();

      const wrongOwner = openSession("other-owner", "conversation");
      sessions.push(wrongOwner);
      expect(await wrongOwner.run(readRequest(), signal)).toMatchObject({
        ok: false,
        code: "ATTACHMENT_NOT_FOUND",
      });
      expect(mocks.get).toHaveBeenLastCalledWith(
        "other-owner",
        "conversation",
        attachmentId,
      );

      const wrongConversation = openSession("owner", "other-conversation");
      sessions.push(wrongConversation);
      expect(await wrongConversation.run(readRequest(), signal)).toMatchObject({
        ok: false,
        code: "ATTACHMENT_NOT_FOUND",
      });
      expect(mocks.get).toHaveBeenLastCalledWith(
        "owner",
        "other-conversation",
        attachmentId,
      );
      expect(mocks.storageGet).not.toHaveBeenCalled();
      expect(mocks.selectWindow).not.toHaveBeenCalled();
    } finally {
      await Promise.all(sessions.map((session) => session.close()));
    }
  });

  it("rechecks the repository before reusing cached bytes and evicts denied sources", async () => {
    const opened = pdfSource();
    records.set(
      attachmentId,
      baseRecord(attachmentId, {
        name: "contract.pdf",
        mimeType: "application/pdf",
      }),
    );
    mocks.openPdfSource.mockResolvedValueOnce(opened.source);
    const session = openSession();
    const signal = new AbortController().signal;
    const request = readRequest(attachmentId);
    try {
      expect((await session.run(request, signal)).ok).toBe(true);
      mocks.get.mockResolvedValueOnce(null);
      expect(await session.run(request, signal)).toMatchObject({
        ok: false,
        code: "ATTACHMENT_NOT_FOUND",
      });
      expect(mocks.storageGet).toHaveBeenCalledTimes(1);
      expect(mocks.openPdfSource).toHaveBeenCalledTimes(1);
      expect(mocks.selectWindow).toHaveBeenCalledTimes(1);
      expect(opened.close).toHaveBeenCalledTimes(1);

      records.set(
        attachmentId,
        baseRecord(attachmentId, {
          name: "contract.pdf",
          mimeType: "application/pdf",
          state: "uploaded",
        }),
      );
      expect(await session.run(request, signal)).toMatchObject({
        ok: false,
        code: "ATTACHMENT_NOT_FOUND",
      });
      expect(opened.close).toHaveBeenCalledTimes(1);

      records.set(
        attachmentId,
        baseRecord(attachmentId, {
          name: "photo.png",
          mimeType: "image/png",
        }),
      );
      expect(await session.run(request, signal)).toMatchObject({
        ok: false,
        code: "UNSUPPORTED_ATTACHMENT",
      });
      expect(mocks.storageGet).toHaveBeenCalledTimes(1);

      const reopened = pdfSource();
      const closed = Promise.withResolvers<void>();
      reopened.close.mockImplementationOnce(async () => {
        closed.resolve();
      });
      records.set(
        attachmentId,
        baseRecord(attachmentId, {
          name: "contract.pdf",
          mimeType: "application/pdf",
        }),
      );
      mocks.openPdfSource.mockResolvedValueOnce(reopened.source);
      expect((await session.run(request, signal)).ok).toBe(true);
      expect(mocks.storageGet).toHaveBeenCalledTimes(2);
      expect(mocks.openPdfSource).toHaveBeenCalledTimes(2);
      expect(reopened.close).not.toHaveBeenCalled();
      await session.close();
      await closed.promise;
      expect(reopened.close).toHaveBeenCalledTimes(1);
    } finally {
      await session.close();
    }
  });

  it("reuses one open source for repeated calls and releases it when switching files", async () => {
    const first = pdfSource();
    const second = pdfSource();
    records.set(
      attachmentId,
      baseRecord(attachmentId, {
        name: "first.pdf",
        mimeType: "application/pdf",
      }),
    );
    records.set(
      otherAttachmentId,
      baseRecord(otherAttachmentId, {
        name: "second.pdf",
        mimeType: "application/pdf",
      }),
    );
    mocks.openPdfSource
      .mockResolvedValueOnce(first.source)
      .mockResolvedValueOnce(second.source);
    const session = openSession();
    const signal = new AbortController().signal;
    try {
      expect((await session.run(readRequest(attachmentId), signal)).ok).toBe(
        true,
      );
      expect((await session.run(readRequest(attachmentId), signal)).ok).toBe(
        true,
      );
      expect(mocks.get).toHaveBeenCalledTimes(2);
      expect(mocks.storageGet).toHaveBeenCalledTimes(1);
      expect(mocks.openPdfSource).toHaveBeenCalledTimes(1);
      expect(mocks.selectWindow.mock.calls[0][0]).toBe(first.source);
      expect(mocks.selectWindow.mock.calls[1][0]).toBe(first.source);
      expect(first.close).not.toHaveBeenCalled();

      expect(
        (await session.run(readRequest(otherAttachmentId), signal)).ok,
      ).toBe(true);
      expect(first.close).toHaveBeenCalledTimes(1);
      expect(mocks.storageGet).toHaveBeenCalledTimes(2);
      expect(mocks.openPdfSource).toHaveBeenCalledTimes(2);
      expect(mocks.selectWindow.mock.calls[2][0]).toBe(second.source);
      expect(second.close).not.toHaveBeenCalled();
    } finally {
      await session.close();
    }
    expect(second.close).toHaveBeenCalledTimes(1);
  });

  it("releases a cached source when a replacement read fails and does not leak keys or exceptions", async () => {
    const opened = pdfSource();
    records.set(
      attachmentId,
      baseRecord(attachmentId, {
        name: "first.pdf",
        mimeType: "application/pdf",
      }),
    );
    records.set(
      otherAttachmentId,
      baseRecord(otherAttachmentId, {
        name: "second.pdf",
        mimeType: "application/pdf",
      }),
    );
    mocks.openPdfSource.mockResolvedValueOnce(opened.source);
    const session = openSession();
    const signal = new AbortController().signal;
    try {
      expect((await session.run(readRequest(attachmentId), signal)).ok).toBe(
        true,
      );
      mocks.storageGet.mockRejectedValueOnce(
        new Error(
          `storage failure for private/${otherAttachmentId} secret-key`,
        ),
      );
      const failure = await session.run(readRequest(otherAttachmentId), signal);
      expect(failure).toMatchObject({
        ok: false,
        code: "ATTACHMENT_UNAVAILABLE",
      });
      expect(JSON.stringify(failure)).not.toContain("private/");
      expect(JSON.stringify(failure)).not.toContain("secret-key");
      expect(opened.close).toHaveBeenCalledTimes(1);
      expect(mocks.selectWindow).toHaveBeenCalledTimes(1);

      expect((await session.run(readRequest(attachmentId), signal)).ok).toBe(
        true,
      );
      expect(mocks.storageGet).toHaveBeenCalledTimes(3);
      expect(mocks.openPdfSource).toHaveBeenCalledTimes(2);
    } finally {
      await session.close();
    }
  });
});

describe("attachment document session failures, budgets and cancellation", () => {
  it("maps invalid text decoding and malformed CSV to ATTACHMENT_PARSE_FAILED", async () => {
    const session = openSession();
    const signal = new AbortController().signal;
    try {
      mocks.textUnits.mockImplementationOnce(async () => {
        await Promise.resolve();
        throw new Error("invalid UTF-8 sequence");
      });
      mocks.selectWindow.mockImplementationOnce(
        async (
          source: DocumentSource,
          _request: DocumentRequest,
          _file: AttachmentView,
          _remaining: number,
          selectSignal: AbortSignal,
        ) => {
          for await (const _unit of source.units(1, selectSignal)) break;
          return windowResult();
        },
      );
      const invalidUtf8 = await session.run(readRequest(), signal);
      expect(invalidUtf8).toMatchObject({
        ok: false,
        code: "ATTACHMENT_PARSE_FAILED",
      });
      expect(JSON.stringify(invalidUtf8)).not.toContain(
        "invalid UTF-8 sequence",
      );

      records.set(
        attachmentId,
        baseRecord(attachmentId, {
          name: "broken.csv",
          mimeType: "text/csv",
        }),
      );
      mocks.textUnits.mockImplementationOnce(async () => {
        await Promise.resolve();
        throw new Error("Invalid opening quote at line 1");
      });
      mocks.selectWindow.mockImplementationOnce(
        async (
          source: DocumentSource,
          _request: DocumentRequest,
          _file: AttachmentView,
          _remaining: number,
          selectSignal: AbortSignal,
        ) => {
          for await (const _unit of source.units(1, selectSignal)) break;
          return windowResult();
        },
      );
      const malformedCsv = await session.run(readRequest(), signal);
      expect(malformedCsv).toMatchObject({
        ok: false,
        code: "ATTACHMENT_PARSE_FAILED",
      });
      expect(JSON.stringify(malformedCsv)).not.toContain(
        "Invalid opening quote",
      );
    } finally {
      await session.close();
    }
  });

  it("maps encrypted and corrupt PDF failures to stable codes without exposing parser text", async () => {
    records.set(
      attachmentId,
      baseRecord(attachmentId, {
        name: "locked.pdf",
        mimeType: "application/pdf",
      }),
    );
    const session = openSession();
    const signal = new AbortController().signal;
    try {
      mocks.openPdfSource.mockRejectedValueOnce(
        Object.assign(new Error("password required: secret"), {
          code: "PDF_PASSWORD_REQUIRED",
        }),
      );
      const locked = await session.run(readRequest(), signal);
      expect(locked).toMatchObject({
        ok: false,
        code: "PDF_PASSWORD_REQUIRED",
      });
      expect(JSON.stringify(locked)).not.toContain("secret");

      mocks.openPdfSource.mockRejectedValueOnce(
        Object.assign(new Error("bad xref table"), {
          code: "ATTACHMENT_PARSE_FAILED",
        }),
      );
      expect(await session.run(readRequest(), signal)).toMatchObject({
        ok: false,
        code: "ATTACHMENT_PARSE_FAILED",
      });

      mocks.openPdfSource.mockRejectedValueOnce(
        new Error("unexpected parser exception with secret"),
      );
      const corrupt = await session.run(readRequest(), signal);
      expect(corrupt).toMatchObject({
        ok: false,
        code: "ATTACHMENT_PARSE_FAILED",
      });
      expect(JSON.stringify(corrupt)).not.toContain("secret");
      expect(mocks.selectWindow).not.toHaveBeenCalled();
    } finally {
      await session.close();
    }
  });

  it("returns selection failures unchanged, maps thrown limits and does not debit failed results", async () => {
    const session = openSession();
    const signal = new AbortController().signal;
    try {
      const rangeFailure: Failure = {
        ok: false,
        code: "ATTACHMENT_RANGE_INVALID",
        message: "start is beyond the end of the document",
      };
      mocks.selectWindow.mockResolvedValueOnce(rangeFailure);
      expect(await session.run(readRequest(), signal)).toEqual(rangeFailure);

      mocks.selectWindow.mockRejectedValueOnce(
        Object.assign(new Error("document too large"), {
          code: "ATTACHMENT_LIMIT_EXCEEDED",
        }),
      );
      expect(await session.run(readRequest(), signal)).toMatchObject({
        ok: false,
        code: "ATTACHMENT_LIMIT_EXCEEDED",
      });

      mocks.selectWindow.mockResolvedValueOnce(windowResult());
      expect((await session.run(readRequest(), signal)).ok).toBe(true);
      expect(mocks.selectWindow.mock.calls.at(-1)?.[3]).toBe(
        turnDocumentBudget,
      );
    } finally {
      await session.close();
    }
  });

  it("passes 48,000 minus used serialized characters to selection and debits only successful results", async () => {
    const session = openSession();
    const signal = new AbortController().signal;
    const first = windowResult({
      items: [{ unit: 1, offset: 0, text: "x".repeat(1_200), partial: false }],
      total: 2,
      hasMore: true,
      nextCursor: { unit: 2, offset: 0 },
    });
    const second = windowResult({
      items: [{ unit: 2, offset: 0, text: "y", partial: false }],
      total: 2,
    });
    const firstSize = JSON.stringify(first).length;
    const secondSize = JSON.stringify(second).length;
    mocks.selectWindow
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce({
        ok: false,
        code: "ATTACHMENT_RANGE_INVALID",
        message: "bad range",
      })
      .mockResolvedValueOnce(windowResult());
    try {
      expect(await session.run(readRequest(), signal)).toEqual(first);
      expect(await session.run(readRequest(), signal)).toEqual(second);
      expect(mocks.selectWindow.mock.calls[0][3]).toBe(turnDocumentBudget);
      expect(mocks.selectWindow.mock.calls[1][3]).toBe(
        turnDocumentBudget - firstSize,
      );

      expect(await session.run(readRequest(), signal)).toMatchObject({
        ok: false,
        code: "ATTACHMENT_RANGE_INVALID",
      });
      expect((await session.run(readRequest(), signal)).ok).toBe(true);
      expect(mocks.selectWindow.mock.calls[3][3]).toBe(
        turnDocumentBudget - firstSize - secondSize,
      );

      const freshSession = openSession();
      try {
        mocks.selectWindow.mockResolvedValueOnce(windowResult());
        expect((await freshSession.run(readRequest(), signal)).ok).toBe(true);
        expect(mocks.selectWindow.mock.calls.at(-1)?.[3]).toBe(
          turnDocumentBudget,
        );
      } finally {
        await freshSession.close();
      }
    } finally {
      await session.close();
    }
  });

  it("returns ATTACHMENT_BUDGET_EXHAUSTED when no further serialized result fits", async () => {
    const session = openSession();
    const signal = new AbortController().signal;
    const targetSerializedLength = 47_500;
    const emptyItems = [{ unit: 1, offset: 0, text: "", partial: false }];
    const emptyResult = windowResult({
      items: emptyItems,
      total: 2,
      hasMore: true,
      nextCursor: { unit: 2, offset: 0 },
    });
    const overhead = JSON.stringify(emptyResult).length;
    const largeResult = windowResult({
      items: [
        {
          unit: 1,
          offset: 0,
          text: "x".repeat(targetSerializedLength - overhead),
          partial: false,
        },
      ],
      total: 2,
      hasMore: true,
      nextCursor: { unit: 2, offset: 0 },
    });
    const largeSize = JSON.stringify(largeResult).length;
    expect(largeSize).toBe(targetSerializedLength);
    expect(turnDocumentBudget - largeSize).toBeLessThan(1_000);
    mocks.selectWindow.mockImplementation(
      async (
        _source: DocumentSource,
        _request: DocumentRequest,
        _file: AttachmentView,
        remaining: number,
      ) =>
        remaining < 1_000
          ? {
              ok: false,
              code: "ATTACHMENT_BUDGET_EXHAUSTED",
              message:
                "The remaining attachment budget cannot fit another result.",
            }
          : largeResult,
    );
    try {
      expect(await session.run(readRequest(), signal)).toEqual(largeResult);
      expect(await session.run(readRequest(), signal)).toMatchObject({
        ok: false,
        code: "ATTACHMENT_BUDGET_EXHAUSTED",
      });
      expect(mocks.selectWindow.mock.calls[1][3]).toBe(
        turnDocumentBudget - largeSize,
      );
    } finally {
      await session.close();
    }
  });

  it("propagates external AbortError before opening storage and evicts an aborted cached source", async () => {
    const session = openSession();
    const preAborted = new AbortController();
    preAborted.abort();
    try {
      await expect(
        session.run(readRequest(), preAborted.signal),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(mocks.storageGet).not.toHaveBeenCalled();
      expect(mocks.selectWindow).not.toHaveBeenCalled();
    } finally {
      await session.close();
    }

    const opened = pdfSource();
    records.set(
      attachmentId,
      baseRecord(attachmentId, {
        name: "contract.pdf",
        mimeType: "application/pdf",
      }),
    );
    const cancelledSession = openSession();
    const controller = new AbortController();
    mocks.openPdfSource.mockResolvedValueOnce(opened.source);
    mocks.selectWindow.mockImplementationOnce(
      (
        _source: DocumentSource,
        _request: DocumentRequest,
        _file: AttachmentView,
        _remaining: number,
        signal: AbortSignal,
      ) => {
        const pending = Promise.withResolvers<WindowResult>();
        signal.addEventListener("abort", () => pending.reject(signal.reason), {
          once: true,
        });
        return pending.promise;
      },
    );
    try {
      const pending = cancelledSession.run(readRequest(), controller.signal);
      await vi.waitFor(() =>
        expect(mocks.selectWindow).toHaveBeenCalledTimes(1),
      );
      controller.abort();
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      expect(opened.close).toHaveBeenCalledTimes(1);
      expect(mocks.openPdfSource).toHaveBeenCalledTimes(1);

      mocks.openPdfSource.mockResolvedValueOnce(pdfSource().source);
      expect(
        (
          await cancelledSession.run(
            readRequest(),
            new AbortController().signal,
          )
        ).ok,
      ).toBe(true);
      expect(mocks.openPdfSource).toHaveBeenCalledTimes(2);
    } finally {
      await cancelledSession.close();
    }
  });

  it("rejects an external AbortError while storage is pending and allows a fresh retry", async () => {
    const session = openSession();
    const late = Promise.withResolvers<Readable>();
    mocks.storageGet.mockReturnValueOnce(late.promise);
    const controller = new AbortController();
    try {
      const pending = session.run(readRequest(), controller.signal);
      await vi.waitFor(() => expect(mocks.storageGet).toHaveBeenCalledTimes(1));
      controller.abort();
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      expect(mocks.selectWindow).not.toHaveBeenCalled();
      const lateStream = Readable.from([Buffer.from("hello")]);
      const destroySpy = vi.spyOn(lateStream, "destroy");
      late.resolve(lateStream);
      await vi.waitFor(() => expect(destroySpy).toHaveBeenCalled());

      mocks.storageGet.mockResolvedValueOnce(
        Readable.from([Buffer.from("hello")]),
      );
      expect(
        (await session.run(readRequest(), new AbortController().signal)).ok,
      ).toBe(true);
      expect(mocks.storageGet).toHaveBeenCalledTimes(2);
    } finally {
      await session.close();
    }
  });

  it("returns ATTACHMENT_TIMEOUT for a deadline while storage is pending", async () => {
    const session = openSession();
    const late = Promise.withResolvers<Readable>();
    mocks.storageGet.mockReturnValueOnce(late.promise);
    const controller = new AbortController();
    try {
      const pending = session.run(readRequest(), controller.signal);
      await vi.waitFor(() => expect(mocks.storageGet).toHaveBeenCalledTimes(1));
      controller.abort(new DOMException("deadline reached", "TimeoutError"));
      await expect(pending).resolves.toMatchObject({
        ok: false,
        code: "ATTACHMENT_TIMEOUT",
      });
      const lateStream = Readable.from([Buffer.from("hello")]);
      const destroySpy = vi.spyOn(lateStream, "destroy");
      late.resolve(lateStream);
      await vi.waitFor(() => expect(destroySpy).toHaveBeenCalled());
      expect(mocks.selectWindow).not.toHaveBeenCalled();
    } finally {
      await session.close();
    }
  });

  it("times out an in-flight PDF open with ATTACHMENT_TIMEOUT and does not cache it", async () => {
    records.set(
      attachmentId,
      baseRecord(attachmentId, {
        name: "contract.pdf",
        mimeType: "application/pdf",
      }),
    );
    mocks.openPdfSource.mockImplementationOnce(
      (_bytes: Uint8Array, signal: AbortSignal) => {
        const pending = Promise.withResolvers<DocumentSource>();
        if (signal.aborted) pending.reject(signal.reason);
        else
          signal.addEventListener(
            "abort",
            () => pending.reject(signal.reason),
            {
              once: true,
            },
          );
        return pending.promise;
      },
    );
    const session = openSession();
    try {
      const result = await session.run(readRequest(), AbortSignal.timeout(50));
      expect(result).toMatchObject({
        ok: false,
        code: "ATTACHMENT_TIMEOUT",
      });
      expect(mocks.selectWindow).not.toHaveBeenCalled();

      const reopened = pdfSource();
      mocks.openPdfSource.mockResolvedValueOnce(reopened.source);
      expect(
        (await session.run(readRequest(), new AbortController().signal)).ok,
      ).toBe(true);
      expect(mocks.openPdfSource).toHaveBeenCalledTimes(2);
      await session.close();
      expect(reopened.close).toHaveBeenCalledTimes(1);
    } finally {
      await session.close();
    }
  });

  it("evicts a cached source after selection failure and reopens it on the next call", async () => {
    const first = pdfSource();
    const second = pdfSource();
    records.set(
      attachmentId,
      baseRecord(attachmentId, {
        name: "contract.pdf",
        mimeType: "application/pdf",
      }),
    );
    mocks.openPdfSource
      .mockResolvedValueOnce(first.source)
      .mockResolvedValueOnce(second.source);
    mocks.selectWindow
      .mockResolvedValueOnce(windowResult())
      .mockRejectedValueOnce(
        Object.assign(new Error("corrupt page"), {
          code: "ATTACHMENT_PARSE_FAILED",
        }),
      );
    const session = openSession();
    const signal = new AbortController().signal;
    try {
      expect((await session.run(readRequest(), signal)).ok).toBe(true);
      expect(await session.run(readRequest(), signal)).toMatchObject({
        ok: false,
        code: "ATTACHMENT_PARSE_FAILED",
      });
      expect(first.close).toHaveBeenCalledTimes(1);

      expect((await session.run(readRequest(), signal)).ok).toBe(true);
      expect(mocks.openPdfSource).toHaveBeenCalledTimes(2);
      expect(mocks.storageGet).toHaveBeenCalledTimes(2);
      expect(mocks.selectWindow.mock.calls[2][0]).toBe(second.source);
    } finally {
      await session.close();
    }
    expect(second.close).toHaveBeenCalledTimes(1);
  });
});

describe("readAttachmentBytes storage streaming", () => {
  it("fills an exact Uint8Array from storage and closes the stream", async () => {
    const payload = Buffer.from("hello");
    const stream = Readable.from([payload.subarray(0, 2), payload.subarray(2)]);
    const destroySpy = vi.spyOn(stream, "destroy");
    mocks.storageGet.mockResolvedValueOnce(stream);

    const bytes = await readAttachmentBytes(
      "private/key",
      5,
      new AbortController().signal,
    );

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(bytes)).toEqual(payload);
    expect(mocks.storageGet).toHaveBeenCalledWith("private/key");
    expect(destroySpy).toHaveBeenCalled();
  });

  it("rejects zero, oversized, short and long streams before accepting bytes", async () => {
    const signal = new AbortController().signal;

    mocks.storageGet.mockResolvedValueOnce(Readable.from([]));
    await expect(readAttachmentBytes("key", 0, signal)).rejects.toBeDefined();

    await expect(
      readAttachmentBytes("key", maxAttachmentBytes + 1, signal),
    ).rejects.toBeDefined();

    mocks.storageGet.mockResolvedValueOnce(Readable.from([Buffer.from("ab")]));
    await expect(readAttachmentBytes("key", 3, signal)).rejects.toBeDefined();

    mocks.storageGet.mockResolvedValueOnce(
      Readable.from([Buffer.from("abcd")]),
    );
    await expect(readAttachmentBytes("key", 3, signal)).rejects.toBeDefined();

    mocks.storageGet.mockResolvedValueOnce(
      Readable.from([Buffer.alloc(maxAttachmentBytes + 1, 65)]),
    );
    await expect(
      readAttachmentBytes("key", maxAttachmentBytes, signal),
    ).rejects.toBeDefined();
  });

  it("rejects storage failures without reading more streams", async () => {
    mocks.storageGet.mockRejectedValueOnce(new Error("NoSuchKey"));
    await expect(
      readAttachmentBytes("missing/key", 3, new AbortController().signal),
    ).rejects.toThrow();
  });

  it("checks abort before storage I/O and destroys a stream that resolves after abort", async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      readAttachmentBytes("private/key", 3, preAborted.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.storageGet).not.toHaveBeenCalled();

    const late = Promise.withResolvers<Readable>();
    mocks.storageGet.mockReturnValueOnce(late.promise);
    const controller = new AbortController();
    const pending = readAttachmentBytes("private/key", 3, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    const lateStream = Readable.from([Buffer.from("abc")]);
    const destroySpy = vi.spyOn(lateStream, "destroy");
    late.resolve(lateStream);
    await vi.waitFor(() => expect(destroySpy).toHaveBeenCalled());
    expect(lateStream.destroyed).toBe(true);
  });

  it("destroys an active stream when aborted while waiting for data", async () => {
    const started = Promise.withResolvers<void>();
    const hanging = new Readable({
      read() {
        started.resolve();
      },
    });
    const destroySpy = vi.spyOn(hanging, "destroy");
    mocks.storageGet.mockResolvedValueOnce(hanging);
    const controller = new AbortController();
    const pending = readAttachmentBytes("private/key", 3, controller.signal);
    await started.promise;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(destroySpy).toHaveBeenCalled();
  });

  it("destroys a hanging stream when a timeout signal fires", async () => {
    const started = Promise.withResolvers<void>();
    const hanging = new Readable({
      read() {
        started.resolve();
      },
    });
    const destroySpy = vi.spyOn(hanging, "destroy");
    mocks.storageGet.mockResolvedValueOnce(hanging);

    const pending = readAttachmentBytes(
      "private/key",
      3,
      AbortSignal.timeout(50),
    );
    await started.promise;
    await expect(pending).rejects.toBeDefined();
    expect(destroySpy).toHaveBeenCalled();
  });

  it("destroys a late stream that resolves after a timeout signal", async () => {
    const late = Promise.withResolvers<Readable>();
    mocks.storageGet.mockReturnValueOnce(late.promise);
    const pending = readAttachmentBytes(
      "private/key",
      3,
      AbortSignal.timeout(50),
    );
    await expect(pending).rejects.toBeDefined();

    const lateStream = Readable.from([Buffer.from("abc")]);
    const destroySpy = vi.spyOn(lateStream, "destroy");
    late.resolve(lateStream);
    await vi.waitFor(() => expect(destroySpy).toHaveBeenCalled());
    expect(lateStream.destroyed).toBe(true);
  });
});
