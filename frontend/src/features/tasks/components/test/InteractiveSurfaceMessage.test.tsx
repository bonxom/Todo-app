import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/services/apiError";
import { taskService } from "@/shared/services/taskService";
import { uiActionService } from "@/shared/services/uiActionService";
import type { UiActionBinding } from "@/shared/types/A2UI/uiAction";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import interactiveFixture from "@/test/fixtures/a2ui-interactive-v09.json";
import { InteractiveSurfaceMessage } from "../chat/A2UI/InteractiveSurfaceMessage";

describe("InteractiveSurfaceMessage", () => {
  const surface = structuredClone(
    interactiveFixture.envelope,
  ) as UiSurfaceEnvelope;
  const bindings = structuredClone(
    interactiveFixture.stored.actionBindings,
  ) as UiActionBinding[];
  const location = {
    conversationId: "11111111-1111-4111-8111-111111111111",
    turnId: "turn-1",
    surfaceId: interactiveFixture.surfaceId,
  };

  const renderWithQuery = (ui: React.ReactElement) =>
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        {ui}
      </QueryClientProvider>,
    );

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders interactive button, completes task via backend adapter, and handles uncertain retry", async () => {
    const user = userEvent.setup();
    vi.spyOn(taskService, "getTaskById").mockResolvedValue({
      _id: interactiveFixture.taskId,
      title: "Chuẩn bị slide demo",
      status: "in-progress",
      priority: "Medium",
      categoryId: "aaaaaaaaaaaaaaaaaaaaaaaa",
      projectId: null,
      startDate: "2026-11-26T00:00:00.000Z",
    });

    const submitSpy = vi
      .spyOn(uiActionService, "submit")
      .mockRejectedValueOnce(
        new ApiError("Network error", undefined, "network"),
      )
      .mockImplementationOnce(async (_loc, input) => ({
        requestId: input.requestId,
        actionId: input.actionId,
        outcome: "succeeded",
        task: {
          id: interactiveFixture.taskId,
          title: "Chuẩn bị slide demo",
          description: null,
          status: "completed",
          priority: "Medium",
          categoryId: "aaaaaaaaaaaaaaaaaaaaaaaa",
          projectId: null,
          startDate: null,
          dueDate: null,
          completedAt: "2026-11-27T01:00:00.000Z",
          createdAt: "2026-11-26T01:00:00.000Z",
          updatedAt: "2026-11-27T01:00:00.000Z",
        },
      }));

    renderWithQuery(
      <InteractiveSurfaceMessage
        surface={surface}
        location={location}
        bindings={bindings}
      />,
    );

    const actionButton = await screen.findByRole("button", {
      name: "Hoàn thành",
    });
    await waitFor(() => {
      expect(actionButton).toBeEnabled();
    });

    await user.click(actionButton);

    const retryButton = await screen.findByRole("button", {
      name: /Retry/i,
    });
    expect(actionButton).toBeDisabled();

    await user.click(retryButton);

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(2);
    });
    expect(submitSpy.mock.calls[0]![1]).toEqual(submitSpy.mock.calls[1]![1]);
    expect(screen.getByRole("status")).toHaveTextContent(/completed/i);
  });

  it("falls back safely to text when bindings are missing", async () => {
    renderWithQuery(
      <InteractiveSurfaceMessage
        surface={surface}
        location={location}
        bindings={[]}
      />,
    );

    expect(await screen.findByText(/Chuẩn bị slide demo/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Hoàn thành" }),
    ).not.toBeInTheDocument();
  });

  it("renders supported single task.complete Card/Text/Button surface as a contextual task row without extra reads, keeping multi-action surfaces as cards", async () => {
    vi.spyOn(taskService, "getTaskById").mockResolvedValue({
      _id: interactiveFixture.taskId,
      title: "Chuẩn bị slide demo",
      status: "in-progress",
      priority: "Medium",
      startDate: "2026-04-06T00:00:00.000Z",
      categoryId: "aaaaaaaaaaaaaaaaaaaaaaaa",
      projectId: null,
    });
    const submitSpy = vi.spyOn(uiActionService, "submit");

    const { container, rerender } = renderWithQuery(
      <InteractiveSurfaceMessage
        surface={surface}
        location={location}
        bindings={bindings}
      />,
    );

    await screen.findByRole("button", { name: "Hoàn thành" });
    expect(
      container.querySelector('[data-task-row="true"]'),
    ).toBeInTheDocument();
    expect(submitSpy).not.toHaveBeenCalled();

    // Multi-action surface keeps standard card layout (not task-row)
    const multiSurface = structuredClone(surface);
    const multiSurfaceId = "22222222-2222-4222-8222-222222222222";
    multiSurface.a2ui.surfaceId = multiSurfaceId;
    (
      multiSurface.a2ui.messages[0] as { createSurface: { surfaceId: string } }
    ).createSurface.surfaceId = multiSurfaceId;
    (
      multiSurface.a2ui.messages[1] as {
        updateComponents: { surfaceId: string };
      }
    ).updateComponents.surfaceId = multiSurfaceId;
    (
      multiSurface.a2ui.messages[2] as {
        updateDataModel: {
          surfaceId: string;
          value: { actionState: Record<string, unknown> };
        };
      }
    ).updateDataModel.surfaceId = multiSurfaceId;
    (
      multiSurface.a2ui.messages[2] as {
        updateDataModel: {
          value: { actionState: Record<string, unknown> };
        };
      }
    ).updateDataModel.value.actionState.secondTask = {
      status: "loading",
      disabled: true,
    };
    const updateMsg = multiSurface.a2ui.messages[1] as {
      updateComponents: { components: Array<Record<string, unknown>> };
    };
    (updateMsg.updateComponents.components[0]!.children as string[]).push(
      "secondBtn",
    );
    updateMsg.updateComponents.components.push({
      id: "secondBtn",
      component: "Button",
      label: "Second",
      action: {
        event: {
          name: "dispatch",
          context: { actionId: "44444444-4444-4444-8444-444444444444" },
        },
      },
      actionState: { path: "/actionState/secondTask" },
    });
    const multiBindings: UiActionBinding[] = [
      ...bindings,
      {
        id: "44444444-4444-4444-8444-444444444444",
        key: "secondTask",
        name: "task.complete",
        taskId: "0123456789abcdef01234568",
      },
    ];

    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <InteractiveSurfaceMessage
          surface={multiSurface}
          location={{ ...location, surfaceId: multiSurfaceId }}
          bindings={multiBindings}
        />
      </QueryClientProvider>,
    );

    await screen.findByRole("button", { name: "Second" });
    expect(
      container.querySelector('[data-task-row="true"]'),
    ).not.toBeInTheDocument();
  });
});
