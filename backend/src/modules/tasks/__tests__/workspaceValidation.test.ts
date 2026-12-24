import { describe, expect, it } from "vitest";
import { workspaceBatchSchema } from "../workspace.validation.js";
const create = {
  key: "p",
  action: "project.create",
  data: { name: "Project" },
};
const valid = {
  idempotencyKey: "workspace_key_123456",
  commands: [
    create,
    {
      key: "t",
      action: "task.create",
      data: { title: "Task", projectId: "$p" },
    },
  ],
};
describe("strict typed workspace batches", () => {
  it("accepts only earlier references of the right resource kind", () => {
    expect(workspaceBatchSchema.safeParse(valid).success).toBe(true);
  });
  it.each([
    { ...valid, commands: [...valid.commands].reverse() },
    {
      ...valid,
      commands: [
        create,
        {
          key: "t",
          action: "task.create",
          data: { title: "Task", categoryId: "$p" },
        },
      ],
    },
    { ...valid, commands: [create, create] },
    { ...valid, commands: [{ ...create, key: "__proto__" }] },
    { ...valid, commands: [{ ...create, data: { name: "P", owner: "bad" } }] },
    { ...valid, commands: [{ ...create, id: "123456789012345678901234" }] },
    {
      ...valid,
      commands: Array.from({ length: 21 }, (_, i) => ({
        ...create,
        key: `p${i}`,
      })),
    },
    { ...valid, commands: [] },
    {
      ...valid,
      commands: [
        {
          key: "p",
          action: "project.update",
          id: "123456789012345678901234",
          changes: {},
        },
      ],
    },
  ])("rejects invalid references, keys, payloads and bounds (%#)", (input) => {
    expect(workspaceBatchSchema.safeParse(input).success).toBe(false);
  });
});
