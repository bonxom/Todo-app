import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { encodeReplyTransfer } from "../reply/services/replyTransferService.js";
import type { PublicReplyBlock } from "../types/IReplyBlock.js";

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
  const { commitReplyBlock } =
    await import("../reply/services/replyTransferService.js");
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

it("preserves empty A2UI objects in ChatTurnEvent payloads (minimize: false)", async () => {
  const mongoose = await import("mongoose");
  const { default: ChatTurnEvent } =
    await import("../streaming/models/ChatTurnEvent.js");
  const doc = new ChatTurnEvent({
    turnId: "turn-1",
    userId: new mongoose.Types.ObjectId(),
    conversationId: "conv-1",
    seq: 1,
    type: "turn.finished",
    payload: {
      status: "completed",
      result: {
        surface: {
          text: "Fallback",
          a2ui: {
            messages: [
              {
                updateDataModel: {
                  value: {
                    display: {},
                    forms: {},
                    formState: { edit: { dirty: false, errors: {} } },
                  },
                },
              },
            ],
          },
        },
      },
    },
  });
  const plain = doc.toObject() as {
    payload: {
      result: {
        surface: {
          a2ui: {
            messages: Array<{
              updateDataModel: {
                value: {
                  display?: Record<string, unknown>;
                  forms?: Record<string, unknown>;
                  formState: { edit: { errors?: Record<string, unknown> } };
                };
              };
            }>;
          };
        };
      };
    };
  };
  const dataVal =
    plain.payload.result.surface.a2ui.messages[0].updateDataModel.value;
  expect(dataVal.display).toEqual({});
  expect(dataVal.forms).toEqual({});
  expect(dataVal.formState.edit.errors).toEqual({});
});

it("hydrates contextual v3 blocks as resolutionHydrated=true during progressive commitReplyBlock", async () => {
  const prevComp = process.env.A2UI_COMPOSITION_ENABLED;
  const prevInter = process.env.A2UI_INTERACTIVE_ENABLED;
  const prevForms = process.env.A2UI_FORMS_ENABLED;
  const prevCtx = process.env.A2UI_CONTEXTUAL_ACTIONS_ENABLED;
  process.env.A2UI_COMPOSITION_ENABLED = "true";
  process.env.A2UI_INTERACTIVE_ENABLED = "true";
  process.env.A2UI_FORMS_ENABLED = "true";
  process.env.A2UI_CONTEXTUAL_ACTIONS_ENABLED = "true";
  try {
    const { commitReplyBlock } =
      await import("../reply/services/replyTransferService.js");
    const { vi } = await import("vitest");
    const actionId = "11111111-1111-4111-8111-111111111111";
    const surfaceId = "22222222-2222-4222-8222-222222222222";
    const targetId = "507f1f77bcf86cd799439011";
    const writer = {
      enqueueDelta: vi.fn(),
      enqueue: vi.fn(),
      enqueueImmediate: vi.fn().mockResolvedValue(undefined),
      flush: vi.fn(),
    };
    const res = await commitReplyBlock({
      writer,
      storedBlock: {
        id: "blk-ctx-1",
        kind: "ui",
        revision: 1,
        surface: {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          surfaceId,
          spec: {
            catalogId: "urn:orbit:a2ui:interactive:v3",
            fallbackText: "Edit dates",
            components: [
              {
                id: "root",
                component: "Column",
                children: ["due", "saveBtn"],
                gap: "md",
              },
              {
                id: "due",
                component: "DateTimeInput",
                label: "Due date",
                formKey: "edit",
                fieldKey: "due",
              },
              {
                id: "saveBtn",
                component: "Button",
                label: "Save",
                actionKey: "save",
              },
            ],
            displayData: {},
            forms: {
              edit: {
                purpose: "task.edit",
                fields: { dueDate: "due" },
              },
            },
            actions: {
              save: {
                name: "task.update",
                id: targetId,
                formKey: "edit",
              },
            },
          },
          actionBindings: [
            {
              id: actionId,
              key: "save",
              mode: "form",
              name: "task.update",
              targetId,
              formKey: "edit",
              summary: {
                operation: "task.update",
                resourceKind: "task",
                targetLabel: "Demo task",
                fields: ["dueDate"],
              },
            },
          ],
          formBaselines: {
            edit: {
              values: { due: "2026-12-10T06:00:00.000Z" },
              baseUpdatedAt: "2026-12-08T00:00:00.000Z",
            },
          },
          formDrafts: {},
        },
      },
      currentReply: { version: 1, blocks: [] },
      currentEmissions: {},
      nextRevision: 1,
    });
    expect(res.publicBlock.kind).toBe("ui");
    if (res.publicBlock.kind !== "ui") return;
    const dataModel = (
      res.publicBlock.surface.a2ui.messages[2] as {
        updateDataModel: {
          value: {
            actionState: Record<string, { status: string; disabled: boolean }>;
            actionRecovery: Record<string, { resolutionHydrated: boolean }>;
          };
        };
      }
    ).updateDataModel.value;
    expect(dataModel.actionRecovery.save.resolutionHydrated).toBe(true);
    expect(dataModel.actionState.save.status).toBe("ready");
  } finally {
    process.env.A2UI_COMPOSITION_ENABLED = prevComp;
    process.env.A2UI_INTERACTIVE_ENABLED = prevInter;
    process.env.A2UI_FORMS_ENABLED = prevForms;
    process.env.A2UI_CONTEXTUAL_ACTIONS_ENABLED = prevCtx;
  }
});
