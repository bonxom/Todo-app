import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TaskProposalSurface } from "../chat/A2UI/TaskProposalSurface";
import { categoryService } from "@/shared/services/categoryService";
import { projectService } from "@/shared/services/projectService";
import type {
  ProposalEnvelope,
  ProposalItem,
  ProposalView,
} from "@/shared/types/A2UI/taskProposal";
import legacyFixture from "@/test/fixtures/a2ui-task-proposal-v09.json";

const CAT_WORK_ID = "507f1f77bcf86cd799439011";
const CAT_STUDY_ID = "507f1f77bcf86cd799439012";
const PROJ_IELTS_ID = "507f1f77bcf86cd799439021";

function makeItemId(index: number): string {
  const hex = (index + 1).toString(16).padStart(12, "0");
  return `33333333-3333-4333-8333-${hex}`;
}

function buildProposalEnvelope(
  items: ProposalItem[],
  overrides: Partial<ProposalView> = {},
): ProposalEnvelope {
  const base = structuredClone(legacyFixture) as ProposalEnvelope;
  const proposal: ProposalView = {
    ...base.proposal,
    items,
    selectedItemIds: items.map((item) => item.id),
    ...overrides,
  };
  (base.a2ui!.messages[2].updateDataModel as { value: unknown }).value =
    proposal;
  return {
    ...base,
    proposal,
  };
}

function makeTwentyItems(): ProposalItem[] {
  const priorities: Array<"High" | "Medium" | "Low"> = [
    "High",
    "Medium",
    "Low",
  ];
  return Array.from({ length: 20 }, (_, i) => ({
    id: makeItemId(i),
    title: `Proposed task ${i + 1}`,
    description:
      i % 2 === 0 ? `Detailed notes for proposed task ${i + 1}.` : "",
    priority: priorities[i % 3],
    categoryId: i % 2 === 0 ? CAT_STUDY_ID : CAT_WORK_ID,
    projectId: i % 3 === 0 ? PROJ_IELTS_ID : null,
    startDate: i === 0 ? "2026-11-22T09:00:00.000Z" : null,
    dueDate:
      i < 5 ? `2026-11-${String(22 + i).padStart(2, "0")}T17:00:00.000Z` : null,
  }));
}

describe("TaskProposal Slide Deck & Compact List", () => {
  beforeEach(() => {
    vi.spyOn(categoryService, "getAllCategories").mockResolvedValue([
      { _id: CAT_WORK_ID, name: "Work" },
      { _id: CAT_STUDY_ID, name: "Study" },
    ] as never);
    vi.spyOn(projectService, "getAllProjects").mockResolvedValue([
      { _id: PROJ_IELTS_ID, name: "IELTS Prep", status: "active" },
    ] as never);
  });

  it("renders a single-task proposal as a compact row with expandable inline details and no slide chrome", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn().mockResolvedValue(undefined);
    const envelope = buildProposalEnvelope([
      {
        id: makeItemId(0),
        title: "Review essay structure",
        description: "Focus on Task 2 body paragraphs",
        priority: "High",
        categoryId: CAT_STUDY_ID,
        projectId: PROJ_IELTS_ID,
        startDate: null,
        dueDate: "2026-11-25T10:00:00.000Z",
      },
    ]);

    render(<TaskProposalSurface envelope={envelope} onAction={onAction} />);

    const row = await screen.findByRole("group", {
      name: "Review essay structure",
    });
    expect(within(row).getByText("Review essay structure")).toBeVisible();
    expect(within(row).getByText("IELTS Prep")).toBeVisible();
    expect(within(row).getByText("Study")).toBeVisible();
    expect(
      screen.queryByRole("textbox", { name: "Task 1 title" }),
    ).not.toBeInTheDocument();

    // Single-task hides slide nav, view switcher, and select-all
    expect(
      screen.queryByRole("button", { name: "Next task" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "List view" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", {
        name: /Select all tasks|Deselect all tasks/i,
      }),
    ).not.toBeInTheDocument();

    // Clicking Details expands inline fields without triggering any action
    const detailsBtn = within(row).getByRole("button", {
      name: "Details for Review essay structure",
    });
    expect(detailsBtn).toHaveAttribute("aria-expanded", "false");
    await user.click(detailsBtn);
    expect(detailsBtn).toHaveAttribute("aria-expanded", "true");

    const titleInput = within(row).getByLabelText("Task 1 title");
    await user.clear(titleInput);
    await user.type(titleInput, "Updated essay plan");

    // Collapsing and reopening preserves edited value without sending any request
    await user.click(detailsBtn);
    expect(detailsBtn).toHaveAttribute("aria-expanded", "false");
    expect(
      within(row).queryByLabelText("Task 1 title"),
    ).not.toBeInTheDocument();
    expect(within(row).getByText("Updated essay plan")).toBeVisible();

    await user.click(
      within(row).getByRole("button", {
        name: "Details for Updated essay plan",
      }),
    );
    expect(within(row).getByLabelText("Task 1 title")).toHaveValue(
      "Updated essay plan",
    );
    expect(onAction).not.toHaveBeenCalled();
  });

  it("renders all 20 tasks in an editable list without slide navigation, retains edits across collapse/reopen, and submits saved/confirmed payload", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn().mockResolvedValue(undefined);
    const items = makeTwentyItems();
    const envelope = buildProposalEnvelope(items);

    render(<TaskProposalSurface envelope={envelope} onAction={onAction} />);

    expect(
      screen.queryByRole("button", { name: "Next task" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Previous task" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Slide view" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("1 / 20")).not.toBeInTheDocument();

    // First and 20th rows are both directly reachable
    expect(await screen.findByText("Proposed task 1")).toBeVisible();
    expect(screen.getByText("Proposed task 20")).toBeVisible();

    const row = await screen.findByRole("group", { name: "Proposed task 2" });
    const details = within(row).getByRole("button", {
      name: "Details for Proposed task 2",
    });
    await user.click(details);
    await user.clear(within(row).getByLabelText("Task 2 title"));
    await user.type(
      within(row).getByLabelText("Task 2 title"),
      "Edited second task",
    );
    await user.click(
      within(row).getByRole("button", {
        name: "Details for Edited second task",
      }),
    );
    await user.click(
      within(row).getByRole("button", {
        name: "Details for Edited second task",
      }),
    );
    expect(within(row).getByLabelText("Task 2 title")).toHaveValue(
      "Edited second task",
    );
    expect(onAction).not.toHaveBeenCalled();

    // Save draft sends edited item with unchanged selection and revision
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "save",
        revision: envelope.proposal.revision,
        selectedItemIds: envelope.proposal.selectedItemIds,
        items: expect.arrayContaining([
          expect.objectContaining({
            id: items[1].id,
            title: "Edited second task",
          }),
        ]),
      }),
    );
  });

  it("supports bulk select-all / deselect-all with indeterminate state and live Confirm count", async () => {
    const user = userEvent.setup();
    const envelope = buildProposalEnvelope(makeTwentyItems());

    render(<TaskProposalSurface envelope={envelope} onAction={vi.fn()} />);

    await screen.findByText("Proposed task 1");
    expect(screen.getByRole("button", { name: "Confirm (20)" })).toBeEnabled();

    // Deselect all
    const selectAll = screen.getByRole("checkbox", {
      name: "Deselect all tasks",
    }) as HTMLInputElement;
    expect(selectAll.checked).toBe(true);
    expect(selectAll.indeterminate).toBe(false);

    await user.click(selectAll);
    expect(screen.getByRole("button", { name: "Confirm (0)" })).toBeDisabled();
    expect(screen.getByText("0/20")).toBeVisible();

    // Select single item -> select-all becomes indeterminate
    await user.click(
      screen.getByRole("checkbox", { name: "Select task: Proposed task 1" }),
    );
    const partialSelectAll = screen.getByRole("checkbox", {
      name: "Select all tasks",
    }) as HTMLInputElement;
    expect(partialSelectAll.indeterminate).toBe(true);
    expect(screen.getByRole("button", { name: "Confirm (1)" })).toBeEnabled();

    // Click indeterminate select-all -> selects all 20 again
    await user.click(partialSelectAll);
    expect(screen.getByRole("button", { name: "Confirm (20)" })).toBeEnabled();
    expect(screen.getByText("20/20")).toBeVisible();
  });

  it("toggles checkboxes and expands multiple row details independently in place", async () => {
    const user = userEvent.setup();
    const envelope = buildProposalEnvelope(makeTwentyItems());

    render(<TaskProposalSurface envelope={envelope} onAction={vi.fn()} />);
    await screen.findByText("Proposed task 1");

    // Unchecking task 3 stays in the full list
    await user.click(
      screen.getByRole("checkbox", { name: "Select task: Proposed task 3" }),
    );
    expect(screen.getByText("Proposed task 20")).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirm (19)" })).toBeEnabled();

    // Expanding row 12 reveals its fields directly in the list
    const row12 = screen.getByRole("group", { name: "Proposed task 12" });
    await user.click(
      within(row12).getByRole("button", {
        name: "Details for Proposed task 12",
      }),
    );
    expect(within(row12).getByLabelText("Task 12 title")).toHaveValue(
      "Proposed task 12",
    );
  });

  it("surfaces validation errors visibly on the row and expands the first invalid row when jumping to issue", async () => {
    const user = userEvent.setup();
    const items = makeTwentyItems();
    items[14].categoryId = "507f1f77bcf86cd799439099"; // invalid on Task 15
    const envelope = buildProposalEnvelope(items);

    render(<TaskProposalSurface envelope={envelope} onAction={vi.fn()} />);

    await screen.findByText("Proposed task 1");
    const row15 = screen.getByRole("group", { name: "Proposed task 15" });
    expect(
      within(row15).getByText("Category is no longer available. Choose again."),
    ).toBeVisible();

    const issueBtn = await screen.findByRole("button", {
      name: /Jump to first task with an issue/i,
    });
    expect(issueBtn).toHaveTextContent("1 issue");
    expect(screen.getByRole("button", { name: "Confirm (20)" })).toBeDisabled();

    await user.click(issueBtn);
    expect(within(row15).getByLabelText("Task 15 category")).toBeVisible();
  });

  it("renders terminal created state with one concise summary, clickable created links, and expandable original details", async () => {
    const user = userEvent.setup();
    const onOpenTask = vi.fn();
    const items = makeTwentyItems();
    const subset = items.slice(0, 2);
    const envelope = buildProposalEnvelope(items, {
      status: "created",
      selectedItemIds: subset.map((item) => item.id),
      createdTasks: subset.map((item, idx) => ({
        itemId: item.id,
        taskId: `created-task-${idx + 1}`,
        title: item.title,
      })),
    });

    render(<TaskProposalSurface envelope={envelope} onOpenTask={onOpenTask} />);

    expect(
      await screen.findByText("Created 2 of 20 proposed tasks."),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /Edit task/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: /Select all|Deselect all/i }),
    ).not.toBeInTheDocument();

    const createdList = screen.getByRole("list", { name: /Created/i });
    const openBtn = within(createdList).getByRole("button", {
      name: "Created: Proposed task 2",
    });
    await user.click(openBtn);
    expect(onOpenTask).toHaveBeenCalledWith("created-task-2");

    // Original proposed items are inside expandable details
    expect(
      screen.queryByRole("checkbox", { name: "Select task: Proposed task 1" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Details/i }));
    expect(
      screen.getByRole("checkbox", { name: "Select task: Proposed task 1" }),
    ).toBeDisabled();
  });
});
