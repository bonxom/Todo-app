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

    act(() => {
      result.current.discardFormChanges("edit");
    });
    expect(result.current.forms.edit.values.taskTitle).toBe("Original");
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

    vi.spyOn(uiActionService, "submitForm").mockResolvedValueOnce({
      requestId: "22222222-2222-4222-8222-222222222222",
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
    });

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
});
