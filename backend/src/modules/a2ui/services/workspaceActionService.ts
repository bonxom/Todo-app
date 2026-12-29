import type { UiActionLocation } from "../types/IUiAction.js";
import type { IUserDocument } from "../../users/index.js";
import type { WorkspaceView } from "../validations/workspaceUiValidation.js";
import {
  taskCommandRepository,
  workspaceBatchSchema,
  workspaceCommandSchema,
  workspaceCommandService,
  type WorkspaceBatchResult,
  type WorkspaceCommand,
} from "../../tasks/index.js";
import {
  workspaceActionBodySchema,
  storedWorkspaceSurfaceSchema,
  type StoredWorkspaceSurface,
} from "../validations/workspaceUiValidation.js";
import { createHash } from "node:crypto";
import WorkspaceAction from "../models/WorkspaceAction.js";
import { getA2uiChatPort } from "../a2ui.ports.js";
import { workspaceUiService } from "./workspaceUiService.js";
import { AppError } from "../../../shared/errors/AppError.js";
import { UI_ACTION_ERROR } from "../../../shared/errors/definitions/A2UI/uiActionErrors.js";
import { COMMON_ERROR } from "../../../shared/errors/commonErrors.js";
import { isUiCompositionEnabled } from "../config/composition.js";
import {
  assertPersonalUiAccount,
  personalUiBeforeWrite,
} from "../personalAccess.js";

const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  return JSON.stringify(value);
};
const conflict = () => new AppError(UI_ACTION_ERROR.REQUEST_CONFLICT);
const invalid = () => new AppError(COMMON_ERROR.INVALID_PAYLOAD);
function bindEditedCommands(
  original: WorkspaceCommand[],
  proposed?: WorkspaceCommand[],
): WorkspaceCommand[] {
  if (!proposed) return original;
  if (original.length !== proposed.length) throw invalid();
  proposed.forEach((command, i) => {
    const before = original[i]!;
    if (
      command.key !== before.key ||
      command.action !== before.action ||
      ("id" in before && (!("id" in command) || command.id !== before.id)) ||
      ("expectedUpdatedAt" in before &&
        (!("expectedUpdatedAt" in command) ||
          command.expectedUpdatedAt !== before.expectedUpdatedAt))
    )
      throw invalid();
    const oldData =
      "data" in before
        ? before.data
        : "changes" in before
          ? before.changes
          : {};
    const newData =
      "data" in command
        ? command.data
        : "changes" in command
          ? command.changes
          : {};
    if (
      canonical(Object.keys(oldData).sort()) !==
      canonical(Object.keys(newData).sort())
    )
      throw invalid();
    for (const field of ["categoryId", "projectId"] as const) {
      const previous =
        field in oldData
          ? (oldData as Record<string, unknown>)[field]
          : undefined;
      const next =
        field in newData
          ? (newData as Record<string, unknown>)[field]
          : undefined;
      if (
        (typeof previous === "string" && previous.startsWith("$")) ||
        (typeof next === "string" && next.startsWith("$"))
      )
        if (previous !== next) throw invalid();
    }
  });
  return proposed;
}
async function persistView(
  location: UiActionLocation,
  userId: string,
  workspace: WorkspaceView,
) {
  await getA2uiChatPort().persistWorkspaceView(location, userId, workspace);
}

export const workspaceActionService = {
  async execute(
    location: UiActionLocation,
    raw: unknown,
    user: IUserDocument,
  ): Promise<{ workspace: WorkspaceView; result?: WorkspaceBatchResult }> {
    assertPersonalUiAccount(user);
    if (!isUiCompositionEnabled()) throw new AppError(UI_ACTION_ERROR.DISABLED);
    const parsed = workspaceActionBodySchema.safeParse(raw);
    if (!parsed.success) throw invalid();
    const input = parsed.data;
    const userId = String(user._id);
    const port = getA2uiChatPort();
    const [conversation, turn] = await Promise.all([
      port.getConversation(userId, location.conversationId),
      port.findActiveTurn(userId, location.conversationId, location.turnId),
    ]);
    if (!conversation || !turn) throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
    if (turn.status !== "completed")
      throw new AppError(UI_ACTION_ERROR.TURN_NOT_COMPLETED);
    const surfaceResult = storedWorkspaceSurfaceSchema.safeParse(
      port.findReplySurface(turn, location.surfaceId),
    );
    if (!surfaceResult.success) throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
    const surface: StoredWorkspaceSurface = surfaceResult.data;
    const current = surface.spec.workspace;
    if (input.action === "refresh") {
      if (current.resource === "changes") return { workspace: current };
      const fresh = await workspaceUiService.prepare(
        {
          resource: current.resource,
          title: current.title,
          query: surface.spec.query,
        },
        user,
        location.surfaceId,
      );
      await persistView(location, userId, fresh.spec.workspace);
      return { workspace: fresh.spec.workspace };
    }
    const preview = current.resource === "changes";
    if (preview !== (input.action === "apply" || input.action === "cancel"))
      throw invalid();
    const { requestId: _request, ...intent } = input;
    const fingerprint = canonical(
      input.action === "apply"
        ? {
            action: "apply",
            commands: bindEditedCommands(
              current.commands ?? [],
              input.commands,
            ),
          }
        : intent,
    );
    const recordId = createHash("sha256")
      .update(
        `${userId}:${location.surfaceId}:${preview ? "preview" : input.requestId}`,
      )
      .digest("hex");
    const record = await taskCommandRepository.transaction(userId, async () => {
      const previous = await WorkspaceAction.findById(recordId).lean();
      if (previous) {
        if (previous.state === "cancelled") {
          if (input.action !== "cancel") throw conflict();
          return previous;
        }
        if (previous.fingerprint !== fingerprint) throw conflict();
        return previous;
      }
      if (preview && current.state !== "ready") throw conflict();
      let commands: WorkspaceCommand[];
      if (input.action === "cancel") commands = [];
      else if (input.action === "apply")
        commands = bindEditedCommands(current.commands ?? [], input.commands);
      else {
        const selected = input.ids;
        if (new Set(selected).size !== selected.length) throw invalid();
        const bound = new Map(current.rows.map((row) => [String(row.id), row]));
        if (selected.some((id) => !bound.has(id))) throw invalid();
        const resource =
          current.resource === "tasks"
            ? "task"
            : current.resource === "projects"
              ? "project"
              : "category";
        const deleting =
          input.action === "delete" || input.action === "bulk-delete";
        commands = selected.map((id, i) =>
          workspaceCommandSchema.parse({
            key: `row${i + 1}`,
            action: `${resource}.${deleting ? "delete" : "update"}`,
            id,
            ...(!deleting
              ? {
                  changes: "changes" in input ? input.changes : {},
                  ...(resource === "task" && bound.get(id)?.updatedAt
                    ? { expectedUpdatedAt: bound.get(id)!.updatedAt }
                    : {}),
                }
              : {}),
          }),
        );
      }
      // Validate the entire preview before freezing it. Bulk row operations have no references and run in bounded chunks.
      if (preview && commands.length)
        workspaceBatchSchema.parse({
          idempotencyKey: `workspace_${location.surfaceId}`,
          commands,
        });
      const frozenWorkspace: WorkspaceView = {
        ...current,
        commands: commands.length ? commands : current.commands,
        state: input.action === "cancel" ? "cancelled" : "partial",
      };
      // Freeze edited intent and its discoverable history projection atomically,
      // before any business step can commit. Reload can always recover exact retry.
      const created = await WorkspaceAction.create({
        _id: recordId,
        userId,
        surfaceId: location.surfaceId,
        fingerprint,
        commands,
        workspace: frozenWorkspace,
        state: input.action === "cancel" ? "cancelled" : "applying",
      });
      if (preview) await persistView(location, userId, frozenWorkspace);
      return created.toObject();
    });
    if (
      record.workspace &&
      (record.state === "applied" || record.state === "cancelled")
    )
      return {
        workspace: record.workspace,
        ...(record.result ? { result: record.result } : {}),
      };
    if (record.state === "cancelled") {
      const workspace: WorkspaceView = { ...current, state: "cancelled" };
      await WorkspaceAction.updateOne(
        { _id: recordId },
        { $set: { workspace } },
      );
      await persistView(location, userId, workspace);
      return { workspace };
    }
    const result: WorkspaceBatchResult = { outcome: "succeeded", results: [] };
    for (let start = 0; start < record.commands.length; start += 20) {
      const next = await workspaceCommandService.execute(
        {
          idempotencyKey: `ui_workspace_${recordId}_${start}`,
          commands: record.commands.slice(start, start + 20),
        },
        {
          user,
          requestId: input.requestId,
          beforeWrite: personalUiBeforeWrite(user),
          origin: {
            channel: "a2ui",
            ...location,
            actionId: location.surfaceId,
          },
        },
      );
      result.results.push(...next.results);
      if (next.outcome === "partial") {
        result.outcome = "partial";
        if (next.failed) result.failed = next.failed;
        break;
      }
    }
    let workspace: WorkspaceView;
    if (preview)
      workspace = {
        ...current,
        commands: record.commands,
        state: result.outcome === "succeeded" ? "applied" : "partial",
        result,
      };
    else
      workspace = (
        await workspaceUiService.prepare(
          {
            resource: current.resource,
            title: current.title,
            query: surface.spec.query,
          },
          user,
          location.surfaceId,
        )
      ).spec.workspace;
    await WorkspaceAction.updateOne(
      { _id: recordId },
      {
        $set: {
          state: result.outcome === "succeeded" ? "applied" : "partial",
          workspace,
          result,
        },
      },
    );
    await persistView(location, userId, workspace);
    return { workspace, result };
  },
};
