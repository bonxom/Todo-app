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
