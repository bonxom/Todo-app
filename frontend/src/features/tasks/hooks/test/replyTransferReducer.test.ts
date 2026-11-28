import { describe, expect, it } from "vitest";
import {
  createInitialReplyTransferState,
  reduceReplyPart,
  commitReplyTransfer,
} from "../replyTransferReducer";

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

describe("replyTransferReducer", () => {
  it("commits inline block after Web Crypto SHA-256 verification and deduplicates by blockId", async () => {
    const block = {
      id: "blk-1",
      kind: "text" as const,
      text: "Hello world",
      sourceMessageId: "turn-1:bot",
    };
    const sha = await sha256Hex(JSON.stringify(block));

    const state = createInitialReplyTransferState();
    const res1 = await commitReplyTransfer(state, {
      blockId: "blk-1",
      kind: "text",
      revision: 1,
      sha256: sha,
      inline: true,
      block,
    });
    expect(res1.verified).toBe(true);
    expect(res1.state.blocks).toHaveLength(1);
    expect(res1.state.replyRevision).toBe(1);

    // Lower revision update or duplicate same revision is ignored cleanly
    const resDup = await commitReplyTransfer(res1.state, {
      blockId: "blk-1",
      kind: "text",
      revision: 1,
      sha256: sha,
      inline: true,
      block,
    });
    expect(resDup.state.blocks).toHaveLength(1);
  });

  it("reassembles UTF-8 base64 reply.part chunks and rejects tampered SHA-256", async () => {
    const block = {
      id: "blk-utf8",
      kind: "text" as const,
      text: "Xin chào Việt Nam — Tiếng Việt có dấu 🚀",
    };
    const json = JSON.stringify(block);
    const bytes = new TextEncoder().encode(json);
    const binStr = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
    const b64 = btoa(binStr);
    const sha = await sha256Hex(json);

    let state = createInitialReplyTransferState();
    const mid = Math.ceil(b64.length / 2);
    state = reduceReplyPart(state, {
      transferId: "11111111-1111-4111-8111-111111111111",
      blockId: "blk-utf8",
      revision: 2,
      partIndex: 0,
      totalParts: 2,
      chunk: b64.slice(0, mid),
    });
    state = reduceReplyPart(state, {
      transferId: "11111111-1111-4111-8111-111111111111",
      blockId: "blk-utf8",
      revision: 2,
      partIndex: 1,
      totalParts: 2,
      chunk: b64.slice(mid),
    });

    const ok = await commitReplyTransfer(state, {
      blockId: "blk-utf8",
      kind: "text",
      revision: 2,
      sha256: sha,
      inline: false,
      transferId: "11111111-1111-4111-8111-111111111111",
      totalParts: 2,
    });
    expect(ok.verified).toBe(true);
    expect(ok.state.blocks[0]).toEqual(block);

    // Tampered sha256 rejects commit
    const tampered = await commitReplyTransfer(state, {
      blockId: "blk-utf8",
      kind: "text",
      revision: 2,
      sha256: "0".repeat(64),
      inline: false,
      transferId: "11111111-1111-4111-8111-111111111111",
      totalParts: 2,
    });
    expect(tampered.verified).toBe(false);
    expect(tampered.state.blocks).toHaveLength(0);
  });
});
