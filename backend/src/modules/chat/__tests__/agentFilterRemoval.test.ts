import { describe, expect, it } from "vitest";
import { parseInteractiveOrFormUiToolInput } from "../agent/services/agentUiService.js";

describe("removed search filter authoring", () => {
  it("rejects preview filter forms explicitly before graph compilation", () => {
    expect(() =>
      parseInteractiveOrFormUiToolInput(
        {
          fallbackText: "Search",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["q", "s", "n", "go", "results"],
            },
            {
              id: "q",
              component: "Input",
              label: "Search",
              formKey: "find",
              fieldKey: "q",
            },
            {
              id: "s",
              component: "Select",
              label: "Status",
              formKey: "find",
              fieldKey: "s",
            },
            {
              id: "n",
              component: "Slider",
              label: "Limit",
              formKey: "find",
              fieldKey: "n",
            },
            {
              id: "go",
              component: "Button",
              label: "Search",
              actionKey: "findTasks",
            },
            {
              id: "results",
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
              fields: { search: "q", status: "s", limit: "n" },
            },
          },
          actions: {
            findTasks: {
              name: "tasks.preview",
              formKey: "find",
              resultKey: "matches",
            },
          },
        },
        true,
      ),
    ).toThrow(/filter form.*removed/i);
  });
});
