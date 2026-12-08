import { afterEach, describe, expect, it, vi } from "vitest";
import axiosInstance from "../httpClient";
import {
  ContextualResponseUncertainError,
  uiActionService,
} from "../uiActionService";

describe("uiActionService", () => {
  const location = {
    conversationId: "conversation-1",
    turnId: "turn-1",
    surfaceId: "11111111-1111-4111-8111-111111111111",
  };
  const input = {
    requestId: "22222222-2222-4222-8222-222222222222",
    actionId: "33333333-3333-4333-8333-333333333333",
  };
  const validResult = {
    requestId: input.requestId,
    actionId: input.actionId,
    outcome: "succeeded" as const,
    task: {
      id: "0123456789abcdef01234567",
      title: "Demo task",
      description: null,
      status: "completed" as const,
      priority: "Medium" as const,
      categoryId: "aaaaaaaaaaaaaaaaaaaaaaaa",
      projectId: null,
      startDate: null,
      dueDate: null,
      completedAt: "2026-11-27T01:00:00.000Z",
      createdAt: "2026-11-26T01:00:00.000Z",
      updatedAt: "2026-11-27T01:00:00.000Z",
    },
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("posts only requestId and actionId to the surface action endpoint and validates TaskDto", async () => {
    const postSpy = vi
      .spyOn(axiosInstance, "post")
      .mockResolvedValue({ data: validResult });

    const result = await uiActionService.submit(location, input);

    expect(postSpy).toHaveBeenCalledWith(
      `/api/ai/conversations/${location.conversationId}/turns/${location.turnId}/surfaces/${location.surfaceId}/actions`,
      input,
    );
    expect(result).toEqual(validResult);
  });

  it("rejects malformed or non-TaskDto response payloads", async () => {
    vi.spyOn(axiosInstance, "post").mockResolvedValue({
      data: {
        ...validResult,
        task: {
          ...validResult.task,
          _id: validResult.task.id,
          id: undefined,
        },
      },
    });

    await expect(uiActionService.submit(location, input)).rejects.toThrow();
  });

  it("rejects mismatched requestId or actionId on v1 submit", async () => {
    vi.spyOn(axiosInstance, "post").mockResolvedValueOnce({
      data: {
        ...validResult,
        requestId: "99999999-9999-4999-8999-999999999999",
      },
    });
    await expect(uiActionService.submit(location, input)).rejects.toThrow();

    vi.spyOn(axiosInstance, "post").mockResolvedValueOnce({
      data: {
        ...validResult,
        actionId: "99999999-9999-4999-8999-999999999999",
      },
    });
    await expect(uiActionService.submit(location, input)).rejects.toThrow();
  });

  it("validates discriminated task.update and tasks.preview responses and rejects mismatched identity or malformed payloads", async () => {
    const validUpdate = {
      requestId: input.requestId,
      actionId: input.actionId,
      outcome: "succeeded" as const,
      kind: "task.update" as const,
      task: validResult.task,
      updatedAt: "2026-11-27T01:00:00.000Z",
    };

    const postSpy = vi
      .spyOn(axiosInstance, "post")
      .mockResolvedValueOnce({ data: validUpdate });

    const editRes = await uiActionService.submitForm(location, {
      ...input,
      values: { taskTitle: "Demo task", taskPriority: "Medium" },
      baseUpdatedAt: "2026-11-26T01:00:00.000Z",
    });
    expect(postSpy).toHaveBeenCalledWith(
      `/api/ai/conversations/${location.conversationId}/turns/${location.turnId}/surfaces/${location.surfaceId}/actions`,
      {
        requestId: input.requestId,
        actionId: input.actionId,
        values: { taskTitle: "Demo task", taskPriority: "Medium" },
        baseUpdatedAt: "2026-11-26T01:00:00.000Z",
      },
    );
    expect(editRes).toEqual(validUpdate);

    const validPreview = {
      requestId: input.requestId,
      actionId: input.actionId,
      outcome: "succeeded" as const,
      kind: "tasks.preview" as const,
      resultKey: "matches",
      rows: [
        {
          id: "0123456789abcdef01234567",
          title: "Demo task",
          status: "pending",
          priority: "Medium",
        },
      ],
      pageInfo: { pageNo: 1, pageSize: 10, totalCount: 1, totalPage: 1 },
    };
    postSpy.mockResolvedValueOnce({ data: validPreview });
    const previewRes = await uiActionService.submitForm(location, {
      ...input,
      values: { q: "", st: "all", lim: 10 },
    });
    expect(previewRes).toEqual(validPreview);

    // Mismatched requestId
    postSpy.mockResolvedValueOnce({
      data: {
        ...validUpdate,
        requestId: "99999999-9999-4999-8999-999999999999",
      },
    });
    await expect(
      uiActionService.submitForm(location, {
        ...input,
        values: { taskTitle: "Demo", taskPriority: "Low" },
        baseUpdatedAt: "2026-11-26T01:00:00.000Z",
      }),
    ).rejects.toThrow();

    // Mismatched actionId
    postSpy.mockResolvedValueOnce({
      data: {
        ...validPreview,
        actionId: "99999999-9999-4999-8999-999999999999",
      },
    });
    await expect(
      uiActionService.submitForm(location, {
        ...input,
        values: { q: "", st: "all", lim: 10 },
      }),
    ).rejects.toThrow();

    // Malformed preview response (missing resultKey)
    postSpy.mockResolvedValueOnce({
      data: { ...validPreview, resultKey: "" },
    });
    await expect(
      uiActionService.submitForm(location, {
        ...input,
        values: { q: "", st: "all", lim: 10 },
      }),
    ).rejects.toThrow();

    // Malformed update response (missing kind)
    const withoutKind = { ...validUpdate } as Record<string, unknown>;
    delete withoutKind.kind;
    postSpy.mockResolvedValueOnce({ data: withoutKind });
    await expect(
      uiActionService.submitForm(location, {
        ...input,
        values: { taskTitle: "Demo", taskPriority: "Low" },
        baseUpdatedAt: "2026-11-26T01:00:00.000Z",
      }),
    ).rejects.toThrow();
  });

  it("validates contextual v3 responses and treats malformed or mismatched responses as uncertain", async () => {
    const validContextual = {
      requestId: input.requestId,
      actionId: input.actionId,
      kind: "task.update" as const,
      result: {
        outcome: "succeeded" as const,
        results: [
          {
            key: "action" as const,
            action: "task.update" as const,
            resource: validResult.task,
          },
        ],
      },
    };
    const postSpy = vi
      .spyOn(axiosInstance, "post")
      .mockResolvedValueOnce({ data: validContextual });

    const res = await uiActionService.submitContextual(location, {
      ...input,
      values: { deadline: null },
      baseUpdatedAt: "2026-11-26T01:00:00.000Z",
    });
    expect(res).toEqual(validContextual);
    expect(postSpy).toHaveBeenCalledWith(
      `/api/ai/conversations/${location.conversationId}/turns/${location.turnId}/surfaces/${location.surfaceId}/actions`,
      {
        requestId: input.requestId,
        actionId: input.actionId,
        values: { deadline: null },
        baseUpdatedAt: "2026-11-26T01:00:00.000Z",
      },
    );

    // Mismatched requestId throws ContextualResponseUncertainError
    postSpy.mockResolvedValueOnce({
      data: {
        ...validContextual,
        requestId: "99999999-9999-4999-8999-999999999999",
      },
    });
    await expect(
      uiActionService.submitContextual(location, input),
    ).rejects.toBeInstanceOf(ContextualResponseUncertainError);

    // Malformed payload throws ContextualResponseUncertainError
    postSpy.mockResolvedValueOnce({
      data: { outcome: "partial", results: [] },
    });
    await expect(
      uiActionService.submitContextual(location, input),
    ).rejects.toBeInstanceOf(ContextualResponseUncertainError);
  });
});
