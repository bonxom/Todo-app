import mongoose from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Conversation from "../conversations/models/conversation.model.js";
import ChatTurn from "../streaming/models/ChatTurn.js";
import ChatRunSlot from "../streaming/models/ChatRunSlot.js";
import ChatTurnEvent from "../streaming/models/ChatTurnEvent.js";
import { chatTurnRepository } from "../streaming/repositories/chatTurnRepository.js";
import { conversationService } from "../conversations/services/conversationService.js";
import { chatRunService } from "../streaming/services/chatRunService.js";
import { chatStreamRepository } from "../streaming/repositories/chatStreamRepository.js";
import { AppError } from "../../../shared/errors/AppError.js";
import { AI_ERROR } from "../../../shared/errors/definitions/aiErrors.js";
import type { TurnSnapshot } from "../types/IChatStream.js";

function withSession<T>(value: T) {
  return {
    session: vi.fn().mockResolvedValue(value),
    select: vi.fn().mockReturnValue({
      session: vi.fn().mockResolvedValue(value),
    }),
  };
}

describe("chatTurnRepository.claimEdit & conversationService.editStreamTurn", () => {
  const userId = "507f1f77bcf86cd799439011";
  const conversationId = "550e8400-e29b-41d4-a716-446655440000";
  const targetTurnId = "turn-seq-2";
  const requestId = "550e8400-e29b-41d4-a716-446655440099";

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(ChatTurn, "init").mockResolvedValue([] as never);
    vi.spyOn(ChatRunSlot, "init").mockResolvedValue([] as never);
    vi.spyOn(ChatTurnEvent, "init").mockResolvedValue([] as never);
    vi.spyOn(mongoose.connection, "transaction").mockImplementation(
      async (fn: any) => fn({} as mongoose.ClientSession),
    );
  });

  it("truncates target and subsequent turns atomically, preserves attachments, and increments executionRevision", async () => {
    const targetTurn = {
      _id: targetTurnId,
      userId,
      conversationId,
      sequence: 2,
      userInput: "Old prompt",
      mode: "auto",
      intent: undefined,
      requestIntent: null,
      contextProjectId: "proj-1",
      timeContext: { timeZone: "Asia/Ho_Chi_Minh" },
      attachments: [
        {
          id: "att-1",
          name: "spec.pdf",
          mimeType: "application/pdf",
          size: 4096,
        },
      ],
    };
    const truncatedTurns = [
      { _id: targetTurnId },
      { _id: "turn-seq-3" },
      { _id: "turn-seq-4" },
    ];

    vi.spyOn(ChatTurn, "findById").mockReturnValue(withSession(null) as never);
    vi.spyOn(ChatTurn, "findOne").mockReturnValue(
      withSession(targetTurn) as never,
    );
    vi.spyOn(ChatTurn, "find").mockReturnValue(
      withSession(truncatedTurns) as never,
    );
    vi.spyOn(ChatRunSlot, "find").mockReturnValue(withSession([]) as never);

    const convUpdateSpy = vi
      .spyOn(Conversation, "findOneAndUpdate")
      .mockResolvedValue({
        _id: conversationId,
        userId,
        sequence: 2,
        contextProjectId: "proj-1",
      } as never);
    const deleteEventsSpy = vi
      .spyOn(ChatTurnEvent, "deleteMany")
      .mockResolvedValue({ deletedCount: 9 } as never);
    const deleteTurnsSpy = vi
      .spyOn(ChatTurn, "deleteMany")
      .mockResolvedValue({ deletedCount: 3 } as never);
    vi.spyOn(ChatRunSlot, "create").mockResolvedValue([{}] as never);
    vi.spyOn(ChatTurnEvent, "create").mockResolvedValue([{}] as never);
    const createTurnSpy = vi.spyOn(ChatTurn, "create").mockImplementation(
      async (docs: any) =>
        [
          {
            ...docs[0],
            toObject: () => docs[0],
          },
        ] as never,
    );

    const result = await chatTurnRepository.claimEdit(
      userId,
      conversationId,
      targetTurnId,
      {
        requestId,
        userInput: "Edited prompt",
        mode: "ask",
      },
    );

    expect(result.claimed).toBe(true);
    expect(convUpdateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: conversationId,
        userId,
      }),
      expect.objectContaining({
        $set: expect.objectContaining({
          sequence: 2,
          mode: "ask",
        }),
        $inc: { executionRevision: 1 },
      }),
      expect.anything(),
    );
    expect(deleteEventsSpy).toHaveBeenCalledWith(
      {
        userId,
        conversationId,
        turnId: { $in: [targetTurnId, "turn-seq-3", "turn-seq-4"] },
      },
      expect.anything(),
    );
    expect(deleteTurnsSpy).toHaveBeenCalledWith(
      {
        userId,
        conversationId,
        sequence: { $gte: 2 },
      },
      expect.anything(),
    );
    expect(createTurnSpy).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          userId,
          conversationId,
          requestId,
          userInput: "Edited prompt",
          sequence: 2,
          mode: "ask",
          status: "processing",
          attachments: [
            {
              id: "att-1",
              name: "spec.pdf",
              mimeType: "application/pdf",
              size: 4096,
            },
          ],
          messages: [{ role: "user", content: "Edited prompt" }],
        }),
      ],
      expect.anything(),
    );
  });

  it.each([
    ["selection", { selection: { interactionId: "int-1", optionId: "opt-1" } }],
    ["taskOpening", { taskOpening: { taskId: "task-1" } }],
    ["skillOpening", { skillOpening: { skillId: "skill-1" } }],
    [
      "proposalResolution",
      {
        proposalResolution: {
          proposalId: "prop-1",
          sourceTurnId: "t0",
          toolCallId: "tc-1",
          status: "applied",
          createdTasks: [],
        },
      },
    ],
  ])(
    "rejects editing non-editable %s turns with CHAT_REQUEST_CONFLICT",
    async (_label, extra) => {
      vi.spyOn(ChatTurn, "findById").mockReturnValue(
        withSession(null) as never,
      );
      vi.spyOn(ChatTurn, "findOne").mockReturnValue(
        withSession({
          _id: targetTurnId,
          userId,
          conversationId,
          sequence: 1,
          userInput: "System turn",
          ...extra,
        }) as never,
      );

      await expect(
        chatTurnRepository.claimEdit(userId, conversationId, targetTurnId, {
          requestId,
          userInput: "Trying to edit",
        }),
      ).rejects.toMatchObject({
        code: AI_ERROR.CHAT_REQUEST_CONFLICT.code,
      });
    },
  );

  it("throws TURN_NOT_FOUND when target turn does not exist for user", async () => {
    vi.spyOn(ChatTurn, "findById").mockReturnValue(withSession(null) as never);
    vi.spyOn(ChatTurn, "findOne").mockReturnValue(withSession(null) as never);

    await expect(
      chatTurnRepository.claimEdit(userId, conversationId, targetTurnId, {
        requestId,
        userInput: "Edited prompt",
      }),
    ).rejects.toMatchObject({
      code: AI_ERROR.TURN_NOT_FOUND.code,
    });
  });

  it("replays idempotently when requestId already exists with same userInput and rejects mismatch", async () => {
    vi.spyOn(ChatTurn, "findById").mockReturnValue(
      withSession({
        _id: "existing-id",
        userId,
        conversationId,
        requestId,
        userInput: "Edited prompt",
      }) as never,
    );

    const replay = await chatTurnRepository.claimEdit(
      userId,
      conversationId,
      targetTurnId,
      {
        requestId,
        userInput: "Edited prompt",
      },
    );
    expect(replay).toEqual({
      turn: expect.objectContaining({ _id: "existing-id" }),
      claimed: false,
    });

    await expect(
      chatTurnRepository.claimEdit(userId, conversationId, targetTurnId, {
        requestId,
        userInput: "Different prompt",
      }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("starts chatRunService on newly claimed editStreamTurn and skips on replay", async () => {
    const snapshot: TurnSnapshot = {
      turnId: "new-turn-id",
      conversationId,
      requestId,
      status: "processing",
      partialResponse: "",
      lastEventSeq: 1,
      toolProgress: [],
      deadlineAt: new Date().toISOString(),
    };
    const fakeTurn = {
      _id: "new-turn-id",
      conversationId,
      userId,
      requestId,
      toObject() {
        return { _id: "new-turn-id", conversationId, userId, requestId };
      },
    };
    const claimSpy = vi
      .spyOn(chatTurnRepository, "claimEdit")
      .mockResolvedValueOnce({ turn: fakeTurn as never, claimed: true })
      .mockResolvedValueOnce({ turn: fakeTurn as never, claimed: false });
    const startSpy = vi
      .spyOn(chatRunService, "start")
      .mockImplementation(() => undefined as never);
    vi.spyOn(chatStreamRepository, "getSnapshot").mockResolvedValue(snapshot);

    const context = {
      user: { _id: userId },
      scopes: ["tasks:write"],
    } as any;

    const first = await conversationService.editStreamTurn(
      {
        conversationId,
        turnId: targetTurnId,
        requestId,
        userInput: "Edited prompt",
      },
      context,
    );
    expect(claimSpy).toHaveBeenCalledTimes(1);
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ snapshot, isNew: true });

    const second = await conversationService.editStreamTurn(
      {
        conversationId,
        turnId: targetTurnId,
        requestId,
        userInput: "Edited prompt",
      },
      context,
    );
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(second).toEqual({ snapshot, isNew: false });
  });
});
