import { it, expect } from "vitest";
import { startChatTurnBodySchema as schema } from "../validations/chatStreamValidation.js";
const revision = "12345678-1234-4234-9234-123456789abc";
const input = { requestId: revision, userInput: "Review" };
const skill = { revision, name: "", description: "", instructions: "" };
const task = { kind: "task", revision, id: "abcdefabcdefabcdefabcdef" };
it("accepts typed page context and normalizes older skill requests", () => {
  expect(schema.parse({ ...input, pageContext: task })).toMatchObject({
    pageContext: task,
  });
  expect(schema.parse({ ...input, skillContext: skill })).toMatchObject({
    pageContext: { kind: "skill", ...skill },
  });
});
it.each([
  { ...task, id: "bad" },
  { ...task, write: true },
  { ...task, kind: "admin" },
  {
    kind: "calendar",
    revision,
    start: "2026-12-13T00:00:00Z",
    end: "2026-12-01T00:00:00Z",
  },
])("rejects malformed page hints %j", (pageContext) => {
  expect(schema.safeParse({ ...input, pageContext }).success).toBe(false);
});
it("rejects conflicting hints", () =>
  expect(
    schema.safeParse({ ...input, pageContext: task, skillContext: skill })
      .success,
  ).toBe(false));

it("accepts a pinned skill revision and rejects ambiguous or partial refs", () => {
  const ref = { kind: "skill", revision, draftId: revision, draftRevision: 1 };
  expect(schema.parse({ ...input, pageContext: ref }).pageContext).toEqual(ref);
  for (const pageContext of [
    { ...ref, ...skill },
    { ...ref, draftRevision: 0 },
    { ...ref, draftId: undefined },
    { ...ref, enabled: true },
  ]) {
    expect(schema.safeParse({ ...input, pageContext }).success).toBe(false);
  }
});
it("passes only a dashboard hint without private workspace data", () => {
  const pageContext = { kind: "dashboard", revision };
  expect(schema.parse({ ...input, pageContext }).pageContext).toEqual(
    pageContext,
  );
  expect(
    schema.safeParse({ ...input, pageContext: { ...pageContext, tasks: [] } })
      .success,
  ).toBe(false);
});
