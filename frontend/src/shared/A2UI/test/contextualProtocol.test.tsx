import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { A2uiMessageSchema, MessageProcessor } from "@a2ui/web_core/v0_9";
import { A2uiHost } from "../A2uiHost";
import type { SurfacePayload } from "../catalogRegistry";
import {
  contextualFormRegistry,
  createContextualFormRegistry,
} from "../formCatalog";
import {
  parseContextualActionResolution,
  parseContextualActionResult,
  validateContextualPayload,
} from "../contextualSchema";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import fixture from "@/test/fixtures/a2ui-contextual-v3.json";

const cloneDueDatePayload = (): SurfacePayload =>
  structuredClone(
    (fixture.compiledEnvelopes.dueDateOnly as UiSurfaceEnvelope).a2ui,
  ) as SurfacePayload;

const cloneDeletePayload = (): SurfacePayload =>
  structuredClone(
    (fixture.compiledEnvelopes.fixedProjectDelete as UiSurfaceEnvelope).a2ui,
  ) as SurfacePayload;

describe("contextualProtocol & v3 real catalog controls", () => {
  it("validates compiled dueDate-only and fixed project.delete v0.9 payloads", () => {
    for (const payload of [cloneDueDatePayload(), cloneDeletePayload()]) {
      for (const message of payload.messages) {
        expect(A2uiMessageSchema.safeParse(message).success).toBe(true);
      }
      expect(() => validateContextualPayload(payload)).not.toThrow();
      const processor = contextualFormRegistry.createProcessor(
        payload,
        vi.fn(),
      );
      expect(processor).toBeInstanceOf(MessageProcessor);
      processor.dispose();
    }
  });

  it("renders dueDate-only v3 surface through A2uiHost with Clear date, timezone hint, strict validity, and explicit submit only", async () => {
    const user = userEvent.setup();
    const payload = cloneDueDatePayload();
    const onFieldChange = vi.fn();
    const onFieldValidityChange = vi.fn();
    const onAction = vi.fn().mockResolvedValue(undefined);
    const registry = createContextualFormRegistry({
      onFieldChange,
      onFieldValidityChange,
    });

    const { rerender } = render(
      <A2uiHost
        payload={payload}
        registry={registry}
        onAction={onAction}
        fallback={<div data-testid="fallback">Fallback</div>}
      />,
    );

    const dueInput = await screen.findByLabelText("Due date");
    const clearBtn = screen.getByRole("button", { name: /Clear date/i });
    const saveBtn = screen.getByRole("button", { name: "Save deadline" });

    // Untouched rendering must NOT fire onFieldChange (preserves seconds/offset)
    expect(onFieldChange).not.toHaveBeenCalled();
    expect(saveBtn).toBeDisabled();
    expect(screen.getByText(/Local time:/i)).toBeInTheDocument();

    // Pressing Enter inside date input dispatches NO write
    fireEvent.keyDown(dueInput, { key: "Enter" });
    expect(onAction).not.toHaveBeenCalled();

    // Impossible date reports invalid and does NOT call onFieldChange
    fireEvent.focus(dueInput);
    fireEvent.change(dueInput, { target: { value: "02/31/2026 09:00" } });
    fireEvent.blur(dueInput);
    expect(onFieldValidityChange).toHaveBeenLastCalledWith(
      "schedule",
      "deadline",
      false,
    );
    expect(onFieldChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();

    // Clicking Clear date emits explicit null without submitting
    await user.click(clearBtn);
    expect(onFieldValidityChange).toHaveBeenLastCalledWith(
      "schedule",
      "deadline",
      true,
    );
    expect(onFieldChange).toHaveBeenLastCalledWith(
      "schedule",
      "deadline",
      null,
    );
    expect(onAction).not.toHaveBeenCalled();

    // Explicit Save click dispatches once when enabled
    rerender(
      <A2uiHost
        payload={payload}
        registry={registry}
        dataPatches={{
          "/actionState/saveDeadline": { status: "ready", disabled: false },
        }}
        onAction={onAction}
        fallback={<div data-testid="fallback">Fallback</div>}
      />,
    );
    await user.click(saveBtn);
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "dispatch",
        surfaceId: payload.surfaceId,
        context: {
          actionId: fixture.actionIds.saveDeadline,
          formKey: "schedule",
        },
      }),
    );
  });

  it("renders Textarea, RadioGroup, Select (nullable + truncated), and ColorInput through A2uiHost without implicit mutations", async () => {
    const user = userEvent.setup();
    const surfaceId = "77777777-7777-4777-8777-777777777777";
    const actionId = "88888888-8888-4888-8888-888888888888";
    const richPayload: SurfacePayload = {
      protocolVersion: "v0.9",
      catalogId: "urn:orbit:a2ui:interactive:v3",
      surfaceId,
      messages: [
        {
          version: "v0.9",
          createSurface: {
            surfaceId,
            catalogId: "urn:orbit:a2ui:interactive:v3",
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
                children: ["desc", "prio", "proj", "col", "save"],
              },
              {
                id: "desc",
                component: "Textarea",
                label: "Description",
                formKey: "edit",
                fieldKey: "description",
                purpose: "task.edit",
                fieldRole: "description",
                value: { path: "/forms/edit/values/description" },
                error: { path: "/formState/edit/errors/description" },
                rules: { required: false, maxLength: 1000 },
              },
              {
                id: "prio",
                component: "RadioGroup",
                label: "Priority",
                formKey: "edit",
                fieldKey: "priority",
                purpose: "task.edit",
                fieldRole: "priority",
                value: { path: "/forms/edit/values/priority" },
                error: { path: "/formState/edit/errors/priority" },
                options: [
                  { value: "Low", label: "Low" },
                  { value: "Medium", label: "Medium" },
                  { value: "High", label: "High" },
                ],
              },
              {
                id: "proj",
                component: "Select",
                label: "Project",
                formKey: "edit",
                fieldKey: "project",
                purpose: "task.edit",
                fieldRole: "projectId",
                value: { path: "/forms/edit/values/project" },
                error: { path: "/formState/edit/errors/project" },
                nullable: true,
                truncated: true,
                options: [
                  { value: null, label: "No project" },
                  { value: fixture.syntheticIds.projectId, label: "Alpha" },
                ],
              },
              {
                id: "col",
                component: "ColorInput",
                label: "Project color",
                formKey: "projForm",
                fieldKey: "color",
                purpose: "project.edit",
                fieldRole: "color",
                value: { path: "/forms/projForm/values/color" },
                error: { path: "/formState/projForm/errors/color" },
                rules: { required: false, pattern: "^#[0-9A-Fa-f]{6}$" },
              },
              {
                id: "save",
                component: "Button",
                label: "Save edits",
                action: {
                  event: {
                    name: "dispatch",
                    context: { actionId, formKey: "edit" },
                  },
                },
                actionState: { path: "/actionState/save" },
                actionRecovery: { path: "/actionRecovery/save" },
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
              forms: {
                edit: {
                  values: {
                    description: "Initial notes",
                    priority: "Medium",
                    project: fixture.syntheticIds.projectId,
                  },
                },
                projForm: {
                  values: { color: "#0EA5E9" },
                },
              },
              formState: {
                edit: {
                  dirty: false,
                  errors: {},
                  baseline: {
                    description: "Initial notes",
                    priority: "Medium",
                    project: fixture.syntheticIds.projectId,
                  },
                  baseUpdatedAt: "2026-12-08T01:00:00.000Z",
                },
                projForm: {
                  dirty: false,
                  errors: {},
                  baseline: { color: "#0EA5E9" },
                },
              },
              actionState: {
                save: { status: "ready", disabled: false },
              },
              actionRecovery: {
                save: {
                  resolutionHydrated: true,
                  resolution: { status: "ready" },
                  summary: {
                    operation: "task.update",
                    resourceKind: "task",
                    targetLabel: "Ship A6",
                    fields: ["description", "priority", "projectId"],
                  },
                },
              },
            },
          },
        },
      ],
    };

    const onFieldChange = vi.fn();
    const onFieldValidityChange = vi.fn();
    const onAction = vi.fn().mockResolvedValue(undefined);
    const registry = createContextualFormRegistry({
      onFieldChange,
      onFieldValidityChange,
    });

    render(
      <A2uiHost
        payload={richPayload}
        registry={registry}
        onAction={onAction}
        fallback={<div data-testid="fallback">Fallback</div>}
      />,
    );

    const textarea = await screen.findByLabelText("Description");
    expect(textarea).toHaveAttribute("maxLength", "1000");
    await user.type(textarea, " updated");
    expect(onFieldChange).toHaveBeenCalledWith(
      "edit",
      "description",
      expect.stringContaining("updated"),
    );

    const highRadio = screen.getByRole("radio", { name: "High" });
    await user.click(highRadio);
    expect(onFieldChange).toHaveBeenLastCalledWith("edit", "priority", "High");

    // Select No project maps to null & displays truncated notice
    expect(screen.getByText(/bounded list of options/i)).toBeInTheDocument();
    const projSelect = screen.getByLabelText("Project");
    await user.selectOptions(projSelect, "__orbit_null__");
    expect(onFieldChange).toHaveBeenLastCalledWith("edit", "project", null);

    // ColorInput validates hex
    const colorText = screen.getByLabelText("Project color");
    fireEvent.change(colorText, { target: { value: "not-hex" } });
    expect(onFieldValidityChange).toHaveBeenLastCalledWith(
      "projForm",
      "color",
      false,
    );
    fireEvent.change(colorText, { target: { value: "#10b981" } });
    expect(onFieldValidityChange).toHaveBeenLastCalledWith(
      "projForm",
      "color",
      true,
    );
    expect(onFieldChange).toHaveBeenLastCalledWith(
      "projForm",
      "color",
      "#10B981",
    );

    // Still zero actions dispatched until button clicked
    expect(onAction).not.toHaveBeenCalled();
  });

  it("accepts 1000-character descriptions and null values while rejecting numbers and unknown controls", () => {
    const payload = cloneDueDatePayload();
    const dataMsg = payload.messages[2].updateDataModel as {
      value: {
        forms: Record<string, { values: Record<string, unknown> }>;
        formState: Record<string, { baseline: Record<string, unknown> }>;
      };
    };

    dataMsg.value.forms.schedule.values.deadline = null;
    expect(() => validateContextualPayload(payload)).not.toThrow();

    dataMsg.value.forms.schedule.values.deadline = "a".repeat(1000);
    expect(() => validateContextualPayload(payload)).not.toThrow();

    dataMsg.value.forms.schedule.values.deadline = "a".repeat(1001);
    expect(() => validateContextualPayload(payload)).toThrow();

    dataMsg.value.forms.schedule.values.deadline = 42;
    expect(() => validateContextualPayload(payload)).toThrow();

    const badControl = cloneDueDatePayload();
    const comps = (
      badControl.messages[1].updateComponents as {
        components: Array<Record<string, unknown>>;
      }
    ).components;
    comps[1] = { ...comps[1], component: "Slider" };
    expect(() => validateContextualPayload(badControl)).toThrow();

    render(
      <A2uiHost
        payload={badControl}
        registry={contextualFormRegistry}
        onAction={vi.fn()}
        fallback={<div data-testid="v3-fallback">Fallback rendered</div>}
      />,
    );
    expect(screen.getByTestId("v3-fallback")).toBeInTheDocument();
  });

  it("parses strict ContextualActionResult and ContextualActionResolution shapes", () => {
    const validResult = {
      requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      actionId: fixture.actionIds.saveDeadline,
      kind: "task.update",
      result: {
        outcome: "succeeded",
        results: [
          {
            key: "action",
            action: "task.update",
            resource: {
              id: fixture.syntheticIds.taskId,
              title: "Ship A6",
              description: "x".repeat(1000),
              status: "in-progress",
              priority: "High",
              categoryId: fixture.syntheticIds.categoryId,
              projectId: null,
              startDate: null,
              dueDate: null,
              completedAt: null,
              createdAt: "2026-12-01T00:00:00.000Z",
              updatedAt: "2026-12-08T02:00:00.000Z",
            },
          },
        ],
      },
    };

    expect(parseContextualActionResult(validResult)).toEqual(validResult);
    expect(() =>
      parseContextualActionResult({ ...validResult, kind: "project.update" }),
    ).toThrow();

    expect(
      parseContextualActionResolution({
        status: "committed",
        result: validResult,
        committedAt: "2026-12-08T02:00:00.000Z",
      }).status,
    ).toBe("committed");

    expect(
      parseContextualActionResolution({
        status: "rejected",
        requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        code: "TASK_VERSION_CONFLICT",
        message: "Task changed since opened.",
        requiresBaselineRecovery: true,
      }).status,
    ).toBe("rejected");
  });
});
