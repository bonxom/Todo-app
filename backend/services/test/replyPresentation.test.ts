import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  adaptLegacyReply,
  concatenateReplyFallbackText,
  findReplySurface,
  projectReply,
  replyPresentationService,
} from "../replyPresentationService.js";
import type { ChatTurn } from "../../types/IChatTurn.js";
import type { ProposalView } from "../../types/A2UI/ITaskProposal.js";
import { UI_COMPOSITION_CATALOG_ID } from "../../types/A2UI/IUiSurface.js";

const replyFixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../frontend/src/test/fixtures/reply-blocks-v1.json",
    ),
    "utf-8",
  ),
);

const specFixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../frontend/src/test/fixtures/ui-composition-spec.json",
    ),
    "utf-8",
  ),
);

const proposalFixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../frontend/src/test/fixtures/a2ui-task-proposal-v09.json",
    ),
    "utf-8",
  ),
);

const interactiveFixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../frontend/src/test/fixtures/a2ui-interactive-v09.json",
    ),
    "utf-8",
  ),
);

const sampleProposal: ProposalView = proposalFixture.proposal;

const makeTurn = (overrides: Partial<ChatTurn> = {}): ChatTurn => ({
  _id: "turn-legacy-1",
  conversationId: sampleProposal.conversationId,
  userId: new mongoose.Types.ObjectId("507f1f77bcf86cd799439011"),
  requestId: "req-1",
  sequence: 1,
  userInput: "Show my plan",
  status: "completed",
  mode: "auto",
  executionToken: "tok-1",
  interactions: [],
  response: "Plain response",
  messages: [],
  expiresAt: new Date(Date.now() + 60_000),
  createdAt: new Date("2026-11-28T00:00:00.000Z"),
  updatedAt: new Date("2026-11-28T00:00:00.000Z"),
  ...overrides,
});

describe("replyPresentationService", () => {
  beforeEach(() => {
    vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "true");
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("adapts legacy plain-text, composition, interactive, and proposal records deterministically", () => {
    const plain = adaptLegacyReply(makeTurn({ response: "Hello world" }));
    expect(plain).toEqual({
      version: 1,
      blocks: [
        { id: "turn-legacy-1:legacy:text", kind: "text", text: "Hello world" },
      ],
    });

    const compositionTurn = makeTurn({
      response: "Here is your schedule:",
      uiSurface: {
        catalogId: UI_COMPOSITION_CATALOG_ID,
        surfaceId: specFixture.surfaceId,
        spec: specFixture.readonly,
      },
    });
    const adaptedComp = adaptLegacyReply(compositionTurn);
    expect(adaptedComp.blocks.map((b) => b.id)).toEqual([
      "turn-legacy-1:legacy:text",
      "turn-legacy-1:legacy:ui",
    ]);
    expect(adaptedComp.blocks[1]).toMatchObject({
      kind: "ui",
      surface: { surfaceId: specFixture.surfaceId },
    });

    const interactiveTurn = makeTurn({
      response: "Complete this task:",
      uiSurface: interactiveFixture.stored,
    });
    const adaptedInteractive = adaptLegacyReply(interactiveTurn);
    expect(adaptedInteractive.blocks.map((b) => b.id)).toEqual([
      "turn-legacy-1:legacy:text",
      "turn-legacy-1:legacy:ui",
    ]);
    expect(
      adaptedInteractive.blocks[1].kind === "ui" &&
        "actionBindings" in adaptedInteractive.blocks[1].surface
        ? adaptedInteractive.blocks[1].surface.actionBindings
        : undefined,
    ).toEqual(interactiveFixture.stored.actionBindings);

    const composedProposalTurn = makeTurn({
      proposalId: sampleProposal.id,
      response: "Intro before proposal",
      uiSurface: {
        catalogId: UI_COMPOSITION_CATALOG_ID,
        surfaceId: specFixture.surfaceId,
        spec: specFixture.proposal,
      },
    });
    const adaptedComposedProp = adaptLegacyReply(composedProposalTurn);
    expect(adaptedComposedProp.blocks[1]).toMatchObject({
      id: "turn-legacy-1:legacy:ui",
      kind: "ui",
      proposalId: sampleProposal.id,
    });

    const legacyProposalTurn = makeTurn({
      proposalId: sampleProposal.id,
      response: "Legacy intro",
    });
    const adaptedLegacyProp = adaptLegacyReply(legacyProposalTurn);
    expect(adaptedLegacyProp.blocks).toHaveLength(2);
    expect(adaptedLegacyProp.blocks[1]).toMatchObject({
      id: "turn-legacy-1:legacy:ui",
      kind: "ui",
      proposalId: sampleProposal.id,
    });
  });

  it("projects canonical multi-block replies and handles missing proposals per block", () => {
    const projected = projectReply(replyFixture.stored, new Map());
    expect(projected).toEqual(replyFixture.reply);

    const proposalSurfaceId = randomUUID();
    const withProposal = {
      version: 1 as const,
      blocks: [
        replyFixture.stored.blocks[0],
        {
          id: "p-block",
          kind: "ui" as const,
          proposalId: sampleProposal.id,
          surface: {
            catalogId: UI_COMPOSITION_CATALOG_ID,
            surfaceId: proposalSurfaceId,
            spec: specFixture.proposal,
          },
        },
        replyFixture.stored.blocks[3],
      ],
    };

    const missingProposalProjected = projectReply(withProposal, new Map());
    expect(missingProposalProjected.blocks.map((b) => b.kind)).toEqual([
      "text",
      "text",
      "ui",
    ]);
    expect(missingProposalProjected.blocks[1]).toEqual({
      id: "p-block",
      kind: "text",
      text: specFixture.proposal.fallbackText,
    });
    expect(missingProposalProjected.blocks[2].kind).toBe("ui");
  });

  it("falls back to safe plain text without controls for unsupported reply versions or malformed canonical replies", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const turnWithUnsupportedVersion = makeTurn({
      response: "Safe plain text summary",
      uiSurface: interactiveFixture.stored,
      reply: {
        version: 99,
        blocks: [{ id: "b1", kind: "text", text: "Future block" }],
      } as never,
    });

    const presented = replyPresentationService.forTurn(
      turnWithUnsupportedVersion,
      new Map(),
    );
    expect(presented.reply).toBeUndefined();
    expect(presented.surface).toBeUndefined();
    expect(presented.actionBindings).toBeUndefined();
    expect(presented.proposal).toBeUndefined();
    expect(presented.text).toBe("Safe plain text summary");

    // Must NOT fall through to legacy uiSurface when canonical reply is malformed
    expect(
      findReplySurface(
        turnWithUnsupportedVersion,
        interactiveFixture.stored.surfaceId,
      ),
    ).toBeUndefined();
  });

  it("finds action surfaces across multiple blocks and suppresses singular executable surfaces for canonical replies", () => {
    const turn = makeTurn({
      reply: replyFixture.stored,
      uiSurface: interactiveFixture.stored,
    });
    const found = findReplySurface(
      turn,
      replyFixture.stored.blocks[3].surface.surfaceId,
    );
    expect(found?.surfaceId).toBe(
      replyFixture.stored.blocks[3].surface.surfaceId,
    );

    // Non-matching surfaceId does not fall back to turn.uiSurface when reply exists
    expect(findReplySurface(turn, randomUUID())).toBeUndefined();

    // Canonical presentation omits singular executable surface/actionBindings/a2ui
    const presented = replyPresentationService.forTurn(turn, new Map());
    expect(presented.reply).toEqual(replyFixture.reply);
    expect(presented.surface).toBeUndefined();
    expect(presented.actionBindings).toBeUndefined();
    expect(presented.a2ui).toBeUndefined();
    expect(presented.text).toContain("Overview");
    expect(presented.text).toContain("Complete second task");
    expect(presented.text).toContain("Closing note");
  });

  it("bounds concatenated fallback text to 64 KiB on UTF-8 boundaries", () => {
    const text = "ệ".repeat(25_000); // 75,000 bytes
    const truncated = concatenateReplyFallbackText({
      version: 1,
      blocks: [{ id: "b1", kind: "text", text }],
    });
    expect(Buffer.byteLength(truncated, "utf8")).toBeLessThanOrEqual(64 * 1024);
    expect(truncated.endsWith("ệ")).toBe(true);
  });

  it("projects contextual v3 block and singular turns with hydrated resolutions and parks execution when flag is off", () => {
    vi.stubEnv("A2UI_FORMS_ENABLED", "true");
    vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "true");

    const actionId = randomUUID();
    const surfaceId = randomUUID();
    const storedV3 = {
      catalogId: "urn:orbit:a2ui:interactive:v3" as const,
      surfaceId,
      spec: {
        catalogId: "urn:orbit:a2ui:interactive:v3" as const,
        fallbackText: "Edit deadline.",
        components: [
          {
            id: "root",
            component: "Card" as const,
            title: "Deadline",
            children: ["due", "save"],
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
        displayData: {},
        forms: {
          schedule: {
            purpose: "task.edit" as const,
            fields: { dueDate: "deadline" },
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
      formDrafts: {},
    };

    const blockTurn = makeTurn({
      reply: {
        version: 1,
        blocks: [{ id: "b1", kind: "ui", surface: storedV3 }],
      },
    });

    // Unhydrated disables actions
    const unhydrated = replyPresentationService.forTurn(blockTurn, new Map());
    expect(unhydrated.reply?.blocks[0].kind).toBe("ui");
    if (unhydrated.reply?.blocks[0].kind === "ui") {
      const dm = (
        unhydrated.reply.blocks[0].surface.a2ui.messages[2].updateDataModel as {
          value: {
            actionState: Record<string, { status: string; disabled: boolean }>;
          };
        }
      ).value;
      expect(dm.actionState.saveDue.disabled).toBe(true);
    }

    // Uncertain resolution exposes frozen values and parks controls
    const uncertainMap = new Map([
      [
        actionId,
        {
          status: "uncertain" as const,
          frozen: {
            requestId: randomUUID(),
            values: { deadline: "2026-12-20T10:00:00+07:00" },
            baseUpdatedAt: "2026-12-08T01:00:00.000Z",
          },
          reason: "Pending reconciliation",
        },
      ],
    ]);
    const hydratedUncertain = replyPresentationService.forTurn(
      blockTurn,
      new Map(),
      uncertainMap,
    );
    expect(hydratedUncertain.reply?.blocks[0].kind).toBe("ui");
    if (hydratedUncertain.reply?.blocks[0].kind === "ui") {
      const dm = (
        hydratedUncertain.reply.blocks[0].surface.a2ui.messages[2]
          .updateDataModel as {
          value: {
            forms: Record<string, { values: Record<string, string | null> }>;
            formState: Record<string, { frozen?: boolean }>;
            actionState: Record<string, { status: string; disabled: boolean }>;
          };
        }
      ).value;
      expect(dm.forms.schedule.values.deadline).toBe(
        "2026-12-20T10:00:00+07:00",
      );
      expect(dm.formState.schedule.frozen).toBe(true);
      expect(dm.actionState.saveDue).toMatchObject({
        status: "uncertain",
        disabled: true,
      });
    }

    // Temporary flag off: untouched ready surface falls back to text, while unresolved/committed preserves read-only card
    vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "false");
    const offReady = replyPresentationService.forTurn(
      blockTurn,
      new Map(),
      new Map(),
    );
    expect(offReady.reply?.blocks[0].kind).toBe("text");

    const offUncertain = replyPresentationService.forTurn(
      blockTurn,
      new Map(),
      uncertainMap,
    );
    expect(offUncertain.reply?.blocks[0].kind).toBe("ui");
    if (offUncertain.reply?.blocks[0].kind === "ui") {
      const dm = (
        offUncertain.reply.blocks[0].surface.a2ui.messages[2]
          .updateDataModel as {
          value: {
            actionState: Record<string, { status: string; disabled: boolean }>;
          };
        }
      ).value;
      expect(dm.actionState.saveDue.disabled).toBe(true);
    }

    // Singular surface matches block hydration behavior
    vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "true");
    const singularTurn = makeTurn({ uiSurface: storedV3 });
    const singularPresented = replyPresentationService.forTurn(
      singularTurn,
      new Map(),
      uncertainMap,
    );
    expect(singularPresented.surface?.a2ui.catalogId).toBe(
      "urn:orbit:a2ui:interactive:v3",
    );
    expect(singularPresented.actionBindings).toHaveLength(1);
  });
});
