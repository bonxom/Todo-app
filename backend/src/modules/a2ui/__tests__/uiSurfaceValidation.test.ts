import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseSurfaceSpec } from "../validations/uiSurfaceValidation.js";

const fixturePath = resolve(
  process.cwd(),
  "../frontend/src/test/fixtures/ui-composition-spec.json",
);
const fixture = JSON.parse(readFileSync(fixturePath, "utf-8"));

describe("uiSurfaceValidation", () => {
  it("accepts valid readonly and proposal fixtures", () => {
    expect(parseSurfaceSpec(fixture.readonly, "readonly")).toEqual(
      fixture.readonly,
    );
    expect(parseSurfaceSpec(fixture.proposal, "proposal")).toEqual(
      fixture.proposal,
    );
  });

  it("accepts a proposal spec using a single TaskProposalForm", () => {
    const spec = {
      fallbackText: "Proposed tasks",
      components: [
        {
          id: "root",
          component: "Column",
          children: ["heading", "form"],
          gap: "md",
        },
        {
          id: "heading",
          component: "Text",
          value: { literal: "Tasks" },
          emphasis: "heading",
        },
        {
          id: "form",
          component: "TaskProposalForm",
        },
      ],
      displayData: {},
    };
    expect(parseSurfaceSpec(spec, "proposal")).toEqual(spec);
  });

  it("rejects a cycle before processing messages", () => {
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            { id: "root", component: "Column", children: ["root"], gap: "md" },
          ],
          displayData: {},
        },
        "readonly",
      ),
    ).toThrow();

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            { id: "root", component: "Column", children: ["a"], gap: "md" },
            { id: "a", component: "Card", children: ["b"] },
            { id: "b", component: "Card", children: ["a"] },
          ],
          displayData: {},
        },
        "readonly",
      ),
    ).toThrow();
  });

  it("rejects duplicate IDs, missing root, and missing child references", () => {
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            { id: "root", component: "Card", children: ["child"] },
            { id: "root", component: "Card", children: [] },
          ],
          displayData: {},
        },
        "readonly",
      ),
    ).toThrow();

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [{ id: "main", component: "Card", children: [] }],
          displayData: {},
        },
        "readonly",
      ),
    ).toThrow();

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            { id: "root", component: "Card", children: ["nonexistent"] },
          ],
          displayData: {},
        },
        "readonly",
      ),
    ).toThrow();
  });

  it("rejects multiple parents and unreachable orphan nodes", () => {
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Diamond",
          components: [
            {
              id: "root",
              component: "Column",
              children: ["left", "right"],
              gap: "sm",
            },
            { id: "left", component: "Card", children: ["shared"] },
            { id: "right", component: "Card", children: ["shared"] },
            {
              id: "shared",
              component: "Text",
              value: { literal: "Shared" },
              emphasis: "normal",
            },
          ],
          displayData: {},
        },
        "readonly",
      ),
    ).toThrow();

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Orphan",
          components: [
            { id: "root", component: "Card", children: [] },
            {
              id: "orphan",
              component: "Text",
              value: { literal: "Unreachable" },
              emphasis: "normal",
            },
          ],
          displayData: {},
        },
        "readonly",
      ),
    ).toThrow();
  });

  it("accepts nesting depth 10 and rejects depth 11", () => {
    const makeChain = (depth: number) =>
      Array.from({ length: depth }, (_, i) => {
        const id = i === 0 ? "root" : `node_${i}`;
        const nextId = i < depth - 1 ? [`node_${i + 1}`] : [];
        return {
          id,
          component: "Card" as const,
          children: nextId,
        };
      });

    expect(
      parseSurfaceSpec(
        {
          fallbackText: "Depth 10",
          components: makeChain(10),
          displayData: {},
        },
        "readonly",
      ).components,
    ).toHaveLength(10);

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Depth 11",
          components: makeChain(11),
          displayData: {},
        },
        "readonly",
      ),
    ).toThrow();
  });

  it("accepts 100 components and rejects 101 components", () => {
    const makeWide = (total: number) => {
      const childIds = Array.from(
        { length: total - 1 },
        (_, i) => `c_${i + 1}`,
      );
      return [
        {
          id: "root",
          component: "Column" as const,
          children: childIds,
          gap: "none" as const,
        },
        ...childIds.map((id) => ({
          id,
          component: "Text" as const,
          value: { literal: "item" },
          emphasis: "normal" as const,
        })),
      ];
    };

    expect(
      parseSurfaceSpec(
        {
          fallbackText: "100 nodes",
          components: makeWide(100),
          displayData: {},
        },
        "readonly",
      ).components,
    ).toHaveLength(100);

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "101 nodes",
          components: makeWide(101),
          displayData: {},
        },
        "readonly",
      ),
    ).toThrow();
  });

  it("rejects unknown properties, unsupported actions, and injected task bindings", () => {
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            {
              id: "root",
              component: "Text",
              value: { literal: "Hi" },
              emphasis: "normal",
              style: "color:red",
            },
          ],
          displayData: {},
        },
        "readonly",
      ),
    ).toThrow();

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            {
              id: "root",
              component: "TaskProposalForm",
              proposal: { path: "/proposal" },
            },
          ],
          displayData: {},
        },
        "proposal",
      ),
    ).toThrow();

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            {
              id: "root",
              component: "TaskProposalForm",
              onClick: { endpoint: "/api/tasks" },
            },
          ],
          displayData: {},
        },
        "proposal",
      ),
    ).toThrow();
  });

  it("treats HTML strings as plain text scalars without rejecting valid text", () => {
    const spec = {
      fallbackText: "Markup literal test",
      components: [
        {
          id: "root",
          component: "Text" as const,
          value: { literal: "<script>alert(1)</script><b>bold</b>" },
          emphasis: "normal" as const,
        },
      ],
      displayData: {},
    };
    const parsed = parseSurfaceSpec(spec, "readonly");
    expect(parsed.components[0]).toEqual(spec.components[0]);
  });

  it("rejects /proposal, /requestId, arbitrary JSON pointers, and prototype keys", () => {
    for (const badPath of [
      "/proposal",
      "/proposal/items",
      "/requestId",
      "/display/nested/key",
      "/other/value",
      "display/value",
      "/display/__proto__",
      "/display/constructor",
      "/display/prototype",
      "/display/toString",
    ]) {
      expect(() =>
        parseSurfaceSpec(
          {
            fallbackText: "Bad path",
            components: [
              {
                id: "root",
                component: "Text",
                value: { path: badPath },
                emphasis: "normal",
              },
            ],
            displayData: { value: "ok" },
          },
          "readonly",
        ),
      ).toThrow();
    }

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Bad display key",
          components: [{ id: "root", component: "Card", children: [] }],
          displayData: { constructor: "bad" },
        },
        "readonly",
      ),
    ).toThrow();
  });

  it("enforces Text scalar bindings and Table column/row constraints", () => {
    // Text bound to array fails
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            {
              id: "root",
              component: "Text",
              value: { path: "/display/rows" },
              emphasis: "normal",
            },
          ],
          displayData: { rows: [{ a: 1 }] },
        },
        "readonly",
      ),
    ).toThrow();

    // Table bound to scalar fails
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            {
              id: "root",
              component: "Table",
              columns: [{ key: "a", label: "A" }],
              rowsPath: "/display/scalar",
            },
          ],
          displayData: { scalar: "not an array" },
        },
        "readonly",
      ),
    ).toThrow();

    // Table row column mismatch (missing key or extra key)
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            {
              id: "root",
              component: "Table",
              columns: [
                { key: "a", label: "A" },
                { key: "b", label: "B" },
              ],
              rowsPath: "/display/rows",
            },
          ],
          displayData: { rows: [{ a: "only a" }] },
        },
        "readonly",
      ),
    ).toThrow();

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            {
              id: "root",
              component: "Table",
              columns: [{ key: "a", label: "A" }],
              rowsPath: "/display/rows",
            },
          ],
          displayData: { rows: [{ a: "ok", extra: "bad" }] },
        },
        "readonly",
      ),
    ).toThrow();

    // Duplicate column keys
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Plan",
          components: [
            {
              id: "root",
              component: "Table",
              columns: [
                { key: "a", label: "A1" },
                { key: "a", label: "A2" },
              ],
              rowsPath: "/display/rows",
            },
          ],
          displayData: { rows: [] },
        },
        "readonly",
      ),
    ).toThrow();

    // 13 columns rejected, 12 columns and 50 rows accepted, 51 rows rejected
    const twelveCols = Array.from({ length: 12 }, (_, i) => ({
      key: `col_${i}`,
      label: `Col ${i}`,
    }));
    const rowObj = Object.fromEntries(
      twelveCols.map((c, i) => [c.key, i % 2 === 0 ? `val_${i}` : i]),
    );
    const fiftyRows = Array.from({ length: 50 }, () => ({ ...rowObj }));

    expect(
      parseSurfaceSpec(
        {
          fallbackText: "Max table",
          components: [
            {
              id: "root",
              component: "Table",
              columns: twelveCols,
              rowsPath: "/display/rows",
            },
          ],
          displayData: { rows: fiftyRows },
        },
        "readonly",
      ).displayData.rows,
    ).toHaveLength(50);

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Too many cols",
          components: [
            {
              id: "root",
              component: "Table",
              columns: [...twelveCols, { key: "col_12", label: "Col 12" }],
              rowsPath: "/display/rows",
            },
          ],
          displayData: { rows: [] },
        },
        "readonly",
      ),
    ).toThrow();

    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Too many rows",
          components: [
            {
              id: "root",
              component: "Table",
              columns: twelveCols,
              rowsPath: "/display/rows",
            },
          ],
          displayData: { rows: [...fiftyRows, { ...rowObj }] },
        },
        "readonly",
      ),
    ).toThrow();
  });

  it("enforces mode rules for task components", () => {
    expect(() => parseSurfaceSpec(fixture.proposal, "readonly")).toThrow();
    expect(() => parseSurfaceSpec(fixture.readonly, "proposal")).toThrow();

    // Mixing TaskProposalForm with TaskList/TaskProposalActions is invalid
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Mixed",
          components: [
            {
              id: "root",
              component: "Column",
              children: ["form", "list", "actions"],
              gap: "sm",
            },
            { id: "form", component: "TaskProposalForm" },
            { id: "list", component: "TaskList" },
            { id: "actions", component: "TaskProposalActions" },
          ],
          displayData: {},
        },
        "proposal",
      ),
    ).toThrow();

    // TaskList without TaskProposalActions is invalid
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Incomplete split",
          components: [
            {
              id: "root",
              component: "Column",
              children: ["list"],
              gap: "sm",
            },
            { id: "list", component: "TaskList" },
          ],
          displayData: {},
        },
        "proposal",
      ),
    ).toThrow();
  });

  it("rejects oversized Unicode payloads exceeding 128 KiB before traversal", () => {
    // 45,000 3-byte UTF-8 characters = 135,000 bytes (> 131,072 bytes)
    const bigEmoji = "ă".repeat(70_000);
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Oversized",
          components: [
            {
              id: "root",
              component: "Text",
              value: { literal: bigEmoji },
              emphasis: "normal",
            },
          ],
          displayData: {},
        },
        "readonly",
      ),
    ).toThrow(/128 KiB/);
  });

  it("accepts Card headers/tones, Stat, Chart (bar/line/doughnut), and Diagram nodes and rejects invalid visual bindings", () => {
    const validVisualSpec = {
      fallbackText: "Weekly Dashboard",
      components: [
        {
          id: "root",
          component: "Column" as const,
          children: ["kpiCard", "hoursChart", "splitDonut", "flowDiagram"],
          gap: "md" as const,
        },
        {
          id: "kpiCard",
          component: "Card" as const,
          title: "Overview",
          subtitle: "Week 1 targets",
          tone: "accent" as const,
          children: ["hoursStat"],
        },
        {
          id: "hoursStat",
          component: "Stat" as const,
          label: "Total Study Hours",
          value: { path: "/display/totalHours" },
          caption: "75% of weekly goal",
          progress: 75,
          tone: "success" as const,
        },
        {
          id: "hoursChart",
          component: "Chart" as const,
          chartType: "bar" as const,
          title: "Daily Study & Workout Hours",
          rowsPath: "/display/dailyMetrics",
          labelKey: "day",
          series: [
            { key: "study", label: "Study (h)" },
            { key: "gym", label: "Gym (h)" },
          ],
        },
        {
          id: "splitDonut",
          component: "Chart" as const,
          chartType: "doughnut" as const,
          title: "Time Split",
          rowsPath: "/display/splitMetrics",
          labelKey: "category",
          series: [{ key: "hours", label: "Hours" }],
        },
        {
          id: "flowDiagram",
          component: "Diagram" as const,
          title: "Study Workflow",
          value: { path: "/display/mermaidCode" },
        },
      ],
      displayData: {
        totalHours: "12h",
        dailyMetrics: [
          { day: "Mon", study: 2, gym: 1 },
          { day: "Wed", study: 1.5, gym: 1 },
        ],
        splitMetrics: [
          { category: "IELTS", hours: 8 },
          { category: "Gym", hours: 4 },
        ],
        mermaidCode: "flowchart LR\n  A[Read] --> B[Practice]",
      },
    };

    expect(parseSurfaceSpec(validVisualSpec, "readonly")).toEqual(
      validVisualSpec,
    );

    // Reject Chart when series value in displayData is not a finite number
    expect(() =>
      parseSurfaceSpec(
        {
          ...validVisualSpec,
          displayData: {
            ...validVisualSpec.displayData,
            dailyMetrics: [{ day: "Mon", study: "two", gym: 1 }],
          },
        },
        "readonly",
      ),
    ).toThrow(/number/i);

    // Reject doughnut Chart with multiple series
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Bad doughnut",
          components: [
            {
              id: "root",
              component: "Chart",
              chartType: "doughnut",
              rowsPath: "/display/rows",
              labelKey: "day",
              series: [
                { key: "a", label: "A" },
                { key: "b", label: "B" },
              ],
            },
          ],
          displayData: { rows: [{ day: "Mon", a: 1, b: 2 }] },
        },
        "readonly",
      ),
    ).toThrow(/doughnut/i);

    // Reject Diagram bound to non-string or blank string
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Bad diagram",
          components: [
            {
              id: "root",
              component: "Diagram",
              value: { path: "/display/num" },
            },
          ],
          displayData: { num: 42 },
        },
        "readonly",
      ),
    ).toThrow(/Diagram/i);
  });

  it("validates optional Stat/Chart semantic roles and rejects ambiguous or invalid semantic combinations", () => {
    const validSemantic = {
      fallbackText: "Status summary",
      components: [
        {
          id: "root",
          component: "Column" as const,
          children: ["totalStat", "doneStat", "statusDonut", "trendLine"],
          gap: "md" as const,
        },
        {
          id: "totalStat",
          component: "Stat" as const,
          label: "Total",
          value: { literal: 15 },
          semantic: "total" as const,
          tone: "accent" as const,
        },
        {
          id: "doneStat",
          component: "Stat" as const,
          label: "Completed",
          value: { literal: 10 },
          semantic: "completed" as const,
        },
        {
          id: "statusDonut",
          component: "Chart" as const,
          chartType: "doughnut" as const,
          rowsPath: "/display/statusRows",
          labelKey: "statusLabel",
          rowSemanticKey: "statusRole",
          series: [{ key: "count", label: "Tasks" }],
        },
        {
          id: "trendLine",
          component: "Chart" as const,
          chartType: "line" as const,
          rowsPath: "/display/trendRows",
          labelKey: "day",
          series: [
            {
              key: "done",
              label: "Completed",
              semantic: "completed" as const,
            },
            {
              key: "active",
              label: "In progress",
              semantic: "in-progress" as const,
            },
          ],
        },
      ],
      displayData: {
        statusRows: [
          { statusLabel: "Hoàn thành", statusRole: "completed", count: 10 },
          { statusLabel: "Đã từ bỏ", statusRole: "given-up", count: 4 },
          { statusLabel: "Đang làm", statusRole: "in-progress", count: 1 },
        ],
        trendRows: [
          { day: "Mon", done: 4, active: 2 },
          { day: "Tue", done: 6, active: 1 },
        ],
      },
    };
    expect(parseSurfaceSpec(validSemantic, "readonly")).toEqual(validSemantic);

    // Reject simultaneous rowSemanticKey and series[].semantic
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Ambiguous",
          components: [
            {
              id: "root",
              component: "Chart",
              chartType: "bar",
              rowsPath: "/display/rows",
              labelKey: "label",
              rowSemanticKey: "role",
              series: [{ key: "count", label: "Count", semantic: "completed" }],
            },
          ],
          displayData: {
            rows: [{ label: "Done", role: "completed", count: 10 }],
          },
        },
        "readonly",
      ),
    ).toThrow();

    // Reject rowSemanticKey on line chart
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Line with rowSemanticKey",
          components: [
            {
              id: "root",
              component: "Chart",
              chartType: "line",
              rowsPath: "/display/rows",
              labelKey: "label",
              rowSemanticKey: "role",
              series: [{ key: "count", label: "Count" }],
            },
          ],
          displayData: {
            rows: [{ label: "Done", role: "completed", count: 10 }],
          },
        },
        "readonly",
      ),
    ).toThrow();

    // Reject series[].semantic on doughnut chart
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Doughnut with series semantic",
          components: [
            {
              id: "root",
              component: "Chart",
              chartType: "doughnut",
              rowsPath: "/display/rows",
              labelKey: "label",
              series: [{ key: "count", label: "Count", semantic: "completed" }],
            },
          ],
          displayData: {
            rows: [{ label: "Done", count: 10 }],
          },
        },
        "readonly",
      ),
    ).toThrow();

    // Reject invalid row semantic role in displayData
    expect(() =>
      parseSurfaceSpec(
        {
          fallbackText: "Bad row role",
          components: [
            {
              id: "root",
              component: "Chart",
              chartType: "bar",
              rowsPath: "/display/rows",
              labelKey: "label",
              rowSemanticKey: "role",
              series: [{ key: "count", label: "Count" }],
            },
          ],
          displayData: {
            rows: [{ label: "Done", role: "purple", count: 10 }],
          },
        },
        "readonly",
      ),
    ).toThrow();
  });
});
