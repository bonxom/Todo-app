import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isSurfaceUpdatesEnabled } from "../../config/A2UI/composition.js";
import { UI_INTERACTIVE_V2_CATALOG_ID } from "../../types/A2UI/IUiForm.js";
import { UI_COMPOSITION_CATALOG_ID } from "../../types/A2UI/IUiSurface.js";
import { UI_SURFACE_LIMITS } from "../../validations/A2UI/uiSurfaceValidation.js";
import type { StoredReply, StoredReplyBlock } from "../../types/IReplyBlock.js";
import {
  buildUpdateReplySurfaceTool,
  formatDeveloperUiSkillContext,
  resolveUiCapability,
} from "../agentUiService.js";
import { getSkillRegistry } from "../../src/modules/skills/index.js";
import { createReplyBuilder } from "../replyBuilder.js";
import {
  commitSurfaceUpdate,
  MAX_SURFACE_UPDATES_PER_TURN,
  replySurfaceUpdateService,
} from "../replySurfaceUpdateService.js";

function makeReadonlyBlock(): Extract<StoredReplyBlock, { kind: "ui" }> {
  return {
    id: randomUUID(),
    kind: "ui",
    surface: {
      catalogId: UI_COMPOSITION_CATALOG_ID,
      surfaceId: randomUUID(),
      spec: {
        fallbackText: "Initial summary",
        components: [
          {
            id: "root",
            component: "Column",
            children: ["headline", "stat1"],
            gap: "md",
          },
          {
            id: "headline",
            component: "Text",
            value: { path: "/display/headline" },
            emphasis: "heading",
          },
          {
            id: "stat1",
            component: "Stat",
            label: "Completed",
            value: { literal: 2 },
          },
        ],
        displayData: {
          headline: "Initial headline",
        },
      },
    },
  };
}

function makeFormBlock(): Extract<StoredReplyBlock, { kind: "ui" }> {
  const actionId = randomUUID();
  return {
    id: randomUUID(),
    kind: "ui",
    surface: {
      catalogId: UI_INTERACTIVE_V2_CATALOG_ID,
      surfaceId: randomUUID(),
      spec: {
        fallbackText: "Edit task",
        components: [
          {
            id: "root",
            component: "Column",
            children: ["banner", "titleInput", "prioritySelect", "saveBtn"],
            gap: "md",
          },
          {
            id: "banner",
            component: "Text",
            value: { path: "/display/banner" },
            emphasis: "normal",
          },
          {
            id: "titleInput",
            component: "Input",
            label: "Task title",
            formKey: "edit",
            fieldKey: "taskTitle",
          },
          {
            id: "prioritySelect",
            component: "Select",
            label: "Priority",
            formKey: "edit",
            fieldKey: "taskPriority",
          },
          {
            id: "saveBtn",
            component: "Button",
            label: "Save changes",
            actionKey: "saveEdit",
          },
        ],
        displayData: {
          banner: "Original statistics",
        },
        forms: {
          edit: {
            purpose: "task.edit",
            fields: {
              title: "taskTitle",
              priority: "taskPriority",
            },
          },
        },
        actions: {
          saveEdit: {
            name: "task.update",
            formKey: "edit",
            taskId: "507f1f77bcf86cd799439011",
          },
        },
      },
      actionBindings: [
        {
          id: actionId,
          key: "saveEdit",
          name: "task.update",
          taskId: "507f1f77bcf86cd799439011",
          formKey: "edit",
        },
      ],
      formSeeds: {
        edit: {
          values: {
            taskTitle: "Original",
            taskPriority: "Medium",
          },
          baseUpdatedAt: "2026-11-28T00:00:00.000Z",
        },
      },
    },
  };
}

describe("replySurfaceUpdateService", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("gates A2UI_SURFACE_UPDATES_ENABLED behind progressive flags and exposes update_reply_surface only when enabled", async () => {
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", "true");
    vi.stubEnv("A2UI_PROGRESSIVE_ENABLED", "false");
    vi.stubEnv("A2UI_SURFACE_UPDATES_ENABLED", "true");
    expect(isSurfaceUpdatesEnabled()).toBe(false);

    const registry = await getSkillRegistry();
    const capDisabled = resolveUiCapability(registry);
    expect(formatDeveloperUiSkillContext(registry, capDisabled)).not.toContain(
      "update_reply_surface",
    );

    vi.stubEnv("A2UI_PROGRESSIVE_ENABLED", "true");
    expect(isSurfaceUpdatesEnabled()).toBe(true);
    const capEnabled = resolveUiCapability(registry);
    expect(formatDeveloperUiSkillContext(registry, capEnabled)).toContain(
      "update_reply_surface",
    );
    const tool = buildUpdateReplySurfaceTool();
    expect(tool.type).toBe("function");
    if (tool.type === "function") {
      expect(tool.function.name).toBe("update_reply_surface");
    }
  });

  it("allows Text/Stat/Table display updates and connected presentation additions while keeping IDs and form bindings immutable", () => {
    const initialForm = makeFormBlock();
    const updated = replySurfaceUpdateService.prepare(
      initialForm,
      {
        surfaceId: initialForm.surface.surfaceId,
        baseRevision: 1,
        components: [
          {
            id: "root",
            component: "Column",
            children: [
              "banner",
              "metricsCard",
              "titleInput",
              "prioritySelect",
              "saveBtn",
            ],
            gap: "md",
          },
          {
            id: "metricsCard",
            component: "Card",
            title: "Progress",
            children: ["statSummary", "tasksTable"],
          },
          {
            id: "statSummary",
            component: "Stat",
            label: "Focus blocks",
            value: { path: "/display/focusCount" },
          },
          {
            id: "tasksTable",
            component: "Table",
            columns: [{ key: "name", label: "Task" }],
            rowsPath: "/display/rows",
          },
        ],
        displayData: {
          banner: "Updated statistics",
          focusCount: 5,
          rows: [{ name: "Review algebra" }],
        },
      },
      { currentRevision: 1 },
    );

    expect(updated.id).toBe(initialForm.id);
    expect(updated.kind).toBe("ui");
    if (updated.kind === "ui") {
      expect(updated.surface.surfaceId).toBe(initialForm.surface.surfaceId);
      expect(updated.surface.catalogId).toBe(UI_INTERACTIVE_V2_CATALOG_ID);
      if (
        updated.surface.catalogId === UI_INTERACTIVE_V2_CATALOG_ID &&
        initialForm.surface.catalogId === UI_INTERACTIVE_V2_CATALOG_ID
      ) {
        expect(updated.surface.actionBindings).toEqual(
          initialForm.surface.actionBindings,
        );
        expect(updated.surface.formSeeds).toEqual(
          initialForm.surface.formSeeds,
        );
        expect(updated.surface.spec.forms).toEqual(
          initialForm.surface.spec.forms,
        );
        expect(updated.surface.spec.displayData.banner).toBe(
          "Updated statistics",
        );
        expect(updated.surface.spec.displayData.focusCount).toBe(5);
      }
    }
  });

  it("rejects empty updates, non-UI blocks, surfaceId mismatch, orphan nodes, and control/form mutations", () => {
    const textBlock: StoredReplyBlock = {
      id: "blk-text-1",
      kind: "text",
      text: "Hello",
    };
    expect(() =>
      replySurfaceUpdateService.prepare(textBlock, {
        surfaceId: "surf-readonly-1",
        baseRevision: 1,
        displayData: { x: 1 },
      }),
    ).toThrow();

    const readonlyBlock = makeReadonlyBlock();
    expect(() =>
      replySurfaceUpdateService.prepare(readonlyBlock, {
        surfaceId: readonlyBlock.surface.surfaceId,
        baseRevision: 1,
      }),
    ).toThrow();

    expect(() =>
      replySurfaceUpdateService.prepare(readonlyBlock, {
        surfaceId: "other-surface",
        baseRevision: 1,
        displayData: { headline: "Mismatch" },
      }),
    ).toThrow();

    // Orphan node (not reachable from root)
    expect(() =>
      replySurfaceUpdateService.prepare(readonlyBlock, {
        surfaceId: readonlyBlock.surface.surfaceId,
        baseRevision: 1,
        components: [
          {
            id: "orphanText",
            component: "Text",
            value: { literal: "Floating" },
            emphasis: "normal",
          },
        ],
      }),
    ).toThrow();

    // Attempt to mutate a control node (Button or Input) or form structure
    const formBlock = makeFormBlock();
    expect(() =>
      replySurfaceUpdateService.prepare(formBlock, {
        surfaceId: formBlock.surface.surfaceId,
        baseRevision: 1,
        components: [
          {
            id: "saveBtn",
            component: "Text",
            value: { literal: "Hijacked" },
            emphasis: "normal",
          },
        ],
      }),
    ).toThrow();

    // Attempt to drop a control from root children
    expect(() =>
      replySurfaceUpdateService.prepare(formBlock, {
        surfaceId: formBlock.surface.surfaceId,
        baseRevision: 1,
        components: [
          {
            id: "root",
            component: "Column",
            children: ["banner"],
            gap: "md",
          },
        ],
      }),
    ).toThrow();
  });

  it("rejects forbidden prototype/root replacement keys, stale baseRevision, budget overflow, revision overflow, and repeated toolCallId", async () => {
    const readonlyBlock = makeReadonlyBlock();

    expect(() =>
      replySurfaceUpdateService.prepare(readonlyBlock, {
        surfaceId: readonlyBlock.surface.surfaceId,
        baseRevision: 1,
        displayData: JSON.parse('{"__proto__": {"polluted": true}}'),
      }),
    ).toThrow();

    expect(() =>
      replySurfaceUpdateService.prepare(
        readonlyBlock,
        {
          surfaceId: readonlyBlock.surface.surfaceId,
          baseRevision: 1,
          displayData: { headline: "Stale" },
        },
        { currentRevision: 2 },
      ),
    ).toThrow();

    expect(() =>
      replySurfaceUpdateService.prepare(readonlyBlock, {
        surfaceId: readonlyBlock.surface.surfaceId,
        baseRevision: 1,
        displayData: {
          headline: "X".repeat(UI_SURFACE_LIMITS.MAX_PAYLOAD_BYTES),
        },
      }),
    ).toThrow();

    const builder = createReplyBuilder();
    builder.appendSurface(readonlyBlock.surface, "emit-1");
    const currentReply: StoredReply = builder.reply;
    const updatedBlock = replySurfaceUpdateService.prepare(
      currentReply.blocks[0],
      {
        surfaceId: readonlyBlock.surface.surfaceId,
        baseRevision: 1,
        displayData: { headline: "Updated headline" },
      },
      { currentRevision: 1 },
    );

    const enqueueImmediate = vi.fn().mockResolvedValue(undefined);
    const fakeWriter = {
      enqueueDelta: vi.fn(),
      enqueue: vi.fn(),
      enqueueImmediate,
      flush: vi.fn(),
    };

    // Repeated toolCallId rejected
    await expect(
      commitSurfaceUpdate({
        writer: fakeWriter,
        updatedBlock,
        toolCallId: "emit-1",
        currentReply,
        currentEmissions: builder.emissions,
        baseRevision: 1,
        nextRevision: 2,
      }),
    ).rejects.toThrow();

    // Revision overflow rejected
    await expect(
      commitSurfaceUpdate({
        writer: fakeWriter,
        updatedBlock,
        toolCallId: "upd-overflow",
        currentReply,
        currentEmissions: builder.emissions,
        baseRevision: MAX_SURFACE_UPDATES_PER_TURN,
        nextRevision: MAX_SURFACE_UPDATES_PER_TURN + 1,
      }),
    ).rejects.toThrow();

    // Valid commit emits reply.block.committed + surface.updated with identical blockId
    const committed = await commitSurfaceUpdate({
      writer: fakeWriter,
      updatedBlock,
      toolCallId: "upd-1",
      currentReply,
      currentEmissions: builder.emissions,
      baseRevision: 1,
      nextRevision: 2,
    });
    expect(committed.reply.blocks[0].id).toBe(currentReply.blocks[0].id);
    expect(enqueueImmediate).toHaveBeenCalledTimes(1);
    const [events, turnUpdates] = enqueueImmediate.mock.calls[0];
    expect(events.map((e: { type: string }) => e.type)).toEqual([
      "reply.block.committed",
      "surface.updated",
    ]);
    expect(events[1].payload).toEqual({
      blockId: currentReply.blocks[0].id,
      surfaceId: readonlyBlock.surface.surfaceId,
      revision: 2,
      baseRevision: 1,
    });
    expect(turnUpdates.replyRevision).toBe(2);
  });
});

it("uses canonical per-surface revisions independently of other emitted blocks", () => {
  const first = { ...makeReadonlyBlock(), revision: 1 };
  const updated = replySurfaceUpdateService.prepare(first, {
    surfaceId: first.surface.surfaceId,
    baseRevision: 1,
    displayData: { headline: "new" },
  });
  expect(updated.revision).toBe(2);
  expect(() =>
    replySurfaceUpdateService.prepare(updated, {
      surfaceId: first.surface.surfaceId,
      baseRevision: 1,
      displayData: { headline: "stale" },
    }),
  ).toThrow();
  expect(
    replySurfaceUpdateService.prepare(updated, {
      surfaceId: first.surface.surfaceId,
      baseRevision: 2,
      displayData: { headline: "next" },
    }).revision,
  ).toBe(3);
});

it("acknowledges an already committed update using its original revision", async () => {
  const original = { ...makeReadonlyBlock(), revision: 1 };
  const updated = replySurfaceUpdateService.prepare(original, {
    surfaceId: original.surface.surfaceId,
    baseRevision: 1,
    displayData: { headline: "Updated" },
  });
  const writer = {
    enqueueDelta: vi.fn(),
    enqueue: vi.fn(),
    enqueueImmediate: vi.fn(),
    flush: vi.fn(),
  };
  const result = await commitSurfaceUpdate({
    writer,
    updatedBlock: updated,
    toolCallId: "retry-update",
    currentReply: { version: 1, blocks: [{ ...updated, revision: 3 }] },
    currentEmissions: { "retry-update": original.id },
    currentReceipts: {
      "retry-update": {
        blockId: original.id,
        surfaceId: original.surface.surfaceId,
        revision: 2,
      },
    },
    baseRevision: 1,
    nextRevision: 2,
  });
  expect(result.revision).toBe(2);
  expect(writer.enqueueImmediate).not.toHaveBeenCalled();
});

it("updates presentation nodes and displayData on contextual v3 surfaces while keeping controls, baselines, and bindings immutable", () => {
  vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
  vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
  vi.stubEnv("A2UI_FORMS_ENABLED", "true");
  vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "true");

  const actionId = randomUUID();
  const surfaceId = randomUUID();
  const v3Surface = {
    catalogId: "urn:orbit:a2ui:interactive:v3" as const,
    surfaceId,
    spec: {
      catalogId: "urn:orbit:a2ui:interactive:v3" as const,
      fallbackText: "Edit deadline.",
      components: [
        {
          id: "root",
          component: "Column" as const,
          gap: "md" as const,
          children: ["banner", "due", "save"],
        },
        {
          id: "banner",
          component: "Text" as const,
          value: { path: "/display/banner" },
          emphasis: "normal" as const,
        },
        {
          id: "due",
          component: "DateTimeInput" as const,
          label: "Due date",
          formKey: "schedule",
          fieldKey: "deadline",
        },
        {
          id: "save",
          component: "Button" as const,
          label: "Save",
          actionKey: "saveDue",
        },
      ],
      displayData: { banner: "Before" },
      forms: {
        schedule: {
          purpose: "task.edit" as const,
          fields: { dueDate: "deadline" },
          initialValues: { deadline: "2026-12-20T10:00:00+07:00" },
        },
      },
      actions: {
        saveDue: {
          name: "task.update" as const,
          id: "65f100000000000000000001",
          formKey: "schedule",
        },
      },
    },
    actionBindings: [
      {
        id: actionId,
        key: "saveDue",
        mode: "form" as const,
        name: "task.update" as const,
        targetId: "65f100000000000000000001",
        formKey: "schedule",
        summary: {
          operation: "task.update" as const,
          resourceKind: "task" as const,
          targetLabel: "Ship A6",
          fields: ["dueDate" as const],
        },
      },
    ],
    formBaselines: {
      schedule: {
        values: { deadline: null },
        baseUpdatedAt: "2026-12-08T01:00:00.000Z",
      },
    },
    formDrafts: {
      schedule: { deadline: "2026-12-20T10:00:00+07:00" },
    },
  };
  const v3Block: Extract<StoredReplyBlock, { kind: "ui" }> = {
    id: randomUUID(),
    revision: 1,
    kind: "ui",
    surface: v3Surface,
  };

  const updated = replySurfaceUpdateService.prepare(v3Block, {
    surfaceId,
    baseRevision: 1,
    displayData: { banner: "After" },
  });
  expect(updated.revision).toBe(2);
  if (updated.surface.catalogId !== "urn:orbit:a2ui:interactive:v3") {
    throw new Error("Expected v3 surface");
  }
  expect(updated.surface.spec.displayData.banner).toBe("After");
  expect(updated.surface.formBaselines).toEqual(v3Surface.formBaselines);
  expect(updated.surface.formDrafts).toEqual(v3Surface.formDrafts);
  expect(updated.surface.actionBindings).toEqual(v3Surface.actionBindings);

  // Attempting to mutate the DateTimeInput control must fail
  expect(() =>
    replySurfaceUpdateService.prepare(updated, {
      surfaceId,
      baseRevision: 2,
      components: [
        {
          id: "due",
          component: "Text",
          value: { literal: "Tampered" },
          emphasis: "normal",
        },
      ],
    }),
  ).toThrow(/Cannot mutate non-presentation component/);
});
