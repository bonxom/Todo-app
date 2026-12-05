import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MockAdapter from "axios-mock-adapter";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import axiosInstance from "@/shared/services/httpClient";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import { useAuthStore } from "@/stores/useAuthStore";
import { WorkspaceSurfaceMessage } from "../WorkspaceSurfaceMessage";

const id = "0123456789abcdef01234567";
const projectId = "1123456789abcdef01234567";
const categoryId = "2123456789abcdef01234567";
const task = {
  id,
  title: "Plan launch",
  status: "in-progress",
  priority: "Medium",
  description: "",
  startDate: null,
  dueDate: null,
  projectId: null,
  categoryId: null,
  updatedAt: "2026-11-29T01:00:00.000Z",
};
const base = {
  resource: "tasks",
  title: "Launch work",
  rows: [task],
  projects: [{ id: projectId, name: "Launch" }],
  categories: [{ id: categoryId, name: "Work" }],
  state: "ready",
};
function envelope(workspace: unknown = base): UiSurfaceEnvelope {
  return {
    text: "Launch work fallback",
    a2ui: {
      protocolVersion: "v0.9",
      catalogId: "urn:orbit:a2ui:workspace:v1",
      surfaceId: "77777777-7777-4777-8777-777777777777",
      messages: [
        {
          updateDataModel: {
            surfaceId: "77777777-7777-4777-8777-777777777777",
            path: "/",
            value: { workspace },
          },
        },
      ],
    },
  };
}
function mount(surface = envelope()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const rendered = render(
    <QueryClientProvider client={client}>
      <WorkspaceSurfaceMessage
        surface={surface}
        conversationId="conv"
        turnId="turn"
      />
    </QueryClientProvider>,
  );
  return { ...rendered, client };
}
let http: MockAdapter;
beforeEach(() => {
  http = new MockAdapter(axiosInstance);
  useAuthStore.setState({ sessionRevision: 1 });
});
afterEach(() => http.restore());

describe("workspace result actions", () => {
  it("leaves read results in the agent's Markdown without a replacement result grid", () => {
    mount();
    expect(screen.getByText("Launch work fallback")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(http.history.post).toHaveLength(0);
  });
  it("edits only preview data, preserves reference wiring, and applies once", async () => {
    const commands = [
      {
        key: "project",
        action: "project.create",
        data: { name: "Launch", color: "#123456" },
      },
      {
        key: "task",
        action: "task.create",
        data: { title: "Plan", projectId: "$project", priority: "Medium" },
      },
    ];
    http.onPost(/workspace-actions$/).reply(200, {
      workspace: {
        ...base,
        resource: "changes",
        rows: [],
        commands,
        state: "applied",
      },
    });
    const user = userEvent.setup();
    mount(envelope({ ...base, resource: "changes", rows: [], commands }));
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    expect(screen.getByLabelText("Name: project")).toBeInTheDocument();
    expect(screen.queryByLabelText("Title: task")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next step" }));
    const title = screen.getByLabelText("Title: task");
    await user.clear(title);
    await user.type(title, "Launch today");
    expect(http.history.post).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Apply changes" }));
    await waitFor(() => expect(http.history.post).toHaveLength(1));
    expect(JSON.parse(http.history.post[0].data).commands[1]).toEqual({
      key: "task",
      action: "task.create",
      data: {
        title: "Launch today",
        projectId: "$project",
        priority: "Medium",
      },
    });
    expect(
      screen.getByRole("button", { name: "Apply changes" }),
    ).toBeDisabled();
  });
  it("freezes an uncertain Apply and retries the exact body while retaining edits", async () => {
    const commands = [
      { key: "task", action: "task.create", data: { title: "Plan" } },
    ];
    http.onPost(/workspace-actions$/).timeoutOnce();
    http.onPost(/workspace-actions$/).reply(200, {
      workspace: {
        ...base,
        resource: "changes",
        rows: [],
        commands,
        state: "applied",
      },
    });
    const user = userEvent.setup();
    mount(envelope({ ...base, resource: "changes", rows: [], commands }));
    const input = screen.getByLabelText("Title: task");
    await user.clear(input);
    await user.type(input, "Uncertain title");
    await user.click(screen.getByRole("button", { name: "Apply changes" }));
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(input).toHaveValue("Uncertain title");
    expect(input).toBeDisabled();
    const first = http.history.post[0].data;
    await user.click(retry);
    await waitFor(() => expect(http.history.post).toHaveLength(2));
    expect(http.history.post[1].data).toBe(first);
    expect(await screen.findByText("Changes applied.")).toBeInTheDocument();
  });
  it("ignores delayed Apply responses after an account change", async () => {
    let resolve!: (value: [number, unknown]) => void;
    const commands = [
      { key: "task", action: "task.create", data: { title: "Plan" } },
    ];
    http.onPost(/workspace-actions$/).reply(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const user = userEvent.setup();
    const { client } = mount(
      envelope({ ...base, resource: "changes", rows: [], commands }),
    );
    client.setQueryData(["tasks"], "account B cache");
    await user.click(screen.getByRole("button", { name: "Apply changes" }));
    act(() => useAuthStore.setState({ sessionRevision: 2 }));
    await act(async () =>
      resolve([
        200,
        {
          workspace: {
            ...base,
            resource: "changes",
            title: "Old account response",
            rows: [],
            commands,
            state: "applied",
          },
        },
      ]),
    );
    expect(screen.queryByText("Old account response")).not.toBeInTheDocument();
    expect(client.getQueryState(["tasks"])?.isInvalidated).toBe(false);
  });
  it("keeps typing and IME Enter local while protecting only typed identity references", async () => {
    const commands = [
      { key: "project", action: "project.create", data: { name: "Launch" } },
      {
        key: "task",
        action: "task.create",
        data: { title: "$project budget", projectId: "$project" },
      },
    ];
    const user = userEvent.setup();
    mount(envelope({ ...base, resource: "changes", rows: [], commands }));
    await user.click(screen.getByRole("button", { name: "Next step" }));
    const title = screen.getByLabelText("Title: task");
    expect(title).toBeEnabled();
    expect(
      screen.getByRole("group", { name: "Project: task" }),
    ).toHaveTextContent("Launch");
    expect(
      screen.queryByRole("textbox", { name: "Project: task" }),
    ).not.toBeInTheDocument();
    await user.clear(title);
    fireEvent.compositionStart(title);
    fireEvent.change(title, { target: { value: "日本語" } });
    fireEvent.keyDown(title, { key: "Enter", isComposing: true });
    fireEvent.compositionEnd(title);
    await user.keyboard("{Enter}");
    expect(title).toHaveValue("日本語");
    expect(http.history.post).toHaveLength(0);
  });
  it("preserves edits and displays a definite server validation error", async () => {
    const commands = [
      { key: "task", action: "task.create", data: { title: "Plan" } },
    ];
    http
      .onPost(/workspace-actions$/)
      .reply(422, { message: "Choose a different title" });
    const user = userEvent.setup();
    mount(envelope({ ...base, resource: "changes", rows: [], commands }));
    const title = screen.getByLabelText("Title: task");
    await user.clear(title);
    await user.type(title, "Draft title");
    await user.click(screen.getByRole("button", { name: "Apply changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Choose a different title",
    );
    expect(title).toHaveValue("Draft title");
    expect(title).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Retry" }),
    ).not.toBeInTheDocument();
  });
  it("identifies update and delete targets by server-owned names", () => {
    const commands = [{ key: "task", action: "task.delete", id }];
    mount(
      envelope({
        ...base,
        resource: "changes",
        rows: [],
        commands,
        targets: { task: "Plan launch" },
      }),
    );
    expect(screen.getByText("Plan launch")).toBeInTheDocument();
    expect(screen.queryByText(id)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Apply changes" }),
    ).toBeInTheDocument();
  });
  it("shows edited names for linked entities and targets without exposing internal keys", async () => {
    const commands = [
      { key: "project", action: "project.create", data: { name: "Launch" } },
      { key: "category", action: "category.create", data: { name: "Work" } },
      {
        key: "task",
        action: "task.create",
        data: { title: "Plan", projectId: "$project", categoryId: "$category" },
      },
      {
        key: "update",
        action: "task.update",
        id: "$task",
        changes: { priority: "High" },
      },
    ];
    const user = userEvent.setup();
    mount(envelope({ ...base, resource: "changes", rows: [], commands }));
    const name = screen.getByLabelText("Name: project");
    await user.clear(name);
    await user.type(name, "Mission launch");
    await user.click(screen.getByRole("button", { name: "Go to step 3" }));
    const title = screen.getByLabelText("Title: task");
    await user.clear(title);
    await user.type(title, "Plan the mission");
    expect(
      screen.getByRole("group", { name: "Project: task" }),
    ).toHaveTextContent("Mission launch");
    expect(
      screen.getByRole("group", { name: "Category: task" }),
    ).toHaveTextContent("Work");
    expect(screen.queryByDisplayValue("$project")).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("$category")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Plan the mission")).toBeInTheDocument();
    expect(screen.queryByText("$task")).not.toBeInTheDocument();
    expect(http.history.post).toHaveLength(0);
  });
  it("describes an interrupted preview with zero committed steps without claiming success", () => {
    const commands = [
      { key: "task", action: "task.create", data: { title: "Plan" } },
    ];
    mount(
      envelope({
        ...base,
        resource: "changes",
        rows: [],
        commands,
        state: "partial",
        result: { outcome: "partial", results: [] },
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Changes are incomplete.",
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Changes are incomplete. Retry to check and continue.",
    );
    expect(
      screen.queryByText(/Some changes were applied/),
    ).not.toBeInTheDocument();
  });
  it("cancels a preview without executing its commands", async () => {
    const commands = [
      { key: "category", action: "category.create", data: { name: "Work" } },
    ];
    http.onPost(/workspace-actions$/).reply(200, {
      workspace: {
        ...base,
        resource: "changes",
        rows: [],
        commands,
        state: "cancelled",
      },
    });
    const user = userEvent.setup();
    mount(envelope({ ...base, resource: "changes", rows: [], commands }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByText("Changes cancelled.")).toBeInTheDocument();
    expect(JSON.parse(http.history.post[0].data)).toMatchObject({
      action: "cancel",
    });
    expect(JSON.parse(http.history.post[0].data).commands).toBeUndefined();
    expect(
      screen.getByRole("button", { name: "Apply changes" }),
    ).toBeDisabled();
  });
  it("shows partial failure details and retries the same request", async () => {
    const commands = [
      { key: "category", action: "category.create", data: { name: "Work" } },
    ];
    http.onPost(/workspace-actions$/).reply(200, {
      workspace: {
        ...base,
        resource: "changes",
        rows: [],
        commands,
        state: "partial",
      },
      result: {
        outcome: "partial",
        results: [],
        failed: {
          key: "category",
          code: "CONFLICT",
          message: "Category name already exists",
        },
      },
    });
    const user = userEvent.setup();
    mount(envelope({ ...base, resource: "changes", rows: [], commands }));
    await user.click(screen.getByRole("button", { name: "Apply changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Category name already exists",
    );
    const first = http.history.post[0].data;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(http.history.post).toHaveLength(2));
    expect(http.history.post[1].data).toBe(first);
  });
  it("keeps a reloaded partial preview frozen and resumes its exact Apply request", async () => {
    const commands = [
      { key: "task", action: "task.create", data: { title: "Plan" } },
    ];
    const result = {
      outcome: "partial",
      results: [],
      failed: {
        key: "task",
        code: "CONFLICT",
        message: "Task could not be created",
      },
    };
    const partial = {
      ...base,
      resource: "changes",
      rows: [],
      commands,
      state: "partial",
      result,
    };
    http
      .onPost(/workspace-actions$/)
      .reply(200, { workspace: partial, result });
    const user = userEvent.setup();
    const original = mount(
      envelope({ ...base, resource: "changes", rows: [], commands }),
    );
    await user.click(screen.getByRole("button", { name: "Apply changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Task could not be created",
    );
    const first = http.history.post[0].data;
    expect(screen.getByLabelText("Title: task")).toBeDisabled();
    original.unmount();
    mount(envelope(partial));
    expect(screen.getByLabelText("Title: task")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Apply changes" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(http.history.post).toHaveLength(2));
    expect(http.history.post[1].data).toBe(first);
  });
  it("falls back to text for malformed root data", () => {
    mount(envelope({ ...base, rows: [{ ...task, id: "bad" }] }));
    expect(screen.getByText("Launch work fallback")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("supports touch swipe between slides and switches to compact list view", async () => {
    const commands = [
      { key: "c1", action: "category.create", data: { name: "Thực tập" } },
      {
        key: "c2",
        action: "category.create",
        data: { name: "Đồ án / Đề tài" },
      },
      { key: "c3", action: "category.create", data: { name: "Sức khỏe" } },
    ];
    const user = userEvent.setup();
    const { container } = mount(
      envelope({ ...base, resource: "changes", rows: [], commands }),
    );
    expect(screen.getByText("1 / 3")).toBeInTheDocument();
    const card = container.querySelector(
      '[data-workspace-slide-card="c1"]',
    ) as HTMLElement;
    expect(card).toBeTruthy();

    // Swipe left -> advances to step 2
    fireEvent.touchStart(card, {
      touches: [{ clientX: 240, clientY: 120 }],
    });
    fireEvent.touchEnd(card, {
      changedTouches: [{ clientX: 120, clientY: 125 }],
    });
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    expect(screen.getByLabelText("Name: c2")).toHaveValue("Đồ án / Đề tài");

    // Swipe right -> goes back to step 1
    const card2 = container.querySelector(
      '[data-workspace-slide-card="c2"]',
    ) as HTMLElement;
    fireEvent.touchStart(card2, {
      touches: [{ clientX: 100, clientY: 120 }],
    });
    fireEvent.touchEnd(card2, {
      changedTouches: [{ clientX: 210, clientY: 118 }],
    });
    expect(screen.getByText("1 / 3")).toBeInTheDocument();

    // Switch to compact list view and jump directly to step 3
    await user.click(screen.getByRole("button", { name: "List view" }));
    expect(screen.queryByLabelText("Name: c1")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Sức khỏe/ }));
    expect(screen.getByText("3 / 3")).toBeInTheDocument();
    expect(screen.getByLabelText("Name: c3")).toHaveValue("Sức khỏe");
  });
});
