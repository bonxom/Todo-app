import { describe, expect, it } from "vitest";
import { A2uiMessageSchema } from "@a2ui/web_core/v0_9";
import type { SurfacePayload } from "../catalogRegistry";
import {
  parseContextualActionResolution,
  parseContextualActionResult,
  validateContextualPayload,
} from "../contextualSchema";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import fixture from "@/test/fixtures/a2ui-contextual-v3.json";

const cloneDueDatePayload = (): SurfacePayload =>
  structuredClone(
    (fixture.compiledEnvelopes.dueDateOnly as UiSurfaceEnvelope).a2ui,
  ) as SurfacePayload;

const cloneDeletePayload = (): SurfacePayload =>
  structuredClone(
    (fixture.compiledEnvelopes.fixedProjectDelete as UiSurfaceEnvelope).a2ui,
  ) as SurfacePayload;

describe("contextualProtocol (v3 schema & parsers)", () => {
  it("validates compiled dueDate-only and fixed project.delete v0.9 payloads", () => {
    for (const payload of [cloneDueDatePayload(), cloneDeletePayload()]) {
      for (const message of payload.messages) {
        expect(A2uiMessageSchema.safeParse(message).success).toBe(true);
      }
      expect(() => validateContextualPayload(payload)).not.toThrow();
    }
  });

  it("accepts 1000-character descriptions and null values while rejecting numbers and unknown controls", () => {
    const payload = cloneDueDatePayload();
    const dataMsg = payload.messages[2].updateDataModel as {
      value: {
        forms: Record<string, { values: Record<string, unknown> }>;
        formState: Record<string, { baseline: Record<string, unknown> }>;
      };
    };

    // Null dueDate passes
    dataMsg.value.forms.schedule.values.deadline = null;
    expect(() => validateContextualPayload(payload)).not.toThrow();

    // 1000-char string value passes; 1001 fails
    dataMsg.value.forms.schedule.values.deadline = "a".repeat(1000);
    expect(() => validateContextualPayload(payload)).not.toThrow();

    dataMsg.value.forms.schedule.values.deadline = "a".repeat(1001);
    expect(() => validateContextualPayload(payload)).toThrow();

    // Numbers rejected in v3
    dataMsg.value.forms.schedule.values.deadline = 42;
    expect(() => validateContextualPayload(payload)).toThrow();

    // Unsupported control rejected
    const badControl = cloneDueDatePayload();
    const comps = (
      badControl.messages[1].updateComponents as {
        components: Array<Record<string, unknown>>;
      }
    ).components;
    comps[1] = { ...comps[1], component: "Slider" };
    expect(() => validateContextualPayload(badControl)).toThrow();
  });

  it("parses strict ContextualActionResult and ContextualActionResolution shapes", () => {
    const validResult = {
      requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      actionId: fixture.actionIds.saveDeadline,
      kind: "task.update",
      result: {
        outcome: "succeeded",
        results: [
          {
            key: "action",
            action: "task.update",
            resource: {
              id: fixture.syntheticIds.taskId,
              title: "Ship A6",
              description: "x".repeat(1000),
              status: "in-progress",
              priority: "High",
              categoryId: fixture.syntheticIds.categoryId,
              projectId: null,
              startDate: null,
              dueDate: null,
              completedAt: null,
              createdAt: "2026-12-01T00:00:00.000Z",
              updatedAt: "2026-12-08T02:00:00.000Z",
            },
          },
        ],
      },
    };

    expect(parseContextualActionResult(validResult)).toEqual(validResult);
    expect(() =>
      parseContextualActionResult({ ...validResult, kind: "project.update" }),
    ).toThrow();

    expect(
      parseContextualActionResolution({
        status: "committed",
        result: validResult,
        committedAt: "2026-12-08T02:00:00.000Z",
      }).status,
    ).toBe("committed");

    expect(
      parseContextualActionResolution({
        status: "rejected",
        requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        code: "TASK_VERSION_CONFLICT",
        message: "Task changed since opened.",
        requiresBaselineRecovery: true,
      }).status,
    ).toBe("rejected");
  });
});
