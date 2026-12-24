import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createReplyBuilder } from "../reply/services/replyBuilder.js";
import { UI_COMPOSITION_CATALOG_ID } from "../../a2ui/index.js";

const specFixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../frontend/src/test/fixtures/ui-composition-spec.json",
    ),
    "utf-8",
  ),
);

describe("replyBuilder", () => {
  it("retains source identity across repeated appends without duplicating blocks", () => {
    const builder = createReplyBuilder({ version: 1, blocks: [] }, {});
    const first = builder.appendText("Overview", "round-1-content");
    const second = builder.appendText("Overview", "round-1-content");

    expect(first.blocks).toHaveLength(1);
    expect(second.blocks).toHaveLength(1);
    expect(builder.reply.blocks).toHaveLength(1);
    expect(builder.emissions["round-1-content"]).toBe(first.blocks[0].id);

    const surface = {
      catalogId: UI_COMPOSITION_CATALOG_ID,
      surfaceId: randomUUID(),
      spec: specFixture.readonly,
    };
    const afterSurface = builder.appendSurface(surface, "call-1");
    const replaySurface = builder.appendSurface(surface, "call-1");
    expect(afterSurface.blocks).toHaveLength(2);
    expect(replaySurface.blocks).toHaveLength(2);
    expect(builder.emissions["call-1"]).toBe(afterSurface.blocks[1].id);
  });

  it("rejects overflow or invalid blocks without mutating prior reply state", () => {
    const builder = createReplyBuilder({ version: 1, blocks: [] }, {});
    builder.appendText("Valid intro", "r0");

    // Empty text rejected
    expect(() => builder.appendText("   ", "r1")).toThrow();
    expect(builder.reply.blocks).toHaveLength(1);
    expect(builder.emissions).not.toHaveProperty("r1");

    // Fill up to 16 blocks, 17th fails without mutating
    for (let i = 1; i < 16; i++) {
      builder.appendText(`Block ${i}`, `r-${i}`);
    }
    expect(builder.reply.blocks).toHaveLength(16);

    expect(() => builder.appendText("Overflow", "r-16")).toThrow();
    expect(builder.reply.blocks).toHaveLength(16);
    expect(builder.emissions).not.toHaveProperty("r-16");
  });
});
