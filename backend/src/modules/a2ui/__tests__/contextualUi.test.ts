import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IUserDocument } from "../../users/index.js";
import type { ContextualActionResolution } from "../types/IContextualUi.js";
import {
  contextualUiService,
  mapContextualSubmission,
} from "../services/contextualUiService.js";
import { categoryService } from "../../categories/index.js";
import { projectService } from "../../projects/index.js";
import { taskCommandService } from "../../tasks/index.js";
import { taskService } from "../../tasks/index.js";
import { workspaceCommandService } from "../../tasks/index.js";

const fixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../frontend/src/test/fixtures/a2ui-contextual-v3.json",
    ),
    "utf-8",
  ),
);

const user = {
  _id: new mongoose.Types.ObjectId("507f1f77bcf86cd799439011"),
  role: "USER",
  status: "ACTIVE",
  sessionVersion: 0,
} as IUserDocument;

describe("contextualUiService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("separates authoritative baseline/version from AI proposed draft and maps submission without writes", async () => {
    const taskId = fixture.syntheticIds.taskId;
    const taskVersion = "2026-12-08T01:00:00.000Z";
    const requestId = randomUUID();

    vi.spyOn(taskService, "getReadableById").mockResolvedValue({
      _id: taskId,
      title: "Ship A6",
      description: null,
      priority: "Medium",
      status: "in-progress",
      updatedAt: new Date(taskVersion),
    } as never);
    const writeSpy = vi.spyOn(workspaceCommandService, "execute");
    const taskUpdateSpy = vi.spyOn(taskCommandService, "update");

    const stored = await contextualUiService.prepare(
      fixture.specs.priorityProposal,
      user,
      fixture.surfaceId,
    );

    expect(stored.formBaselines.edit.values).toEqual({ priority: "Medium" });
    expect(stored.formBaselines.edit.baseUpdatedAt).toBe(taskVersion);
    expect(stored.formDrafts.edit).toEqual({ priority: "High" });

    expect(
      mapContextualSubmission(stored, stored.actionBindings[0], {
        requestId,
        actionId: stored.actionBindings[0].id,
        values: { priority: "High" },
        baseUpdatedAt: taskVersion,
      }),
    ).toEqual({
      key: "action",
      action: "task.update",
      id: taskId,
      changes: { priority: "High" },
      expectedUpdatedAt: taskVersion,
    });
    expect(writeSpy).not.toHaveBeenCalled();
    expect(taskUpdateSpy).not.toHaveBeenCalled();

    // Compile without resolutions fails closed (disabled)
    const unhydrated = contextualUiService.compile(stored);
    const unhydratedModel = (
      unhydrated.a2ui.messages[2].updateDataModel as {
        value: {
          actionState: Record<string, { status: string; disabled: boolean }>;
          actionRecovery: Record<string, { resolutionHydrated: boolean }>;
        };
      }
    ).value;
    expect(unhydratedModel.actionState.savePriority).toEqual({
      status: "unavailable",
      disabled: true,
    });
    expect(unhydratedModel.actionRecovery.savePriority.resolutionHydrated).toBe(
      false,
    );

    // Compile with hydrated empty resolutions marks proposed change dirty immediately while preserving baseline
    const hydrated = contextualUiService.compile(
      stored,
      new Map<string, ContextualActionResolution>(),
    );
    const model = (
      hydrated.a2ui.messages[2].updateDataModel as {
        value: {
          forms: Record<string, { values: Record<string, string | null> }>;
          formState: Record<
            string,
            {
              dirty: boolean;
              baseline: Record<string, string | null>;
              baseUpdatedAt?: string;
              proposed?: Record<string, string | null>;
            }
          >;
          actionState: Record<string, { status: string; disabled: boolean }>;
          actionRecovery: Record<
            string,
            { summary: { targetLabel?: string; fields?: string[] } }
          >;
        };
      }
    ).value;
    expect(model.forms.edit.values).toEqual({ priority: "High" });
    expect(model.formState.edit.baseline).toEqual({ priority: "Medium" });
    expect(model.formState.edit.baseUpdatedAt).toBe(taskVersion);
    expect(model.formState.edit.proposed).toEqual({ priority: "High" });
    expect(model.formState.edit.dirty).toBe(true);
    expect(model.actionState.savePriority).toEqual({
      status: "ready",
      disabled: false,
    });
    expect(model.actionRecovery.savePriority.summary.targetLabel).toBe(
      "Ship A6",
    );
    expect(model.actionRecovery.savePriority.summary.fields).toEqual([
      "priority",
    ]);
  });

  it("carries 1000-character task descriptions and explicit nulls across prepare, compile, and command mapping", async () => {
    const taskId = fixture.syntheticIds.taskId;
    const taskVersion = "2026-12-08T03:00:00.000Z";
    const longDesc = "D".repeat(1000);

    vi.spyOn(taskService, "getReadableById").mockResolvedValue({
      _id: taskId,
      title: "Long task",
      description: null,
      dueDate: new Date("2026-12-15T10:30:45.000Z"),
      updatedAt: new Date(taskVersion),
    } as never);

    const spec = {
      catalogId: "urn:orbit:a2ui:interactive:v3",
      fallbackText: "Edit description and deadline.",
      components: [
        {
          id: "root",
          component: "Card",
          title: "Details",
          children: ["desc", "due", "save"],
        },
        {
          id: "desc",
          component: "Textarea",
          label: "Description",
          formKey: "details",
          fieldKey: "description",
        },
        {
          id: "due",
          component: "DateTimeInput",
          label: "Due date",
          formKey: "details",
          fieldKey: "dueDate",
        },
        {
          id: "save",
          component: "Button",
          label: "Save",
          actionKey: "saveDetails",
        },
      ],
      displayData: {},
      forms: {
        details: {
          purpose: "task.edit",
          fields: { description: "description", dueDate: "dueDate" },
          initialValues: { description: longDesc, dueDate: null },
        },
      },
      actions: {
        saveDetails: {
          name: "task.update",
          id: taskId,
          formKey: "details",
        },
      },
    };

    const stored = await contextualUiService.prepare(spec, user);
    // Null description normalized to empty string in baseline
    expect(stored.formBaselines.details.values.description).toBe("");
    expect(stored.formBaselines.details.values.dueDate).toBe(
      "2026-12-15T10:30:45.000Z",
    );
    expect(stored.formDrafts.details).toEqual({
      description: longDesc,
      dueDate: null,
    });

    const compiled = contextualUiService.compile(stored, new Map());
    const dataModel = (
      compiled.a2ui.messages[2].updateDataModel as {
        value: {
          forms: Record<string, { values: Record<string, string | null> }>;
        };
      }
    ).value;
    expect(dataModel.forms.details.values.description).toHaveLength(1000);
    expect(dataModel.forms.details.values.dueDate).toBeNull();

    const mapped = mapContextualSubmission(stored, stored.actionBindings[0], {
      requestId: randomUUID(),
      actionId: stored.actionBindings[0].id,
      values: { description: longDesc, dueDate: null },
      baseUpdatedAt: taskVersion,
    });
    expect(mapped).toEqual({
      key: "action",
      action: "task.update",
      id: taskId,
      expectedUpdatedAt: taskVersion,
      changes: { description: longDesc, dueDate: null },
    });

    // Undeclared title in submit is rejected before command creation
    expect(() =>
      mapContextualSubmission(stored, stored.actionBindings[0], {
        requestId: randomUUID(),
        actionId: stored.actionBindings[0].id,
        values: { description: "", dueDate: null, title: "Sneaky" },
        baseUpdatedAt: taskVersion,
      }),
    ).toThrow();
  });

  it("handles pending task status as disabled baseline option and blocks submitting pending", async () => {
    const taskId = fixture.syntheticIds.taskId;
    const taskVersion = "2026-12-08T01:00:00.000Z";
    vi.spyOn(taskService, "getReadableById").mockResolvedValue({
      _id: taskId,
      title: "Pending task",
      status: "pending",
      updatedAt: new Date(taskVersion),
    } as never);

    const spec = {
      catalogId: "urn:orbit:a2ui:interactive:v3",
      fallbackText: "Update status",
      components: [
        {
          id: "root",
          component: "Column",
          gap: "sm",
          children: ["st", "btn"],
        },
        {
          id: "st",
          component: "Select",
          label: "Status",
          formKey: "f",
          fieldKey: "st",
        },
        { id: "btn", component: "Button", label: "Save", actionKey: "a" },
      ],
      displayData: {},
      forms: { f: { purpose: "task.edit", fields: { status: "st" } } },
      actions: { a: { name: "task.update", id: taskId, formKey: "f" } },
    };

    const stored = await contextualUiService.prepare(spec, user);
    expect(stored.formBaselines.f.values.st).toBe("pending");
    expect(stored.formOptions?.f?.st?.options[0]).toEqual({
      value: "pending",
      label: "Pending",
      disabled: true,
    });

    expect(() =>
      mapContextualSubmission(stored, stored.actionBindings[0], {
        requestId: randomUUID(),
        actionId: stored.actionBindings[0].id,
        values: { st: "pending" },
        baseUpdatedAt: taskVersion,
      }),
    ).toThrow();
  });

  it("caps reference options at 1000, pins current selection, excludes completed projects for new assignment, and protects Uncategorized", async () => {
    const taskId = fixture.syntheticIds.taskId;
    const assignedCompletedId = "65f100000000000000000999";
    const otherCompletedId = "65f100000000000000000998";
    const pinnedCategoryId = "65f200000000000000001004";

    vi.spyOn(taskService, "getReadableById").mockResolvedValue({
      _id: taskId,
      title: "Ref task",
      projectId: assignedCompletedId,
      categoryId: pinnedCategoryId,
      updatedAt: new Date("2026-12-08T01:00:00.000Z"),
    } as never);

    vi.spyOn(projectService, "getAll").mockResolvedValue([
      { _id: "65f100000000000000000010", name: "Active One", status: "active" },
      { _id: assignedCompletedId, name: "Assigned Done", status: "completed" },
      { _id: otherCompletedId, name: "Other Done", status: "completed" },
    ] as never);

    // 1005 categories where pinnedCategoryId is at index 1004
    const categories = Array.from({ length: 1005 }, (_, i) => ({
      _id: i === 1004 ? pinnedCategoryId : `65f2${String(i).padStart(20, "0")}`,
      name: i === 0 ? "Uncategorized" : `Cat ${i}`,
    }));
    vi.spyOn(categoryService, "getAll").mockResolvedValue(categories as never);

    const spec = {
      catalogId: "urn:orbit:a2ui:interactive:v3",
      fallbackText: "Reassign task",
      components: [
        {
          id: "root",
          component: "Column",
          gap: "sm",
          children: ["proj", "cat", "btn"],
        },
        {
          id: "proj",
          component: "Select",
          label: "Project",
          formKey: "move",
          fieldKey: "project",
        },
        {
          id: "cat",
          component: "Select",
          label: "Category",
          formKey: "move",
          fieldKey: "category",
        },
        { id: "btn", component: "Button", label: "Save", actionKey: "save" },
      ],
      displayData: {},
      forms: {
        move: {
          purpose: "task.edit",
          fields: { projectId: "project", categoryId: "category" },
        },
      },
      actions: {
        save: { name: "task.update", id: taskId, formKey: "move" },
      },
    };

    const stored = await contextualUiService.prepare(spec, user);
    const projOptions = stored.formOptions?.move?.project?.options ?? [];
    expect(projOptions.map((o) => o.value)).toEqual([
      null,
      "65f100000000000000000010",
      assignedCompletedId,
    ]);
    expect(projOptions.some((o) => o.value === otherCompletedId)).toBe(false);

    const catGroup = stored.formOptions?.move?.category;
    expect(catGroup?.truncated).toBe(true);
    expect(catGroup?.options.length).toBeLessThanOrEqual(1000);
    expect(catGroup?.options.some((o) => o.value === pinnedCategoryId)).toBe(
      true,
    );

    // Protected Uncategorized cannot be edited or deleted
    vi.spyOn(categoryService, "getById").mockResolvedValue({
      _id: fixture.syntheticIds.categoryId,
      name: "Uncategorized",
      description: "",
    } as never);
    await expect(
      contextualUiService.prepare(fixture.specs.categoryRename, user),
    ).rejects.toThrow();
  });

  it("prepares project.create with defaults summary and fixed project.delete with consequence summary", async () => {
    const createStored = await contextualUiService.prepare(
      fixture.specs.projectCreate,
      user,
    );
    expect(createStored.formBaselines.newProject.baseUpdatedAt).toBeUndefined();
    expect(createStored.formBaselines.newProject.values).toEqual({
      name: "",
      description: "",
      color: "#E5E7EB",
    });
    expect(createStored.actionBindings[0].summary.defaults).toEqual([
      "status:active",
    ]);

    const createCmd = mapContextualSubmission(
      createStored,
      createStored.actionBindings[0],
      {
        requestId: randomUUID(),
        actionId: createStored.actionBindings[0].id,
        values: { name: "Launch", description: "Q4", color: "#0EA5E9" },
      },
    );
    expect(createCmd).toEqual({
      key: "action",
      action: "project.create",
      data: { name: "Launch", description: "Q4", color: "#0EA5E9" },
    });

    vi.spyOn(projectService, "getById").mockResolvedValue({
      _id: fixture.syntheticIds.projectId,
      name: "Legacy Launch",
      description: "",
      color: "#E5E7EB",
      status: "active",
    } as never);

    const delStored = await contextualUiService.prepare(
      fixture.specs.fixedProjectDelete,
      user,
    );
    expect(delStored.actionBindings[0].mode).toBe("fixed");
    expect(delStored.actionBindings[0].summary).toEqual({
      operation: "project.delete",
      resourceKind: "project",
      targetLabel: "Legacy Launch",
      consequence: "project.delete",
    });

    const delCmd = mapContextualSubmission(
      delStored,
      delStored.actionBindings[0],
      {
        requestId: randomUUID(),
        actionId: delStored.actionBindings[0].id,
      },
    );
    expect(delCmd).toEqual({
      key: "action",
      action: "project.delete",
      id: fixture.syntheticIds.projectId,
    });
  });

  it("rejects suspended accounts before reading or preparing while allowing active ADMIN", async () => {
    const admin = {
      _id: new mongoose.Types.ObjectId("507f1f77bcf86cd799439012"),
      role: "ADMIN",
      status: "SUSPENDED",
      sessionVersion: 0,
    } as IUserDocument;
    const readSpy = vi.spyOn(taskService, "getReadableById");

    await expect(
      contextualUiService.prepare(fixture.specs.dueDateOnly, admin),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(readSpy).not.toHaveBeenCalled();

    const activeAdmin = { ...admin, status: "ACTIVE" } as IUserDocument;
    readSpy.mockResolvedValueOnce({
      _id: fixture.syntheticIds.taskId,
      title: "Admin task",
      priority: "Medium",
      status: "pending",
      updatedAt: new Date("2026-12-08T01:00:00.000Z"),
    } as never);
    await expect(
      contextualUiService.prepare(fixture.specs.dueDateOnly, activeAdmin),
    ).resolves.toBeDefined();
    expect(readSpy).toHaveBeenCalled();
  });
});
