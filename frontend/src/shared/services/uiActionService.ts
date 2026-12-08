import { z } from "zod";
import { parseContextualActionResult } from "../A2UI/contextualSchema";
import type {
  ContextualActionResult,
  ContextualSubmitInput,
} from "../types/A2UI/contextualUi";
import type {
  UiActionInput,
  UiActionLocation,
  UiActionResult,
} from "../types/A2UI/uiAction";
import type { FormSubmitInput, UiFormResult } from "../types/A2UI/uiForm";
import axiosInstance from "./httpClient";

export class ContextualResponseUncertainError extends Error {
  constructor(message = "Malformed or mismatched contextual action response") {
    super(message);
    this.name = "ContextualResponseUncertainError";
  }
}

const objectIdRegex = /^[a-fA-F0-9]{24}$/;
const isoDatetimeSchema = z.string().datetime({ offset: true });

export const taskDtoSchema = z
  .object({
    id: z.string().regex(objectIdRegex),
    title: z.string(),
    description: z.string().nullable(),
    status: z.enum(["pending", "in-progress", "completed", "given-up"]),
    priority: z.enum(["Low", "Medium", "High"]),
    categoryId: z.string().regex(objectIdRegex).nullable(),
    projectId: z.string().regex(objectIdRegex).nullable(),
    startDate: isoDatetimeSchema.nullable(),
    dueDate: isoDatetimeSchema.nullable(),
    completedAt: isoDatetimeSchema.nullable(),
    createdAt: isoDatetimeSchema,
    updatedAt: isoDatetimeSchema,
  })
  .strict();

export const uiActionResultSchema: z.ZodType<UiActionResult> = z
  .object({
    requestId: z.string().uuid(),
    actionId: z.string().uuid(),
    outcome: z.literal("succeeded"),
    task: taskDtoSchema,
  })
  .strict();

export const formTaskUpdateResultSchema = z
  .object({
    requestId: z.string().uuid(),
    actionId: z.string().uuid(),
    outcome: z.literal("succeeded"),
    kind: z.literal("task.update"),
    task: taskDtoSchema,
    updatedAt: isoDatetimeSchema,
  })
  .strict();

export const formTasksPreviewResultSchema = z
  .object({
    requestId: z.string().uuid(),
    actionId: z.string().uuid(),
    outcome: z.literal("succeeded"),
    kind: z.literal("tasks.preview"),
    resultKey: z.string().min(1),
    rows: z.array(
      z
        .object({
          id: z.string().regex(objectIdRegex),
          title: z.string(),
          status: z.string(),
          priority: z.string(),
        })
        .strict(),
    ),
    pageInfo: z
      .object({
        pageNo: z.number().int(),
        pageSize: z.number().int(),
        totalCount: z.number().int(),
        totalPage: z.number().int(),
      })
      .strict(),
  })
  .strict();

export const uiFormResultSchema: z.ZodType<UiFormResult> = z.discriminatedUnion(
  "kind",
  [formTaskUpdateResultSchema, formTasksPreviewResultSchema],
);

export const uiActionService = {
  async submit(
    location: UiActionLocation,
    input: UiActionInput,
  ): Promise<UiActionResult> {
    const response = await axiosInstance.post(
      `/api/ai/conversations/${location.conversationId}/turns/${location.turnId}/surfaces/${location.surfaceId}/actions`,
      {
        requestId: input.requestId,
        actionId: input.actionId,
      },
    );
    const parsed = uiActionResultSchema.parse(response.data);
    if (
      parsed.requestId !== input.requestId ||
      parsed.actionId !== input.actionId
    ) {
      throw new Error("Mismatched UI action response identity");
    }
    return parsed;
  },

  async submitForm(
    location: UiActionLocation,
    input: FormSubmitInput,
  ): Promise<UiFormResult> {
    const response = await axiosInstance.post(
      `/api/ai/conversations/${location.conversationId}/turns/${location.turnId}/surfaces/${location.surfaceId}/actions`,
      {
        requestId: input.requestId,
        actionId: input.actionId,
        values: input.values,
        ...(input.baseUpdatedAt !== undefined
          ? { baseUpdatedAt: input.baseUpdatedAt }
          : {}),
      },
    );
    const parsed = uiFormResultSchema.parse(response.data);
    if (
      parsed.requestId !== input.requestId ||
      parsed.actionId !== input.actionId
    ) {
      throw new Error("Mismatched UI form response identity");
    }
    return parsed;
  },

  async submitContextual(
    location: UiActionLocation,
    input: ContextualSubmitInput,
  ): Promise<ContextualActionResult> {
    const response = await axiosInstance.post(
      `/api/ai/conversations/${location.conversationId}/turns/${location.turnId}/surfaces/${location.surfaceId}/actions`,
      {
        requestId: input.requestId,
        actionId: input.actionId,
        ...(input.values !== undefined ? { values: input.values } : {}),
        ...(input.baseUpdatedAt !== undefined
          ? { baseUpdatedAt: input.baseUpdatedAt }
          : {}),
      },
    );
    let parsed: ContextualActionResult;
    try {
      parsed = parseContextualActionResult(response.data);
    } catch {
      throw new ContextualResponseUncertainError(
        "Malformed contextual action response",
      );
    }
    if (
      parsed.requestId !== input.requestId ||
      parsed.actionId !== input.actionId
    ) {
      throw new ContextualResponseUncertainError(
        "Mismatched contextual action response identity",
      );
    }
    return parsed;
  },
};
