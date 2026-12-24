import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  contextualActionResolutionSchema,
  contextualActionResultSchema,
  contextualSurfaceSpecSchema,
  parseContextualSpec,
  storedContextualSurfaceSchema,
} from "../validations/contextualUiValidation.js";
import { formSurfaceSpecSchema } from "../validations/formUiValidation.js";

const fixture = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../frontend/src/test/fixtures/a2ui-contextual-v3.json",
    ),
    "utf-8",
  ),
);

const TASK_ID = "65f100000000000000000001";
const PROJECT_ID = "65f100000000000000000002";
const CATEGORY_ID = "65f100000000000000000003";

describe("contextualUiValidation", () => {
  it("accepts all valid fixture specs (dueDateOnly, priorityProposal, projectCreate, categoryRename, fixedProjectDelete)", () => {
    for (const [name, spec] of Object.entries(fixture.specs)) {
      const result = contextualSurfaceSpecSchema.safeParse(spec);
      expect(result.success, `Expected fixture ${name} to pass`).toBe(true);
    }
  });

  it("validates purpose-specific allowed roles and required create fields", () => {
    // task.create without title fails
    expect(
      contextualSurfaceSpecSchema.safeParse({
        catalogId: "urn:orbit:a2ui:interactive:v3",
        fallbackText: "Create task",
        components: [
          {
            id: "root",
            component: "Column",
            gap: "sm",
            children: ["desc", "btn"],
          },
          {
            id: "desc",
            component: "Textarea",
            label: "Description",
            formKey: "f",
            fieldKey: "description",
          },
          {
            id: "btn",
            component: "Button",
            label: "Create",
            actionKey: "a",
          },
        ],
        displayData: {},
        forms: {
          f: { purpose: "task.create", fields: { description: "description" } },
        },
        actions: { a: { name: "task.create", formKey: "f" } },
      }).success,
    ).toBe(false);

    // task.create with status fails (initial status is always pending)
    expect(
      contextualSurfaceSpecSchema.safeParse({
        catalogId: "urn:orbit:a2ui:interactive:v3",
        fallbackText: "Create task",
        components: [
          {
            id: "root",
            component: "Column",
            gap: "sm",
            children: ["t", "s", "btn"],
          },
          {
            id: "t",
            component: "Input",
            label: "Title",
            formKey: "f",
            fieldKey: "title",
          },
          {
            id: "s",
            component: "Select",
            label: "Status",
            formKey: "f",
            fieldKey: "status",
          },
          { id: "btn", component: "Button", label: "Create", actionKey: "a" },
        ],
        displayData: {},
        forms: {
          f: {
            purpose: "task.create",
            fields: { title: "title", status: "status" },
          },
        },
        actions: { a: { name: "task.create", formKey: "f" } },
      }).success,
    ).toBe(false);

    // project.create without name fails
    expect(
      contextualSurfaceSpecSchema.safeParse({
        catalogId: "urn:orbit:a2ui:interactive:v3",
        fallbackText: "Create project",
        components: [
          {
            id: "root",
            component: "Column",
            gap: "sm",
            children: ["c", "btn"],
          },
          {
            id: "c",
            component: "ColorInput",
            label: "Color",
            formKey: "f",
            fieldKey: "color",
          },
          { id: "btn", component: "Button", label: "Create", actionKey: "a" },
        ],
        displayData: {},
        forms: {
          f: { purpose: "project.create", fields: { color: "color" } },
        },
        actions: { a: { name: "project.create", formKey: "f" } },
      }).success,
    ).toBe(false);

    // category.edit with zero fields fails
    expect(
      contextualSurfaceSpecSchema.safeParse({
        catalogId: "urn:orbit:a2ui:interactive:v3",
        fallbackText: "Edit category",
        components: [
          { id: "root", component: "Column", gap: "sm", children: ["btn"] },
          { id: "btn", component: "Button", label: "Save", actionKey: "a" },
        ],
        displayData: {},
        forms: { f: { purpose: "category.edit", fields: {} } },
        actions: {
          a: { name: "category.update", id: CATEGORY_ID, formKey: "f" },
        },
      }).success,
    ).toBe(false);

    // category.edit rejects color (not a category domain field)
    expect(
      contextualSurfaceSpecSchema.safeParse({
        catalogId: "urn:orbit:a2ui:interactive:v3",
        fallbackText: "Edit category",
        components: [
          {
            id: "root",
            component: "Column",
            gap: "sm",
            children: ["c", "btn"],
          },
          {
            id: "c",
            component: "ColorInput",
            label: "Color",
            formKey: "f",
            fieldKey: "color",
          },
          { id: "btn", component: "Button", label: "Save", actionKey: "a" },
        ],
        displayData: {},
        forms: { f: { purpose: "category.edit", fields: { color: "color" } } },
        actions: {
          a: { name: "category.update", id: CATEGORY_ID, formKey: "f" },
        },
      }).success,
    ).toBe(false);
  });

  it("enforces allowed controls per role and rejects unsupported controls, model options, extra props, and numbers", () => {
    // RadioGroup allowed for priority and status, rejected for projectId
    const badRadio = {
      catalogId: "urn:orbit:a2ui:interactive:v3",
      fallbackText: "Move task",
      components: [
        {
          id: "root",
          component: "Column",
          gap: "sm",
          children: ["p", "btn"],
        },
        {
          id: "p",
          component: "RadioGroup",
          label: "Project",
          formKey: "f",
          fieldKey: "proj",
        },
        { id: "btn", component: "Button", label: "Move", actionKey: "a" },
      ],
      displayData: {},
      forms: { f: { purpose: "task.edit", fields: { projectId: "proj" } } },
      actions: { a: { name: "task.update", id: TASK_ID, formKey: "f" } },
    };
    expect(contextualSurfaceSpecSchema.safeParse(badRadio).success).toBe(false);

    // Slider is rejected in v3 (even though legacy v2 still reads it)
    const sliderV3 = {
      ...structuredClone(fixture.specs.priorityProposal),
      components: [
        {
          id: "root",
          component: "Column",
          gap: "sm",
          children: ["priorityField", "save"],
        },
        {
          id: "priorityField",
          component: "Slider",
          label: "Priority",
          formKey: "edit",
          fieldKey: "priority",
        },
        {
          id: "save",
          component: "Button",
          label: "Save",
          actionKey: "savePriority",
        },
      ],
    };
    expect(contextualSurfaceSpecSchema.safeParse(sliderV3).success).toBe(false);

    // Legacy v2 Slider schema still parses for historical compatibility
    expect(
      formSurfaceSpecSchema.safeParse({
        fallbackText: "Legacy search",
        components: [
          {
            id: "root",
            component: "Column",
            gap: "sm",
            children: ["q", "s", "l", "btn", "tbl"],
          },
          {
            id: "q",
            component: "Input",
            label: "Q",
            formKey: "f",
            fieldKey: "q",
          },
          {
            id: "s",
            component: "Select",
            label: "S",
            formKey: "f",
            fieldKey: "s",
          },
          {
            id: "l",
            component: "Slider",
            label: "L",
            formKey: "f",
            fieldKey: "l",
          },
          { id: "btn", component: "Button", label: "Find", actionKey: "a" },
          {
            id: "tbl",
            component: "Table",
            columns: [{ key: "title", label: "Title" }],
            rowsPath: "/results/r",
          },
        ],
        displayData: {},
        forms: {
          f: {
            purpose: "tasks.preview",
            fields: { search: "q", status: "s", limit: "l" },
          },
        },
        actions: { a: { name: "tasks.preview", formKey: "f", resultKey: "r" } },
      }).success,
    ).toBe(true);

    // Model-supplied options on control rejected
    const withOptions = structuredClone(fixture.specs.priorityProposal);
    withOptions.components[1].options = ["Low", "Medium", "High"];
    expect(contextualSurfaceSpecSchema.safeParse(withOptions).success).toBe(
      false,
    );

    // Numeric initialValues rejected in v3
    const numericInitial = structuredClone(fixture.specs.priorityProposal);
    numericInitial.forms.edit.initialValues = { priority: 1 };
    expect(contextualSurfaceSpecSchema.safeParse(numericInitial).success).toBe(
      false,
    );

    // Undeclared initialValues rejected
    const undeclaredInitial = structuredClone(fixture.specs.priorityProposal);
    undeclaredInitial.forms.edit.initialValues = { title: "Injected" };
    expect(
      contextualSurfaceSpecSchema.safeParse(undeclaredInitial).success,
    ).toBe(false);

    // Pending status rejected in initialValues
    const pendingInitial = {
      catalogId: "urn:orbit:a2ui:interactive:v3",
      fallbackText: "Change status",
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
      forms: {
        f: {
          purpose: "task.edit",
          fields: { status: "st" },
          initialValues: { st: "pending" },
        },
      },
      actions: { a: { name: "task.update", id: TASK_ID, formKey: "f" } },
    };
    expect(contextualSurfaceSpecSchema.safeParse(pendingInitial).success).toBe(
      false,
    );
  });

  it("rejects $references, mixing changes with formKey, duplicate fieldKeys, orphan forms/actions, unsafe keys, and 1001-char descriptions", () => {
    // $reference rejected in action id and fixed changes
    const withRef = {
      ...structuredClone(fixture.specs.fixedProjectDelete),
      actions: {
        deleteProject: { name: "project.delete", id: "$step1" },
      },
    };
    expect(contextualSurfaceSpecSchema.safeParse(withRef).success).toBe(false);

    // Mixing changes with formKey rejected
    const mixedAction = {
      ...structuredClone(fixture.specs.dueDateOnly),
      actions: {
        saveDeadline: {
          name: "task.update",
          id: TASK_ID,
          formKey: "schedule",
          changes: { priority: "High" },
        },
      },
    };
    expect(contextualSurfaceSpecSchema.safeParse(mixedAction).success).toBe(
      false,
    );

    // Duplicate fieldKey within a form rejected
    const dupFieldKey = {
      catalogId: "urn:orbit:a2ui:interactive:v3",
      fallbackText: "Edit",
      components: [
        {
          id: "root",
          component: "Column",
          gap: "sm",
          children: ["t", "d", "btn"],
        },
        {
          id: "t",
          component: "Input",
          label: "Title",
          formKey: "f",
          fieldKey: "same",
        },
        {
          id: "d",
          component: "Textarea",
          label: "Desc",
          formKey: "f",
          fieldKey: "same",
        },
        { id: "btn", component: "Button", label: "Save", actionKey: "a" },
      ],
      displayData: {},
      forms: {
        f: {
          purpose: "task.edit",
          fields: { title: "same", description: "same" },
        },
      },
      actions: { a: { name: "task.update", id: TASK_ID, formKey: "f" } },
    };
    expect(contextualSurfaceSpecSchema.safeParse(dupFieldKey).success).toBe(
      false,
    );

    // Unsafe key rejected
    const unsafeKey = structuredClone(fixture.specs.categoryRename);
    unsafeKey.forms = {
      constructor: { purpose: "category.edit", fields: { name: "name" } },
    };
    unsafeKey.components[1].formKey = "constructor";
    unsafeKey.actions.renameCategory.formKey = "constructor";
    expect(contextualSurfaceSpecSchema.safeParse(unsafeKey).success).toBe(
      false,
    );

    // Valid 1000-char task description passes; 1001 fails; null description fails
    const makeDescSpec = (descVal: unknown) => ({
      catalogId: "urn:orbit:a2ui:interactive:v3",
      fallbackText: "Edit description",
      components: [
        {
          id: "root",
          component: "Column",
          gap: "sm",
          children: ["d", "btn"],
        },
        {
          id: "d",
          component: "Textarea",
          label: "Description",
          formKey: "f",
          fieldKey: "desc",
        },
        { id: "btn", component: "Button", label: "Save", actionKey: "a" },
      ],
      displayData: {},
      forms: {
        f: {
          purpose: "task.edit",
          fields: { description: "desc" },
          initialValues: { desc: descVal },
        },
      },
      actions: { a: { name: "task.update", id: TASK_ID, formKey: "f" } },
    });

    expect(
      contextualSurfaceSpecSchema.safeParse(makeDescSpec("a".repeat(1000)))
        .success,
    ).toBe(true);
    expect(
      contextualSurfaceSpecSchema.safeParse(makeDescSpec("")).success,
    ).toBe(true);
    expect(
      contextualSurfaceSpecSchema.safeParse(makeDescSpec("a".repeat(1001)))
        .success,
    ).toBe(false);
    expect(
      contextualSurfaceSpecSchema.safeParse(makeDescSpec(null)).success,
    ).toBe(false);

    // Purpose/action mismatch rejected
    const mismatch = structuredClone(fixture.specs.categoryRename);
    mismatch.actions.renameCategory = {
      name: "project.update",
      id: PROJECT_ID,
      formKey: "rename",
    };
    expect(contextualSurfaceSpecSchema.safeParse(mismatch).success).toBe(false);

    // Exceeding 128 KiB payload rejected
    const huge = structuredClone(fixture.specs.fixedProjectDelete);
    huge.displayData = { blob: "x".repeat(132 * 1024) };
    expect(() => parseContextualSpec(huge)).toThrow(/128 KiB/);
  });

  it("validates ContextualActionResult and ContextualActionResolution strictly", () => {
    const validDeleteResult = {
      requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      actionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      kind: "project.delete",
      result: {
        outcome: "succeeded",
        results: [
          {
            key: "action",
            action: "project.delete",
            resource: {
              id: PROJECT_ID,
              name: "Legacy",
              description: null,
              color: "#E5E7EB",
              status: "active",
            },
            deleted: true,
          },
        ],
      },
    };
    expect(
      contextualActionResultSchema.safeParse(validDeleteResult).success,
    ).toBe(true);

    // Mismatched kind vs step action fails
    expect(
      contextualActionResultSchema.safeParse({
        ...validDeleteResult,
        kind: "task.delete",
      }).success,
    ).toBe(false);

    // Delete without deleted: true fails
    const missingDeleted = structuredClone(validDeleteResult);
    delete (missingDeleted.result.results[0] as { deleted?: boolean }).deleted;
    expect(contextualActionResultSchema.safeParse(missingDeleted).success).toBe(
      false,
    );

    // Resolutions
    expect(
      contextualActionResolutionSchema.safeParse({ status: "ready" }).success,
    ).toBe(true);
    expect(
      contextualActionResolutionSchema.safeParse({
        status: "uncertain",
        frozen: {
          requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          values: { deadline: null },
          baseUpdatedAt: "2026-12-08T01:00:00.000Z",
        },
        reason: "Waiting for receipt reconciliation",
      }).success,
    ).toBe(true);
    expect(
      contextualActionResolutionSchema.safeParse({
        status: "committed",
        result: validDeleteResult,
        committedAt: "2026-12-08T02:00:00.000Z",
      }).success,
    ).toBe(true);

    // Stored surface rejects non-task baseUpdatedAt
    expect(
      storedContextualSurfaceSchema.safeParse({
        catalogId: "urn:orbit:a2ui:interactive:v3",
        surfaceId: fixture.surfaceId,
        spec: fixture.specs.categoryRename,
        actionBindings: [
          {
            id: fixture.actionIds.renameCategory,
            key: "renameCategory",
            mode: "form",
            name: "category.update",
            targetId: CATEGORY_ID,
            formKey: "rename",
            summary: {
              operation: "category.update",
              resourceKind: "category",
              targetLabel: "Work",
              fields: ["name"],
            },
          },
        ],
        formBaselines: {
          rename: {
            values: { name: "Work" },
            baseUpdatedAt: "2026-12-08T01:00:00.000Z",
          },
        },
        formDrafts: {},
      }).success,
    ).toBe(false);
  });
});
