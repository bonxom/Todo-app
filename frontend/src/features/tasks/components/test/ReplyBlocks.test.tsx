import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReplyBlocks } from "../chat/ReplyBlocks";
import { taskService } from "@/shared/services/taskService";
import { uiActionService } from "@/shared/services/uiActionService";
import type { ProposalView } from "@/shared/types/A2UI/taskProposal";
import type { PublicReply } from "@/shared/types/replyBlocks";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import rawReplyFixture from "@/test/fixtures/reply-blocks-v1.json";
import rawProposalFixture from "@/test/fixtures/a2ui-task-proposal-v09.json";
import rawComposedFixture from "@/test/fixtures/a2ui-composition-v09.json";

const replyFixture = rawReplyFixture as unknown as {
  turnId: string;
  conversationId: string;
  reply: PublicReply;
};
const proposalFixture = rawProposalFixture as unknown as {
  proposal: ProposalView;
};
const composedFixture = rawComposedFixture as unknown as {
  proposal: UiSurfaceEnvelope;
};

describe("ReplyBlocks", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(taskService, "getTaskById").mockResolvedValue({
      _id: "0123456789abcdef01234567",
      title: "Second task",
      status: "in-progress",
      priority: "High",
      categoryId: "cat-1",
      projectId: null,
      startDate: new Date().toISOString(),
    } as never);
  });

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

  it("renders alternating text and UI blocks in order across rerenders", async () => {
    const { rerender } = renderWithQuery(
      <ReplyBlocks
        reply={replyFixture.reply}
        turnId={replyFixture.turnId}
        conversationId={replyFixture.conversationId}
        disabled={false}
      />,
    );

    expect(screen.getByText("Overview")).toBeVisible();
    expect(
      await screen.findByRole("button", { name: "Complete second task" }),
    ).toBeVisible();
    expect(screen.getByText("Closing note")).toBeVisible();

    const orderedText = document.body.textContent ?? "";
    expect(orderedText.indexOf("Overview")).toBeLessThan(
      orderedText.indexOf("Weekly Study Plan"),
    );
    expect(orderedText.indexOf("Weekly Study Plan")).toBeLessThan(
      orderedText.indexOf("Action needed"),
    );
    expect(orderedText.indexOf("Action needed")).toBeLessThan(
      orderedText.indexOf("Complete second task"),
    );
    expect(orderedText.indexOf("Complete second task")).toBeLessThan(
      orderedText.indexOf("Closing note"),
    );

    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <ReplyBlocks
          reply={structuredClone(replyFixture.reply)}
          turnId={replyFixture.turnId}
          conversationId={replyFixture.conversationId}
          disabled={false}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText("Overview")).toBeVisible();
    expect(screen.getByText("Closing note")).toBeVisible();
  });

  it("falls back locally for one broken catalog without removing sibling blocks", async () => {
    const brokenReply: PublicReply = structuredClone(replyFixture.reply);
    if (brokenReply.blocks[1].kind === "ui") {
      brokenReply.blocks[1].surface.a2ui.catalogId =
        "urn:orbit:a2ui:unknown:v99";
    }

    renderWithQuery(
      <ReplyBlocks
        reply={brokenReply}
        turnId={replyFixture.turnId}
        conversationId={replyFixture.conversationId}
        disabled={false}
      />,
    );

    expect(screen.getByText(/Weekly Study Plan/)).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Complete second task" }),
    ).toBeVisible();
    expect(screen.getByText("Closing note")).toBeVisible();
  });

  it("supports two interactive surfaces with distinct targets and uncertain retries", async () => {
    const secondTaskId = "fedcba9876543210fedcba98";
    const secondSurfaceId = "55555555-5555-4555-8555-555555555555";
    const secondActionId = "66666666-6666-4666-8666-666666666666";
    vi.spyOn(taskService, "getTaskById").mockImplementation(
      async (id) =>
        ({
          _id: id,
          title: id === secondTaskId ? "Other task" : "Second task",
          status: "in-progress",
          priority: "Medium",
          categoryId: "cat-1",
          projectId: null,
          startDate: new Date().toISOString(),
        }) as never,
    );

    const submitSpy = vi
      .spyOn(uiActionService, "submit")
      .mockRejectedValueOnce(new Error("Network dropped"))
      .mockResolvedValueOnce({
        requestId: "req-1",
        actionId: secondActionId,
        outcome: "succeeded",
        task: {
          id: secondTaskId,
          title: "Other task",
          description: null,
          status: "completed",
          priority: "Medium",
          categoryId: "cat-1",
          projectId: null,
          startDate: null,
          dueDate: null,
          completedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });

    const twoInteractiveReply: PublicReply = {
      version: 1,
      blocks: [
        replyFixture.reply.blocks[3],
        {
          id: "b-second-interactive",
          kind: "ui",
          surface: {
            text: "Complete other task",
            a2ui: {
              protocolVersion: "v0.9",
              catalogId: "urn:orbit:a2ui:interactive:v1",
              surfaceId: secondSurfaceId,
              messages: [
                {
                  version: "v0.9",
                  createSurface: {
                    surfaceId: secondSurfaceId,
                    catalogId: "urn:orbit:a2ui:interactive:v1",
                  },
                },
                {
                  version: "v0.9",
                  updateComponents: {
                    surfaceId: secondSurfaceId,
                    components: [
                      {
                        id: "root",
                        component: "Button",
                        label: "Finish other task",
                        action: {
                          event: {
                            name: "dispatch",
                            context: { actionId: secondActionId },
                          },
                        },
                        actionState: { path: "/actionState/finishOther" },
                      },
                    ],
                  },
                },
                {
                  version: "v0.9",
                  updateDataModel: {
                    surfaceId: secondSurfaceId,
                    path: "/",
                    value: {
                      display: {},
                      actionState: {
                        finishOther: { status: "loading", disabled: true },
                      },
                    },
                  },
                },
              ],
            },
          },
          actionBindings: [
            {
              id: secondActionId,
              key: "finishOther",
              name: "task.complete",
              taskId: secondTaskId,
            },
          ],
        },
      ],
    };

    const user = userEvent.setup();
    renderWithQuery(
      <ReplyBlocks
        reply={twoInteractiveReply}
        turnId={replyFixture.turnId}
        conversationId={replyFixture.conversationId}
        disabled={false}
      />,
    );

    const btn2 = await screen.findByRole("button", {
      name: "Finish other task",
    });
    await waitFor(() => expect(btn2).toBeEnabled());
    await user.click(btn2);

    const retryBtn = await screen.findByRole("button", {
      name: /retry/i,
    });
    const firstInput = submitSpy.mock.calls[0][1];
    await user.click(retryBtn);

    expect(submitSpy).toHaveBeenCalledTimes(2);
    expect(submitSpy.mock.calls[1][0].surfaceId).toBe(secondSurfaceId);
    expect(submitSpy.mock.calls[1][1]).toEqual(firstInput);
  });

  it("renders an editable single proposal block inside ReplyBlocks", async () => {
    const surface = structuredClone(composedFixture.proposal);
    const proposalReply: PublicReply = {
      version: 1,
      blocks: [
        { id: "t1", kind: "text", text: "Plan ready" },
        {
          id: "p1",
          kind: "ui",
          surface,
          proposal: proposalFixture.proposal,
        },
      ],
    };

    renderWithQuery(
      <ReplyBlocks
        reply={proposalReply}
        turnId={replyFixture.turnId}
        conversationId={replyFixture.conversationId}
        disabled={false}
      />,
    );

    expect(screen.getByText("Plan ready")).toBeVisible();
    expect(
      await screen.findByRole("button", { name: /Confirm/ }),
    ).toBeVisible();
  });

  it("preserves focused form input DOM node, typed draft, and focus across sibling block updates", async () => {
    const user = userEvent.setup();
    const formFixture = (await import("@/test/fixtures/a2ui-forms-v09.json"))
      .default;
    const formSurface = structuredClone(
      formFixture.envelope,
    ) as UiSurfaceEnvelope;
    const bindings = structuredClone(
      formFixture.stored.actionBindings,
    ) as import("@/shared/types/A2UI/uiForm").FormActionBinding[];

    const makeReply = (siblingText: string): PublicReply => ({
      version: 1,
      blocks: [
        { id: "t-intro", kind: "text", text: siblingText },
        {
          id: "f-edit",
          kind: "ui",
          surface: formSurface,
          actionBindings: bindings,
        },
      ],
    });

    const { rerender } = renderWithQuery(
      <ReplyBlocks
        reply={makeReply("Initial sibling note")}
        turnId="turn-prog-blocks"
        conversationId="conv-prog-blocks"
        disabled={false}
      />,
    );

    const titleInput = (await screen.findByLabelText(
      "Task title",
    )) as HTMLInputElement;
    titleInput.focus();
    await user.type(titleInput, " focused");
    expect(titleInput).toHaveFocus();
    expect(titleInput).toHaveValue("Original focused");

    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <ReplyBlocks
          reply={makeReply("Updated sibling note")}
          turnId="turn-prog-blocks"
          conversationId="conv-prog-blocks"
          disabled={false}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText("Updated sibling note")).toBeVisible();
    expect(screen.getByLabelText("Task title")).toBe(titleInput);
    expect(titleInput).toHaveFocus();
    expect(titleInput).toHaveValue("Original focused");
  });
});
