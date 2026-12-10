import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TaskEditor from "../components/TaskEditor";
import {
  createDeferred,
  renderWithProviders,
  resetTestSession,
} from "./testSupport";
import { categoryService } from "@/shared/services/categoryService";
import { projectService } from "@/shared/services/projectService";
import { taskService } from "@/shared/services/taskService";
import type { Project } from "@/shared/types/domain";
vi.mock("@/shared/services/categoryService");
vi.mock("@/shared/services/projectService");
vi.mock("@/shared/services/taskService");
const project: Project = {
  _id: "project-new",
  name: "Launch",
  description: "",
  color: "#126b78",
  status: "active",
};
const category = {
  _id: "category-new",
  name: "Focus",
  description: "Deep work",
};
const saveTask = () => screen.getByRole("button", { name: "Create task" });
async function openTask() {
  const onCancel = vi.fn();
  renderWithProviders(<TaskEditor onSaved={vi.fn()} onCancel={onCancel} />);
  await waitFor(() => expect(saveTask()).toBeEnabled());
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Keep my task" },
  });
  return onCancel;
}
describe("TaskEditor inline references", () => {
  beforeEach(() => {
    resetTestSession();
    vi.resetAllMocks();
    vi.mocked(categoryService.getAllCategories).mockResolvedValue([]);
    vi.mocked(projectService.getAllProjects).mockResolvedValue([]);
    vi.mocked(categoryService.createCategory).mockResolvedValue(category);
    vi.mocked(projectService.createProject).mockResolvedValue(project);
    vi.mocked(taskService.createTask).mockResolvedValue({
      _id: "task-new",
    } as never);
  });
  it("creates and selects category/project without submitting or losing the task draft", async () => {
    await openTask();
    fireEvent.change(screen.getByLabelText("Start date"), {
      target: { value: "07/11/2026 09:30" },
    });
    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "__add_more__" },
    });
    let dialog = screen.getByRole("dialog", { name: "Create category" });
    fireEvent.change(within(dialog).getByLabelText(/Name/i), {
      target: { value: "  Focus  " },
    });
    fireEvent.change(within(dialog).getByLabelText("Description"), {
      target: { value: "Deep work" },
    });
    await userEvent.click(
      within(dialog).getByRole("button", {
        name: /^Add Category$/i,
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Category")).toHaveValue("category-new"),
    );
    expect(categoryService.createCategory).toHaveBeenCalledWith({
      name: "Focus",
      description: "Deep work",
    });
    expect(taskService.createTask).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Project"), {
      target: { value: "__add_more__" },
    });
    dialog = screen.getByRole("dialog", { name: "Create project" });
    fireEvent.change(within(dialog).getByLabelText(/Name/i), {
      target: { value: "Launch" },
    });
    await userEvent.click(
      within(dialog).getByRole("button", {
        name: /^Add Project$/i,
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Project")).toHaveValue("project-new"),
    );
    expect(screen.getByLabelText("Title")).toHaveValue("Keep my task");
    expect(screen.getByLabelText("Start date")).toHaveValue("07/11/2026 09:30");
    await userEvent.click(saveTask());
    await waitFor(() =>
      expect(taskService.createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Keep my task",
          categoryId: "category-new",
          projectId: "project-new",
          startDate: expect.stringMatching(/^2026-11-07T09:30:00/),
        }),
      ),
    );
  });
  it("Escape discards only the child after confirmation and retains incomplete task date text", async () => {
    const onCancel = await openTask();
    const date = screen.getByLabelText("Start date");
    fireEvent.focus(date);
    fireEvent.change(date, { target: { value: "unfinished date" } });
    fireEvent.blur(date);
    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "__add_more__" },
    });
    fireEvent.change(screen.getByLabelText(/Name/i), {
      target: { value: "Unsaved" },
    });
    await userEvent.keyboard("{Escape}");
    const child = screen.getByRole("dialog", { name: "Create category" });
    await userEvent.click(
      within(child).getByRole("button", { name: "Discard changes" }),
    );
    expect(screen.getByLabelText("Title")).toHaveValue("Keep my task");
    expect(screen.getByLabelText("Start date")).toHaveValue("unfinished date");
    expect(screen.getByLabelText("Category")).toHaveValue("");
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Category")).toHaveFocus();
  });
  it("retains reference fields after API failure and retries", async () => {
    vi.mocked(categoryService.createCategory).mockRejectedValueOnce(
      new Error("Offline"),
    );
    await openTask();
    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "__add_more__" },
    });
    const child = screen.getByRole("dialog", { name: "Create category" });
    fireEvent.change(within(child).getByLabelText(/Name/i), {
      target: { value: "Focus" },
    });
    await userEvent.click(
      within(child).getByRole("button", {
        name: /^Add Category$/i,
      }),
    );
    await within(child).findByRole("alert");
    expect(within(child).getByLabelText(/Name/i)).toHaveValue("Focus");
    await userEvent.click(
      within(child).getByRole("button", {
        name: /^Add Category$/i,
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Category")).toHaveValue("category-new"),
    );
    expect(categoryService.createCategory).toHaveBeenCalledTimes(2);
  });
  it("blocks every child dismissal and duplicate submission during a pending create", async () => {
    const deferred = createDeferred<Project>();
    vi.mocked(projectService.createProject).mockReturnValue(deferred.promise);
    const onCancel = await openTask();
    fireEvent.change(screen.getByLabelText("Project"), {
      target: { value: "__add_more__" },
    });
    const child = screen.getByRole("dialog", { name: "Create project" });
    fireEvent.change(within(child).getByLabelText(/Name/i), {
      target: { value: "Launch" },
    });
    await userEvent.dblClick(
      within(child).getByRole("button", {
        name: /^Add Project$/i,
      }),
    );
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(child).getByRole("button", { name: "Close" }));
    expect(
      within(child).getByRole("button", { name: "Cancel" }),
    ).toBeDisabled();
    expect(child).toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();
    expect(projectService.createProject).toHaveBeenCalledOnce();
    deferred.resolve(project);
    await waitFor(() =>
      expect(screen.getByLabelText("Project")).toHaveValue("project-new"),
    );
  });
  it("rejects whitespace reference names without a network write", async () => {
    await openTask();
    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "__add_more__" },
    });
    const child = screen.getByRole("dialog", { name: "Create category" });
    fireEvent.change(within(child).getByLabelText(/Name/i), {
      target: { value: "   " },
    });
    await userEvent.click(
      within(child).getByRole("button", {
        name: /^Add Category$/i,
      }),
    );
    expect(within(child).getByRole("alert")).toBeVisible();
    expect(categoryService.createCategory).not.toHaveBeenCalled();
  });
  it("prefills the active project when creating a task", async () => {
    vi.mocked(projectService.getAllProjects).mockResolvedValue([
      project,
    ] as never);
    renderWithProviders(
      <TaskEditor
        initialProjectId="project-new"
        onSaved={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    await waitFor(() => expect(saveTask()).toBeEnabled());
    expect(screen.getByLabelText("Project")).toHaveValue("project-new");
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "In project" },
    });
    await userEvent.click(saveTask());
    await waitFor(() =>
      expect(taskService.createTask).toHaveBeenCalledWith(
        expect.objectContaining({ projectId: "project-new" }),
      ),
    );
  });
});
