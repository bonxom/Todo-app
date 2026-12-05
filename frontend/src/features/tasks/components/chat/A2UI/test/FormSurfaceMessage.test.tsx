import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AgentSessionContext,
  type AgentSessionContextValue,
  type UiFormSessionState,
} from "@/features/agent/agentSessionContext";
import { ApiError } from "@/shared/services/apiError";
import { taskService } from "@/shared/services/taskService";
import { uiActionService } from "@/shared/services/uiActionService";
import { useAuthStore } from "@/stores/useAuthStore";
import formFixture from "@/test/fixtures/a2ui-forms-v09.json";
import type { FormActionBinding } from "@/shared/types/A2UI/uiForm";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import { FormSurfaceMessage } from "../FormSurfaceMessage";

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

  return { Wrapper, invalidateSpy };
}

describe("FormSurfaceMessage", () => {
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

  it("focuses the first invalid control and preserves entered values on 422 rejection", async () => {
    const user = userEvent.setup();
    vi.spyOn(uiActionService, "submitForm").mockRejectedValueOnce(
      new ApiError("Invalid", 422, "http", undefined, undefined, "INVALID", [
        { fieldName: "values.taskTitle", message: "Server rejected title" },
      ]),
    );

    const { Wrapper } = makeWrapper();
    render(
      <Wrapper>
        <FormSurfaceMessage
          surface={envelope}
          location={location}
          bindings={bindings}
        />
      </Wrapper>,
    );

    const titleInput = await screen.findByLabelText("Task title");
    await user.clear(titleInput);
    await user.type(titleInput, "Draft title");
    const saveBtn = screen.getByRole("button", { name: "Save changes" });
    await user.click(saveBtn);

    expect(
      await screen.findByText("Server rejected title"),
    ).toBeInTheDocument();
    expect(titleInput).toHaveValue("Draft title");
    await waitFor(() => {
      expect(document.activeElement).toBe(titleInput);
    });
  });

  it("changing priority submits both title and priority with baseUpdatedAt, retries frozen uncertain request, and invalidates queries", async () => {
    const user = userEvent.setup();
    const submitSpy = vi
      .spyOn(uiActionService, "submitForm")
      .mockRejectedValueOnce(new ApiError("timeout", undefined, "timeout"))
      .mockImplementationOnce(async (_loc, input) => ({
        requestId: input.requestId,
        actionId: input.actionId,
        outcome: "succeeded",
        kind: "task.update",
        updatedAt: "2026-11-28T05:00:00.000Z",
        task: {
          id: formFixture.taskId,
          title: "Original",
          description: null,
          status: "pending",
          priority: "High",
          categoryId: null,
          projectId: null,
          startDate: null,
          dueDate: null,
          completedAt: null,
          createdAt: "2026-11-28T01:00:00.000Z",
          updatedAt: "2026-11-28T05:00:00.000Z",
        },
      }));

    const { Wrapper, invalidateSpy } = makeWrapper();
    render(
      <Wrapper>
        <FormSurfaceMessage
          surface={envelope}
          location={location}
          bindings={bindings}
        />
      </Wrapper>,
    );

    const prioritySelect = await screen.findByLabelText("Priority");
    await user.selectOptions(prioritySelect, "High");

    const saveBtn = screen.getByRole("button", { name: "Save changes" });
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    const retryBtn = await screen.findByRole("button", { name: "Retry" });
    expect(submitSpy).toHaveBeenCalledTimes(1);
    const firstPayload = submitSpy.mock.calls[0]![1];
    expect(firstPayload).toEqual({
      requestId: expect.any(String),
      actionId: formFixture.actionId,
      values: { taskTitle: "Original", taskPriority: "High" },
      baseUpdatedAt: formFixture.baseUpdatedAt,
    });

    await user.click(retryBtn);
    await waitFor(() => expect(submitSpy).toHaveBeenCalledTimes(2));
    expect(submitSpy.mock.calls[1]![1]).toEqual(firstPayload);
    expect(await screen.findByText('Updated "Original".')).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalled();
  });

  it("handles 409 version conflict with Keep editing and Discard draft recovery", async () => {
    const user = userEvent.setup();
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
    vi.spyOn(taskService, "getTaskById").mockResolvedValueOnce({
      _id: formFixture.taskId,
      title: "Server updated title",
      priority: "Low",
      status: "in-progress",
      categoryId: null,
      projectId: null,
      startDate: "",
      updatedAt: "2026-11-28T06:00:00.000Z",
    });

    const { Wrapper } = makeWrapper();
    render(
      <Wrapper>
        <FormSurfaceMessage
          surface={envelope}
          location={location}
          bindings={bindings}
        />
      </Wrapper>,
    );

    const titleInput = await screen.findByLabelText("Task title");
    await user.clear(titleInput);
    await user.type(titleInput, "My edited draft");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText(/This task changed elsewhere/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(titleInput).toHaveValue("My edited draft");

    // Re-trigger conflict, then discard draft to load server state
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
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText(/This task changed elsewhere/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Discard draft" }));
    await waitFor(() => {
      expect(titleInput).toHaveValue("Server updated title");
    });
  });

  it("keeps title and priority visible together and keeps Save disabled while source turn is still streaming", async () => {
    const user = userEvent.setup();
    const { Wrapper } = makeWrapper();
    const { rerender } = render(
      <Wrapper>
        <FormSurfaceMessage
          surface={envelope}
          location={location}
          bindings={bindings}
          disabled={true}
        />
      </Wrapper>,
    );

    const titleInput = await screen.findByLabelText("Task title");
    const prioritySelect = screen.getByLabelText("Priority");
    const saveBtn = screen.getByRole("button", { name: "Save changes" });
    expect(titleInput).toBeVisible();
    expect(prioritySelect).toBeVisible();
    expect(saveBtn).toBeDisabled();

    await user.clear(titleInput);
    await user.type(titleInput, "Draft while streaming");
    await user.selectOptions(prioritySelect, "High");
    expect(titleInput).toHaveValue("Draft while streaming");
    expect(prioritySelect).toHaveValue("High");
    expect(saveBtn).toBeDisabled();

    rerender(
      <Wrapper>
        <FormSurfaceMessage
          surface={envelope}
          location={location}
          bindings={bindings}
          disabled={false}
        />
      </Wrapper>,
    );

    expect(titleInput).toHaveValue("Draft while streaming");
    expect(prioritySelect).toHaveValue("High");
    expect(saveBtn).toBeEnabled();
  });
});
