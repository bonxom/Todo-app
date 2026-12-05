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
import type { FormActionBinding } from "@/shared/types/A2UI/uiForm";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import { FormSurfaceMessage } from "../FormSurfaceMessage";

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
});
