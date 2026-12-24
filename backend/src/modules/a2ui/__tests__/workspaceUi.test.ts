import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { workspaceUiService } from "../services/workspaceUiService.js";
import { taskService } from "../../../modules/tasks/index.js";
import { projectService } from "../../../modules/projects/index.js";
import { categoryService } from "../../../modules/categories/index.js";
import { taskCommandService } from "../../../modules/tasks/index.js";
import { parseStoredReply } from "../../../../validations/replyValidation.js";
import type { IUserDocument } from "../../../modules/users/index.js";

const user = {
  _id: new mongoose.Types.ObjectId(),
  role: "USER",
} as IUserDocument;
describe("workspace presentation", () => {
  afterEach(() => vi.restoreAllMocks());
  it("reads task results directly with owned options without writing and survives block parsing", async () => {
    vi.spyOn(projectService, "getAll").mockResolvedValue([]);
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    vi.spyOn(taskService, "getAll").mockResolvedValue({
      pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
      data: [],
    });
    const write = vi.spyOn(taskCommandService, "update");
    const stored = await workspaceUiService.prepare(
      { resource: "tasks", query: { search: "Website" } },
      user,
    );
    const envelope = workspaceUiService.compile(stored);
    expect(stored.spec.workspace).toMatchObject({
      resource: "tasks",
      rows: [],
      state: "ready",
    });
    expect(JSON.stringify(envelope)).not.toContain('"Slider"');
    expect(write).not.toHaveBeenCalled();
    expect(
      parseStoredReply({
        version: 1,
        blocks: [{ id: randomUUID(), kind: "ui", surface: stored }],
      }).blocks,
    ).toHaveLength(1);
  });
  it("previews typed changes without running business writes and rejects authored snapshots", async () => {
    vi.spyOn(projectService, "getAll").mockResolvedValue([]);
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    const create = vi.spyOn(taskCommandService, "create");
    const stored = await workspaceUiService.prepare(
      {
        resource: "changes",
        commands: [
          {
            key: "newProject",
            action: "project.create",
            data: { name: "Website" },
          },
        ],
      },
      user,
    );
    expect(stored.spec.workspace.commands).toHaveLength(1);
    expect(create).not.toHaveBeenCalled();
    await expect(
      workspaceUiService.prepare(
        { resource: "tasks", rows: [{ id: "forged" }] },
        user,
      ),
    ).rejects.toThrow();
  });
  it("freezes the verified task version when the model omitted a precondition", async () => {
    vi.spyOn(projectService, "getAll").mockResolvedValue([]);
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    vi.spyOn(taskService, "getReadableById").mockResolvedValue({
      title: "Owned target",
      updatedAt: new Date("2026-11-29T00:00:00.000Z"),
    } as never);
    const stored = await workspaceUiService.prepare(
      {
        resource: "changes",
        commands: [
          {
            key: "rename",
            action: "task.update",
            id: "0123456789abcdef01234567",
            changes: { title: "Edited" },
          },
        ],
      },
      user,
    );
    expect(stored.spec.workspace.commands?.[0]).toMatchObject({
      expectedUpdatedAt: "2026-11-29T00:00:00.000Z",
    });
    const chain = await workspaceUiService.prepare(
      {
        resource: "changes",
        commands: [
          {
            key: "start",
            action: "task.update",
            id: "0123456789abcdef01234567",
            changes: { status: "in-progress" },
          },
          {
            key: "finish",
            action: "task.update",
            id: "0123456789abcdef01234567",
            changes: { status: "completed" },
          },
        ],
      },
      user,
    );
    expect(chain.spec.workspace.commands?.[1]).not.toHaveProperty(
      "expectedUpdatedAt",
    );
  });
});
