import mongoose from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { categoryQueries } from "../../categories/index.js";
import { projectQueries } from "../../projects/index.js";
import { taskRepository } from "../task.repository.js";
import { COMMON_ERROR } from "../../../shared/errors/commonErrors.js";
import type { IUserDocument } from "../../users/index.js";
import { taskService } from "../task.service.js";

describe("taskService.getAll query boundaries", () => {
  const categoryId = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const foreignProjectId = new mongoose.Types.ObjectId();
  const user = {
    _id: new mongoose.Types.ObjectId(),
    role: "USER",
  } as IUserDocument;

  beforeEach(() => {
    vi.spyOn(categoryQueries, "findOwnedCategoryIds").mockResolvedValue([
      categoryId,
    ]);
    vi.spyOn(projectQueries, "findOwnedProjectIds").mockResolvedValue([
      projectId,
    ]);
    vi.spyOn(taskRepository, "findPaginated").mockResolvedValue({
      data: [],
      totalCount: 0,
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("preserves access OR when search introduces its own OR", async () => {
    await taskService.getAll(user, { search: "report" });
    expect(taskRepository.findPaginated).toHaveBeenCalledWith(
      {
        $and: [
          {
            $or: [
              {
                categoryId: { $in: [categoryId] },
                $or: [{ projectId: null }, { projectId: { $in: [projectId] } }],
              },
              { categoryId: null, projectId: { $in: [projectId] } },
            ],
          },
          { $or: [{ title: /report/i }, { description: /report/i }] },
        ],
      },
      { skip: 0, limit: 20, sort: { dueDate: 1, createdAt: -1 } },
    );
  });

  it.each([foreignProjectId.toString(), "standalone"])(
    "preserves project-only access when filtering %s",
    async (filter) => {
      vi.mocked(categoryQueries.findOwnedCategoryIds).mockResolvedValue([]);
      await taskService.getAll(user, { projectId: filter });
      expect(taskRepository.findPaginated).toHaveBeenCalledWith(
        {
          $and: [
            {
              $or: [
                {
                  categoryId: { $in: [] },
                  $or: [
                    { projectId: null },
                    { projectId: { $in: [projectId] } },
                  ],
                },
                { categoryId: null, projectId: { $in: [projectId] } },
              ],
            },
            { projectId: filter === "standalone" ? null : filter },
          ],
        },
        expect.any(Object),
      );
    },
  );

  it("keeps paging shape, skip, limit and explicit sort", async () => {
    const result = await taskService.getAll(user, {
      pageNo: 2,
      pageSize: 1,
      sort: "title:asc",
    });
    expect(taskRepository.findPaginated).toHaveBeenCalledWith(
      expect.any(Object),
      { skip: 1, limit: 1, sort: { title: 1 } },
    );
    expect(result).toEqual({
      data: [],
      pageInfo: { pageNo: 2, pageSize: 1, totalCount: 0, totalPage: 0 },
    });
  });

  it.each([
    { startDate: "2026-10-01" },
    { endDate: "2026-10-31" },
    { startDate: "invalid", endDate: "2026-10-31" },
    { startDate: "2026-10-31", endDate: "2026-10-01" },
  ])("rejects invalid ranges without querying tasks: %o", async (query) => {
    await expect(taskService.getAll(user, query)).rejects.toMatchObject({
      code: COMMON_ERROR.INVALID_PAYLOAD.code,
    });
    expect(taskRepository.findPaginated).not.toHaveBeenCalled();
  });
});
