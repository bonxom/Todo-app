import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import formFixture from "@/test/fixtures/a2ui-forms-v09.json";
import MockAdapter from "axios-mock-adapter";
import { afterEach, describe, expect, it } from "vitest";
import axiosInstance from "@/shared/services/httpClient";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import { FormSurfaceMessage } from "../FormSurfaceMessage";
const surfaceId = "99999999-9999-4999-8999-999999999999";
const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const http = new MockAdapter(axiosInstance);
afterEach(() => http.reset());
describe("historical preview-only surfaces", () => {
  it("shows Markdown directly without filter controls or a hidden query", async () => {
    const surface: UiSurfaceEnvelope = {
      text: "Launch today",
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
                  children: ["search", "status", "limit", "find"],
                },
                {
                  id: "search",
                  component: "Input",
                  label: "Search tasks",
                  formKey: "find",
                  fieldKey: "q",
                },
                {
                  id: "status",
                  component: "Select",
                  label: "Task status",
                  formKey: "find",
                  fieldKey: "status",
                  options: [{ value: "pending", label: "Pending" }],
                },
                {
                  id: "limit",
                  component: "Slider",
                  label: "Result limit",
                  formKey: "find",
                  fieldKey: "limit",
                  min: 1,
                  max: 50,
                },
                {
                  id: "find",
                  component: "Button",
                  label: "Find tasks",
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
                forms: {
                  find: {
                    values: { q: "launch", status: "pending", limit: 10 },
                  },
                },
                formState: { find: { dirty: false, errors: {} } },
                actionState: { runFind: { status: "ready", disabled: false } },
                results: { matches: [] },
              },
            },
          },
        ],
      },
    };
    http.onPost(/\/actions$/).reply((config) => {
      const body = JSON.parse(config.data);
      return [
        200,
        {
          requestId: body.requestId,
          actionId,
          outcome: "succeeded",
          kind: "tasks.preview",
          resultKey: "matches",
          rows: [
            {
              id: "0123456789abcdef01234567",
              title: "Launch today",
              status: "pending",
              priority: "High",
            },
          ],
          pageInfo: { pageNo: 1, pageSize: 10, totalCount: 1, totalPage: 1 },
        },
      ];
    });
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <FormSurfaceMessage
          surface={surface}
          location={{ conversationId: "conv", turnId: "turn", surfaceId }}
          bindings={[
            {
              id: actionId,
              key: "runFind",
              name: "tasks.preview",
              formKey: "find",
              resultKey: "matches",
            },
          ]}
        />
      </QueryClientProvider>,
    );
    expect(screen.queryByLabelText("Search tasks")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Task status")).not.toBeInTheDocument();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    expect(await screen.findByText("Launch today")).toBeInTheDocument();
    expect(http.history.post).toHaveLength(0);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
  it("removes preview controls from mixed surfaces while genuine task editing still saves", async () => {
    const surface = structuredClone(formFixture.envelope) as UiSurfaceEnvelope;
    const componentMessage = surface.a2ui.messages[1] as {
      updateComponents: { components: Record<string, unknown>[] };
    };
    const components = componentMessage.updateComponents.components;
    (components[0].children as string[]).push("findSection");
    components.push(
      {
        id: "findSection",
        component: "Column",
        gap: "sm",
        children: ["search", "status", "limit", "find", "matches"],
      },
      {
        id: "search",
        component: "Input",
        label: "Search tasks",
        formKey: "find",
        fieldKey: "q",
        purpose: "tasks.preview",
        fieldRole: "search",
        value: { path: "/forms/find/values/q" },
        error: { path: "/formState/find/errors/q" },
        rules: { maxLength: 200 },
      },
      {
        id: "status",
        component: "Select",
        label: "Task status",
        formKey: "find",
        fieldKey: "status",
        purpose: "tasks.preview",
        fieldRole: "status",
        value: { path: "/forms/find/values/status" },
        error: { path: "/formState/find/errors/status" },
        options: [{ value: "pending", label: "Pending" }],
      },
      {
        id: "limit",
        component: "Slider",
        label: "Result limit",
        formKey: "find",
        fieldKey: "limit",
        purpose: "tasks.preview",
        fieldRole: "limit",
        value: { path: "/forms/find/values/limit" },
        error: { path: "/formState/find/errors/limit" },
        min: 1,
        max: 50,
        step: 1,
      },
      {
        id: "find",
        component: "Button",
        label: "Find tasks",
        action: {
          event: { name: "dispatch", context: { actionId, formKey: "find" } },
        },
        actionState: { path: "/actionState/runFind" },
      },
      {
        id: "matches",
        component: "Table",
        columns: [{ key: "title", label: "Task" }],
        rows: { path: "/results/matches" },
      },
    );
    const dataMessage = surface.a2ui.messages[2] as {
      updateDataModel: {
        value: {
          forms: Record<string, unknown>;
          formState: Record<string, unknown>;
          actionState: Record<string, unknown>;
          results: Record<string, unknown>;
        };
      };
    };
    const data = dataMessage.updateDataModel.value;
    data.forms.find = { values: { q: "launch", status: "pending", limit: 10 } };
    data.formState.find = { dirty: false, errors: {} };
    data.actionState.runFind = { status: "ready", disabled: false };
    data.results.matches = [
      {
        id: "0123456789abcdef01234567",
        title: "Preview-only record",
        status: "pending",
        priority: "High",
      },
    ];
    http.onPost(/\/actions$/).reply((config) => {
      const body = JSON.parse(config.data);
      return [
        200,
        {
          requestId: body.requestId,
          actionId: body.actionId,
          outcome: "succeeded",
          kind: "task.update",
          updatedAt: "2026-11-29T03:00:00.000Z",
          task: {
            id: formFixture.taskId,
            title: body.values.taskTitle,
            description: "",
            priority: "Medium",
            status: "in-progress",
            projectId: null,
            categoryId: null,
            startDate: null,
            dueDate: null,
            completedAt: null,
            createdAt: "2026-11-28T01:00:00.000Z",
            updatedAt: "2026-11-29T03:00:00.000Z",
          },
        },
      ];
    });
    const user = userEvent.setup();
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <FormSurfaceMessage
          surface={surface}
          location={{
            conversationId: "conv",
            turnId: "turn",
            surfaceId: surface.a2ui.surfaceId,
          }}
          bindings={
            [
              ...formFixture.stored.actionBindings,
              {
                id: actionId,
                key: "runFind",
                name: "tasks.preview",
                formKey: "find",
                resultKey: "matches",
              },
            ] as import("@/shared/types/A2UI/uiForm").FormActionBinding[]
          }
        />
      </QueryClientProvider>,
    );
    const title = await screen.findByLabelText("Task title");
    expect(screen.queryByLabelText("Search tasks")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Task status")).not.toBeInTheDocument();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Find tasks" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("Preview-only record")).not.toBeInTheDocument();
    expect(http.history.post).toHaveLength(0);
    await user.clear(title);
    await user.type(title, "Keep editing");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(http.history.post).toHaveLength(1));
    expect(JSON.parse(http.history.post[0].data).actionId).toBe(
      formFixture.actionId,
    );
    expect(title).toHaveValue("Keep editing");
  });
});
