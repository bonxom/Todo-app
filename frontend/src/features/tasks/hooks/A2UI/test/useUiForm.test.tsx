import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AgentSessionContext,
  type AgentSessionContextValue,
  type UiFormSessionState,
} from "@/features/agent/agentSessionContext";
import { ApiError } from "@/shared/services/apiError";
import { uiActionService } from "@/shared/services/uiActionService";
import { taskService } from "@/shared/services/taskService";
import { useAuthStore } from "@/stores/useAuthStore";
import formFixture from "@/test/fixtures/a2ui-forms-v09.json";
import type { FormActionBinding } from "@/shared/types/A2UI/uiForm";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import { useUiForm } from "../useUiForm";

function makeWrapper(uiFormSessions = new Map<string, UiFormSessionState>()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
  const sessionValue = {
    proposalSessions: new Map(),
    uiActionSessions: new Map(),
    uiFormSessions,
    chat: {} as AgentSessionContextValue["chat"],
    draft: { text: "", files: [], proposalDrafts: {} },
    setDraft: vi.fn(),
    setProposalDraft: vi.fn(),
    clearDraft: vi.fn(),
  } satisfies AgentSessionContextValue;

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <AgentSessionContext.Provider value={sessionValue}>
          {children}
        </AgentSessionContext.Provider>
      </QueryClientProvider>
    );
  }

  return { Wrapper, invalidateSpy, uiFormSessions };
}

describe("useUiForm", () => {
  const envelope = formFixture.envelope as UiSurfaceEnvelope;
  const bindings = formFixture.stored.actionBindings as FormActionBinding[];
  const location = {
    conversationId: "conv-1",
    turnId: "turn-1",
    surfaceId: envelope.a2ui.surfaceId,
  };

  beforeEach(() => {
    useAuthStore.setState({ sessionRevision: 1 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("tracks dirty edits, submits task.update, invalidates queries on commit, and handles uncertain retry", async () => {
    const { Wrapper, invalidateSpy } = makeWrapper();
    const { result } = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );

    expect(result.current.forms.edit.dirty).toBe(false);
    expect(result.current.actionStates.saveEdit).toMatchObject({
      status: "loading",
      disabled: true,
    });

    act(() => {
      result.current.onFieldChange("edit", "taskTitle", "New title");
    });

    expect(result.current.forms.edit.dirty).toBe(true);
    expect(result.current.actionStates.saveEdit).toMatchObject({
      status: "ready",
      disabled: false,
    });

    // Simulate network failure -> uncertain status keeps exact frozen requestId
    const submitSpy = vi
      .spyOn(uiActionService, "submitForm")
      .mockRejectedValueOnce(new ApiError("timeout", undefined, "timeout"));

    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });

    expect(result.current.actionStates.saveEdit.status).toBe("uncertain");
    const firstRequestId = submitSpy.mock.calls[0][1].requestId;

    // Exact retry reuses the same requestId and commits
    submitSpy.mockResolvedValueOnce({
      requestId: firstRequestId,
      actionId: bindings[0].id,
      outcome: "succeeded",
      kind: "task.update",
      updatedAt: "2026-11-28T03:00:00.000Z",
      task: {
        id: formFixture.taskId,
        title: "New title",
        description: null,
        status: "pending",
        priority: "Medium",
        categoryId: null,
        projectId: null,
        startDate: null,
        dueDate: null,
        completedAt: null,
        createdAt: "2026-11-28T01:00:00.000Z",
        updatedAt: "2026-11-28T03:00:00.000Z",
      },
    });

    await act(async () => {
      await result.current.retryForm("edit");
    });

    expect(submitSpy).toHaveBeenCalledTimes(2);
    expect(submitSpy.mock.calls[1][1].requestId).toBe(firstRequestId);
    expect(result.current.forms.edit.dirty).toBe(false);
    expect(result.current.forms.edit.baseUpdatedAt).toBe(
      "2026-11-28T03:00:00.000Z",
    );
    expect(invalidateSpy).toHaveBeenCalled();
  });

  it("handles 409 TASK_VERSION_CONFLICT with keep vs discard choices and ignores stale account responses", async () => {
    const { Wrapper, invalidateSpy } = makeWrapper();
    const { result } = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );

    act(() => {
      result.current.onFieldChange("edit", "taskTitle", "Conflicting title");
    });

    vi.spyOn(uiActionService, "submitForm").mockRejectedValueOnce(
      new ApiError(
        "Conflict",
        409,
        "http",
        undefined,
        undefined,
        "TASK_VERSION_CONFLICT",
      ),
    );

    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });

    expect(result.current.forms.edit.conflict).toBeTruthy();

    vi.spyOn(taskService, "getTaskById").mockResolvedValueOnce({
      _id: formFixture.taskId,
      title: "Latest server title",
      priority: "High",
      status: "pending",
      categoryId: null,
      projectId: null,
      startDate: "",
      updatedAt: "2026-11-28T03:00:00.000Z",
    });
    await act(async () => {
      await result.current.discardFormChanges("edit");
    });
    expect(result.current.forms.edit.values.taskTitle).toBe(
      "Latest server title",
    );
    expect(result.current.forms.edit.values.taskPriority).toBe("High");
    expect(result.current.forms.edit.baseUpdatedAt).toBe(
      "2026-11-28T03:00:00.000Z",
    );
    expect(result.current.forms.edit.dirty).toBe(false);
    expect(result.current.forms.edit.conflict).toBeNull();

    // Account switch during inflight request drops result cleanly
    act(() => {
      result.current.onFieldChange("edit", "taskTitle", "Cross account");
    });
    let resolveDeferred!: (val: unknown) => void;
    vi.spyOn(uiActionService, "submitForm").mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveDeferred = res as (val: unknown) => void;
        }),
    );

    const submitPromise = act(async () => {
      const p = result.current.submitForm(bindings[0].id, "edit");
      useAuthStore.setState({ sessionRevision: 2 });
      resolveDeferred({
        requestId: "11111111-1111-4111-8111-111111111111",
        actionId: bindings[0].id,
        outcome: "succeeded",
        kind: "task.update",
        updatedAt: "2026-11-28T04:00:00.000Z",
        task: {
          id: formFixture.taskId,
          title: "Cross account",
          description: null,
          status: "pending",
          priority: "Medium",
          categoryId: null,
          projectId: null,
          startDate: null,
          dueDate: null,
          completedAt: null,
          createdAt: "2026-11-28T01:00:00.000Z",
          updatedAt: "2026-11-28T04:00:00.000Z",
        },
      });
      await p;
    });
    await submitPromise;
    await waitFor(() => {
      expect(invalidateSpy).not.toHaveBeenCalled();
    });
  });

  it.each([
    ["taskTitle", "   "],
    ["taskTitle", "x".repeat(201)],
    ["taskPriority", "Urgent"],
  ])(
    "blocks invalid %s values locally before sending a request",
    async (field, value) => {
      const { Wrapper } = makeWrapper();
      const { result } = renderHook(
        () => useUiForm({ surface: envelope, location, bindings }),
        { wrapper: Wrapper },
      );
      const submit = vi.spyOn(uiActionService, "submitForm");
      act(() => result.current.onFieldChange("edit", field, value));
      expect(result.current.actionStates.saveEdit.disabled).toBe(true);
      expect(result.current.forms.edit.errors[field]).toBeTruthy();
      await act(async () => {
        await result.current.submitForm(bindings[0].id, "edit");
      });
      expect(submit).not.toHaveBeenCalled();
    },
  );

  it("maps 422 errors only to declared fields and retains edits", async () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );
    act(() => result.current.onFieldChange("edit", "taskTitle", "Draft"));
    vi.spyOn(uiActionService, "submitForm").mockRejectedValueOnce(
      new ApiError(
        "Invalid",
        422,
        "http",
        undefined,
        undefined,
        "VALIDATION_FAILED",
        [
          { fieldName: "values.taskTitle", message: "Title rejected" },
          { fieldName: "values.foreignField", message: "Ignore this" },
          { fieldName: "taskPriority", message: "Not a values path" },
        ],
      ),
    );
    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });
    expect(result.current.forms.edit.errors).toEqual({
      taskTitle: "Title rejected",
    });
    expect(result.current.forms.edit.values.taskTitle).toBe("Draft");
    expect(result.current.forms.edit.pending).toBeNull();
    expect(result.current.actionStates.saveEdit.disabled).toBe(true);
  });

  it("retains draft and conflict when loading latest fails", async () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );
    act(() =>
      result.current.onFieldChange("edit", "taskTitle", "Keep this draft"),
    );
    vi.spyOn(uiActionService, "submitForm").mockRejectedValueOnce(
      new ApiError(
        "Conflict",
        409,
        "http",
        undefined,
        undefined,
        "TASK_VERSION_CONFLICT",
      ),
    );
    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });
    vi.spyOn(taskService, "getTaskById").mockRejectedValueOnce(
      new ApiError("Offline", undefined, "network"),
    );
    await act(async () => {
      await result.current.discardFormChanges("edit");
    });
    expect(result.current.forms.edit.values.taskTitle).toBe("Keep this draft");
    expect(result.current.forms.edit.conflict).toBeTruthy();
    expect(result.current.errorMessage).toBeTruthy();
  });

  it("executes tasks.preview without invalidating domain queries and updates results table", async () => {
    const surfaceId = "99999999-9999-4999-8999-999999999999";
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const previewEnvelope: UiSurfaceEnvelope = {
      text: "Preview",
      a2ui: {
        protocolVersion: "v0.9",
        catalogId: "urn:orbit:a2ui:interactive:v2",
        surfaceId,
        messages: [
          {
            version: "v0.9",
            createSurface: {
              surfaceId,
              catalogId: "urn:orbit:a2ui:interactive:v2",
            },
          },
          {
            version: "v0.9",
            updateComponents: {
              surfaceId,
              components: [
                {
                  id: "root",
                  component: "Column",
                  gap: "sm",
                  children: ["findBtn"],
                },
                {
                  id: "findBtn",
                  component: "Button",
                  label: "Find",
                  action: {
                    event: {
                      name: "dispatch",
                      context: { actionId, formKey: "find" },
                    },
                  },
                  actionState: { path: "/actionState/runFind" },
                },
              ],
            },
          },
          {
            version: "v0.9",
            updateDataModel: {
              surfaceId,
              path: "/",
              value: {
                display: {},
                forms: { find: { values: { q: "" } } },
                formState: { find: { dirty: false, errors: {} } },
                actionState: { runFind: { status: "ready", disabled: false } },
                results: { matches: [] },
              },
            },
          },
        ],
      },
    };
    const previewBindings: FormActionBinding[] = [
      {
        id: actionId,
        key: "runFind",
        name: "tasks.preview",
        formKey: "find",
        resultKey: "matches",
      },
    ];

    const { Wrapper, invalidateSpy } = makeWrapper();
    const { result } = renderHook(
      () =>
        useUiForm({
          surface: previewEnvelope,
          location: { conversationId: "conv-1", turnId: "turn-1", surfaceId },
          bindings: previewBindings,
        }),
      { wrapper: Wrapper },
    );

    vi.spyOn(uiActionService, "submitForm").mockImplementationOnce(
      async (_loc, input) => ({
        requestId: input.requestId,
        actionId,
        outcome: "succeeded",
        kind: "tasks.preview",
        resultKey: "matches",
        rows: [
          {
            id: "0123456789abcdef01234567",
            title: "Preview hit",
            status: "pending",
            priority: "High",
          },
        ],
        pageInfo: { pageNo: 1, pageSize: 10, totalCount: 1, totalPage: 1 },
      }),
    );

    await act(async () => {
      await result.current.submitForm(actionId, "find");
    });

    expect(result.current.results.matches).toHaveLength(1);
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it("isolates 400 field validation errors across two independent forms on one surface", async () => {
    const surfaceId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const actionA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const actionB = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const dualEnvelope: UiSurfaceEnvelope = {
      text: "Two forms",
      a2ui: {
        protocolVersion: "v0.9",
        catalogId: "urn:orbit:a2ui:interactive:v2",
        surfaceId,
        messages: [
          {
            version: "v0.9",
            createSurface: {
              surfaceId,
              catalogId: "urn:orbit:a2ui:interactive:v2",
            },
          },
          {
            version: "v0.9",
            updateComponents: {
              surfaceId,
              components: [
                { id: "root", component: "Column", gap: "sm", children: [] },
              ],
            },
          },
          {
            version: "v0.9",
            updateDataModel: {
              surfaceId,
              path: "/",
              value: {
                display: {},
                forms: {
                  formA: { values: { titleA: "A" } },
                  formB: { values: { titleB: "B" } },
                },
                formState: {
                  formA: {
                    dirty: false,
                    errors: {},
                    baseUpdatedAt: "2026-11-28T01:00:00.000Z",
                  },
                  formB: {
                    dirty: false,
                    errors: {},
                    baseUpdatedAt: "2026-11-28T01:00:00.000Z",
                  },
                },
                actionState: {
                  saveA: { status: "loading", disabled: true },
                  saveB: { status: "loading", disabled: true },
                },
                results: {},
              },
            },
          },
        ],
      },
    };
    const dualBindings: FormActionBinding[] = [
      {
        id: actionA,
        key: "saveA",
        name: "task.update",
        taskId: formFixture.taskId,
        formKey: "formA",
      },
      {
        id: actionB,
        key: "saveB",
        name: "task.update",
        taskId: formFixture.taskId,
        formKey: "formB",
      },
    ];
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(
      () =>
        useUiForm({
          surface: dualEnvelope,
          location: { conversationId: "conv-1", turnId: "turn-1", surfaceId },
          bindings: dualBindings,
        }),
      { wrapper: Wrapper },
    );

    act(() => {
      result.current.onFieldChange("formA", "titleA", "Updated A");
      result.current.onFieldChange("formB", "titleB", "Updated B");
    });

    vi.spyOn(uiActionService, "submitForm").mockRejectedValueOnce(
      new ApiError(
        "Invalid",
        400,
        "http",
        undefined,
        undefined,
        "COMMON_INVALID_PAYLOAD",
        [{ fieldName: "values.titleA", message: "Too short" }],
      ),
    );

    await act(async () => {
      await result.current.submitForm(actionA, "formA");
    });

    expect(result.current.forms.formA.errors.titleA).toBe("Too short");
    expect(result.current.forms.formB.errors).toEqual({});
    expect(result.current.forms.formB.dirty).toBe(true);
    expect(result.current.forms.formB.values.titleB).toBe("Updated B");
  });

  it("keeps onFieldChange identity, dirty value, baseline, and pending state across display updates even when bindings array reference changes", async () => {
    const { Wrapper } = makeWrapper();
    const { result, rerender } = renderHook(
      ({ surface, curBindings }) =>
        useUiForm({ surface, location, bindings: curBindings }),
      {
        wrapper: Wrapper,
        initialProps: { surface: envelope, curBindings: bindings },
      },
    );

    const initialHandler = result.current.onFieldChange;
    act(() => {
      result.current.onFieldChange("edit", "taskTitle", "Original draft");
    });

    const updatedEnvelope = structuredClone(envelope);
    const dataMsg = updatedEnvelope.a2ui.messages[2] as {
      updateDataModel: { value: { display: Record<string, unknown> } };
    };
    dataMsg.updateDataModel.value.display.heading = "Updated statistics";

    rerender({
      surface: updatedEnvelope,
      curBindings: bindings.map((b) => ({ ...b })),
    });

    expect(result.current.onFieldChange).toBe(initialHandler);
    expect(result.current.forms.edit.values.taskTitle).toBe("Original draft");
    expect(result.current.forms.edit.baseline.taskTitle).toBe("Original");
    expect(result.current.forms.edit.dirty).toBe(true);
  });

  it("rejects mismatched action kind or resultKey at the binding consumer without mutating state", async () => {
    const surfaceId = "99999999-9999-4999-8999-999999999999";
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const previewEnvelope: UiSurfaceEnvelope = {
      text: "Preview",
      a2ui: {
        protocolVersion: "v0.9",
        catalogId: "urn:orbit:a2ui:interactive:v2",
        surfaceId,
        messages: [
          {
            version: "v0.9",
            createSurface: {
              surfaceId,
              catalogId: "urn:orbit:a2ui:interactive:v2",
            },
          },
          {
            version: "v0.9",
            updateComponents: {
              surfaceId,
              components: [
                {
                  id: "root",
                  component: "Column",
                  gap: "sm",
                  children: ["findBtn"],
                },
                {
                  id: "findBtn",
                  component: "Button",
                  label: "Find",
                  action: {
                    event: {
                      name: "dispatch",
                      context: { actionId, formKey: "find" },
                    },
                  },
                  actionState: { path: "/actionState/runFind" },
                },
              ],
            },
          },
          {
            version: "v0.9",
            updateDataModel: {
              surfaceId,
              path: "/",
              value: {
                display: {},
                forms: { find: { values: { q: "", st: "all", lim: 10 } } },
                formState: { find: { dirty: false, errors: {} } },
                actionState: { runFind: { status: "ready", disabled: false } },
                results: { matches: [] },
              },
            },
          },
        ],
      },
    };
    const previewBindings: FormActionBinding[] = [
      {
        id: actionId,
        key: "runFind",
        name: "tasks.preview",
        formKey: "find",
        resultKey: "matches",
      },
    ];

    const { Wrapper, invalidateSpy } = makeWrapper();
    const { result } = renderHook(
      () =>
        useUiForm({
          surface: previewEnvelope,
          location: { conversationId: "conv-1", turnId: "turn-1", surfaceId },
          bindings: previewBindings,
        }),
      { wrapper: Wrapper },
    );

    vi.spyOn(uiActionService, "submitForm").mockImplementationOnce(
      async (_loc, input) => ({
        requestId: input.requestId,
        actionId,
        outcome: "succeeded",
        kind: "tasks.preview",
        resultKey: "foreignTable",
        rows: [
          {
            id: "0123456789abcdef01234567",
            title: "Should not apply",
            status: "pending",
            priority: "High",
          },
        ],
        pageInfo: { pageNo: 1, pageSize: 10, totalCount: 1, totalPage: 1 },
      }),
    );

    await act(async () => {
      await result.current.submitForm(actionId, "find");
    });

    expect(result.current.results.matches).toEqual([]);
    expect(result.current.results).not.toHaveProperty("foreignTable");
    expect(result.current.errorMessage).toBeTruthy();
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it("blocks invalid search, status, and non-integer/out-of-range Slider limit locally before sending", async () => {
    const surfaceId = "99999999-9999-4999-8999-999999999999";
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const previewEnvelope: UiSurfaceEnvelope = {
      text: "Preview",
      a2ui: {
        protocolVersion: "v0.9",
        catalogId: "urn:orbit:a2ui:interactive:v2",
        surfaceId,
        messages: [
          {
            version: "v0.9",
            createSurface: {
              surfaceId,
              catalogId: "urn:orbit:a2ui:interactive:v2",
            },
          },
          {
            version: "v0.9",
            updateComponents: {
              surfaceId,
              components: [
                {
                  id: "root",
                  component: "Column",
                  gap: "sm",
                  children: ["q", "st", "lim", "findBtn"],
                },
                {
                  id: "q",
                  component: "Input",
                  label: "Search",
                  formKey: "find",
                  fieldKey: "q",
                  purpose: "tasks.preview",
                  fieldRole: "search",
                  value: { path: "/forms/find/values/q" },
                  error: { path: "/formState/find/errors/q" },
                  rules: { required: false, maxLength: 200 },
                },
                {
                  id: "st",
                  component: "Select",
                  label: "Status",
                  formKey: "find",
                  fieldKey: "st",
                  purpose: "tasks.preview",
                  fieldRole: "status",
                  value: { path: "/forms/find/values/st" },
                  error: { path: "/formState/find/errors/st" },
                  options: [
                    { value: "all", label: "All" },
                    { value: "pending", label: "Pending" },
                  ],
                },
                {
                  id: "lim",
                  component: "Slider",
                  label: "Limit",
                  formKey: "find",
                  fieldKey: "lim",
                  purpose: "tasks.preview",
                  fieldRole: "limit",
                  value: { path: "/forms/find/values/lim" },
                  error: { path: "/formState/find/errors/lim" },
                  min: 1,
                  max: 50,
                  step: 1,
                },
                {
                  id: "findBtn",
                  component: "Button",
                  label: "Find",
                  action: {
                    event: {
                      name: "dispatch",
                      context: { actionId, formKey: "find" },
                    },
                  },
                  actionState: { path: "/actionState/runFind" },
                },
              ],
            },
          },
          {
            version: "v0.9",
            updateDataModel: {
              surfaceId,
              path: "/",
              value: {
                display: {},
                forms: { find: { values: { q: "", st: "all", lim: 10 } } },
                formState: { find: { dirty: false, errors: {} } },
                actionState: { runFind: { status: "ready", disabled: false } },
                results: { matches: [] },
              },
            },
          },
        ],
      },
    };
    const previewBindings: FormActionBinding[] = [
      {
        id: actionId,
        key: "runFind",
        name: "tasks.preview",
        formKey: "find",
        resultKey: "matches",
      },
    ];

    const submitSpy = vi.spyOn(uiActionService, "submitForm");
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(
      () =>
        useUiForm({
          surface: previewEnvelope,
          location: { conversationId: "conv-1", turnId: "turn-1", surfaceId },
          bindings: previewBindings,
        }),
      { wrapper: Wrapper },
    );

    // Undeclared field ignored
    act(() => result.current.onFieldChange("find", "unknownField", "oops"));
    expect(result.current.forms.find.values).not.toHaveProperty("unknownField");

    // Search > 200 trimmed chars
    act(() => result.current.onFieldChange("find", "q", "a".repeat(201)));
    expect(result.current.actionStates.runFind.disabled).toBe(true);
    expect(result.current.forms.find.errors.q).toBeTruthy();
    await act(async () => result.current.submitForm(actionId, "find"));
    expect(submitSpy).not.toHaveBeenCalled();

    // Fix search, break status
    act(() => result.current.onFieldChange("find", "q", "ok"));
    expect(result.current.forms.find.errors.q).toBeUndefined();
    act(() => result.current.onFieldChange("find", "st", "todo"));
    expect(result.current.actionStates.runFind.disabled).toBe(true);
    expect(result.current.forms.find.errors.st).toBeTruthy();
    await act(async () => result.current.submitForm(actionId, "find"));
    expect(submitSpy).not.toHaveBeenCalled();

    // Fix status, break limit (0, 51, 2.5)
    act(() => result.current.onFieldChange("find", "st", "pending"));
    for (const badLimit of [0, 51, 2.5]) {
      act(() => result.current.onFieldChange("find", "lim", badLimit));
      expect(result.current.actionStates.runFind.disabled).toBe(true);
      expect(result.current.forms.find.errors.lim).toBeTruthy();
      await act(async () => result.current.submitForm(actionId, "find"));
      expect(submitSpy).not.toHaveBeenCalled();
    }
  });

  it("clears only the edited field's server error while retaining unrelated field errors", async () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );

    act(() => result.current.onFieldChange("edit", "taskTitle", "Draft"));
    vi.spyOn(uiActionService, "submitForm").mockRejectedValueOnce(
      new ApiError("Invalid", 422, "http", undefined, undefined, "VALIDATION", [
        { fieldName: "values.taskTitle", message: "Server title error" },
        { fieldName: "values.taskPriority", message: "Server priority error" },
      ]),
    );
    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });
    expect(result.current.forms.edit.errors).toEqual({
      taskTitle: "Server title error",
      taskPriority: "Server priority error",
    });

    // Editing priority clears only taskPriority error, keeping taskTitle error
    act(() => result.current.onFieldChange("edit", "taskPriority", "High"));
    expect(result.current.forms.edit.errors).toEqual({
      taskTitle: "Server title error",
    });
    expect(result.current.actionStates.saveEdit.disabled).toBe(true);

    // Editing title clears taskTitle error too -> ready
    act(() => result.current.onFieldChange("edit", "taskTitle", "Fixed"));
    expect(result.current.forms.edit.errors).toEqual({});
    expect(result.current.actionStates.saveEdit.disabled).toBe(false);
  });

  it("adopts normalized returned task values into baseline and generates a new requestId on later edit", async () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );

    act(() => {
      result.current.onFieldChange("edit", "taskTitle", "  Normalized title  ");
    });
    const submitSpy = vi
      .spyOn(uiActionService, "submitForm")
      .mockImplementationOnce(async (_loc, input) => ({
        requestId: input.requestId,
        actionId: bindings[0].id,
        outcome: "succeeded",
        kind: "task.update",
        updatedAt: "2026-11-28T03:00:00.000Z",
        task: {
          id: formFixture.taskId,
          title: "Normalized title",
          description: null,
          status: "pending",
          priority: "High",
          categoryId: null,
          projectId: null,
          startDate: null,
          dueDate: null,
          completedAt: null,
          createdAt: "2026-11-28T01:00:00.000Z",
          updatedAt: "2026-11-28T03:00:00.000Z",
        },
      }));

    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });

    expect(result.current.forms.edit.baseline).toEqual({
      taskTitle: "Normalized title",
      taskPriority: "High",
    });
    expect(result.current.forms.edit.values).toEqual({
      taskTitle: "Normalized title",
      taskPriority: "High",
    });
    expect(result.current.forms.edit.dirty).toBe(false);

    // Later edit -> new requestId and updated baseUpdatedAt
    submitSpy.mockImplementationOnce(async (_loc, input) => ({
      requestId: input.requestId,
      actionId: bindings[0].id,
      outcome: "succeeded",
      kind: "task.update",
      updatedAt: "2026-11-28T04:00:00.000Z",
      task: {
        id: formFixture.taskId,
        title: "Second edit",
        description: null,
        status: "pending",
        priority: "High",
        categoryId: null,
        projectId: null,
        startDate: null,
        dueDate: null,
        completedAt: null,
        createdAt: "2026-11-28T01:00:00.000Z",
        updatedAt: "2026-11-28T04:00:00.000Z",
      },
    }));
    act(() => {
      result.current.onFieldChange("edit", "taskTitle", "Second edit");
    });
    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });
    expect(submitSpy.mock.calls[1][1].requestId).not.toBe(
      submitSpy.mock.calls[0][1].requestId,
    );
    expect(submitSpy.mock.calls[1][1].baseUpdatedAt).toBe(
      "2026-11-28T03:00:00.000Z",
    );
  });

  it("preserves draft on keepEditing and prevents stale overwrite if edited or failed during conflict discard read", async () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );

    act(() => result.current.onFieldChange("edit", "taskTitle", "My edit"));
    vi.spyOn(uiActionService, "submitForm").mockRejectedValueOnce(
      new ApiError(
        "Conflict",
        409,
        "http",
        undefined,
        undefined,
        "TASK_VERSION_CONFLICT",
      ),
    );
    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });

    // Keep editing preserves values and old baseUpdatedAt
    act(() => result.current.keepEditing("edit"));
    expect(result.current.forms.edit.conflict).toBeNull();
    expect(result.current.forms.edit.values.taskTitle).toBe("My edit");
    expect(result.current.forms.edit.baseUpdatedAt).toBe(
      formFixture.baseUpdatedAt,
    );

    // Re-trigger conflict, then edit DURING discard read -> newer edit must win
    vi.spyOn(uiActionService, "submitForm").mockRejectedValueOnce(
      new ApiError(
        "Conflict",
        409,
        "http",
        undefined,
        undefined,
        "TASK_VERSION_CONFLICT",
      ),
    );
    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });

    let rejectOrResolve!: {
      resolve: (t: never) => void;
      reject: (e: unknown) => void;
    };
    vi.spyOn(taskService, "getTaskById").mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          rejectOrResolve = { resolve: resolve as (t: never) => void, reject };
        }),
    );

    await act(async () => {
      const discardPromise = result.current.discardFormChanges("edit");
      result.current.onFieldChange(
        "edit",
        "taskTitle",
        "Newer edit during read",
      );
      rejectOrResolve.resolve({
        _id: formFixture.taskId,
        title: "Server title",
        priority: "Low",
        status: "pending",
        categoryId: null,
        projectId: null,
        startDate: "",
        updatedAt: "2026-11-28T05:00:00.000Z",
      } as never);
      await discardPromise;
    });

    expect(result.current.forms.edit.values.taskTitle).toBe(
      "Newer edit during read",
    );
    expect(result.current.forms.edit.dirty).toBe(true);
    expect(result.current.forms.edit.baseUpdatedAt).toBe(
      formFixture.baseUpdatedAt,
    );

    // Also: if read fails AFTER user already edited during read, errorMessage from failed read does not clobber newer edit
    vi.spyOn(uiActionService, "submitForm").mockRejectedValueOnce(
      new ApiError(
        "Conflict",
        409,
        "http",
        undefined,
        undefined,
        "TASK_VERSION_CONFLICT",
      ),
    );
    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });
    vi.spyOn(taskService, "getTaskById").mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectOrResolve = { resolve: () => undefined, reject };
        }),
    );
    await act(async () => {
      const discardPromise = result.current.discardFormChanges("edit");
      result.current.onFieldChange(
        "edit",
        "taskTitle",
        "Fresh edit before 404",
      );
      rejectOrResolve.reject(new ApiError("Not found", 404, "http"));
      await discardPromise;
    });
    expect(result.current.forms.edit.values.taskTitle).toBe(
      "Fresh edit before 404",
    );
    expect(result.current.errorMessage).toBeNull();
  });

  it("handles 400 and 422 without field details as form-level errors while keeping other forms editable", async () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );

    act(() => result.current.onFieldChange("edit", "taskTitle", "Draft"));
    vi.spyOn(uiActionService, "submitForm").mockRejectedValueOnce(
      new ApiError(
        "Bad request",
        400,
        "http",
        "ERR_BAD_REQUEST",
        undefined,
        "COMMON_INVALID_PAYLOAD",
        [{ fieldName: "baseUpdatedAt", message: "Invalid timestamp" }],
      ),
    );
    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });

    expect(result.current.forms.edit.errors).toEqual({});
    expect(result.current.forms.edit.values.taskTitle).toBe("Draft");
    expect(result.current.errorMessage).toBe("Bad request");
    expect(result.current.actionStates.saveEdit.disabled).toBe(false);
  });

  it("prevents two submits in the same event turn and compares full retry payload", async () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );

    act(() =>
      result.current.onFieldChange("edit", "taskTitle", "Double click"),
    );
    let rejectDeferred!: (err: unknown) => void;
    const submitSpy = vi
      .spyOn(uiActionService, "submitForm")
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectDeferred = reject;
          }),
      );

    await act(async () => {
      const p1 = result.current.submitForm(bindings[0].id, "edit");
      const p2 = result.current.submitForm(bindings[0].id, "edit");
      rejectDeferred(new ApiError("timeout", undefined, "timeout"));
      await Promise.all([p1, p2]);
    });

    expect(submitSpy).toHaveBeenCalledTimes(1);
    const original = structuredClone(submitSpy.mock.calls[0][1]);

    submitSpy.mockResolvedValueOnce({
      requestId: original.requestId,
      actionId: bindings[0].id,
      outcome: "succeeded",
      kind: "task.update",
      updatedAt: "2026-11-28T03:00:00.000Z",
      task: {
        id: formFixture.taskId,
        title: "Double click",
        description: null,
        status: "pending",
        priority: "Medium",
        categoryId: null,
        projectId: null,
        startDate: null,
        dueDate: null,
        completedAt: null,
        createdAt: "2026-11-28T01:00:00.000Z",
        updatedAt: "2026-11-28T03:00:00.000Z",
      },
    });

    await act(async () => {
      await result.current.retryForm("edit");
    });

    expect(submitSpy).toHaveBeenCalledTimes(2);
    expect(submitSpy.mock.calls[1][1]).toEqual(original);
  });

  it("persists delayed completion across unmount/remount popup-to-full-page handoff without leaving form stranded", async () => {
    const sharedMap = new Map<string, UiFormSessionState>();
    const { Wrapper } = makeWrapper(sharedMap);

    const firstMount = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );

    act(() => {
      firstMount.result.current.onFieldChange(
        "edit",
        "taskTitle",
        "Handoff edit",
      );
    });

    let resolveSubmit!: (val: unknown) => void;
    const submitSpy = vi
      .spyOn(uiActionService, "submitForm")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSubmit = resolve as (val: unknown) => void;
          }),
      );

    let pendingPromise!: Promise<void>;
    act(() => {
      pendingPromise = firstMount.result.current.submitForm(
        bindings[0].id,
        "edit",
      );
    });

    // Unmount first view (popup) while request is in flight, then mount second view (full page)
    firstMount.unmount();

    const secondMount = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );
    expect(secondMount.result.current.forms.edit.pending).not.toBeNull();
    expect(secondMount.result.current.actionStates.saveEdit.status).toBe(
      "pending",
    );

    const sentRequestId = submitSpy.mock.calls[0][1].requestId;
    await act(async () => {
      resolveSubmit({
        requestId: sentRequestId,
        actionId: bindings[0].id,
        outcome: "succeeded",
        kind: "task.update",
        updatedAt: "2026-11-28T06:00:00.000Z",
        task: {
          id: formFixture.taskId,
          title: "Handoff edit",
          description: null,
          status: "pending",
          priority: "Medium",
          categoryId: null,
          projectId: null,
          startDate: null,
          dueDate: null,
          completedAt: null,
          createdAt: "2026-11-28T01:00:00.000Z",
          updatedAt: "2026-11-28T06:00:00.000Z",
        },
      });
      await pendingPromise;
    });

    expect(secondMount.result.current.forms.edit.pending).toBeNull();
    expect(secondMount.result.current.forms.edit.dirty).toBe(false);
    expect(secondMount.result.current.forms.edit.values.taskTitle).toBe(
      "Handoff edit",
    );
    expect(secondMount.result.current.forms.edit.baseUpdatedAt).toBe(
      "2026-11-28T06:00:00.000Z",
    );
    expect(secondMount.result.current.actionStates.saveEdit.status).toBe(
      "succeeded",
    );
  });

  it("discards an uncertain draft cleanly without sending a new write and refuses oversized session storage", async () => {
    const sharedMap = new Map<string, UiFormSessionState>();
    const { Wrapper } = makeWrapper(sharedMap);
    const { result } = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );

    const submitSpy = vi
      .spyOn(uiActionService, "submitForm")
      .mockRejectedValueOnce(new ApiError("timeout", undefined, "timeout"));

    act(() => {
      result.current.onFieldChange("edit", "taskTitle", "Uncertain draft");
    });
    await act(async () => {
      await result.current.submitForm(bindings[0].id, "edit");
    });
    expect(result.current.actionStates.saveEdit.status).toBe("uncertain");
    expect(result.current.forms.edit.pending).not.toBeNull();

    // Discarding an uncertain (non-in-flight) write clears pending & dirty with zero extra writes
    await act(async () => {
      await result.current.discardFormChanges("edit");
    });
    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(result.current.forms.edit.pending).toBeNull();
    expect(result.current.forms.edit.dirty).toBe(false);
    expect(result.current.forms.edit.values.taskTitle).toBe("Original");

    // Fill conversation draft capacity near 64 KiB, then confirm oversized edit/submit is refused
    sharedMap.set("other-surf", {
      forms: {
        other: {
          values: { k: "z".repeat(63 * 1024) },
          baseline: { k: "a" },
          dirty: true,
          errors: {},
          pending: null,
          conflict: null,
          generation: 0,
        },
      },
      actionStates: {},
      results: {},
      previewMeta: {},
      statusMessage: null,
      errorMessage: null,
    });
    // Seed conversation index via store
    const { storeUiFormSession } = await import("../uiFormSession");
    storeUiFormSession(
      sharedMap,
      location.conversationId,
      "other-surf",
      sharedMap.get("other-surf")!,
    );

    act(() => {
      result.current.onFieldChange("edit", "taskTitle", "x".repeat(200));
    });
    // Wait until a cap-exceeding state (e.g. submit freezing >64KiB or adding large draft) hits cap
    sharedMap.get("other-surf")!.forms.other.values.k = "z".repeat(64 * 1024);
    act(() => {
      result.current.onFieldChange("edit", "taskTitle", "Exceeds cap");
    });
    expect(result.current.errorMessage).toMatch(/too many|draft/i);
  });

  it("ignores old-generation responses after generation advances and never writes drafts to localStorage", async () => {
    localStorage.clear();
    const sharedMap = new Map<string, UiFormSessionState>();
    const { Wrapper, invalidateSpy } = makeWrapper(sharedMap);
    const { result } = renderHook(
      () => useUiForm({ surface: envelope, location, bindings }),
      { wrapper: Wrapper },
    );

    act(() => {
      result.current.onFieldChange("edit", "taskTitle", "Gen 0 draft");
    });

    let resolveGen0!: (val: unknown) => void;
    const submitSpy = vi
      .spyOn(uiActionService, "submitForm")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveGen0 = resolve as (val: unknown) => void;
          }),
      );

    let p0!: Promise<void>;
    act(() => {
      p0 = result.current.submitForm(bindings[0].id, "edit");
    });
    const sentReqId = submitSpy.mock.calls[0][1].requestId;
    expect(localStorage.length).toBe(0);

    // Advance stored generation to 1 before gen 0 resolves
    const curEntry = sharedMap.get(location.surfaceId)!;
    sharedMap.set(location.surfaceId, {
      ...curEntry,
      forms: {
        ...curEntry.forms,
        edit: {
          ...curEntry.forms.edit,
          values: { taskTitle: "Gen 1 clean", taskPriority: "Low" },
          baseline: { taskTitle: "Gen 1 clean", taskPriority: "Low" },
          pending: null,
          dirty: false,
          generation: 1,
        },
      },
    });

    await act(async () => {
      resolveGen0({
        requestId: sentReqId,
        actionId: bindings[0].id,
        outcome: "succeeded",
        kind: "task.update",
        updatedAt: "2026-11-28T09:00:00.000Z",
        task: {
          id: formFixture.taskId,
          title: "Gen 0 stale overwrite",
          description: null,
          status: "pending",
          priority: "High",
          categoryId: null,
          projectId: null,
          startDate: null,
          dueDate: null,
          completedAt: null,
          createdAt: "2026-11-28T01:00:00.000Z",
          updatedAt: "2026-11-28T09:00:00.000Z",
        },
      });
      await p0;
    });

    expect(sharedMap.get(location.surfaceId)?.forms.edit.values.taskTitle).toBe(
      "Gen 1 clean",
    );
    expect(invalidateSpy).toHaveBeenCalled(); // side effect invalidation runs after commit or check
    expect(localStorage.length).toBe(0);
  });
});

it("allows local edits but keeps actions unavailable until the source turn completes", () => {
  const envelope = formFixture.envelope as UiSurfaceEnvelope;
  const bindings = formFixture.stored.actionBindings as FormActionBinding[];
  const { Wrapper } = makeWrapper();
  const hook = renderHook(
    ({ disabled }) =>
      useUiForm({
        surface: envelope,
        bindings,
        location: {
          conversationId: "conv",
          turnId: "turn",
          surfaceId: envelope.a2ui.surfaceId,
        },
        disabled,
      }),
    { wrapper: Wrapper, initialProps: { disabled: true } },
  );
  act(() =>
    hook.result.current.onFieldChange("edit", "taskTitle", "Original draft"),
  );
  expect(hook.result.current.forms.edit.values.taskTitle).toBe(
    "Original draft",
  );
  expect(hook.result.current.actionStates.saveEdit.disabled).toBe(true);
  expect(
    hook.result.current.dataPatches["/actionState/saveEdit"],
  ).toMatchObject({ disabled: true });
  hook.rerender({ disabled: false });
  expect(hook.result.current.actionStates.saveEdit.disabled).toBe(false);
  expect(hook.result.current.forms.edit.values.taskTitle).toBe(
    "Original draft",
  );
  hook.unmount();
});
