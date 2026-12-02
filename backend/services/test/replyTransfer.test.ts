import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { encodeReplyTransfer } from "../replyTransferService.js";
import type { PublicReplyBlock } from "../../types/IReplyBlock.js";

const compFixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../frontend/src/test/fixtures/a2ui-composition-v09.json",
    ),
    "utf-8",
  ),
);

describe("replyTransferService encoding and chunking", () => {
  it("emits single inline reply.block.committed for compact blocks under 12 KiB", () => {
    const block: PublicReplyBlock = {
      id: "blk-small-1",
      kind: "ui",
      surface: compFixture.readonly,
    };
    const encoded = encodeReplyTransfer({
      block,
      revision: 1,
    });

    expect(encoded.inline).toBe(true);
    expect(encoded.events).toHaveLength(1);
    expect(encoded.events[0].type).toBe("reply.block.committed");
    expect(
      Buffer.byteLength(JSON.stringify(encoded.events[0].payload), "utf8"),
    ).toBeLessThanOrEqual(16 * 1024);
    const expectedSha = createHash("sha256")
      .update(Buffer.from(JSON.stringify(block), "utf8"))
      .digest("hex");
    expect(encoded.sha256).toBe(expectedSha);
  });

  it("splits oversized blocks into bounded <= 16 KiB reply.part frames followed by reply.block.committed", () => {
    const bigText = "B".repeat(25 * 1024);
    const largeBlock: PublicReplyBlock = {
      id: "blk-large-1",
      kind: "text",
      text: bigText,
      sourceMessageId: "turn-1:bot",
    };

    const encoded = encodeReplyTransfer({
      block: largeBlock,
      revision: 2,
    });

    expect(encoded.inline).toBe(false);
    expect(encoded.events.length).toBeGreaterThan(2);

    const parts = encoded.events.slice(0, -1);
    const commit = encoded.events[encoded.events.length - 1];

    expect(commit.type).toBe("reply.block.committed");
    for (let i = 0; i < parts.length; i++) {
      expect(parts[i].type).toBe("reply.part");
      expect(
        Buffer.byteLength(JSON.stringify(parts[i].payload), "utf8"),
      ).toBeLessThanOrEqual(16 * 1024);
      expect(parts[i].payload).toMatchObject({
        partIndex: i,
        totalParts: parts.length,
        revision: 2,
      });
    }

    expect(commit.payload).toMatchObject({
      blockId: "blk-large-1",
      kind: "text",
      revision: 2,
      inline: false,
      totalParts: parts.length,
      sha256: encoded.sha256,
    });
  });
});

it("rejects decoded transfers larger than 160 KiB before emitting any frames", () => {
  const block: PublicReplyBlock = {
    id: "oversized",
    kind: "ui",
    surface: {
      ...compFixture.readonly,
      text: "safe",
      a2ui: {
        ...compFixture.readonly.a2ui,
        messages: [
          {
            updateDataModel: {
              surfaceId: compFixture.readonly.a2ui.surfaceId,
              value: "X".repeat(161 * 1024),
            },
          },
        ],
      },
    },
  };
  expect(() => encodeReplyTransfer({ block, revision: 1 })).toThrow();
});
it("bounds each decoded chunk to 6 KiB", () => {
  const encoded = encodeReplyTransfer({
    block: { id: "unicode", kind: "text", text: "あ".repeat(10000) },
    revision: 1,
  });
  for (const event of encoded.events)
    if (event.type === "reply.part")
      expect(
        Buffer.from(event.payload.chunk, "base64").length,
      ).toBeLessThanOrEqual(6144);
});

it("rejects a public aggregate exceeding 512 KiB before acknowledging a new block", async () => {
  const { commitReplyBlock } = await import("../replyTransferService.js");
  const { vi } = await import("vitest");
  const makeBlock = (index: number) => ({
    id: `aggregate-${index}`,
    kind: "ui" as const,
    revision: 1,
    surface: {
      catalogId: "urn:orbit:a2ui:composition:v1" as const,
      surfaceId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      spec: {
        fallbackText: "safe",
        components: [
          {
            id: "root",
            component: "Column" as const,
            children: ["text"],
            gap: "md" as const,
          },
          {
            id: "text",
            component: "Text" as const,
            value: { literal: "safe" },
            emphasis: "normal" as const,
          },
        ],
        displayData: { fill: "x".repeat(65000) },
      },
    },
  });
  const writer = {
    enqueueDelta: vi.fn(),
    enqueue: vi.fn(),
    enqueueImmediate: vi.fn(),
    flush: vi.fn(),
  };
  await expect(
    commitReplyBlock({
      writer,
      storedBlock: makeBlock(8),
      currentReply: {
        version: 1,
        blocks: Array.from({ length: 7 }, (_, i) => makeBlock(i + 1)),
      },
      currentEmissions: {},
      nextRevision: 1,
    }),
  ).rejects.toThrow();
  expect(writer.enqueueImmediate).not.toHaveBeenCalled();
});
