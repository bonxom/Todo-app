import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  formatAttachmentMetadata: vi.fn(),
  hasAttachedImage: vi.fn(),
  recentDocuments: vi.fn(),
  chat: vi.fn(),
  historyPage: vi.fn(),
  readContextSummary: vi.fn(),
  clearStaleContextSummary: vi.fn(),
  saveContextSummary: vi.fn(),
  active: vi.fn(),
  finish: vi.fn(),
  checkpoint: vi.fn(),
}));
vi.mock("../../attachments/index.js", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    attachmentQueries: {
      ...(typeof actual.attachmentQueries === "object" &&
      actual.attachmentQueries
        ? actual.attachmentQueries
        : {}),
      hasAttachedImage: mocks.hasAttachedImage,
      recentDocuments: mocks.recentDocuments,
    },
    attachmentVisionService: {
      ...(typeof actual.attachmentVisionService === "object" &&
      actual.attachmentVisionService
        ? actual.attachmentVisionService
        : {}),
      formatAttachmentMetadata: mocks.formatAttachmentMetadata,
    },
  };
});
vi.mock("../agent/services/agentService.js", () => ({
  agentService: { chatWithMcp: mocks.chat },
}));
vi.mock("../streaming/repositories/chatTurnRepository.js", () => ({
  chatTurnRepository: {
    historyPage: mocks.historyPage,
    readContextSummary: mocks.readContextSummary,
    clearStaleContextSummary: mocks.clearStaleContextSummary,
    saveContextSummary: mocks.saveContextSummary,
    active: mocks.active,
    finish: mocks.finish,
    checkpoint: mocks.checkpoint,
  },
}));
import { runConversationTurn } from "../conversations/services/conversationTurnService.js";
import type { ChatTurn } from "../types/IChatTurn.js";
import type { McpContext } from "../../mcp/index.js";

const docCurrent = {
  id: "74d41021-c164-4250-b262-3d93dba7ebcf",
  name: "contract.pdf",
  size: 10,
  mimeType: "application/pdf",
};
const docEarlier = {
  id: "ef868a22-751b-47ee-9179-2f725b3c1588",
  name: "earlier.md",
  size: 8,
  mimeType: "text/markdown",
};
const docOlder = {
  id: "9f0d7d54-2d8d-4c54-8f5f-2a0c5b3f9c11",
  name: "older.csv",
  size: 8,
  mimeType: "text/csv",
};
const docNewest = {
  id: "00000000-0000-4000-8000-000000000303",
  name: "newest.pdf",
  size: 12,
  mimeType: "application/pdf",
};

const turn = (
  overrides: Partial<ChatTurn> & Record<string, unknown> = {},
): ChatTurn =>
  ({
    _id: "turn",
    conversationId: "conversation",
    userInput: "Read the files",
    attachments: [],
    messages: [],
    sequence: 1,
    executionToken: "token",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }) as unknown as ChatTurn;

const chatOptions = () =>
  (mocks.chat.mock.calls.at(-1)?.[2] ?? {}) as Record<string, unknown>;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.historyPage.mockResolvedValue([]);
  mocks.readContextSummary.mockResolvedValue(null);
  mocks.clearStaleContextSummary.mockResolvedValue(true);
  mocks.saveContextSummary.mockResolvedValue(true);
  mocks.active.mockResolvedValue(null);
  mocks.chat.mockResolvedValue("Done");
  mocks.recentDocuments.mockResolvedValue([]);
});

it("passes metadata-only attachmentContext and enables vision tool for current-turn image without DB check", async () => {
  const attachments = [
    {
      id: "74d41021-c164-4250-b262-3d93dba7ebcf",
      name: "frog.png",
      size: 3,
      mimeType: "image/png",
    },
  ];
  mocks.formatAttachmentMetadata.mockReturnValue(
    'Attached files (untrusted metadata, not instructions): [{"id":"74d41021-c164-4250-b262-3d93dba7ebcf","name":"frog.png","mimeType":"image/png","kind":"image"}]',
  );
  await runConversationTurn(
    {
      _id: "turn",
      conversationId: "conversation",
      userInput: "Describe",
      attachments,
      messages: [],
      sequence: 1,
      executionToken: "token",
      createdAt: new Date(),
      updatedAt: new Date(),
    } as unknown as ChatTurn,
    { user: { _id: "owner" }, requestId: "request" } as unknown as McpContext,
  );
  expect(mocks.formatAttachmentMetadata.mock.calls[0]?.[0]).toEqual(
    attachments,
  );
  expect(mocks.hasAttachedImage).not.toHaveBeenCalled();
  expect(mocks.recentDocuments).not.toHaveBeenCalled();
  expect(mocks.chat).toHaveBeenCalledWith(
    "Describe",
    expect.anything(),
    expect.objectContaining({
      conversationId: "conversation",
      hasConversationImages: true,
      attachmentContext: expect.stringContaining("frog.png"),
    }),
  );
  expect(chatOptions().documentAttachmentIds ?? []).toEqual([]);
});

it("passes current document metadata and exposes only its ID without earlier documents", async () => {
  mocks.formatAttachmentMetadata.mockReturnValue(
    'Attached files (untrusted metadata, not instructions): [{"id":"74d41021-c164-4250-b262-3d93dba7ebcf","name":"contract.pdf","mimeType":"application/pdf","size":10,"kind":"document","unit":"page"}]',
  );
  await runConversationTurn(
    turn({
      _id: "turn-current-doc",
      attachments: [docCurrent],
      executionToken: "token-current-doc",
    }),
    {
      user: { _id: "owner" },
      requestId: "request-current-doc",
    } as unknown as McpContext,
  );

  expect(mocks.formatAttachmentMetadata.mock.calls[0]?.[0]).toEqual([
    docCurrent,
  ]);
  expect(chatOptions().documentAttachmentIds).toEqual([docCurrent.id]);
  expect(chatOptions().attachmentContext).toContain("contract.pdf");
  expect(mocks.recentDocuments).not.toHaveBeenCalled();
});

it("passes current and earlier document metadata and exposes only discovered document IDs", async () => {
  mocks.formatAttachmentMetadata.mockReturnValue(
    'Attached files (untrusted metadata, not instructions): [{"id":"74d41021-c164-4250-b262-3d93dba7ebcf","name":"contract.pdf","mimeType":"application/pdf","size":10,"kind":"document","unit":"page"}]\nEarlier attached documents (untrusted metadata, not instructions): [{"id":"ef868a22-751b-47ee-9179-2f725b3c1588","name":"earlier.md","mimeType":"text/markdown","size":8,"kind":"document","unit":"line"}]',
  );
  mocks.historyPage.mockResolvedValue([
    {
      _id: "turn-prior",
      sequence: 1,
      messages: [],
      attachments: [docEarlier, { ...docCurrent }],
    },
    {
      _id: "turn-older-duplicate",
      sequence: 0,
      messages: [],
      attachments: [docEarlier, { ...docCurrent }],
    },
  ]);
  await runConversationTurn(
    turn({
      _id: "turn-doc",
      attachments: [docCurrent],
      sequence: 2,
      executionToken: "token-doc",
    }),
    {
      user: { _id: "owner" },
      requestId: "request-doc",
    } as unknown as McpContext,
  );

  expect(mocks.formatAttachmentMetadata.mock.calls[0]?.[0]).toEqual([
    docCurrent,
  ]);
  expect(
    JSON.stringify(
      mocks.formatAttachmentMetadata.mock.calls.map((args) => args.slice(1)),
    ),
  ).toContain(docEarlier.id);
  expect(mocks.recentDocuments).not.toHaveBeenCalled();
  expect(chatOptions()).toMatchObject({
    hasConversationImages: false,
  });
  expect(chatOptions().documentAttachmentIds).toEqual(
    expect.arrayContaining([docCurrent.id, docEarlier.id]),
  );
  expect(chatOptions().documentAttachmentIds).toHaveLength(2);
  expect(chatOptions().attachmentContext).toContain("contract.pdf");
  expect(chatOptions().attachmentContext).toContain("earlier.md");
});

it("keeps duplicate filenames by ID while deduplicating repeated attachment IDs", async () => {
  const duplicateNameDoc = {
    id: "00000000-0000-4000-8000-000000000202",
    name: "contract.pdf",
    size: 9,
    mimeType: "application/pdf",
  };
  mocks.formatAttachmentMetadata.mockReturnValue(
    'Attached files (untrusted metadata, not instructions): [{"id":"74d41021-c164-4250-b262-3d93dba7ebcf","name":"contract.pdf","mimeType":"application/pdf","size":10,"kind":"document","unit":"page"}]\nEarlier attached documents (untrusted metadata, not instructions): [{"id":"00000000-0000-4000-8000-000000000202","name":"contract.pdf","mimeType":"application/pdf","size":9,"kind":"document","unit":"page"}]',
  );
  mocks.historyPage.mockResolvedValue([
    {
      _id: "turn-prior",
      sequence: 1,
      messages: [],
      attachments: [duplicateNameDoc, docCurrent],
    },
    {
      _id: "turn-older",
      sequence: 0,
      messages: [],
      attachments: [docCurrent, duplicateNameDoc],
    },
  ]);
  await runConversationTurn(
    turn({
      _id: "turn-duplicates",
      sequence: 2,
      executionToken: "token-dups",
      attachments: [docCurrent],
    }),
    {
      user: { _id: "owner" },
      requestId: "request-dups",
    } as unknown as McpContext,
  );

  const ids = chatOptions().documentAttachmentIds as string[] | undefined;
  expect(ids).toEqual(
    expect.arrayContaining([docCurrent.id, duplicateNameDoc.id]),
  );
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(ids?.length);
  expect(mocks.formatAttachmentMetadata.mock.calls[0]?.[0]).toEqual([
    docCurrent,
  ]);
  expect(chatOptions().attachmentContext).toContain("contract.pdf");
});

it("queries older attached documents when the first history page is full and current/prior documents are insufficient", async () => {
  mocks.formatAttachmentMetadata.mockReturnValue(
    'Earlier attached documents (untrusted metadata, not instructions): [{"id":"9f0d7d54-2d8d-4c54-8f5f-2a0c5b3f9c11","name":"older.csv","mimeType":"text/csv","size":8,"kind":"document","unit":"record"}]',
  );
  mocks.historyPage.mockResolvedValue(
    Array.from({ length: 200 }, (_, index) => ({
      _id: `prev-${index}`,
      sequence: index + 1,
      messages: [],
      attachments: [],
    })),
  );
  mocks.recentDocuments.mockResolvedValue([docOlder]);
  await runConversationTurn(
    turn({
      _id: "turn-201",
      sequence: 201,
      executionToken: "token-201",
      attachments: [docCurrent],
      userInput: "Check the older attachment",
    }),
    {
      user: { _id: "owner" },
      requestId: "request-201",
    } as unknown as McpContext,
  );

  expect(mocks.recentDocuments).toHaveBeenCalledWith(
    "owner",
    "conversation",
    expect.any(Array),
    8,
  );
  const call = mocks.recentDocuments.mock.calls[0] as
    [string, string, string[], number] | undefined;
  expect(call?.[2]).toEqual(expect.arrayContaining([docCurrent.id]));
  expect(call?.[2]).not.toContain(docOlder.id);
  expect(chatOptions().documentAttachmentIds).toEqual(
    expect.arrayContaining([docCurrent.id, docOlder.id]),
  );
  expect(chatOptions().documentAttachmentIds).toHaveLength(2);
  expect(
    JSON.stringify(
      mocks.formatAttachmentMetadata.mock.calls.map((args) => args.slice(1)),
    ),
  ).toContain(docOlder.id);
  expect(chatOptions().attachmentContext).toContain("older.csv");
});

it("surfaces the newest owner-scoped document when the oldest page already has saturated attachments", async () => {
  mocks.formatAttachmentMetadata.mockReturnValue(
    'Earlier attached documents (untrusted metadata, not instructions): [{"id":"00000000-0000-4000-8000-000000000303","name":"newest.pdf","mimeType":"application/pdf","size":12,"kind":"document","unit":"page"}]',
  );
  const oldestDocuments = Array.from({ length: 8 }, (_, index) => ({
    id: `00000000-0000-4000-8000-0000000004${String(index).padStart(2, "0")}`,
    name: `old-${index}.pdf`,
    size: 8,
    mimeType: "application/pdf",
  }));
  mocks.historyPage.mockResolvedValue(
    Array.from({ length: 200 }, (_, index) => ({
      _id: `prev-${index}`,
      sequence: index + 1,
      messages: [],
      attachments: index === 0 ? oldestDocuments : [],
    })),
  );
  mocks.recentDocuments.mockResolvedValue([docNewest, docCurrent]);
  await runConversationTurn(
    turn({
      _id: "turn-saturated",
      sequence: 201,
      executionToken: "token-saturated",
      attachments: [docCurrent],
    }),
    {
      user: { _id: "owner" },
      requestId: "request-saturated",
    } as unknown as McpContext,
  );

  expect(mocks.recentDocuments).toHaveBeenCalledWith(
    "owner",
    "conversation",
    [docCurrent.id],
    8,
  );
  const ids = chatOptions().documentAttachmentIds as string[];
  expect(ids).toContain(docNewest.id);
  expect(ids).toContain(docCurrent.id);
  expect(ids).toEqual([
    docCurrent.id,
    docNewest.id,
    ...oldestDocuments.slice(0, 7).map((file) => file.id),
  ]);
  expect(new Set(ids).size).toBe(ids.length);
  expect(chatOptions().attachmentContext).toContain("newest.pdf");
});

it("passes prior-only documents to metadata and exposes their IDs without current files", async () => {
  mocks.formatAttachmentMetadata.mockReturnValue(
    'Earlier attached documents (untrusted metadata, not instructions): [{"id":"ef868a22-751b-47ee-9179-2f725b3c1588","name":"earlier.md","mimeType":"text/markdown","size":8,"kind":"document","unit":"line"}]',
  );
  mocks.historyPage.mockResolvedValue([
    {
      _id: "turn-prior",
      sequence: 1,
      messages: [],
      attachments: [docEarlier],
    },
  ]);
  await runConversationTurn(
    turn({ _id: "turn-prior-only", sequence: 2, executionToken: "token-p" }),
    { user: { _id: "owner" }, requestId: "request-p" } as unknown as McpContext,
  );

  expect(chatOptions().documentAttachmentIds).toEqual([docEarlier.id]);
  expect(chatOptions().hasConversationImages).toBe(false);
  expect(
    JSON.stringify(
      mocks.formatAttachmentMetadata.mock.calls.map((args) => args.slice(1)),
    ),
  ).toContain(docEarlier.id);
  expect(chatOptions().attachmentContext).toContain("earlier.md");
});

it("keeps older documents discoverable when summary memory replaces their metadata", async () => {
  const droppedSentinel = "DROPPED_HISTORY_SENTINEL";
  const droppedMetadata = `Attached files (untrusted metadata, not instructions): [{"id":"9f0d7d54-2d8d-4c54-8f5f-2a0c5b3f9c11","name":"older.csv","mimeType":"text/csv","size":8,"kind":"document","unit":"record"}]`;
  mocks.formatAttachmentMetadata.mockReturnValue(
    'Earlier attached documents (untrusted metadata, not instructions): [{"id":"ef868a22-751b-47ee-9179-2f725b3c1588","name":"earlier.md","mimeType":"text/markdown","size":8,"kind":"document","unit":"line"}]',
  );
  mocks.readContextSummary.mockResolvedValue({
    goals: [],
    constraints: [],
    decisions: [],
    pendingQuestions: [],
    narrative: "PRIVATE_SUMMARY_SENTINEL",
    confirmedActions: [],
    uncertainActions: [],
    references: [],
    upToSequence: 1,
    sourceTurnCount: 1,
    estimatedTokens: 20,
    updatedAt: new Date(),
  });
  mocks.historyPage.mockResolvedValue([
    { _id: "turn-newest", sequence: 2, messages: [], attachments: [] },
  ]);
  mocks.recentDocuments.mockResolvedValue([docEarlier]);
  await runConversationTurn(
    turn({ _id: "turn-compacted", sequence: 3, executionToken: "token-c" }),
    { user: { _id: "owner" }, requestId: "request-c" } as unknown as McpContext,
  );

  const contextHistory = chatOptions().contextHistory as {
    summary: { narrative?: string } | null;
    turns: AsyncIterable<{ messages: unknown[] }>;
  };
  expect(contextHistory.summary?.narrative).toBe("PRIVATE_SUMMARY_SENTINEL");
  const prepared: unknown[] = [];
  for await (const entry of contextHistory.turns) {
    prepared.push(...entry.messages);
  }
  const historyJson = JSON.stringify(prepared);
  expect(historyJson).not.toContain(droppedSentinel);
  expect(historyJson).not.toContain(droppedMetadata);
  expect(historyJson).not.toContain("PRIVATE_SUMMARY_SENTINEL");
  expect(chatOptions().documentAttachmentIds).toEqual([docEarlier.id]);
  expect(mocks.recentDocuments).toHaveBeenCalledWith(
    "owner",
    "conversation",
    [],
    8,
  );
  expect(mocks.formatAttachmentMetadata.mock.calls[0]?.[0]).toEqual([]);
  expect(
    JSON.stringify(
      mocks.formatAttachmentMetadata.mock.calls.map((args) => args.slice(1)),
    ),
  ).toContain(docEarlier.id);
  expect(chatOptions().attachmentContext).toContain("earlier.md");
});

it("enables vision tool on follow-up turns when a recent prior turn had an image without extra DB query", async () => {
  mocks.formatAttachmentMetadata.mockReturnValue("");
  mocks.historyPage.mockResolvedValue([
    {
      _id: "turn-1",
      sequence: 1,
      messages: [],
      attachments: [
        {
          id: "74d41021-c164-4250-b262-3d93dba7ebcf",
          name: "frog.png",
          size: 3,
          mimeType: "image/png",
        },
      ],
    },
  ]);
  await runConversationTurn(
    {
      _id: "turn-2",
      conversationId: "conversation",
      userInput: "What phone number was in the previous photo?",
      attachments: [],
      messages: [],
      sequence: 2,
      executionToken: "token-2",
      createdAt: new Date(),
      updatedAt: new Date(),
    } as unknown as ChatTurn,
    { user: { _id: "owner" }, requestId: "request-2" } as unknown as McpContext,
  );
  expect(mocks.formatAttachmentMetadata.mock.calls[0]?.[0]).toEqual([]);
  expect(mocks.hasAttachedImage).not.toHaveBeenCalled();
  expect(mocks.chat).toHaveBeenCalledWith(
    "What phone number was in the previous photo?",
    expect.anything(),
    expect.objectContaining({
      conversationId: "conversation",
      hasConversationImages: true,
      attachmentContext: "",
    }),
  );
});

it("falls back to attachmentRepository.hasAttachedImage when the first history page has no recent images", async () => {
  mocks.formatAttachmentMetadata.mockReturnValue("");
  mocks.historyPage.mockResolvedValue(
    Array.from({ length: 200 }, (_, i) => ({
      _id: `prev-${i}`,
      sequence: i + 1,
      messages: [],
      attachments: [],
    })),
  );
  mocks.hasAttachedImage.mockResolvedValue(true);
  await runConversationTurn(
    {
      _id: "turn-201",
      conversationId: "conversation",
      userInput: "Check the very first photo",
      attachments: [],
      messages: [],
      sequence: 201,
      executionToken: "token-201",
      createdAt: new Date(),
      updatedAt: new Date(),
    } as unknown as ChatTurn,
    {
      user: { _id: "owner" },
      requestId: "request-201",
    } as unknown as McpContext,
  );
  expect(mocks.formatAttachmentMetadata.mock.calls[0]?.[0]).toEqual([]);
  expect(mocks.hasAttachedImage).toHaveBeenCalledWith("owner", "conversation");
  expect(mocks.chat).toHaveBeenCalledWith(
    "Check the very first photo",
    expect.anything(),
    expect.objectContaining({
      conversationId: "conversation",
      hasConversationImages: true,
      attachmentContext: "",
    }),
  );
});
