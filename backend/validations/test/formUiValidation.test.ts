import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  formSurfaceSpecSchema,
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

  it("rejects incomplete purpose field maps, missing preview Table destination, and forged stored bindings", () => {
    // Incomplete task.edit (missing priority)
    const incompleteEdit = structuredClone(validEditSpec);
    delete incompleteEdit.forms.edit.fields.priority;
    incompleteEdit.components = incompleteEdit.components.filter(
      (c: { id: string }) => c.id !== "prioritySelect",
    );
    incompleteEdit.components[0].children = ["titleInput", "saveButton"];
    expect(formSurfaceSpecSchema.safeParse(incompleteEdit).success).toBe(false);

    // Incomplete tasks.preview (missing limit)
    const incompletePreview = structuredClone(validPreviewSpec) as {
      forms: { find: { fields: { limit?: string } } };
      components: Array<{ id: string; children?: string[] }>;
    };
    delete incompletePreview.forms.find.fields.limit;
    incompletePreview.components = incompletePreview.components.filter(
      (c: { id: string }) => c.id !== "limitSlider",
    );
    incompletePreview.components[0].children = [
      "searchInput",
      "statusSelect",
      "findBtn",
      "resultsTable",
    ];
    expect(formSurfaceSpecSchema.safeParse(incompletePreview).success).toBe(
      false,
    );

    // Preview resultKey without matching Table in same surface
    const previewNoTable = structuredClone(validPreviewSpec);
    previewNoTable.components = previewNoTable.components.filter(
      (c: { id: string }) => c.id !== "resultsTable",
    );
    previewNoTable.components[0].children = [
      "searchInput",
      "statusSelect",
      "limitSlider",
      "findBtn",
    ];
    expect(formSurfaceSpecSchema.safeParse(previewNoTable).success).toBe(false);

    // Mismatched control role (Select for title)
    const wrongRoleControl = structuredClone(validEditSpec);
    wrongRoleControl.components[1].component = "Select";
    expect(formSurfaceSpecSchema.safeParse(wrongRoleControl).success).toBe(
      false,
    );

    // Duplicate control binding for same field
    const dupControl = structuredClone(validEditSpec);
    dupControl.components.push({
      id: "titleInputDup",
      component: "Input",
      label: "Dup",
      formKey: "edit",
      fieldKey: "taskTitle",
    });
    dupControl.components[0].children.push("titleInputDup");
    expect(formSurfaceSpecSchema.safeParse(dupControl).success).toBe(false);

    // Prototype keys in forms / actions / resultKey
    const protoAction = structuredClone(validPreviewSpec);
    protoAction.actions.runPreview.resultKey = "constructor";
    protoAction.components[5].rowsPath = "/results/constructor";
    expect(formSurfaceSpecSchema.safeParse(protoAction).success).toBe(false);

    // Forged stored actionBinding taskId mismatch
    const forgedTaskBinding = structuredClone(formsV09Fixture.stored);
    forgedTaskBinding.actionBindings[0].taskId = "aaaaaaaaaaaaaaaaaaaaaaaa";
    expect(storedFormSurfaceSchema.safeParse(forgedTaskBinding).success).toBe(
      false,
    );

    // Stored formSeed missing a declared field
    const incompleteSeed = structuredClone(formsV09Fixture.stored);
    delete incompleteSeed.formSeeds.edit.values.taskPriority;
    expect(storedFormSurfaceSchema.safeParse(incompleteSeed).success).toBe(
      false,
    );
  });

  it("allows up to 10 actions across <= 4 forms and rejects 11 actions", () => {
    const buildActionsSpec = (count: number) => ({
      fallbackText: "Multi-action preview",
      components: [
        {
          id: "root",
          component: "Column",
          gap: "sm",
          children: [
            "q",
            "st",
            "lim",
            "tbl",
            ...Array.from({ length: count }, (_, i) => `b${i}`),
          ],
        },
        {
          id: "q",
          component: "Input",
          label: "Search",
          formKey: "find",
          fieldKey: "q",
        },
        {
          id: "st",
          component: "Select",
          label: "Status",
          formKey: "find",
          fieldKey: "st",
        },
        {
          id: "lim",
          component: "Slider",
          label: "Limit",
          formKey: "find",
          fieldKey: "lim",
        },
        {
          id: "tbl",
          component: "Table",
          columns: [{ key: "title", label: "Title" }],
          rowsPath: "/results/r0",
        },
        ...Array.from({ length: count }, (_, i) => ({
          id: `b${i}`,
          component: "Button",
          label: `Run ${i}`,
          actionKey: `a${i}`,
        })),
      ],
      displayData: {},
      forms: {
        find: {
          purpose: "tasks.preview",
          fields: { search: "q", status: "st", limit: "lim" },
        },
      },
      actions: Object.fromEntries(
        Array.from({ length: count }, (_, i) => [
          `a${i}`,
          { name: "tasks.preview", formKey: "find", resultKey: "r0" },
        ]),
      ),
    });

    // Duplicate resultKey is still forbidden across distinct preview actions;
    // test 10 actions with 10 distinct resultKeys and 10 tables
    const buildDistinctSpec = (count: number) => ({
      fallbackText: "Multi-action preview",
      components: [
        {
          id: "root",
          component: "Column",
          gap: "sm",
          children: [
            "q",
            "st",
            "lim",
            ...Array.from({ length: count }, (_, i) => [
              `b${i}`,
              `t${i}`,
            ]).flat(),
          ],
        },
        {
          id: "q",
          component: "Input",
          label: "Search",
          formKey: "find",
          fieldKey: "q",
        },
        {
          id: "st",
          component: "Select",
          label: "Status",
          formKey: "find",
          fieldKey: "st",
        },
        {
          id: "lim",
          component: "Slider",
          label: "Limit",
          formKey: "find",
          fieldKey: "lim",
        },
        ...Array.from({ length: count }, (_, i) => [
          {
            id: `b${i}`,
            component: "Button",
            label: `Run ${i}`,
            actionKey: `a${i}`,
          },
          {
            id: `t${i}`,
            component: "Table",
            columns: [{ key: "title", label: "Title" }],
            rowsPath: `/results/r${i}`,
          },
        ]).flat(),
      ],
      displayData: {},
      forms: {
        find: {
          purpose: "tasks.preview",
          fields: { search: "q", status: "st", limit: "lim" },
        },
      },
      actions: Object.fromEntries(
        Array.from({ length: count }, (_, i) => [
          `a${i}`,
          { name: "tasks.preview", formKey: "find", resultKey: `r${i}` },
        ]),
      ),
    });
    void buildActionsSpec;
    expect(formSurfaceSpecSchema.safeParse(buildDistinctSpec(10)).success).toBe(
      true,
    );
    expect(formSurfaceSpecSchema.safeParse(buildDistinctSpec(11)).success).toBe(
      false,
    );
  });
});
