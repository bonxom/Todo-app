import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  projectReply,
  terminalReplyNotification,
} from "../replyPresentationService.js";
import type { StoredReply } from "../../types/IReplyBlock.js";
import { UI_COMPOSITION_CATALOG_ID } from "../../src/modules/a2ui/index.js";

const specFixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../frontend/src/test/fixtures/ui-composition-spec.json",
    ),
    "utf-8",
  ),
);

describe("replyTerminal notification", () => {
  it("emits a compact <=16 KiB terminal payload with resultRef and <=2 KiB summary for >16 KiB replies", () => {
    const largeDisplayText = "Báo cáo tiến độ học tập chi tiết. ".repeat(700); // > 20 KiB
    const largeStoredReply: StoredReply = {
      version: 1,
      blocks: [
        {
          id: "blk-text-1",
          kind: "text",
          text: largeDisplayText,
        },
        {
          id: "blk-ui-1",
          kind: "ui",
          surface: {
            catalogId: UI_COMPOSITION_CATALOG_ID,
            surfaceId: randomUUID(),
            spec: {
              ...specFixture.readonly,
              fallbackText: "Tóm tắt kế hoạch tuần ".repeat(200),
              displayData: {
                ...specFixture.readonly.displayData,
                summary: largeDisplayText,
              },
            },
          },
        },
      ],
    };

    const publicReply = projectReply(largeStoredReply, new Map());
    expect(
      Buffer.byteLength(JSON.stringify(publicReply), "utf8"),
    ).toBeGreaterThan(16 * 1024);

    const turn = {
      _id: "turn-large-1",
      conversationId: "conv-large-1",
      requestId: "req-large-1",
      mode: "auto" as const,
      status: "completed" as const,
    };

    const payload = terminalReplyNotification(turn, publicReply);
    expect(
      Buffer.byteLength(JSON.stringify(payload), "utf8"),
    ).toBeLessThanOrEqual(16 * 1024);
    expect(
      Buffer.byteLength(payload.result.data ?? "", "utf8"),
    ).toBeLessThanOrEqual(2048);
    expect(payload.resultRef).toEqual({
      turnId: turn._id,
      replyVersion: 1,
    });
    expect(payload.result).not.toHaveProperty("reply");
  });
});
