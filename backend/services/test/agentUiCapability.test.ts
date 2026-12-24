import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import { isTaskProposalsEnabled } from "../../src/modules/a2ui/index.js";
import {
  UI_SKILL_IDS,
  isBlockMessagesEnabled,
  isProgressiveUiEnabled,
  isUiCompositionEnabled,
  isUiFormsEnabled,
  isUiInteractiveEnabled,
} from "../../src/modules/a2ui/index.js";
import { getSkillRegistry } from "../../src/modules/skills/index.js";
import {
  SkillError,
  type SkillRegistry,
} from "../../src/modules/skills/index.js";
import { createAgentSkillSession } from "../../src/modules/skills/index.js";
import {
  buildEmitReplyBlockTool,
  buildPresentInteractiveUiTool,
  buildUiSkillRequirements,
  formatDeveloperUiSkillContext,
  formatUiValidationIssues,
  parseEmitReplyBlockInput,
  parseInteractiveOrFormUiToolInput,
  parseInteractiveUiToolInput,
  parseUiToolInput,
  presentInteractiveUiTool,
  presentUiTool,
  readUiCompanionText,
  resolveUiCapability,
} from "../agentUiService.js";

describe("agentUiCapability", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("defaults A2UI_COMPOSITION_ENABLED and A2UI_TASK_PROPOSALS_ENABLED to true and A2UI_INTERACTIVE_ENABLED to true", () => {
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", undefined);
    vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", undefined);
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", undefined);
    expect(isUiCompositionEnabled()).toBe(true);
    expect(isTaskProposalsEnabled()).toBe(true);
    expect(isUiInteractiveEnabled()).toBe(true);
    expect(UI_SKILL_IDS).toEqual(["ui-composition"]);
  });

  it("requires ui-composition skill for present_interactive_ui and excludes interactive guidance when disabled", async () => {
    const registry = await getSkillRegistry();

    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "false");
    const capDisabled = resolveUiCapability(registry);
    expect(formatDeveloperUiSkillContext(registry, capDisabled)).not.toContain(
      "present_interactive_ui",
    );

    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
    const capEnabled = resolveUiCapability(registry);
    const reqs = buildUiSkillRequirements(registry, capEnabled);
    expect(reqs.get("present_interactive_ui")?.length).toBeGreaterThan(0);
    expect(formatDeveloperUiSkillContext(registry, capEnabled)).toContain(
      "present_interactive_ui",
    );
    expect(presentInteractiveUiTool.type).toBe("function");
    if (presentInteractiveUiTool.type === "function") {
      expect(presentInteractiveUiTool.function.name).toBe(
        "present_interactive_ui",
      );
      const schemaStr = JSON.stringify(
        presentInteractiveUiTool.function.parameters,
      );
      expect(schemaStr).toContain("Button");
      expect(schemaStr).toContain("task.complete");
      expect(schemaStr).toContain("actions");
    }
  });

  it("evaluates all flag combinations independently", async () => {
    const registry = await getSkillRegistry();

    for (const [compEnv, propEnv, expectedComp, expectedProp] of [
      ["false", "false", false, false],
      ["false", "true", false, true],
      ["true", "false", true, false],
      ["true", "true", true, true],
    ] as const) {
      vi.stubEnv("A2UI_COMPOSITION_ENABLED", compEnv);
      vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", propEnv);
      const capability = resolveUiCapability(registry);
      expect(capability.enabled).toBe(expectedComp);
      expect(capability.skillIds).toEqual(
        expectedComp ? ["ui-composition"] : [],
      );
      expect(isTaskProposalsEnabled()).toBe(expectedProp);
    }
  });

  it("disables UI capability and emits bounded diagnostic when configured skill is missing", () => {
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const emptyRegistry: SkillRegistry = {
      list: () => [],
      documents: () => [],
      read: (skillId: string) => {
        throw new SkillError(
          "SKILL_NOT_FOUND",
          `Unknown skill: ${skillId} at /secret/internal/path`,
        );
      },
    };

    const capability = resolveUiCapability(emptyRegistry);
    expect(capability).toEqual({ enabled: false, skillIds: [] });
    expect(warn).toHaveBeenCalledOnce();
    const diagnostic = warn.mock.calls[0][0];
    expect(diagnostic).toEqual({
      event: "ui_capability_disabled_missing_skill",
      skillId: "ui-composition",
      code: "SKILL_NOT_FOUND",
    });
    expect(JSON.stringify(diagnostic)).not.toContain("/secret/internal/path");
  });

  it("enforces provider-context evidence for present_ui and preserves existing policy", async () => {
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    const registry = await getSkillRegistry();
    const capability = resolveUiCapability(registry);
    const requirements = buildUiSkillRequirements(registry, capability);
    const session = createAgentSkillSession(registry, requirements);

    const requestIdWithoutDocument = "req-without-doc";
    const initialMessages: ChatCompletionMessageParam[] = [
      { role: "system", content: "System" },
      { role: "user", content: "Create a study table" },
    ];
    const snapWithout = session.snapshot(
      requestIdWithoutDocument,
      initialMessages,
    );
    expect(session.canExpose("present_ui", snapWithout)).toBe(false);
    session.acceptProviderContext(snapWithout);
    expect(session.canExecute("present_ui", requestIdWithoutDocument)).toBe(
      false,
    );

    // Load the ui-composition skill and record the loader exchange in provider messages
    const doc = session.load("ui-composition");
    session.recordResult("call_ui_skill", doc);
    const messagesWithDoc: ChatCompletionMessageParam[] = [
      ...initialMessages,
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_ui_skill",
            type: "function",
            function: {
              name: "load_skill",
              arguments: JSON.stringify({ skillId: "ui-composition" }),
            },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: "call_ui_skill",
        content: JSON.stringify(doc),
      },
    ];

    const requestIdWithDocument = "req-with-doc";
    const snapWith = session.snapshot(requestIdWithDocument, messagesWithDoc);
    expect(session.canExpose("present_ui", snapWith)).toBe(true);
    session.acceptProviderContext(snapWith);

    expect(session.canExecute("present_ui", requestIdWithoutDocument)).toBe(
      false,
    );
    expect(session.canExecute("present_ui", requestIdWithDocument)).toBe(true);

    // Cannot weaken existing specialist_tool policy with empty per-session requirements
    const attemptWeaken = createAgentSkillSession(
      registry,
      new Map([["specialist_tool", []]]),
    );
    const weakenSnap = attemptWeaken.snapshot("req-weaken", initialMessages);
    attemptWeaken.acceptProviderContext(weakenSnap);
    expect(attemptWeaken.canExecute("specialist_tool", "req-weaken")).toBe(
      false,
    );
  });

  it("supplies versioned catalog schema in presentUiTool parameters and formats developer skill summary", async () => {
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    const registry = await getSkillRegistry();
    const capability = resolveUiCapability(registry);
    const contextText = formatDeveloperUiSkillContext(registry, capability);

    expect(contextText).toContain("ui-composition");
    expect(contextText).toContain("load_skill");
    expect(contextText).toContain("never invent numbers");
    expect(contextText).not.toContain("proactively consider A2UI");
    expect(contextText).not.toContain(
      "statistics, a summary, a progress report",
    );
    expect(presentUiTool.type).toBe("function");
    if (presentUiTool.type === "function") {
      expect(presentUiTool.function.name).toBe("present_ui");
      const schemaStr = JSON.stringify(presentUiTool.function.parameters);
      expect(schemaStr).toContain("fallbackText");
      expect(schemaStr).toContain("components");
      expect(schemaStr).toContain("displayData");
      expect(schemaStr).toContain("Column");
      expect(schemaStr).toContain("Table");
    }

    // Verify all JSON examples in SKILL.md are valid against Task 1 schemas
    const skillDoc = registry.read("ui-composition");
    expect(skillDoc.text).toContain("## 1. Choose the response mode");
    expect(skillDoc.text).toContain("## 3. How to select components");
    expect(skillDoc.text).toContain("### Common patterns");
    const jsonBlocks = [
      ...skillDoc.text.matchAll(/```json\r?\n([\s\S]*?)```/g),
    ].map((m) => JSON.parse(m[1]));
    expect(jsonBlocks).toHaveLength(9);
    expect(JSON.stringify(jsonBlocks)).not.toContain("tasks.preview");
    const { companionText, ...readOnlySpec } = jsonBlocks[0];
    expect(readUiCompanionText(companionText)).toBe(companionText);
    expect(() => parseUiToolInput(readOnlySpec, "readonly")).not.toThrow();
    expect(readUiCompanionText(jsonBlocks[1].companionText)).toBeTruthy();
    expect(readUiCompanionText(jsonBlocks[2].companionText)).toBeTruthy();
    expect(Array.isArray(jsonBlocks[1].items)).toBe(true);
    expect(jsonBlocks[1].presentation).toBeUndefined();
    expect(() =>
      parseUiToolInput(jsonBlocks[2].presentation, "proposal"),
    ).not.toThrow();
    const { companionText: interactiveCompanionText, ...interactiveSpec } =
      jsonBlocks[3];
    expect(readUiCompanionText(interactiveCompanionText)).toBe(
      interactiveCompanionText,
    );
    expect(() => parseInteractiveUiToolInput(interactiveSpec)).not.toThrow();
    const { companionText: formCompanionText, ...formSpec } = jsonBlocks[4];
    expect(readUiCompanionText(formCompanionText)).toBe(formCompanionText);
    expect(() =>
      parseInteractiveOrFormUiToolInput(formSpec, true),
    ).not.toThrow();
    for (const idx of [5, 6, 7, 8]) {
      const { companionText: ctxCompanion, ...ctxSpec } = jsonBlocks[idx];
      expect(readUiCompanionText(ctxCompanion)).toBe(ctxCompanion);
      expect(() =>
        parseInteractiveOrFormUiToolInput(ctxSpec, true, true),
      ).not.toThrow();
    }
    expect(formSpec.forms.f.purpose).toBe("task.edit");
    expect(() =>
      parseInteractiveOrFormUiToolInput(formSpec, true),
    ).not.toThrow();
  });

  it("defaults CHAT_BLOCK_MESSAGES_ENABLED to true and gates emit_reply_block skill requirements by emitted kind", async () => {
    vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", undefined);
    expect(isBlockMessagesEnabled()).toBe(true);

    vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", "true");
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
    expect(isBlockMessagesEnabled()).toBe(true);

    const registry = await getSkillRegistry();
    const capability = resolveUiCapability(registry);
    const reqs = buildUiSkillRequirements(registry, capability);
    expect(reqs.get("emit_reply_block_readonly")?.length).toBeGreaterThan(0);
    expect(reqs.get("emit_reply_block_interactive")?.length).toBeGreaterThan(0);
    expect(formatDeveloperUiSkillContext(registry, capability)).toContain(
      "emit_reply_block",
    );
  });

  it("defaults A2UI_FORMS_ENABLED to true and gates v2 form guidance and schemas cleanly", async () => {
    vi.stubEnv("A2UI_FORMS_ENABLED", undefined);
    expect(isUiFormsEnabled()).toBe(true);

    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
    vi.stubEnv("A2UI_FORMS_ENABLED", "false");

    const registry = await getSkillRegistry();
    const capability = resolveUiCapability(registry);
    const disabledContext = formatDeveloperUiSkillContext(registry, capability);
    expect(disabledContext).not.toContain("task.update");
    expect(disabledContext).not.toContain("tasks.preview");

    const disabledInteractiveTool = buildPresentInteractiveUiTool(false);
    expect(JSON.stringify(disabledInteractiveTool)).not.toContain(
      "tasks.preview",
    );
    const disabledBlockTool = buildEmitReplyBlockTool(true, false);
    expect(JSON.stringify(disabledBlockTool)).not.toContain("tasks.preview");

    vi.stubEnv("A2UI_FORMS_ENABLED", "true");
    const enabledContext = formatDeveloperUiSkillContext(registry, capability);
    expect(enabledContext).toContain("task.update");
    expect(enabledContext).toContain("task.edit");
    expect(enabledContext).not.toContain("tasks.preview");
    expect(enabledContext).toContain("Input");
    expect(enabledContext).toContain("Select");
    expect(enabledContext).not.toContain("Slider");

    const enabledInteractiveTool = buildPresentInteractiveUiTool(true);
    expect(JSON.stringify(enabledInteractiveTool)).toContain("task.update");
    expect(JSON.stringify(enabledInteractiveTool)).toContain("task.edit");
    expect(JSON.stringify(enabledInteractiveTool)).not.toContain(
      "tasks.preview",
    );
    const enabledBlockTool = buildEmitReplyBlockTool(true, true);
    expect(JSON.stringify(enabledBlockTool)).toContain("task.edit");
    expect(JSON.stringify(enabledBlockTool)).toContain("task.update");
    expect(JSON.stringify(enabledBlockTool)).not.toContain("tasks.preview");
  });

  it("defaults A2UI_PROGRESSIVE_ENABLED to true and requires CHAT_BLOCK_MESSAGES_ENABLED=true", () => {
    vi.stubEnv("A2UI_PROGRESSIVE_ENABLED", undefined);
    vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", undefined);
    expect(isProgressiveUiEnabled()).toBe(true);

    vi.stubEnv("A2UI_PROGRESSIVE_ENABLED", "true");
    vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", "false");
    expect(isProgressiveUiEnabled()).toBe(false);

    vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", "true");
    expect(isProgressiveUiEnabled()).toBe(true);
  });

  it("surfaces specific form validation issues for emit_reply_block instead of opaque union errors", () => {
    let capturedError: unknown;
    try {
      parseEmitReplyBlockInput(
        {
          kind: "interactive",
          spec: {
            fallbackText: "Edit priority",
            components: [
              {
                id: "root",
                component: "Column",
                children: ["prioritySel", "saveBtn"],
                gap: "md",
              },
              {
                id: "prioritySel",
                component: "Select",
                label: "Priority",
                formKey: "editForm",
                fieldKey: "priority",
                options: ["Low", "Medium", "High"],
              },
              {
                id: "saveBtn",
                component: "Button",
                label: "Save",
                actionKey: "saveAction",
              },
            ],
            displayData: {},
            forms: {
              editForm: {
                purpose: "task.edit",
                fields: { priority: "priority" },
              },
            },
            actions: {
              saveAction: {
                name: "task.update",
                taskId: "0123456789abcdef01234567",
                formKey: "editForm",
              },
            },
          },
        },
        true,
      );
    } catch (error) {
      capturedError = error;
    }

    expect(capturedError).toBeDefined();
    const issues = formatUiValidationIssues(capturedError);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((issue) => issue.message !== "Invalid input")).toBe(
      true,
    );
    const joined = issues.map((i) => `${i.path}:${i.message}`).join(" | ");
    expect(joined).toContain("title");
  });

  it("documents exact v2 form control props and fields in tools and ui-composition skill", async () => {
    const interactiveSchemaText = JSON.stringify(
      buildPresentInteractiveUiTool(true),
    );
    const blockSchemaText = JSON.stringify(buildEmitReplyBlockTool(true, true));

    for (const schemaText of [interactiveSchemaText, blockSchemaText]) {
      expect(schemaText).toContain("title");
      expect(schemaText).toContain("priority");
      expect(schemaText).toContain("task.edit");
      expect(schemaText).toContain("task.update");
      expect(schemaText).not.toContain("tasks.preview");
      for (const field of ["search", "status", "limit"]) {
        expect(schemaText).not.toContain(`"${field}"`);
      }
      expect(schemaText).toContain("formKey");
      expect(schemaText).toContain("fieldKey");
    }

    const registry = await getSkillRegistry();
    const skillDoc = registry.read("ui-composition", "SKILL.md").text;
    expect(skillDoc).toContain('"purpose": "task.edit"');
    expect(skillDoc).not.toContain('"purpose": "tasks.preview"');
    expect(skillDoc).not.toContain('"rowsPath": "/results/');
    expect(skillDoc).toContain("natural text or a Markdown table");
    expect(skillDoc).toContain("Search/filter forms have been removed");
  });

  it("accepts explicitly tagged dueDate-only v3 contextual input only when both forms and contextual opt-ins are true", () => {
    const v3DueDateSpec = {
      catalogId: "urn:orbit:a2ui:interactive:v3",
      fallbackText: "Edit the task deadline and save.",
      components: [
        {
          id: "root",
          component: "Card",
          title: "Task deadline",
          children: ["deadline", "save"],
        },
        {
          id: "deadline",
          component: "DateTimeInput",
          label: "Due date",
          formKey: "schedule",
          fieldKey: "deadline",
        },
        {
          id: "save",
          component: "Button",
          label: "Save deadline",
          actionKey: "saveDeadline",
        },
      ],
      displayData: {},
      forms: {
        schedule: {
          purpose: "task.edit",
          fields: { dueDate: "deadline" },
        },
      },
      actions: {
        saveDeadline: {
          name: "task.update",
          id: "0123456789abcdef01234567",
          formKey: "schedule",
        },
      },
    };

    const parseFn = parseInteractiveOrFormUiToolInput as (
      input: unknown,
      includeForms: boolean,
      includeContextual?: boolean,
    ) => unknown;

    // Existing two-argument call must reject v3
    expect(() => parseFn(v3DueDateSpec, true)).toThrow();
    // Explicit false contextual opt-in must reject v3
    expect(() => parseFn(v3DueDateSpec, true, false)).toThrow();
    // Forms disabled must reject v3 even if contextual opt-in is true
    expect(() => parseFn(v3DueDateSpec, false, true)).toThrow();

    // Incomplete untagged v2 map must still reject
    const incompleteV2Spec = {
      fallbackText: "Edit priority",
      components: [
        {
          id: "root",
          component: "Column",
          gap: "md",
          children: ["prioritySel", "saveBtn"],
        },
        {
          id: "prioritySel",
          component: "Select",
          label: "Priority",
          formKey: "edit",
          fieldKey: "priority",
        },
        {
          id: "saveBtn",
          component: "Button",
          label: "Save",
          actionKey: "save",
        },
      ],
      displayData: {},
      forms: {
        edit: {
          purpose: "task.edit",
          fields: { priority: "priority" },
        },
      },
      actions: {
        save: {
          name: "task.update",
          taskId: "0123456789abcdef01234567",
          formKey: "edit",
        },
      },
    };
    expect(() => parseFn(incompleteV2Spec, true, true)).toThrow();

    // Explicitly tagged v3 with both opt-ins true must succeed
    const parsed = parseFn(v3DueDateSpec, true, true) as {
      catalogId?: string;
    };
    expect(parsed.catalogId).toBe("urn:orbit:a2ui:interactive:v3");
  });

  it("gates v3 authoring tool schemas, emit_reply_block parsing, and skill context behind A2UI_CONTEXTUAL_ACTIONS_ENABLED", async () => {
    const registry = await getSkillRegistry();
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
    vi.stubEnv("A2UI_FORMS_ENABLED", "true");
    vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "false");

    const cap = resolveUiCapability(registry);
    expect(formatDeveloperUiSkillContext(registry, cap)).not.toContain(
      "urn:orbit:a2ui:interactive:v3",
    );

    const buildInteractive = buildPresentInteractiveUiTool as (
      includeForms: boolean,
      includeContextual?: boolean,
    ) => unknown;
    const buildBlock = buildEmitReplyBlockTool as (
      includeInteractive: boolean,
      includeForms?: boolean,
      includeContextual?: boolean,
    ) => unknown;
    const parseBlock = parseEmitReplyBlockInput as (
      input: unknown,
      includeForms?: boolean,
      includeContextual?: boolean,
    ) => unknown;

    expect(JSON.stringify(buildInteractive(true, false))).not.toContain(
      "urn:orbit:a2ui:interactive:v3",
    );
    expect(JSON.stringify(buildBlock(true, true, false))).not.toContain(
      "urn:orbit:a2ui:interactive:v3",
    );

    vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "true");
    expect(formatDeveloperUiSkillContext(registry, cap)).toContain(
      "urn:orbit:a2ui:interactive:v3",
    );
    expect(JSON.stringify(buildInteractive(true, true))).toContain(
      "urn:orbit:a2ui:interactive:v3",
    );
    expect(JSON.stringify(buildBlock(true, true, true))).toContain(
      "urn:orbit:a2ui:interactive:v3",
    );

    const v3Block = {
      kind: "interactive",
      spec: {
        catalogId: "urn:orbit:a2ui:interactive:v3",
        fallbackText: "Edit deadline.",
        components: [
          {
            id: "root",
            component: "Card",
            title: "Deadline",
            children: ["due", "save"],
          },
          {
            id: "due",
            component: "DateTimeInput",
            label: "Due date",
            formKey: "schedule",
            fieldKey: "deadline",
          },
          {
            id: "save",
            component: "Button",
            label: "Save",
            actionKey: "saveDue",
          },
        ],
        displayData: {},
        forms: {
          schedule: {
            purpose: "task.edit",
            fields: { dueDate: "deadline" },
          },
        },
        actions: {
          saveDue: {
            name: "task.update",
            id: "0123456789abcdef01234567",
            formKey: "schedule",
          },
        },
      },
    };
    expect(() => parseBlock(v3Block, true, false)).toThrow();
    expect(() => parseBlock(v3Block, true, true)).not.toThrow();
  });
});
