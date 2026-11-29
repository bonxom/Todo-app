import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { A2uiMessageSchema, MessageProcessor } from "@a2ui/web_core/v0_9";
import { A2uiHost } from "../A2uiHost";
import type { SurfacePayload } from "../catalogRegistry";
import { createFormRegistry, formRegistry } from "../formCatalog";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import formFixture from "@/test/fixtures/a2ui-forms-v09.json";

const cloneFormPayload = (): SurfacePayload =>
  structuredClone(
    (formFixture.envelope as UiSurfaceEnvelope).a2ui,
  ) as SurfacePayload;

describe("formProtocol & formComponents", () => {
  it("conforms to A2UI v0.9, renders accessible Input and Select controls, and emits changes without submitting", async () => {
    const user = userEvent.setup();
    const payload = cloneFormPayload();
    for (const message of payload.messages) {
      expect(A2uiMessageSchema.safeParse(message).success).toBe(true);
    }

    const processor = formRegistry.createProcessor(payload, vi.fn());
    expect(processor).toBeInstanceOf(MessageProcessor);
    processor.dispose();

    const onFieldChange = vi.fn();
    const onAction = vi.fn().mockResolvedValue(undefined);
    const registry = createFormRegistry({ onFieldChange });

    const { rerender } = render(
      <A2uiHost
        payload={payload}
        registry={registry}
        onAction={onAction}
        fallback={<div data-testid="fallback">Fallback rendered</div>}
      />,
    );

    const titleInput = await screen.findByLabelText("Task title");
    const prioritySelect = screen.getByLabelText("Priority");
    const saveButton = screen.getByRole("button", { name: "Save changes" });

    expect(titleInput).toHaveValue("Original");
    expect(prioritySelect).toHaveValue("Medium");
    expect(saveButton).toBeDisabled();

    await user.clear(titleInput);
    await user.type(titleInput, "Updated title");
    expect(onFieldChange).toHaveBeenCalled();
    expect(onAction).not.toHaveBeenCalled();

    // Error state & dirty ready state via dataPatches
    rerender(
      <A2uiHost
        payload={payload}
        registry={registry}
        dataPatches={{
          "/formState/edit/errors/taskTitle": "Title is required",
          "/actionState/saveEdit": { status: "ready", disabled: false },
        }}
        onAction={onAction}
        fallback={<div data-testid="fallback">Fallback rendered</div>}
      />,
    );

    expect(titleInput).toHaveAttribute("aria-invalid", "true");
    const errNode = screen.getByText("Title is required");
    expect(titleInput).toHaveAttribute("aria-describedby", errNode.id);

    expect(saveButton).toBeEnabled();
    await user.click(saveButton);
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "dispatch",
        surfaceId: payload.surfaceId,
        context: {
          actionId: formFixture.actionId,
          formKey: "edit",
        },
      }),
    );
  });

  it("renders accessible Slider with visible numeric output and supports /results/ Table binding", async () => {
    const surfaceId = "99999999-9999-4999-8999-999999999999";
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const previewPayload: SurfacePayload = {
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
                gap: "sm",
                children: ["limitSlider", "findBtn", "tbl"],
              },
              {
                id: "limitSlider",
                component: "Slider",
                label: "Max results",
                formKey: "find",
                fieldKey: "lim",
                purpose: "tasks.preview",
                fieldRole: "limit",
                value: { path: "/forms/find/values/lim" },
                error: { path: "/formState/find/errors/lim" },
                min: 1,
                max: 50,
                step: 1,
              },
              {
                id: "findBtn",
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
              {
                id: "tbl",
                component: "Table",
                columns: [
                  { key: "title", label: "Title" },
                  { key: "status", label: "Status" },
                  { key: "priority", label: "Priority" },
                ],
                rows: { path: "/results/matches" },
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
              forms: { find: { values: { lim: 10 } } },
              formState: { find: { dirty: false, errors: {} } },
              actionState: { runFind: { status: "ready", disabled: false } },
              results: {
                matches: [
                  {
                    id: "0123456789abcdef01234567",
                    title: "Matched Task",
                    status: "pending",
                    priority: "High",
                  },
                ],
              },
            },
          },
        },
      ],
    };

    const onFieldChange = vi.fn();
    const registry = createFormRegistry({ onFieldChange });
    render(
      <A2uiHost
        payload={previewPayload}
        registry={registry}
        onAction={vi.fn()}
        fallback={<div data-testid="fallback">Fallback rendered</div>}
      />,
    );

    const slider = await screen.findByLabelText("Max results");
    expect(slider).toHaveAttribute("type", "range");
    expect(screen.getByText("10")).toBeInTheDocument();
    expect(screen.getByText("Matched Task")).toBeInTheDocument();

    fireEvent.change(slider, { target: { value: "25" } });
    expect(onFieldChange).toHaveBeenCalledWith("find", "lim", 25);
  });

  it("rejects invalid paths or disallowed control schemas and renders fallback", async () => {
    const bad = cloneFormPayload();
    (
      bad.messages[1].updateComponents as {
        components: Record<string, unknown>[];
      }
    ).components[1] = {
      id: "titleInput",
      component: "Input",
      label: "Task title",
      formKey: "edit",
      fieldKey: "taskTitle",
      purpose: "task.edit",
      fieldRole: "title",
      value: { path: "/hacked/path" },
      error: { path: "/formState/edit/errors/taskTitle" },
      rules: { required: true, minLength: 1, maxLength: 200 },
    };

    expect(() => formRegistry.createProcessor(bad, vi.fn())).toThrow();
    render(
      <A2uiHost
        payload={bad}
        registry={formRegistry}
        onAction={vi.fn()}
        fallback={<div data-testid="fallback">Fallback rendered</div>}
      />,
    );
    expect(await screen.findByTestId("fallback")).toBeInTheDocument();
  });

  it("defers onFieldChange during IME composition until compositionEnd", async () => {
    const payload = cloneFormPayload();
    const onFieldChange = vi.fn();
    const registry = createFormRegistry({ onFieldChange });
    render(
      <A2uiHost
        payload={payload}
        registry={registry}
        onAction={vi.fn()}
        fallback={<div data-testid="fallback">Fallback rendered</div>}
      />,
    );

    const titleInput = await screen.findByLabelText("Task title");
    fireEvent.compositionStart(titleInput);
    fireEvent.change(titleInput, { target: { value: "Công" } });
    expect(onFieldChange).not.toHaveBeenCalled();

    fireEvent.compositionEnd(titleInput, { target: { value: "Công việc" } });
    expect(onFieldChange).toHaveBeenCalledWith(
      "edit",
      "taskTitle",
      "Công việc",
    );
  });
});
