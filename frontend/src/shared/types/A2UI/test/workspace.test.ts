import { describe, expect, it } from "vitest";
import { workspaceViewSchema } from "../workspace";
const command = {
  key: "project",
  action: "project.create",
  data: { name: "Launch", color: "#123456" },
};
const view = {
  resource: "changes",
  title: "Changes",
  rows: [],
  projects: [],
  categories: [],
  state: "ready",
  commands: [command],
};
describe("strict workspace contract", () => {
  it("rejects empty or duplicate operation previews", () => {
    expect(
      workspaceViewSchema.safeParse({ ...view, commands: undefined }).success,
    ).toBe(false);
    expect(
      workspaceViewSchema.safeParse({ ...view, commands: [command, command] })
        .success,
    ).toBe(false);
  });
  it("rejects unsafe and wrong-kind reference wiring", () => {
    expect(
      workspaceViewSchema.safeParse({
        ...view,
        commands: [
          command,
          {
            key: "task",
            action: "task.create",
            data: { title: "Plan", categoryId: "$project" },
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      workspaceViewSchema.safeParse({
        ...view,
        commands: [
          {
            key: "task",
            action: "task.create",
            data: { title: "Plan", projectId: "$constructor" },
          },
        ],
      }).success,
    ).toBe(false);
  });
  it("accepts ordered typed references and rejects unsupported task transitions in previews", () => {
    expect(
      workspaceViewSchema.safeParse({
        ...view,
        commands: [
          command,
          {
            key: "task",
            action: "task.create",
            data: { title: "Plan", projectId: "$project" },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      workspaceViewSchema.safeParse({
        ...view,
        commands: [
          {
            key: "task",
            action: "task.update",
            id: "0123456789abcdef01234567",
            changes: { status: "pending" },
          },
        ],
      }).success,
    ).toBe(false);
  });
});
