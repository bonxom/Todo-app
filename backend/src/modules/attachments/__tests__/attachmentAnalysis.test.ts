import { beforeEach, expect, it, vi } from "vitest";
const model = vi.hoisted(() => ({
  exists: vi.fn(),
  find: vi.fn(),
}));
vi.mock("../attachment.model.js", () => ({ default: model }));
import { attachmentRepository } from "../attachment.repository.js";
import { attachmentQueries } from "../attachment.queries.js";

type RecentDocuments = (
  userId: string,
  conversationId: string,
  excludeIds: string[],
  limit: number,
) => Promise<{ id: string; name: string; mimeType: string; size: number }[]>;

function recentDocumentsQuery() {
  const lean = vi.fn();
  const chain: Record<string, unknown> = {};
  const select = vi.fn((_projection: unknown) => chain);
  const sort = vi.fn(() => chain);
  const limit = vi.fn(() => chain);
  chain.select = select;
  chain.sort = sort;
  chain.limit = limit;
  chain.lean = lean;
  model.find.mockReturnValue(chain);
  // Task 2 extends attachmentQueries with recentDocuments.
  const recentDocuments = (
    attachmentQueries as unknown as { recentDocuments?: RecentDocuments }
  ).recentDocuments;
  if (!recentDocuments) throw new Error("recentDocuments is missing");
  return { recentDocuments, lean, limit, sort, select, chain };
}

beforeEach(() => {
  vi.resetAllMocks();
});

it("checks for owned attached images in the current conversation", async () => {
  model.exists.mockResolvedValue({ _id: "img-1" });
  expect(
    await attachmentRepository.hasAttachedImage("owner", "conversation"),
  ).toBe(true);
  expect(model.exists).toHaveBeenCalledWith({
    userId: "owner",
    conversationId: "conversation",
    state: "attached",
    mimeType: { $regex: /^image\// },
  });
});

it("returns false when no attached image exists in the conversation", async () => {
  model.exists.mockResolvedValue(null);
  expect(
    await attachmentRepository.hasAttachedImage("owner", "conversation"),
  ).toBe(false);
});

it("queries recent attached documents by owner, conversation, exclusions and newest-first order", async () => {
  const { recentDocuments, lean, limit, sort, select } = recentDocumentsQuery();
  lean.mockResolvedValue([
    {
      _id: "doc-b",
      name: "notes.md",
      mimeType: "text/markdown",
      size: 12,
      objectKey: "private/b",
    },
  ]);

  const result = await recentDocuments(
    "owner",
    "conversation",
    ["doc-a", "doc-current"],
    8,
  );

  const filter = model.find.mock.calls[0]?.[0] as
    | {
        userId?: string;
        conversationId?: string;
        state?: string;
        mimeType?: { $in?: string[] };
        _id?: { $nin?: string[] };
      }
    | undefined;
  expect(filter).toMatchObject({
    userId: "owner",
    conversationId: "conversation",
    state: "attached",
    _id: { $nin: ["doc-a", "doc-current"] },
  });
  expect([...(filter?.mimeType?.$in ?? [])].sort()).toEqual([
    "application/pdf",
    "text/csv",
    "text/markdown",
    "text/plain",
  ]);
  expect(sort).toHaveBeenCalledWith({ updatedAt: -1, _id: -1 });
  expect(limit).toHaveBeenCalledWith(8);
  const projection: unknown = vi.mocked(select).mock.calls[0]?.[0] ?? null;
  expect(JSON.stringify(projection)).not.toContain("objectKey");
  expect(result).toEqual([
    { id: "doc-b", name: "notes.md", mimeType: "text/markdown", size: 12 },
  ]);
  expect(JSON.stringify(result)).not.toContain("objectKey");
  expect(JSON.stringify(result)).not.toContain("private/b");
});

it("delegates attachmentQueries.recentDocuments and keeps the requested limit bounded", async () => {
  const query = recentDocumentsQuery();
  query.lean.mockResolvedValue([]);

  await expect(
    attachmentQueries.recentDocuments("owner", "conversation", ["a"], 3),
  ).resolves.toEqual([]);
  expect(model.find).toHaveBeenCalledTimes(1);
  expect(model.find.mock.calls[0]?.[0]).toMatchObject({
    userId: "owner",
    conversationId: "conversation",
    state: "attached",
    _id: { $nin: ["a"] },
  });
  expect(query.limit).toHaveBeenCalledWith(3);
});
