import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import mongoose from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formUiService } from "../services/formUiService.js";
import { taskService } from "../../tasks/index.js";
import { taskCommandService } from "../../tasks/index.js";
import type { IUserDocument } from "../../users/index.js";

const validEditSpec = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "../frontend/src/test/fixtures/ui-form-spec.json"),
    "utf-8",
  ),
);

const formsV09Fixture = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "../frontend/src/test/fixtures/a2ui-forms-v09.json"),
    "utf-8",
  ),
);

describe("formUiService", () => {
  const user = {
    _id: new mongoose.Types.ObjectId("507f1f77bcf86cd799439011"),
    role: "USER",
    status: "ACTIVE",
    sessionVersion: 0,
  } as IUserDocument;

  beforeEach(() => {
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
    vi.stubEnv("A2UI_FORMS_ENABLED", "true");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("prepares task.edit using verified task reads without mutating and compiles exact v0.9 envelope", async () => {
    const readSpy = vi.spyOn(taskService, "getReadableById").mockResolvedValue({
      _id: validEditSpec.actions.saveEdit.taskId,
      title: "Original",
      priority: "Medium",
      status: "in-progress",
      updatedAt: new Date("2026-11-28T01:00:00.000Z"),
    } as never);
    const commandUpdateSpy = vi.spyOn(taskCommandService, "update");

    const stored = await formUiService.prepare(
      validEditSpec,
      user,
      formsV09Fixture.surfaceId,
    );
    expect(readSpy).toHaveBeenCalledWith(
      validEditSpec.actions.saveEdit.taskId,
      user,
    );
    expect(commandUpdateSpy).not.toHaveBeenCalled();
    expect(stored.catalogId).toBe("urn:orbit:a2ui:interactive:v2");
    expect(stored.formSeeds?.edit).toEqual({
      values: { taskTitle: "Original", taskPriority: "Medium" },
      baseUpdatedAt: "2026-11-28T01:00:00.000Z",
    });

    const compiled = formUiService.compile({
      ...stored,
      actionBindings: formsV09Fixture.stored.actionBindings,
    });
    expect(compiled).toEqual(formsV09Fixture.envelope);
  });

  it("seeds tasks.preview defaults without touching taskService", async () => {
    const readSpy = vi.spyOn(taskService, "getReadableById");
    const previewSpec = {
      fallbackText: "Search tasks",
      components: [
        {
          id: "root",
          component: "Column" as const,
          gap: "sm" as const,
          children: ["q", "st", "lim", "btn", "tbl"],
        },
        {
          id: "q",
          component: "Input" as const,
          label: "Search",
          formKey: "searchForm",
          fieldKey: "q",
        },
        {
          id: "st",
          component: "Select" as const,
          label: "Status",
          formKey: "searchForm",
          fieldKey: "st",
        },
        {
          id: "lim",
          component: "Slider" as const,
          label: "Limit",
          formKey: "searchForm",
          fieldKey: "lim",
        },
        {
          id: "btn",
          component: "Button" as const,
          label: "Find tasks",
          actionKey: "searchAction",
        },
        {
          id: "tbl",
          component: "Table" as const,
          columns: [
            { key: "title", label: "Title" },
            { key: "status", label: "Status" },
            { key: "priority", label: "Priority" },
          ],
          rowsPath: "/results/found",
        },
      ],
      displayData: {},
      forms: {
        searchForm: {
          purpose: "tasks.preview" as const,
          fields: { search: "q", status: "st", limit: "lim" },
        },
      },
      actions: {
        searchAction: {
          name: "tasks.preview" as const,
          formKey: "searchForm",
          resultKey: "found",
        },
      },
    };

    const stored = await formUiService.prepare(previewSpec, user);
    expect(readSpy).not.toHaveBeenCalled();
    expect(stored.formSeeds?.searchForm).toEqual({
      values: { q: "", st: "all", lim: 10 },
    });

    const compiled = formUiService.compile(stored);
    const dataMsg = compiled.a2ui.messages[2] as {
      updateDataModel: {
        value: {
          actionState: Record<string, { status: string; disabled: boolean }>;
          results: Record<string, unknown[]>;
        };
      };
    };
    expect(dataMsg.updateDataModel.value.actionState.searchAction).toEqual({
      status: "ready",
      disabled: false,
    });
    expect(dataMsg.updateDataModel.value.results.found).toEqual([]);
  });

  it("rejects incomplete task.edit specs before reading tasks", async () => {
    const readSpy = vi.spyOn(taskService, "getReadableById");
    const incomplete = structuredClone(validEditSpec);
    delete incomplete.forms.edit.fields.priority;
    incomplete.components = incomplete.components.filter(
      (c: { id: string }) => c.id !== "prioritySelect",
    );
    incomplete.components[0].children = ["titleInput", "saveButton"];

    await expect(formUiService.prepare(incomplete, user)).rejects.toThrow();
    expect(readSpy).not.toHaveBeenCalled();
  });
});
