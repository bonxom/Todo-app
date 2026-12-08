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
import { uiActionService } from "@/shared/services/uiActionService";
import { useAuthStore } from "@/stores/useAuthStore";
import formFixture from "@/test/fixtures/a2ui-forms-v09.json";
import {
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualActionBinding,
} from "@/shared/types/A2UI/contextualUi";
import type { FormActionBinding } from "@/shared/types/A2UI/uiForm";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import { FormSurfaceMessage } from "../FormSurfaceMessage";
import { InteractiveSurfaceMessage } from "../InteractiveSurfaceMessage";

function makeWrapper(uiFormSessions = new Map<string, UiFormSessionState>()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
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

  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <AgentSessionContext.Provider value={sessionValue}>
          {children}
        </AgentSessionContext.Provider>
      </QueryClientProvider>
    );
  };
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

    const Wrapper = makeWrapper();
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

  it("renders task edit form inside a clearly bounded card when root is a Column", async () => {
    const Wrapper = makeWrapper();
    const { container } = render(
      <Wrapper>
        <FormSurfaceMessage
          surface={envelope}
          location={location}
          bindings={bindings}
        />
      </Wrapper>,
    );

    await screen.findByLabelText("Task title");
    expect(
      container.querySelector('[data-bounded-card="true"]'),
    ).toBeInTheDocument();
  });

  it("requires explicit delete confirmation naming resource and consequence before dispatching v3 project.delete", async () => {
    const user = userEvent.setup();
    const deleteActionId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const surfaceId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const deleteBinding: Extract<ContextualActionBinding, { mode: "fixed" }> = {
      id: deleteActionId,
      key: "delProj",
      mode: "fixed",
      name: "project.delete",
      targetId: "0123456789abcdef01234567",
      summary: {
        operation: "project.delete",
        resourceKind: "project",
        targetLabel: "Legacy Roadmap",
        consequence: "project.delete",
      },
    };
    const deleteSurface: UiSurfaceEnvelope = {
      text: "Delete Legacy Roadmap",
      a2ui: {
        protocolVersion: "v0.9",
        catalogId: UI_INTERACTIVE_V3_CATALOG_ID,
        surfaceId,
        messages: [
          {
            version: "v0.9",
            createSurface: {
              surfaceId,
              catalogId: UI_INTERACTIVE_V3_CATALOG_ID,
            },
          },
          {
            version: "v0.9",
            updateComponents: {
              surfaceId,
              components: [
                {
                  id: "root",
                  component: "Card",
                  title: "Remove project",
                  children: ["delBtn"],
                },
                {
                  id: "delBtn",
                  component: "Button",
                  label: "Delete project",
                  action: {
                    event: {
                      name: "dispatch",
                      context: { actionId: deleteActionId },
                    },
                  },
                  actionState: { path: "/actionState/delProj" },
                  actionRecovery: { path: "/actionRecovery/delProj" },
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
                forms: {},
                formState: {},
                actionState: { delProj: { status: "ready", disabled: false } },
                actionRecovery: {
                  delProj: {
                    resolutionHydrated: true,
                    resolution: { status: "ready" },
                    summary: deleteBinding.summary,
                  },
                },
              },
            },
          },
        ],
      },
    };

    const submitSpy = vi
      .spyOn(uiActionService, "submitContextual")
      .mockImplementation(async (_loc, input) => ({
        requestId: input.requestId,
        actionId: input.actionId,
        kind: "project.delete",
        result: {
          outcome: "succeeded",
          results: [
            {
              key: "action",
              action: "project.delete",
              resource: {
                id: "0123456789abcdef01234567",
                name: "Legacy Roadmap",
                description: null,
                color: "#0EA5E9",
                status: "active",
              },
              deleted: true,
            },
          ],
        },
      }));

    const Wrapper = makeWrapper();
    render(
      <Wrapper>
        <InteractiveSurfaceMessage
          surface={deleteSurface}
          location={{ conversationId: "conv-1", turnId: "turn-1", surfaceId }}
          bindings={[deleteBinding]}
        />
      </Wrapper>,
    );

    const delBtn = await screen.findByRole("button", {
      name: "Delete project",
    });
    await user.click(delBtn);

    // First click opens confirmation naming resource + consequence and sends ZERO requests
    expect(submitSpy).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/Legacy Roadmap.*unassigns its tasks/i),
    ).toBeInTheDocument();

    // Cancel closes confirmation with ZERO requests
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(submitSpy).not.toHaveBeenCalled();

    // Confirm dispatches bound delete action
    await user.click(delBtn);
    await user.click(
      await screen.findByRole("button", { name: "Delete permanently" }),
    );
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1);
    });
  });
});
