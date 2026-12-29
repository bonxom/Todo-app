import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";
import type * as Platform from "../../platform/index.js";
import User from "../../users/user.model.js";
import { isTaskProposalsEnabled } from "../config/a2ui.js";

vi.mock("../../../shared/config/db.js", () => ({
  connectDB: vi.fn().mockResolvedValue({}),
}));

vi.mock("../../platform/index.js", async (importOriginal) => ({
  ...(await importOriginal<typeof Platform>()),
  resolveSuggestedReplies: async () => ({
    enabled: (process.env.CHAT_SUGGESTED_REPLIES_ENABLED ?? "true") === "true",
    maxCount: 4,
    revision: 0,
  }),
}));

describe("Task Proposal Capability", () => {
  beforeEach(() => {
    vi.stubEnv("MONGO_URI", "mongodb://test.invalid/todo");
    vi.stubEnv("JWT_SECRET", "test-access-secret");
    vi.stubEnv("JWT_REFRESH_SECRET", "test-refresh-secret");
    vi.stubEnv("JWT_ACCESS_EXPIRES_IN", "15m");
    vi.stubEnv("JWT_REFRESH_EXPIRES_IN", "7d");
    vi.stubEnv("SALT_ROUNDS", "10");
    vi.spyOn(User, "findById").mockReturnValue({
      select: vi.fn().mockResolvedValue({
        _id: new Types.ObjectId("507f1f77bcf86cd799439011"),
        role: "USER",
        status: "ACTIVE",
        sessionVersion: 0,
      }),
    } as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("evaluates isTaskProposalsEnabled from environment variable", () => {
    vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", undefined);
    expect(isTaskProposalsEnabled()).toBe(true);

    vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "false");
    expect(isTaskProposalsEnabled()).toBe(false);

    vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "true");
    expect(isTaskProposalsEnabled()).toBe(true);
  });

  it("handles GET /api/ai/conversations/capabilities before :conversationId", async () => {
    const { default: app } = await import("../../../app.js");
    const jwt = await import("jsonwebtoken");
    const token = jwt.default.sign(
      { id: "507f1f77bcf86cd799439011", sessionVersion: 0 },
      process.env.JWT_SECRET!,
    );

    vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "true");
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "false");
    vi.stubEnv("A2UI_FORMS_ENABLED", "false");
    vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", "false");
    vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "false");
    const res = await request(app)
      .get("/api/ai/conversations/capabilities")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      taskProposals: true,
      interactiveUi: false,
      uiForms: false,
      contextualActions: false,
      blockMessages: false,
      progressiveUi: false,
      surfaceUpdates: false,
      suggestedReplies: false,
      suggestedRepliesMaxCount: 4,
      uiActions: [],
    });

    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
    const interactiveRes = await request(app)
      .get("/api/ai/conversations/capabilities")
      .set("Authorization", `Bearer ${token}`);
    expect(interactiveRes.status).toBe(200);
    expect(interactiveRes.body).toEqual({
      taskProposals: true,
      interactiveUi: true,
      uiForms: false,
      contextualActions: false,
      blockMessages: false,
      progressiveUi: false,
      surfaceUpdates: false,
      suggestedReplies: false,
      suggestedRepliesMaxCount: 4,
      uiActions: ["task.complete"],
    });

    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "false");
    const noCompRes = await request(app)
      .get("/api/ai/conversations/capabilities")
      .set("Authorization", `Bearer ${token}`);
    expect(noCompRes.status).toBe(200);
    expect(noCompRes.body).toEqual({
      taskProposals: true,
      interactiveUi: false,
      uiForms: false,
      contextualActions: false,
      blockMessages: false,
      progressiveUi: false,
      surfaceUpdates: false,
      suggestedReplies: false,
      suggestedRepliesMaxCount: 4,
      uiActions: [],
    });
  });

  it("advertises the complete chat UI without requiring any feature flags", async () => {
    for (const flag of [
      "A2UI_TASK_PROPOSALS_ENABLED",
      "A2UI_COMPOSITION_ENABLED",
      "A2UI_INTERACTIVE_ENABLED",
      "A2UI_FORMS_ENABLED",
      "A2UI_CONTEXTUAL_ACTIONS_ENABLED",
      "CHAT_BLOCK_MESSAGES_ENABLED",
      "A2UI_PROGRESSIVE_ENABLED",
      "A2UI_SURFACE_UPDATES_ENABLED",
      "CHAT_SUGGESTED_REPLIES_ENABLED",
    ]) {
      vi.stubEnv(flag, undefined);
    }
    const { default: app } = await import("../../../app.js");
    const jwt = await import("jsonwebtoken");
    const token = jwt.default.sign(
      { id: "507f1f77bcf86cd799439011", sessionVersion: 0 },
      process.env.JWT_SECRET!,
    );
    const res = await request(app)
      .get("/api/ai/conversations/capabilities")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      taskProposals: true,
      interactiveUi: true,
      uiForms: true,
      contextualActions: true,
      blockMessages: true,
      progressiveUi: true,
      surfaceUpdates: true,
      suggestedReplies: true,
      suggestedRepliesMaxCount: 4,
      uiActions: [
        "task.complete",
        "task.update",
        "tasks.preview",
        "task.create",
        "task.delete",
        "project.create",
        "project.update",
        "project.delete",
        "category.create",
        "category.update",
        "category.delete",
      ],
    });
  });

  it("requires authentication for capabilities endpoint", async () => {
    const { default: app } = await import("../../../app.js");
    const res = await request(app).get("/api/ai/conversations/capabilities");
    expect(res.status).toBe(401);
  });
});
