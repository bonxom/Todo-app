import { z } from "zod";
import { AppError } from "../../../shared/errors/AppError.js";
import { COMMON_ERROR } from "../../../shared/errors/commonErrors.js";
import { UI_ACTION_ERROR } from "../../../shared/errors/definitions/A2UI/uiActionErrors.js";
import {
  assertPersonalUiAccount,
  personalUiBeforeWrite,
} from "../personalAccess.js";
import type { UiActionLocation } from "../types/IUiAction.js";
import type {
  FormActionBinding,
  FormDefinition,
  FormPreviewRow,
  TaskPriorityValue,
  UiFormResult,
} from "../types/IUiForm.js";
import type { IUserDocument } from "../../users/index.js";
import {
  toTaskDto,
  TaskCommandError,
  taskCommandService,
  taskService,
} from "../../tasks/index.js";

const isTransactionUnavailable = (error: unknown): boolean =>
  error instanceof Error &&
  (error.message.includes(
    "Transaction numbers are only allowed on a replica set",
  ) ||
    error.message.includes("transactions are not supported"));

const toValidationAppError = (zodError: z.ZodError): AppError =>
  new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
    details: zodError.issues.map((issue) => ({
      fieldName: issue.path.join(".") || "body",
      message: issue.message,
    })),
  });

const buildValuesSchema = (formDef: FormDefinition) => {
  const shape: Record<string, z.ZodTypeAny> = {};
  if (formDef.purpose === "task.edit") {
    if (formDef.fields.title) {
      shape[formDef.fields.title] = z
        .string()
        .trim()
        .min(1, "Task title is required")
        .max(200, "Task title must be at most 200 characters");
    }
    if (formDef.fields.priority) {
      shape[formDef.fields.priority] = z.enum(["Low", "Medium", "High"]);
    }
    return z.strictObject(shape);
  }

  if (formDef.fields.search) {
    shape[formDef.fields.search] = z.string().trim().max(200);
  }
  if (formDef.fields.status) {
    shape[formDef.fields.status] = z.enum([
      "all",
      "pending",
      "in-progress",
      "completed",
      "given-up",
    ]);
  }
  if (formDef.fields.limit) {
    shape[formDef.fields.limit] = z.number().int().min(1).max(50);
  }
  return z.strictObject(shape);
};

export function parseFormSubmissionForBinding(
  binding: FormActionBinding,
  formDef: FormDefinition,
  rawInput: unknown,
): {
  requestId: string;
  actionId: string;
  values: Record<string, string | number>;
  baseUpdatedAt?: string;
} {
  const valuesSchema = buildValuesSchema(formDef);
  const bodySchema =
    binding.name === "task.update"
      ? z.strictObject({
          requestId: z.uuid(),
          actionId: z.uuid(),
          values: valuesSchema,
          baseUpdatedAt: z.iso.datetime({ offset: true }),
        })
      : z.strictObject({
          requestId: z.uuid(),
          actionId: z.uuid(),
          values: valuesSchema,
        });

  const parsed = bodySchema.safeParse(rawInput);
  if (!parsed.success) {
    throw toValidationAppError(parsed.error);
  }
  return parsed.data as {
    requestId: string;
    actionId: string;
    values: Record<string, string | number>;
    baseUpdatedAt?: string;
  };
}

export function mapFormValues(
  formDef: FormDefinition,
  values: Record<string, string | number>,
): {
  title?: string;
  priority?: TaskPriorityValue;
  search?: string;
  status?: string;
  limit?: number;
} {
  if (formDef.purpose === "task.edit") {
    const mapped: { title?: string; priority?: TaskPriorityValue } = {};
    if (formDef.fields.title && values[formDef.fields.title] !== undefined) {
      mapped.title = String(values[formDef.fields.title]);
    }
    if (
      formDef.fields.priority &&
      values[formDef.fields.priority] !== undefined
    ) {
      mapped.priority = values[formDef.fields.priority] as TaskPriorityValue;
    }
    return mapped;
  }

  const mapped: { search?: string; status?: string; limit?: number } = {};
  if (formDef.fields.search && values[formDef.fields.search] !== undefined) {
    mapped.search = String(values[formDef.fields.search]);
  }
  if (formDef.fields.status && values[formDef.fields.status] !== undefined) {
    mapped.status = String(values[formDef.fields.status]);
  }
  if (formDef.fields.limit && values[formDef.fields.limit] !== undefined) {
    mapped.limit = Number(values[formDef.fields.limit]);
  }
  return mapped;
}

export const formActionService = {
  async execute(
    binding: FormActionBinding,
    formDef: FormDefinition,
    rawInput: unknown,
    location: UiActionLocation,
    user: IUserDocument,
  ): Promise<UiFormResult> {
    assertPersonalUiAccount(user);
    const input = parseFormSubmissionForBinding(binding, formDef, rawInput);
    const mapped = mapFormValues(formDef, input.values);

    if (binding.name === "task.update") {
      try {
        const output = await taskCommandService.update(
          {
            taskId: binding.taskId,
            changes: {
              ...(mapped.title !== undefined ? { title: mapped.title } : {}),
              ...(mapped.priority !== undefined
                ? { priority: mapped.priority }
                : {}),
            },
            expectedUpdatedAt: input.baseUpdatedAt,
            idempotencyKey: `ui_${input.requestId}`,
          },
          {
            user,
            requestId: input.requestId,
            beforeWrite: personalUiBeforeWrite(user),
            origin: {
              channel: "a2ui",
              conversationId: location.conversationId,
              turnId: location.turnId,
              surfaceId: location.surfaceId,
              actionId: binding.id,
            },
          },
        );
        return {
          requestId: input.requestId,
          actionId: binding.id,
          outcome: "succeeded",
          kind: "task.update",
          task: output.task,
          updatedAt: output.task.updatedAt,
        };
      } catch (error) {
        if (error instanceof TaskCommandError) {
          if (error.code === "IDEMPOTENCY_CONFLICT") {
            throw new AppError(UI_ACTION_ERROR.REQUEST_CONFLICT, {
              cause: error,
            });
          }
          if (error.code === "FORBIDDEN") {
            throw new AppError(UI_ACTION_ERROR.USER_ACCOUNT_ONLY, {
              cause: error,
            });
          }
        }
        if (isTransactionUnavailable(error)) {
          throw new AppError(UI_ACTION_ERROR.TRANSACTION_UNAVAILABLE, {
            cause: error,
          });
        }
        throw error;
      }
    }

    const page = await taskService.getAll(user, {
      ...(mapped.search ? { search: mapped.search } : {}),
      ...(mapped.status && mapped.status !== "all"
        ? { status: mapped.status }
        : {}),
      pageNo: 1,
      pageSize: mapped.limit ?? 10,
    });

    const rows: FormPreviewRow[] = page.data.map((task) => {
      const dto = toTaskDto(task);
      return {
        id: dto.id,
        title: dto.title,
        status: dto.status,
        priority: dto.priority,
      };
    });

    return {
      requestId: input.requestId,
      actionId: binding.id,
      outcome: "succeeded",
      kind: "tasks.preview",
      resultKey: binding.resultKey,
      rows,
      pageInfo: page.pageInfo,
    };
  },
};
