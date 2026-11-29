import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  parsePublicReply,
  parseStoredReply,
} from "../../validations/replyValidation.js";

const replyFixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../frontend/src/test/fixtures/reply-blocks-v1.json",
    ),
    "utf-8",
  ),
);

const compositionFixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../frontend/src/test/fixtures/ui-composition-spec.json",
    ),
    "utf-8",
  ),
);

describe("replyValidation", () => {
  it("parses canonical alternating text/UI stored and public replies in order", () => {
    const stored = parseStoredReply(replyFixture.stored);
    expect(stored.version).toBe(1);
    expect(stored.blocks.map((b) => b.id)).toEqual([
      "b1",
      "b2",
      "b3",
      "b4",
      "b5",
    ]);

    const pub = parsePublicReply(replyFixture.reply);
    expect(pub.version).toBe(1);
    expect(pub.blocks.map((b) => b.kind)).toEqual([
      "text",
      "ui",
      "text",
      "ui",
      "text",
    ]);
  });

  it("rejects duplicate acknowledged block IDs", () => {
    const text = { id: "b1", kind: "text", text: "Overview" };
    expect(() =>
      parseStoredReply({ version: 1, blocks: [text, text] }),
    ).toThrow();
  });

  it("rejects duplicate surface IDs across UI blocks", () => {
    const first = replyFixture.stored.blocks[1];
    const second = {
      ...replyFixture.stored.blocks[3],
      id: "b4-dup",
      surface: {
        ...replyFixture.stored.blocks[3].surface,
        surfaceId: first.surface.surfaceId,
      },
    };
    expect(() =>
      parseStoredReply({ version: 1, blocks: [first, second] }),
    ).toThrow();
  });

  it("rejects empty or blank text blocks and prototype-unsafe block IDs", () => {
    expect(() =>
      parseStoredReply({
        version: 1,
        blocks: [{ id: "b1", kind: "text", text: "   \n  " }],
      }),
    ).toThrow();
    expect(() =>
      parseStoredReply({
        version: 1,
        blocks: [{ id: "__proto__", kind: "text", text: "Overview" }],
      }),
    ).toThrow();
  });

  it("rejects more than one Task Proposal block or invalid proposal associations", () => {
    const proposalBlock1 = {
      id: "p1",
      kind: "ui",
      proposalId: randomUUID(),
      surface: {
        catalogId: "urn:orbit:a2ui:composition:v1",
        surfaceId: randomUUID(),
        spec: compositionFixture.proposal,
      },
    };
    const proposalBlock2 = {
      id: "p2",
      kind: "ui",
      proposalId: randomUUID(),
      surface: {
        catalogId: "urn:orbit:a2ui:composition:v1",
        surfaceId: randomUUID(),
        spec: compositionFixture.proposal,
      },
    };
    expect(() =>
      parseStoredReply({
        version: 1,
        blocks: [proposalBlock1, proposalBlock2],
      }),
    ).toThrow();

    // ProposalId attached to an interactive surface is invalid
    const invalidAssoc = {
      id: "bad-prop",
      kind: "ui",
      proposalId: randomUUID(),
      surface: replyFixture.stored.blocks[3].surface,
    };
    expect(() =>
      parseStoredReply({ version: 1, blocks: [invalidAssoc] }),
    ).toThrow();

    // Proposal components without proposalId is invalid
    const missingProposalId = {
      id: "missing-pid",
      kind: "ui",
      surface: {
        catalogId: "urn:orbit:a2ui:composition:v1",
        surfaceId: randomUUID(),
        spec: compositionFixture.proposal,
      },
    };
    expect(() =>
      parseStoredReply({ version: 1, blocks: [missingProposalId] }),
    ).toThrow();
  });

  it("rejects invalid stored catalogs", () => {
    expect(() =>
      parseStoredReply({
        version: 1,
        blocks: [
          {
            id: "b-invalid",
            kind: "ui",
            surface: {
              catalogId: "urn:orbit:a2ui:unknown:v99",
              surfaceId: randomUUID(),
              spec: compositionFixture.readonly,
            },
          },
        ],
      }),
    ).toThrow();
  });

  it("enforces block count (16), surface count (8), multibyte UTF-8 text (64 KiB), and serialized reply (512 KiB) limits", () => {
    const seventeenTextBlocks = Array.from({ length: 17 }, (_, i) => ({
      id: `t-${i}`,
      kind: "text",
      text: `Item ${i}`,
    }));
    expect(() =>
      parseStoredReply({ version: 1, blocks: seventeenTextBlocks }),
    ).toThrow();

    const nineSurfaces = Array.from({ length: 9 }, (_, i) => ({
      id: `u-${i}`,
      kind: "ui",
      surface: {
        catalogId: "urn:orbit:a2ui:composition:v1",
        surfaceId: randomUUID(),
        spec: compositionFixture.readonly,
      },
    }));
    expect(() =>
      parseStoredReply({ version: 1, blocks: nineSurfaces }),
    ).toThrow();

    // 22,000 3-byte UTF-8 characters = 66,000 bytes (> 64 KiB) even though string length < 65,536
    const multibyteText = "ệ".repeat(22_000);
    expect(Buffer.byteLength(multibyteText, "utf8")).toBeGreaterThan(64 * 1024);
    expect(() =>
      parseStoredReply({
        version: 1,
        blocks: [{ id: "mb-1", kind: "text", text: multibyteText }],
      }),
    ).toThrow();

    // 5 surfaces of ~110 KiB each > 512 KiB total serialized reply
    const largeDisplay = "x".repeat(105 * 1024);
    const fiveLargeSurfaces = Array.from({ length: 5 }, (_, i) => ({
      id: `big-${i}`,
      kind: "ui",
      surface: {
        catalogId: "urn:orbit:a2ui:composition:v1",
        surfaceId: randomUUID(),
        spec: {
          ...compositionFixture.readonly,
          displayData: {
            ...compositionFixture.readonly.displayData,
            summary: largeDisplay,
          },
        },
      },
    }));
    expect(() =>
      parseStoredReply({ version: 1, blocks: fiveLargeSurfaces }),
    ).toThrow();
  });
});
