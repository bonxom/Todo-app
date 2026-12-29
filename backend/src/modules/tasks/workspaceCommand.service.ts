import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../shared/errors/AppError.js";
import { referenceId } from "../../shared/utils/entitySerialization.js";
import {
  assertActiveCommandActor,
  TaskCommandError,
  taskCommandService,
} from "./taskCommand.service.js";
import {
  isConfirmedPreCommitTxAbort,
  taskCommandRepository,
  type ResourceCommandReceipt,
} from "./taskCommand.repository.js";
import type { TaskCommandContext } from "./taskCommand.types.js";
import {
  workspaceBatchSchema,
  type WorkspaceBatch,
  type WorkspaceCommand,
} from "./workspace.validation.js";
import { projectService } from "../projects/index.js";
import {
  categoryService,
  type ICategoryDocument,
} from "../categories/index.js";
import { assertCurrentSession } from "../users/index.js";

const toProjectDto = (
  project: Record<string, unknown>,
): Record<string, unknown> => ({
  id: referenceId(project._id),
  name: project.name,
  description: project.description ?? null,
  color: project.color,
  status: project.status,
});

const toCategoryDto = (
  category: ICategoryDocument,
): Record<string, unknown> => ({
  id: referenceId(category._id),
  name: category.name,
  description: category.description ?? null,
});

export type WorkspaceStepResult = {
  key: string;
  action: WorkspaceCommand["action"];
  resource?: Record<string, unknown>;
  deleted?: boolean;
};
export type WorkspaceBatchResult = {
  outcome: "succeeded" | "partial";
  results: WorkspaceStepResult[];
  failed?: { key: string; code: string; message: string };
};
export type WorkspaceStepFailureEvidence = {
  key: string;
  error: unknown;
  commitDisposition: "definitive-zero-effect" | "uncertain";
};
export type WorkspaceExecuteOptions = {
  onStepFailure?: (evidence: WorkspaceStepFailureEvidence) => void;
};
export const canonicalWorkspaceValue = (value: unknown): string => {
  if (Array.isArray(value))
    return `[${value.map(canonicalWorkspaceValue).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalWorkspaceValue(record[key])}`,
      )
      .join(",")}}`;
  }
  return JSON.stringify(value);
};
const canonical = canonicalWorkspaceValue;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const deriveWorkspaceStepIdempotencyKey = (
  batchKey: string,
  key: string,
) => hash(`workspace-step:${batchKey}:${key}`);
const stepKey = deriveWorkspaceStepIdempotencyKey;
export const deriveWorkspaceTaskReceiptId = (
  userId: string,
  batchKey: string,
  key: string,
) => hash(`${userId}:${deriveWorkspaceStepIdempotencyKey(batchKey, key)}`);
export const deriveWorkspaceEntityReceiptId = (
  userId: string,
  batchKey: string,
  key: string,
) =>
  hash(
    `workspace-entity:${userId}:${deriveWorkspaceStepIdempotencyKey(batchKey, key)}`,
  );
export const computeWorkspaceTaskStepFingerprint = (
  command: Extract<
    WorkspaceCommand,
    { action: "task.create" | "task.update" | "task.delete" }
  >,
  stepIdempotencyKey: string,
): string => {
  const operation = command.action.slice(5);
  const taskInput =
    command.action === "task.create"
      ? { ...command.data, idempotencyKey: stepIdempotencyKey }
      : command.action === "task.update"
        ? {
            taskId: command.id,
            changes: command.changes,
            expectedUpdatedAt: command.expectedUpdatedAt,
            idempotencyKey: stepIdempotencyKey,
          }
        : { taskId: command.id, idempotencyKey: stepIdempotencyKey };
  return hash(canonical({ operation, input: taskInput }));
};
export const computeWorkspaceEntityStepFingerprint = (
  command: Extract<
    WorkspaceCommand,
    {
      action:
        | "project.create"
        | "project.update"
        | "project.delete"
        | "category.create"
        | "category.update"
        | "category.delete";
    }
  >,
): string => hash(canonical(command));

const DEFINITIVE_TASK_COMMAND_ERROR_CODES = new Set([
  "FORBIDDEN",
  "INVALID_ARGUMENT",
  "NOT_FOUND",
  "INVALID_REFERENCE",
]);

const classifyStepFailure = (
  error: unknown,
): "definitive-zero-effect" | "uncertain" => {
  if (error instanceof z.ZodError) {
    return "definitive-zero-effect";
  }
  if (!isConfirmedPreCommitTxAbort(error)) {
    return "uncertain";
  }
  if (
    error instanceof AppError &&
    error.statusCode >= 400 &&
    error.statusCode < 500
  ) {
    return "definitive-zero-effect";
  }
  if (
    error instanceof TaskCommandError &&
    DEFINITIVE_TASK_COMMAND_ERROR_CODES.has(error.code)
  ) {
    return "definitive-zero-effect";
  }
  return "uncertain";
};
const assertReplay = (
  previous: ResourceCommandReceipt,
  fingerprint: string,
  context: TaskCommandContext,
) => {
  if (
    previous.fingerprint !== fingerprint ||
    canonical(previous.origin ?? null) !== canonical(context.origin ?? null)
  )
    throw new TaskCommandError(
      "IDEMPOTENCY_CONFLICT",
      "This key was already used for different arguments. Reuse the original arguments for a retry.",
    );
};
const resolve = (
  command: WorkspaceCommand,
  results: Map<string, WorkspaceStepResult>,
): WorkspaceCommand => {
  const id = (value: string): string => {
    if (!value.startsWith("$")) return value;
    const resourceId = results.get(value.slice(1))?.resource?.id;
    if (typeof resourceId !== "string")
      throw new TaskCommandError(
        "INVALID_REFERENCE",
        "Referenced step has no committed resource.",
      );
    return resourceId;
  };
  const resolved = {
    ...command,
    ...("id" in command ? { id: id(command.id) } : {}),
  };
  if (command.action === "task.create" || command.action === "task.update") {
    const field = command.action === "task.create" ? "data" : "changes";
    const source =
      command.action === "task.create" ? command.data : command.changes;
    // Later steps observe the version committed by this workflow, including
    // receipt replay. Match the resolved ID so literal IDs and $key references
    // both chain to the latest preceding task result.
    const previousTask =
      command.action === "task.update" &&
      command.expectedUpdatedAt === undefined
        ? [...results.values()]
            .reverse()
            .find(
              (step) =>
                step.action.startsWith("task.") &&
                !step.deleted &&
                typeof step.resource?.id === "string" &&
                step.resource.id.toLowerCase() === id(command.id).toLowerCase(),
            )
        : undefined;
    return {
      ...resolved,
      ...(typeof previousTask?.resource?.updatedAt === "string"
        ? { expectedUpdatedAt: previousTask.resource.updatedAt }
        : {}),
      [field]: {
        ...source,
        ...("categoryId" in source && source.categoryId !== undefined
          ? { categoryId: id(source.categoryId) }
          : {}),
        ...("projectId" in source && typeof source.projectId === "string"
          ? { projectId: id(source.projectId) }
          : {}),
      },
    } as WorkspaceCommand;
  }
  return resolved as WorkspaceCommand;
};
async function entityStep(
  command: WorkspaceCommand,
  stepKey: string,
  context: TaskCommandContext,
): Promise<WorkspaceStepResult> {
  const kind = command.action.startsWith("project.") ? "project" : "category";
  const receiptId = hash(`workspace-entity:${context.user._id}:${stepKey}`);
  const fingerprint = hash(canonical(command));
  return taskCommandRepository.transaction(
    String(context.user._id),
    async () => {
      const previous =
        await taskCommandRepository.findResourceReceipt(receiptId);
      if (previous) {
        assertReplay(previous, fingerprint, context);
        // Deletion receipts remain the owned result after the resource is gone.
        // A workflow may itself delete a resource created by an earlier step.
        if (!command.action.endsWith(".delete")) {
          const deletedLater = await taskCommandRepository.findResourceDeletion(
            kind,
            previous.resourceId,
            String(context.user._id),
          );
          if (!deletedLater) {
            if (kind === "project")
              await projectService.getById(previous.resourceId, context.user);
            else
              await categoryService.getById(previous.resourceId, context.user);
          }
        }
        return previous.resourceOutput as WorkspaceStepResult;
      }
      await context.beforeWrite?.();
      await assertCurrentSession(
        String(context.user._id),
        context.user.sessionVersion,
      );
      let resource: Record<string, unknown>;
      switch (command.action) {
        case "project.create":
          resource = toProjectDto(
            await projectService.create(command.data, context.user._id),
          );
          break;
        case "project.update":
          resource = toProjectDto(
            await projectService.update(
              command.id,
              command.changes,
              context.user,
            ),
          );
          break;
        case "project.delete":
          resource = toProjectDto(
            await projectService.getById(command.id, context.user),
          );
          await projectService.delete(command.id, context.user);
          break;
        case "category.create":
          resource = toCategoryDto(
            await categoryService.create(command.data, context.user._id),
          );
          break;
        case "category.update": {
          const updated = await categoryService.update(
            command.id,
            command.changes,
            context.user,
          );
          if (!updated)
            throw new TaskCommandError("NOT_FOUND", "Category not found.");
          resource = toCategoryDto(updated);
          break;
        }
        case "category.delete":
          resource = toCategoryDto(
            await categoryService.getById(command.id, context.user),
          );
          await categoryService.delete(command.id, context.user);
          break;
        default:
          throw new TaskCommandError(
            "INVALID_ARGUMENT",
            "Expected entity command.",
          );
      }
      const output: WorkspaceStepResult = {
        key: command.key,
        action: command.action,
        resource,
        ...(command.action.endsWith(".delete") ? { deleted: true } : {}),
      };
      await taskCommandRepository.saveResourceReceipt({
        _id: receiptId,
        userId: String(context.user._id),
        operation: command.action,
        fingerprint,
        requestId: context.requestId,
        resourceKind: kind,
        resourceId: String(resource.id),
        resourceOutput: output,
        ...(context.origin ? { origin: context.origin } : {}),
      });
      return output;
    },
  );
}
export const workspaceCommandService = {
  async execute(
    raw: WorkspaceBatch,
    context: TaskCommandContext,
    options?: WorkspaceExecuteOptions,
  ): Promise<WorkspaceBatchResult> {
    assertActiveCommandActor(context.user);
    const input = workspaceBatchSchema.parse(raw);
    const fingerprint = hash(canonical(input));
    const receiptId = hash(
      `workspace-batch:${context.user._id}:${input.idempotencyKey}`,
    );
    // Bind all arguments before the first mutation. Each business step has its own
    // transaction; task commands must never run inside another transaction.
    await taskCommandRepository.transaction(
      String(context.user._id),
      async () => {
        const previous =
          await taskCommandRepository.findResourceReceipt(receiptId);
        if (previous) {
          assertReplay(previous, fingerprint, context);
          return;
        }
        await assertCurrentSession(
          String(context.user._id),
          context.user.sessionVersion,
        );
        await taskCommandRepository.saveResourceReceipt({
          _id: receiptId,
          userId: String(context.user._id),
          operation: "workspace.batch",
          fingerprint,
          requestId: context.requestId,
          resourceKind: "workspace",
          resourceId: input.idempotencyKey,
          resourceOutput: {},
          ...(context.origin ? { origin: context.origin } : {}),
        });
      },
    );
    const results: WorkspaceStepResult[] = [];
    const byKey = new Map<string, WorkspaceStepResult>();
    for (const original of input.commands) {
      try {
        const command = resolve(original, byKey);
        const idempotencyKey = stepKey(input.idempotencyKey, command.key);
        let output: WorkspaceStepResult;
        if (command.action.startsWith("task.")) {
          // An owned deletion committed later in this exact frozen batch makes
          // its earlier task receipts replayable even though the task is gone.
          // Ordinary task replay continues through taskCommandService's current
          // ownership check; its behavior is deliberately unchanged.
          const operation = command.action.slice(5);
          const taskInput =
            command.action === "task.create"
              ? { ...command.data, idempotencyKey }
              : command.action === "task.update"
                ? {
                    taskId: command.id,
                    changes: command.changes,
                    expectedUpdatedAt: command.expectedUpdatedAt,
                    idempotencyKey,
                  }
                : command.action === "task.delete"
                  ? { taskId: command.id, idempotencyKey }
                  : undefined;
          let deletedResult;
          if (operation !== "delete" && taskInput) {
            const previous = await taskCommandRepository.findReceipt(
              hash(`${context.user._id}:${idempotencyKey}`),
            );
            if (
              previous &&
              previous.fingerprint ===
                hash(canonical({ operation, input: taskInput })) &&
              canonical(previous.origin ?? null) ===
                canonical(context.origin ?? null)
            ) {
              for (const later of input.commands.slice(
                input.commands.indexOf(original) + 1,
              )) {
                if (later.action !== "task.delete") continue;
                const deletion = await taskCommandRepository.findReceipt(
                  hash(
                    `${context.user._id}:${stepKey(input.idempotencyKey, later.key)}`,
                  ),
                );
                if (
                  deletion?.operation === "delete" &&
                  deletion.taskId === previous.taskId &&
                  canonical(deletion.origin ?? null) ===
                    canonical(context.origin ?? null)
                ) {
                  deletedResult = previous.output;
                  break;
                }
              }
            }
          }
          const result =
            deletedResult ??
            (command.action === "task.create"
              ? await taskCommandService.create(taskInput, context)
              : command.action === "task.update"
                ? await taskCommandService.update(taskInput, context)
                : command.action === "task.delete"
                  ? await taskCommandService.delete(taskInput, context)
                  : undefined);
          if (!result)
            throw new TaskCommandError(
              "INVALID_ARGUMENT",
              "Expected task command.",
            );
          output = {
            key: command.key,
            action: command.action,
            resource: result.task,
            ...(result.deleted ? { deleted: true } : {}),
          };
        } else output = await entityStep(command, idempotencyKey, context);
        results.push(output);
        byKey.set(command.key, output);
      } catch (error) {
        options?.onStepFailure?.({
          key: original.key,
          error,
          commitDisposition: classifyStepFailure(error),
        });
        return {
          outcome: "partial",
          results,
          failed: {
            key: original.key,
            code:
              error instanceof AppError || error instanceof TaskCommandError
                ? error.code
                : "INTERNAL_ERROR",
            message:
              error instanceof AppError || error instanceof TaskCommandError
                ? error.message
                : "Unable to apply this step. Retry the same batch and arguments.",
          },
        };
      }
    }
    return { outcome: "succeeded", results };
  },
};
