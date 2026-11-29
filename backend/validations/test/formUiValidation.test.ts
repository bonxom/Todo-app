import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseFormSpec,
  parseFormSurfaceEnvelope,
  storedFormSurfaceSchema,
} from "../../validations/A2UI/formUiValidation.js";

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

const validPreviewSpec = {
  fallbackText: "Find tasks",
  components: [
    {
      id: "root",
      component: "Column",
      gap: "sm",
      children: [
        "searchInput",
        "statusSelect",
        "limitSlider",
        "findBtn",
        "resultsTable",
      ],
    },
    {
      id: "searchInput",
      component: "Input",
      label: "Search tasks",
      formKey: "find",
      fieldKey: "q",
    },
    {
      id: "statusSelect",
      component: "Select",
      label: "Status",
      formKey: "find",
      fieldKey: "st",
    },
    {
      id: "limitSlider",
      component: "Slider",
      label: "Max results",
      formKey: "find",
      fieldKey: "lim",
    },
    {
      id: "findBtn",
      component: "Button",
      label: "Find",
      actionKey: "runPreview",
    },
    {
      id: "resultsTable",
      component: "Table",
      columns: [
        { key: "title", label: "Title" },
        { key: "status", label: "Status" },
        { key: "priority", label: "Priority" },
      ],
      rowsPath: "/results/matches",
    },
  ],
  displayData: {},
  forms: {
    find: {
      purpose: "tasks.preview",
      fields: {
        search: "q",
        status: "st",
        limit: "lim",
      },
    },
  },
  actions: {
    runPreview: {
      name: "tasks.preview",
      formKey: "find",
      resultKey: "matches",
    },
  },
};

describe("formUiValidation", () => {
  it("parses valid task.edit and tasks.preview specs and compiled fixtures", () => {
    expect(parseFormSpec(validEditSpec)).toEqual(validEditSpec);
    expect(parseFormSpec(validPreviewSpec)).toEqual(validPreviewSpec);
    expect(storedFormSurfaceSchema.parse(formsV09Fixture.stored)).toEqual(
      formsV09Fixture.stored,
    );
    expect(parseFormSurfaceEnvelope(formsV09Fixture.envelope)).toEqual(
      formsV09Fixture.envelope,
    );
  });

  it("rejects extra/unsupported form fields, wrong control kinds, and duplicate field/result keys", () => {
    expect(() =>
      parseFormSpec({
        ...validEditSpec,
        forms: {
          edit: {
            purpose: "task.edit",
            fields: {
              title: "taskTitle",
              priority: "taskPriority",
              status: "taskStatus",
            },
          },
        },
      }),
    ).toThrow();

    // Slider is not allowed for task.edit title
    const wrongControl = structuredClone(validEditSpec);
    wrongControl.components[1].component = "Slider";
    expect(() => parseFormSpec(wrongControl)).toThrow();

    // Duplicate field keys in same form rejected
    const dupFields = structuredClone(validEditSpec);
    dupFields.forms.edit.fields.priority = "taskTitle";
    expect(() => parseFormSpec(dupFields)).toThrow();

    // Prototype-unsafe field key rejected
    const protoKey = structuredClone(validEditSpec);
    protoKey.forms.edit.fields.title = "__proto__";
    protoKey.components[1].fieldKey = "__proto__";
    expect(() => parseFormSpec(protoKey)).toThrow();
  });

  it("rejects model-authored options, validators, or paths and enforces 4-form limit", () => {
    const withOptions = structuredClone(validEditSpec);
    withOptions.components[2].options = [{ value: "Hacked", label: "Hacked" }];
    expect(() => parseFormSpec(withOptions)).toThrow();

    const withEndpoint = structuredClone(validEditSpec);
    withEndpoint.actions.saveEdit.endpoint = "/api/tasks";
    expect(() => parseFormSpec(withEndpoint)).toThrow();

    const fiveForms = {
      fallbackText: "Too many forms",
      components: [
        {
          id: "root",
          component: "Column",
          gap: "sm",
          children: Array.from({ length: 5 }, (_, i) => [
            `t${i}`,
            `p${i}`,
            `b${i}`,
          ]).flat(),
        },
        ...Array.from({ length: 5 }, (_, i) => [
          {
            id: `t${i}`,
            component: "Input",
            label: `Title ${i}`,
            formKey: `f${i}`,
            fieldKey: "title",
          },
          {
            id: `p${i}`,
            component: "Select",
            label: `Priority ${i}`,
            formKey: `f${i}`,
            fieldKey: "priority",
          },
          {
            id: `b${i}`,
            component: "Button",
            label: `Save ${i}`,
            actionKey: `a${i}`,
          },
        ]).flat(),
      ],
      displayData: {},
      forms: Object.fromEntries(
        Array.from({ length: 5 }, (_, i) => [
          `f${i}`,
          {
            purpose: "task.edit",
            fields: { title: "title", priority: "priority" },
          },
        ]),
      ),
      actions: Object.fromEntries(
        Array.from({ length: 5 }, (_, i) => [
          `a${i}`,
          {
            name: "task.update",
            taskId: "0123456789abcdef01234567",
            formKey: `f${i}`,
          },
        ]),
      ),
    };
    expect(() => parseFormSpec(fiveForms)).toThrow();
  });
});
