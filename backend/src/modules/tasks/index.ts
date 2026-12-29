export { default as taskRouter } from "./task.routes.js";
export { taskService } from "./task.service.js";
export {
  taskCommandService,
  TaskCommandError,
  WriteError,
  type WriteOperation,
} from "./taskCommand.service.js";
export {
  workspaceCommandService,
  canonicalWorkspaceValue,
  deriveWorkspaceStepIdempotencyKey,
  deriveWorkspaceTaskReceiptId,
  deriveWorkspaceEntityReceiptId,
  computeWorkspaceTaskStepFingerprint,
  computeWorkspaceEntityStepFingerprint,
  type WorkspaceStepResult,
  type WorkspaceBatchResult,
  type WorkspaceStepFailureEvidence,
  type WorkspaceExecuteOptions,
} from "./workspaceCommand.service.js";
export { taskQueries, projectTaskReadAdapter } from "./task.queries.js";
export { countOwnedTasks } from "./task.queries.js";
export type { TaskStatsGroup } from "./task.queries.js";
export { toTaskDto } from "./taskDto.utils.js";
export { TASK_ERROR } from "./task.errors.js";
export {
  createTaskSchema,
  updateTaskSchema,
  taskQuerySchema,
  taskStatusParamSchema,
  taskCategoryParamSchema,
} from "./task.validation.js";
export {
  createTaskInputSchema,
  updateTaskInputSchema,
  deleteTaskInputSchema,
  type CreateTaskInput,
  type UpdateTaskInput,
  type DeleteTaskInput,
} from "./taskCommand.validation.js";
export { taskDtoSchema, type TaskDto } from "./taskDto.validation.js";
export {
  projectCreateDataSchema,
  projectChangesSchema,
  categoryCreateDataSchema,
  categoryChangesSchema,
  workspaceCommandSchema,
  workspaceBatchSchema,
  type WorkspaceCommand,
  type WorkspaceBatch,
} from "./workspace.validation.js";
export type { ITask, ITaskDocument, ITaskModel } from "./task.types.js";
export type {
  TaskCommandOperation,
  UiCommandOrigin,
  TaskCommandContext,
  TaskCommandOutput,
} from "./taskCommand.types.js";
export {
  taskCommandRepository,
  type TaskCommandReceipt,
  type ResourceCommandReceipt,
} from "./taskCommand.repository.js";
