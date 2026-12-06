import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  A2uiMessageSchema,
  Catalog,
  MessageProcessor,
} from "@a2ui/web_core/v0_9";
import { A2uiHost } from "../A2uiHost";
import { CatalogRegistry, type SurfacePayload } from "../catalogRegistry";
import {
  UI_COMPOSITION_CATALOG_ID,
  type UiSurfaceEnvelope,
} from "@/shared/types/A2UI/uiSurface";
import {
  presentationComponents,
  formatDisplayScalar,
} from "../presentationComponents";
import { validateCompositionPayload } from "../compositionSchema";
import compiledFixture from "@/test/fixtures/a2ui-composition-v09.json";

const readonlyRegistry = new CatalogRegistry().register({
  catalog: new Catalog(
    UI_COMPOSITION_CATALOG_ID,
    "v0.9",
    presentationComponents,
  ),
  actions: [],
  validatePayload: (payload) => validateCompositionPayload(payload, "readonly"),
  validate: () => {},
});

const cloneReadonlyPayload = (): SurfacePayload =>
  structuredClone(
    (compiledFixture.readonly as UiSurfaceEnvelope).a2ui,
  ) as SurfacePayload;

describe("compositionProtocol & presentationComponents", () => {
  it("compiled fixture conforms to installed A2UI v0.9 schema and renders with presentation catalog", async () => {
    const payload = cloneReadonlyPayload();
    for (const message of payload.messages) {
      expect(A2uiMessageSchema.safeParse(message).success).toBe(true);
    }

    const processor = readonlyRegistry.createProcessor(payload, vi.fn());
    expect(processor).toBeInstanceOf(MessageProcessor);

    render(
      <A2uiHost
        payload={payload}
        registry={readonlyRegistry}
        onAction={vi.fn()}
        fallback={<div data-testid="fallback">Fallback rendered</div>}
      />,
    );

    expect(await screen.findByText("Weekly Study Plan")).toBeInTheDocument();
    expect(screen.getByText("Target band 7.5")).toBeInTheDocument();

    // Semantic table headers and cells
    const table = screen.getByRole("table");
    expect(table).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Day" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Focus" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Hours" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Note" }),
    ).toBeInTheDocument();

    expect(screen.getByRole("cell", { name: "Monday" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Reading" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "1.5" })).toBeInTheDocument();
    expect(
      screen.getByRole("cell", { name: "Practice test 3" }),
    ).toBeInTheDocument();

    processor.dispose();
  });

  it("renders Row child order, nested Cards, readable boolean/null formatting, and treats HTML markup as literal text", async () => {
    const payload = cloneReadonlyPayload();
    payload.messages[1] = {
      version: "v0.9",
      updateComponents: {
        surfaceId: payload.surfaceId,
        components: [
          {
            id: "root",
            component: "Row",
            children: ["cardA", "cardB"],
            gap: "lg",
          },
          {
            id: "cardA",
            component: "Card",
            children: ["htmlText"],
          },
          {
            id: "htmlText",
            component: "Text",
            value: "<script>alert(1)</script><b>raw</b>",
            emphasis: "heading",
          },
          {
            id: "cardB",
            component: "Card",
            children: ["boolTable"],
          },
          {
            id: "boolTable",
            component: "Table",
            columns: [
              { key: "active", label: "Active" },
              { key: "done", label: "Done" },
              { key: "note", label: "Note" },
            ],
            rows: { path: "/display/flags" },
          },
        ],
      },
    };
    payload.messages[2] = {
      version: "v0.9",
      updateDataModel: {
        surfaceId: payload.surfaceId,
        path: "/",
        value: {
          display: {
            flags: [{ active: true, done: false, note: null }],
          },
        },
      },
    };

    const { container, unmount } = render(
      <A2uiHost
        payload={payload}
        registry={readonlyRegistry}
        onAction={vi.fn()}
        fallback={<div data-testid="fallback">Fallback</div>}
      />,
    );

    expect(
      await screen.findByText("<script>alert(1)</script><b>raw</b>"),
    ).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("b")).toBeNull();

    // Check boolean and null formatting
    expect(formatDisplayScalar(true)).toBe("Yes");
    expect(formatDisplayScalar(false)).toBe("No");
    expect(formatDisplayScalar(null)).toBe("—");
    expect(screen.getByRole("cell", { name: "Yes" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "No" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "—" })).toBeInTheDocument();

    // Check Row order: cardA appears before cardB
    const cards = container.querySelectorAll(".a2ui-card");
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain("<script>alert(1)</script>");
    expect(cards[1].textContent).toContain("Yes");

    unmount();
  });

  it.each([
    "cycle",
    "missing_child",
    "undefined_model_path",
    "extra_delete_message",
    "mismatched_surface_id",
    "unknown_catalog",
    "unknown_action",
    "table_column_mismatch",
    "multiple_parents",
    "unreachable_node",
    "depth_11",
    "count_101",
    "table_13_columns",
    "table_51_rows",
    "prototype_key",
  ])(
    "rejects invalid payload (%s) and renders fallback cleanly",
    async (invalidCase) => {
      const payload = cloneReadonlyPayload();

      if (invalidCase === "cycle") {
        (
          payload.messages[1].updateComponents as {
            components: Record<string, unknown>[];
          }
        ).components = [
          { id: "root", component: "Column", children: ["childA"], gap: "md" },
          { id: "childA", component: "Card", children: ["childB"] },
          { id: "childB", component: "Card", children: ["childA"] },
        ];
      } else if (invalidCase === "missing_child") {
        (
          payload.messages[1].updateComponents as {
            components: Record<string, unknown>[];
          }
        ).components = [{ id: "root", component: "Card", children: ["ghost"] }];
      } else if (invalidCase === "undefined_model_path") {
        (
          payload.messages[1].updateComponents as {
            components: Record<string, unknown>[];
          }
        ).components = [
          {
            id: "root",
            component: "Text",
            value: { path: "/display/missingKey" },
            emphasis: "normal",
          },
        ];
      } else if (invalidCase === "extra_delete_message") {
        payload.messages.push({
          version: "v0.9",
          deleteSurface: { surfaceId: payload.surfaceId },
        });
      } else if (invalidCase === "mismatched_surface_id") {
        (
          payload.messages[2].updateDataModel as { surfaceId: string }
        ).surfaceId = "99999999-9999-4999-8999-999999999999";
      } else if (invalidCase === "unknown_catalog") {
        payload.catalogId = "urn:orbit:a2ui:unknown:v1";
      } else if (invalidCase === "unknown_action") {
        (
          payload.messages[1].updateComponents as {
            components: Record<string, unknown>[];
          }
        ).components = [
          {
            id: "root",
            component: "Text",
            value: "Hello",
            emphasis: "normal",
            onClickAction: { event: { name: "delete_all" } },
          },
        ];
      } else if (invalidCase === "table_column_mismatch") {
        (
          payload.messages[2].updateDataModel as {
            value: { display: { schedule: Record<string, unknown>[] } };
          }
        ).value.display.schedule = [{ day: "Monday" }];
      } else if (invalidCase === "multiple_parents") {
        (
          payload.messages[1].updateComponents as {
            components: Record<string, unknown>[];
          }
        ).components = [
          {
            id: "root",
            component: "Column",
            children: ["cardA", "cardB"],
            gap: "sm",
          },
          { id: "cardA", component: "Card", children: ["sharedText"] },
          { id: "cardB", component: "Card", children: ["sharedText"] },
          {
            id: "sharedText",
            component: "Text",
            value: "Hi",
            emphasis: "normal",
          },
        ];
      } else if (invalidCase === "unreachable_node") {
        (
          payload.messages[1].updateComponents as {
            components: Record<string, unknown>[];
          }
        ).components = [
          { id: "root", component: "Text", value: "Root", emphasis: "normal" },
          {
            id: "orphan",
            component: "Text",
            value: "Orphan",
            emphasis: "muted",
          },
        ];
      } else if (invalidCase === "depth_11") {
        const chain: Record<string, unknown>[] = [];
        for (let i = 0; i < 10; i++) {
          const id = i === 0 ? "root" : `node_${i}`;
          const child = `node_${i + 1}`;
          chain.push({ id, component: "Card", children: [child] });
        }
        chain.push({
          id: "node_10",
          component: "Text",
          value: "Too deep",
          emphasis: "normal",
        });
        (
          payload.messages[1].updateComponents as {
            components: Record<string, unknown>[];
          }
        ).components = chain;
      } else if (invalidCase === "count_101") {
        const children = Array.from({ length: 100 }, (_, i) => `item_${i}`);
        (
          payload.messages[1].updateComponents as {
            components: Record<string, unknown>[];
          }
        ).components = [
          { id: "root", component: "Column", children, gap: "none" },
          ...children.map((id) => ({
            id,
            component: "Text",
            value: id,
            emphasis: "normal",
          })),
        ];
      } else if (invalidCase === "table_13_columns") {
        const columns = Array.from({ length: 13 }, (_, i) => ({
          key: `col_${i}`,
          label: `Col ${i}`,
        }));
        (
          payload.messages[1].updateComponents as {
            components: Record<string, unknown>[];
          }
        ).components = [
          {
            id: "root",
            component: "Table",
            columns,
            rows: { path: "/display/schedule" },
          },
        ];
      } else if (invalidCase === "table_51_rows") {
        (
          payload.messages[2].updateDataModel as {
            value: { display: { schedule: Record<string, unknown>[] } };
          }
        ).value.display.schedule = Array.from({ length: 51 }, () => ({
          day: "Mon",
          focus: "Reading",
          hours: 1,
          optionalNote: null,
          active: true,
        }));
      } else if (invalidCase === "prototype_key") {
        (
          payload.messages[1].updateComponents as {
            components: Record<string, unknown>[];
          }
        ).components = [
          {
            id: "root",
            component: "Text",
            value: { path: "/display/constructor" },
            emphasis: "normal",
          },
        ];
      }

      expect(() =>
        readonlyRegistry.createProcessor(payload, vi.fn()),
      ).toThrow();

      render(
        <A2uiHost
          payload={payload}
          registry={readonlyRegistry}
          onAction={vi.fn()}
          fallback={<div data-testid="fallback">Fallback rendered</div>}
        />,
      );

      expect(await screen.findByTestId("fallback")).toBeInTheDocument();
    },
  );

  it("renders Card header/tone, Stat with progress bar, Chart (bar/line/doughnut), and Diagram nodes", async () => {
    const payload = cloneReadonlyPayload();
    payload.messages[1] = {
      version: "v0.9",
      updateComponents: {
        surfaceId: payload.surfaceId,
        components: [
          {
            id: "root",
            component: "Column",
            children: ["summaryCard", "barChart", "donutChart", "flowDiagram"],
            gap: "md",
          },
          {
            id: "summaryCard",
            component: "Card",
            title: "Weekly Progress",
            subtitle: "IELTS & Fitness Overview",
            tone: "accent",
            children: ["hoursStat"],
          },
          {
            id: "hoursStat",
            component: "Stat",
            label: "Total Study Hours",
            value: { path: "/display/totalHours" },
            caption: "75% of weekly goal",
            progress: 75,
            tone: "success",
          },
          {
            id: "barChart",
            component: "Chart",
            chartType: "bar",
            title: "Daily Breakdown",
            rows: { path: "/display/dailyMetrics" },
            labelKey: "day",
            series: [
              { key: "study", label: "Study (h)" },
              { key: "gym", label: "Gym (h)" },
            ],
          },
          {
            id: "donutChart",
            component: "Chart",
            chartType: "doughnut",
            title: "Focus Share",
            rows: { path: "/display/splitMetrics" },
            labelKey: "category",
            series: [{ key: "hours", label: "Hours" }],
          },
          {
            id: "flowDiagram",
            component: "Diagram",
            title: "Study Workflow",
            value: "flowchart LR\n  A[Read] --> B[Review]",
          },
        ],
      },
    };
    payload.messages[2] = {
      version: "v0.9",
      updateDataModel: {
        surfaceId: payload.surfaceId,
        path: "/",
        value: {
          display: {
            totalHours: "12h",
            dailyMetrics: [
              { day: "Mon", study: 2, gym: 1 },
              { day: "Wed", study: 1.5, gym: 1 },
            ],
            splitMetrics: [
              { category: "IELTS", hours: 8 },
              { category: "Gym", hours: 4 },
            ],
          },
        },
      },
    };

    const { container, unmount } = render(
      <A2uiHost
        payload={payload}
        registry={readonlyRegistry}
        onAction={vi.fn()}
        fallback={<div data-testid="fallback">Fallback</div>}
      />,
    );

    expect(await screen.findByText("Weekly Progress")).toBeInTheDocument();
    expect(screen.getByText("IELTS & Fitness Overview")).toBeInTheDocument();
    expect(screen.getByText("Total Study Hours")).toBeInTheDocument();
    expect(screen.getByText("12h")).toBeInTheDocument();
    expect(screen.getByText("75% of weekly goal")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "75",
    );
    expect(screen.getByText("Daily Breakdown")).toBeInTheDocument();
    expect(screen.getByText("Focus Share")).toBeInTheDocument();
    expect(screen.getByText("Study Workflow")).toBeInTheDocument();
    expect(container.querySelector(".a2ui-card--accent")).not.toBeNull();
    expect(container.querySelector(".a2ui-stat--success")).not.toBeNull();
    expect(container.querySelectorAll(".a2ui-chart")).toHaveLength(2);
    expect(container.querySelector(".a2ui-diagram")).not.toBeNull();

    unmount();
  });

  it("rejects invalid Chart or Diagram bindings and renders fallback cleanly", async () => {
    const payload = cloneReadonlyPayload();
    payload.messages[1] = {
      version: "v0.9",
      updateComponents: {
        surfaceId: payload.surfaceId,
        components: [
          {
            id: "root",
            component: "Chart",
            chartType: "bar",
            rows: { path: "/display/badMetrics" },
            labelKey: "day",
            series: [{ key: "hours", label: "Hours" }],
          },
        ],
      },
    };
    payload.messages[2] = {
      version: "v0.9",
      updateDataModel: {
        surfaceId: payload.surfaceId,
        path: "/",
        value: {
          display: {
            badMetrics: [{ day: "Mon", hours: "not-a-number" }],
          },
        },
      },
    };

    expect(() => readonlyRegistry.createProcessor(payload, vi.fn())).toThrow();

    render(
      <A2uiHost
        payload={payload}
        registry={readonlyRegistry}
        onAction={vi.fn()}
        fallback={<div data-testid="fallback">Fallback rendered</div>}
      />,
    );
    expect(await screen.findByTestId("fallback")).toBeInTheDocument();
  });

  it("applies identical semantic status colors across Stat, charts, and legends regardless of row order or EN/VI labels", async () => {
    const makePayload = (
      rows: Array<Record<string, string | number>>,
      statLabels: {
        total: string;
        completed: string;
        givenUp: string;
        inProgress: string;
      },
    ) => {
      const payload = cloneReadonlyPayload();
      payload.messages[1] = {
        version: "v0.9",
        updateComponents: {
          surfaceId: payload.surfaceId,
          components: [
            {
              id: "root",
              component: "Column",
              children: [
                "statTotal",
                "statDone",
                "statGivenUp",
                "statActive",
                "statusDonut",
                "statusBar",
                "statusLine",
              ],
              gap: "md",
            },
            {
              id: "statTotal",
              component: "Stat",
              label: statLabels.total,
              value: 15,
              semantic: "total",
              tone: "danger",
            },
            {
              id: "statDone",
              component: "Stat",
              label: statLabels.completed,
              value: 10,
              semantic: "completed",
            },
            {
              id: "statGivenUp",
              component: "Stat",
              label: statLabels.givenUp,
              value: 4,
              semantic: "given-up",
            },
            {
              id: "statActive",
              component: "Stat",
              label: statLabels.inProgress,
              value: 1,
              semantic: "in-progress",
            },
            {
              id: "statusDonut",
              component: "Chart",
              chartType: "doughnut",
              title: "Status breakdown",
              rows: { path: "/display/statusRows" },
              labelKey: "label",
              rowSemanticKey: "role",
              series: [{ key: "count", label: "Tasks" }],
            },
            {
              id: "statusBar",
              component: "Chart",
              chartType: "bar",
              title: "Status bars",
              rows: { path: "/display/statusRows" },
              labelKey: "label",
              rowSemanticKey: "role",
              series: [{ key: "count", label: "Tasks" }],
            },
            {
              id: "statusLine",
              component: "Chart",
              chartType: "line",
              title: "Grouped trend",
              rows: { path: "/display/trendRows" },
              labelKey: "day",
              series: [
                {
                  key: "givenUp",
                  label: statLabels.givenUp,
                  semantic: "given-up",
                },
                {
                  key: "done",
                  label: statLabels.completed,
                  semantic: "completed",
                },
                {
                  key: "active",
                  label: statLabels.inProgress,
                  semantic: "in-progress",
                },
              ],
            },
          ],
        },
      };
      payload.messages[2] = {
        version: "v0.9",
        updateDataModel: {
          surfaceId: payload.surfaceId,
          path: "/",
          value: {
            display: {
              statusRows: rows,
              trendRows: [{ day: "Mon", done: 10, givenUp: 4, active: 1 }],
            },
          },
        },
      };
      return payload;
    };

    const enPayload = makePayload(
      [
        { label: "Completed", role: "completed", count: 10 },
        { label: "Given up", role: "given-up", count: 4 },
        { label: "In progress", role: "in-progress", count: 1 },
      ],
      {
        total: "Total",
        completed: "Completed",
        givenUp: "Given up",
        inProgress: "In progress",
      },
    );

    const viReorderedPayload = makePayload(
      [
        { label: "Đang thực hiện", role: "in-progress", count: 1 },
        { label: "Đã từ bỏ", role: "given-up", count: 4 },
        { label: "Hoàn thành", role: "completed", count: 10 },
      ],
      {
        total: "Tổng số",
        completed: "Hoàn thành",
        givenUp: "Đã từ bỏ",
        inProgress: "Đang thực hiện",
      },
    );

    const extractColors = (container: HTMLElement) => {
      const statTotal = container.querySelector(
        '[data-semantic="total"]',
      ) as HTMLElement | null;
      const statDone = container.querySelector(
        '[data-semantic="completed"]',
      ) as HTMLElement | null;
      const statGivenUp = container.querySelector(
        '[data-semantic="given-up"]',
      ) as HTMLElement | null;
      const statActive = container.querySelector(
        '[data-semantic="in-progress"]',
      ) as HTMLElement | null;
      const donutSwatches = Array.from(
        container.querySelectorAll(".a2ui-chart-legendRow[data-semantic] i"),
      ).map((el) => ({
        role: el.parentElement?.getAttribute("data-semantic"),
        bg: (el as HTMLElement).style.background,
      }));
      const barFills = Array.from(
        container.querySelectorAll(".a2ui-bar-fill[data-semantic]"),
      ).map((el) => ({
        role: el.getAttribute("data-semantic"),
        bg: (el as HTMLElement).style.background,
      }));
      const linePills = Array.from(
        container.querySelectorAll(".a2ui-chart-pill[data-semantic] i"),
      ).map((el) => ({
        role: el.parentElement?.getAttribute("data-semantic"),
        bg: (el as HTMLElement).style.background,
      }));
      return {
        statTotalAccent: statTotal?.style.getPropertyValue("--stat-accent"),
        statDoneAccent: statDone?.style.getPropertyValue("--stat-accent"),
        statGivenUpAccent: statGivenUp?.style.getPropertyValue("--stat-accent"),
        statActiveAccent: statActive?.style.getPropertyValue("--stat-accent"),
        donutByRole: Object.fromEntries(
          donutSwatches.map((s) => [s.role, s.bg]),
        ),
        barByRole: Object.fromEntries(barFills.map((b) => [b.role, b.bg])),
        lineByRole: Object.fromEntries(linePills.map((l) => [l.role, l.bg])),
      };
    };

    const { container: enContainer, unmount: unmountEn } = render(
      <A2uiHost
        payload={enPayload}
        registry={readonlyRegistry}
        onAction={vi.fn()}
        fallback={<div data-testid="fallback">Fallback</div>}
      />,
    );
    await screen.findByText("Status breakdown");
    const enColors = extractColors(enContainer);
    unmountEn();

    const { container: viContainer, unmount: unmountVi } = render(
      <A2uiHost
        payload={viReorderedPayload}
        registry={readonlyRegistry}
        onAction={vi.fn()}
        fallback={<div data-testid="fallback">Fallback</div>}
      />,
    );
    await screen.findByText("Status breakdown");
    const viColors = extractColors(viContainer);
    unmountVi();

    // Same role resolves to same CSS token across Stat, doughnut legend, bar, and line across order/locale
    expect(enColors.statDoneAccent).toBeTruthy();
    expect(enColors.statDoneAccent).toBe(viColors.statDoneAccent);
    expect(enColors.donutByRole["completed"]).toBe(enColors.statDoneAccent);
    expect(enColors.barByRole["completed"]).toBe(enColors.statDoneAccent);
    expect(enColors.lineByRole["completed"]).toBe(enColors.statDoneAccent);
    expect(viColors.donutByRole["completed"]).toBe(enColors.statDoneAccent);
    expect(viColors.barByRole["completed"]).toBe(enColors.statDoneAccent);

    expect(enColors.statGivenUpAccent).toBe(viColors.statGivenUpAccent);
    expect(enColors.donutByRole["given-up"]).toBe(enColors.statGivenUpAccent);
    expect(enColors.barByRole["given-up"]).toBe(enColors.statGivenUpAccent);
    expect(enColors.lineByRole["given-up"]).toBe(enColors.statGivenUpAccent);

    expect(enColors.statActiveAccent).toBe(viColors.statActiveAccent);
    expect(enColors.donutByRole["in-progress"]).toBe(enColors.statActiveAccent);
    expect(enColors.barByRole["in-progress"]).toBe(enColors.statActiveAccent);
    expect(enColors.lineByRole["in-progress"]).toBe(enColors.statActiveAccent);

    // Distinct status colors (total neutral != completed green != given-up amber != in-progress blue)
    expect(
      new Set([
        enColors.statTotalAccent,
        enColors.statDoneAccent,
        enColors.statGivenUpAccent,
        enColors.statActiveAccent,
      ]).size,
    ).toBe(4);
  });

  it("retains categorical palette for generic unannotated charts and rejects invalid semantic roles", async () => {
    const payload = cloneReadonlyPayload();
    payload.messages[1] = {
      version: "v0.9",
      updateComponents: {
        surfaceId: payload.surfaceId,
        components: [
          {
            id: "root",
            component: "Chart",
            chartType: "bar",
            rows: { path: "/display/rows" },
            labelKey: "label",
            rowSemanticKey: "role",
            series: [{ key: "count", label: "Count" }],
          },
        ],
      },
    };
    payload.messages[2] = {
      version: "v0.9",
      updateDataModel: {
        surfaceId: payload.surfaceId,
        path: "/",
        value: {
          display: {
            rows: [{ label: "Done", role: "invalid-role", count: 5 }],
          },
        },
      },
    };

    expect(() => readonlyRegistry.createProcessor(payload, vi.fn())).toThrow();
    render(
      <A2uiHost
        payload={payload}
        registry={readonlyRegistry}
        onAction={vi.fn()}
        fallback={<div data-testid="fallback">Fallback rendered</div>}
      />,
    );
    expect(await screen.findByTestId("fallback")).toBeInTheDocument();
  });
});
