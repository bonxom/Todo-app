import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TaskProposalSurface } from "../chat/A2UI/TaskProposalSurface";
import { taskProposalRegistry } from "../chat/A2UI/taskProposalCatalog";
import { categoryService } from "@/shared/services/categoryService";
import { projectService } from "@/shared/services/projectService";
import { A2uiMessageSchema, MessageProcessor } from "@a2ui/web_core/v0_9";
import type { ProposalEnvelope } from "@/shared/types/A2UI/taskProposal";
import fixture from "@/test/fixtures/a2ui-task-proposal-v09.json";

const envelope = () => structuredClone(fixture) as ProposalEnvelope;
beforeEach(() => {
  vi.spyOn(categoryService, "getAllCategories").mockResolvedValue([
    { _id: fixture.proposal.items[0].categoryId, name: "Work" },
    { _id: "507f1f77bcf86cd799439012", name: "Study" },
  ] as never);
  vi.spyOn(projectService, "getAllProjects").mockResolvedValue([
    {
      _id: "507f1f77bcf86cd799439021",
      name: "Orbit Launch",
      status: "active",
    },
  ] as never);
});
it("shared fixture conforms to the real v0.9 processor", () => {
  const payload = envelope().a2ui!;
  for (const message of payload.messages)
    expect(A2uiMessageSchema.safeParse(message).success).toBe(true);
  const processor = taskProposalRegistry.createProcessor(payload, vi.fn());
  expect(processor).toBeInstanceOf(MessageProcessor);
  expect(
    processor.getSurfaces().get(payload.surfaceId)?.dataModel.get("/proposal"),
  ).toEqual(fixture.proposal);
  processor.dispose();
});
it("renders bound fields and sends edited data through a real A2UI action", async () => {
  const onAction = vi.fn().mockResolvedValue(undefined);
  const dirty = vi.fn();
  render(
    <TaskProposalSurface
      envelope={envelope()}
      onAction={onAction}
      onDirtyChange={dirty}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Details for Study Vocabulary" }),
  );
  const input = await screen.findByRole("textbox", { name: "Task 1 title" });
  fireEvent.change(input, { target: { value: "Read chapter 2" } });
  expect(dirty).toHaveBeenCalledWith(true);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save draft" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() =>
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "save",
        items: [expect.objectContaining({ title: "Read chapter 2" })],
      }),
    ),
  );
});
it("rejects invalid fields and supports start date editing", async () => {
  render(<TaskProposalSurface envelope={envelope()} onAction={vi.fn()} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Details for Study Vocabulary" }),
  );
  fireEvent.change(
    await screen.findByRole("textbox", { name: "Task 1 title" }),
    { target: { value: " " } },
  );
  expect(screen.getByRole("button", { name: /Confirm/ })).toBeDisabled();
  expect(screen.getByLabelText("Task 1 startDate")).toBeInTheDocument();
});
describe.each(["created", "cancelled"] as const)("%s proposal", (status) => {
  it("disables editing after restoring history", async () => {
    const value = envelope();
    value.proposal.status = status;
    const message = value.a2ui!.messages[2].updateDataModel as {
      value: unknown;
    };
    message.value = value.proposal;
    render(<TaskProposalSurface envelope={value} />);
    fireEvent.click(
      await screen.findByRole("button", { name: /Original details/i }),
    );
    expect(
      await screen.findByRole("checkbox", {
        name: /Select task: Study Vocabulary/,
      }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Edit task 1" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Confirm/ }),
    ).not.toBeInTheDocument();
  });
});
it.each(["catalog", "component", "data", "version", "root"])(
  "falls back for invalid %s",
  async (invalid) => {
    const value = envelope();
    if (invalid === "catalog") value.a2ui!.catalogId = "unknown";
    if (invalid === "version") value.a2ui!.messages[0].version = "v0.8";
    const components = (
      value.a2ui!.messages[1].updateComponents as {
        components: { id: string; component: string }[];
      }
    ).components;
    if (invalid === "component") components[0].component = "Unknown";
    if (invalid === "root") components[0].id = "other";
    if (invalid === "data")
      (value.a2ui!.messages[2].updateDataModel as { value: unknown }).value = {
        items: null,
      };
    render(<TaskProposalSurface envelope={value} />);
    expect(await screen.findByText(/Unable to display/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  },
);
it("rejects actions outside the catalog allowlist", async () => {
  const payload = envelope().a2ui!;
  const handler = vi.fn();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const processor = taskProposalRegistry.createProcessor(payload, handler);
  const surface = processor.getSurfaces().get(payload.surfaceId)!;
  await surface.dispatchAction({ event: { name: "delete_all" } }, "root");
  expect(handler).not.toHaveBeenCalled();
  processor.dispose();
});

it("edits all seven proposal fields and confirms only selected items", async () => {
  const onAction = vi.fn().mockResolvedValue(undefined);
  const twoItems = envelope();
  const secondItem = {
    ...twoItems.proposal.items[0],
    id: "44444444-4444-4444-8444-444444444444",
    title: "Practice Listening",
    description: "Part 3",
    priority: "Low" as const,
  };
  twoItems.proposal.items = [twoItems.proposal.items[0], secondItem];
  twoItems.proposal.selectedItemIds = [
    twoItems.proposal.items[0].id,
    secondItem.id,
  ];
  (twoItems.a2ui!.messages[2].updateDataModel as { value: unknown }).value =
    twoItems.proposal;

  render(<TaskProposalSurface envelope={twoItems} onAction={onAction} />);

  fireEvent.click(
    await screen.findByRole("button", { name: "Details for Study Vocabulary" }),
  );
  fireEvent.change(await screen.findByLabelText("Task 1 title"), {
    target: { value: "Study Grammar" },
  });
  fireEvent.change(screen.getByLabelText("Task 1 description"), {
    target: { value: "Focus on conditionals" },
  });
  fireEvent.change(screen.getByLabelText("Task 1 priority"), {
    target: { value: "Low" },
  });
  fireEvent.change(screen.getByLabelText("Task 1 category"), {
    target: { value: "507f1f77bcf86cd799439012" },
  });
  fireEvent.change(screen.getByLabelText("Task 1 project"), {
    target: { value: "507f1f77bcf86cd799439021" },
  });
  fireEvent.change(screen.getByLabelText("Task 1 startDate"), {
    target: { value: "2026-12-06T09:00" },
  });
  fireEvent.change(screen.getByLabelText("Task 1 dueDate"), {
    target: { value: "2026-12-07T18:00" },
  });

  fireEvent.click(
    screen.getByRole("checkbox", { name: "Select task: Practice Listening" }),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Confirm (1)" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm (1)" }));

  await waitFor(() => expect(onAction).toHaveBeenCalledTimes(1));
  const payload = onAction.mock.calls[0][0];
  expect(payload.action).toBe("confirm");
  expect(payload.selectedItemIds).toEqual([twoItems.proposal.items[0].id]);
  expect(payload.items).toHaveLength(2);
  expect(payload.items[0]).toMatchObject({
    title: "Study Grammar",
    description: "Focus on conditionals",
    priority: "Low",
    categoryId: "507f1f77bcf86cd799439012",
    projectId: "507f1f77bcf86cd799439021",
  });
  expect(payload.items[0].startDate).toBeTruthy();
  expect(payload.items[0].dueDate).toBeTruthy();
});
