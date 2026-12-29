import { randomUUID } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../../shared/errors/AppError.js";
import { COMMON_ERROR } from "../../../shared/errors/commonErrors.js";
import { TASK_ERROR } from "../../tasks/index.js";
import { errorHandler } from "../../../shared/errors/errorHandler.js";
import { requestContext } from "../../../shared/errors/requestContext.js";
import User from "../../users/user.model.js";
import { createAiApiRouter } from "../../../../test/helpers/aiApiRouter.js";
import { uiActionService } from "../services/uiActionService.js";

describe("POST /actions (v2 form submissions)", () => {
  const secret = "test-form-action-secret";
  const userId = new mongoose.Types.ObjectId().toString();
  const conversationId = randomUUID();
  const turnId = "turn-form-1";
  const surfaceId = randomUUID();
  const actionId = randomUUID();
  const requestId = randomUUID();

  const app = express();
  app.use(requestContext);
  app.use(express.json());
  app.use("/api/ai", createAiApiRouter());
  app.use(errorHandler);

  const token = `Bearer ${jwt.sign({ id: userId, sessionVersion: 0 }, secret, { expiresIn: "1h" })}`;
  const url = `/api/ai/conversations/${conversationId}/turns/${turnId}/surfaces/${surfaceId}/actions`;

  beforeEach(() => {
    vi.stubEnv("JWT_SECRET", secret);
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
    vi.stubEnv("A2UI_FORMS_ENABLED", "true");
    vi.spyOn(User, "findById").mockReturnValue({
      select: vi.fn().mockResolvedValue({
        _id: new mongoose.Types.ObjectId(userId),
        role: "USER",
        status: "ACTIVE",
        sessionVersion: 0,
      }),
    } as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("forwards v2 task.update body with values and baseUpdatedAt to uiActionService", async () => {
    const taskId = new mongoose.Types.ObjectId().toString();
    const expected = {
      requestId,
      actionId,
      outcome: "succeeded" as const,
      kind: "task.update" as const,
      updatedAt: "2026-11-28T02:00:00.000Z",
      task: {
        id: taskId,
        title: "Renamed",
        description: null,
        status: "pending" as const,
        priority: "High" as const,
        categoryId: null,
        projectId: null,
        startDate: null,
        dueDate: null,
        completedAt: null,
        createdAt: "2026-11-28T01:00:00.000Z",
        updatedAt: "2026-11-28T02:00:00.000Z",
      },
    };
    const executeSpy = vi
      .spyOn(uiActionService, "execute")
      .mockResolvedValueOnce(expected);

    const payload = {
      requestId,
      actionId,
      values: { taskTitle: "Renamed", taskPriority: "High" },
      baseUpdatedAt: "2026-11-28T01:00:00.000Z",
    };

    const res = await request(app)
      .post(url)
      .set("Authorization", token)
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(expected);
    expect(executeSpy).toHaveBeenCalledWith(
      { conversationId, turnId, surfaceId },
      payload,
      expect.objectContaining({ role: "USER" }),
    );
  });

  it("rejects extra unknown top-level properties at route validation", async () => {
    const executeSpy = vi.spyOn(uiActionService, "execute");
    const res = await request(app)
      .post(url)
      .set("Authorization", token)
      .send({
        requestId,
        actionId,
        values: { taskTitle: "Renamed" },
        unexpectedFlag: true,
      });

    expect(res.status).toBe(400);
    expect(executeSpy).not.toHaveBeenCalled();
  });

  it("maps TASK_VERSION_CONFLICT (409) and validation field details through central errorHandler", async () => {
    vi.spyOn(uiActionService, "execute").mockRejectedValueOnce(
      new AppError(TASK_ERROR.VERSION_CONFLICT),
    );
    const conflictRes = await request(app)
      .post(url)
      .set("Authorization", token)
      .send({
        requestId,
        actionId,
        values: { taskTitle: "Renamed" },
        baseUpdatedAt: "2026-11-28T01:00:00.000Z",
      });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.code).toBe("TASK_VERSION_CONFLICT");

    vi.spyOn(uiActionService, "execute").mockRejectedValueOnce(
      new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
        details: [
          {
            fieldName: "values.taskTitle",
            message: "Title is required",
          },
        ],
      }),
    );
    const invalidRes = await request(app)
      .post(url)
      .set("Authorization", token)
      .send({
        requestId,
        actionId,
        values: { taskTitle: "" },
        baseUpdatedAt: "2026-11-28T01:00:00.000Z",
      });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.details).toEqual([
      { fieldName: "values.taskTitle", message: "Title is required" },
    ]);
  });

  it("rejects unauthenticated requests with 401 before calling uiActionService", async () => {
    const executeSpy = vi.spyOn(uiActionService, "execute");
    const res = await request(app)
      .post(url)
      .send({
        requestId,
        actionId,
        values: { taskTitle: "Renamed", taskPriority: "High" },
        baseUpdatedAt: "2026-11-28T01:00:00.000Z",
      });

    expect(res.status).toBe(401);
    expect(executeSpy).not.toHaveBeenCalled();
  });
});
