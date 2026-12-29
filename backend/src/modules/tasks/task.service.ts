import mongoose from "mongoose";
import { taskRepository } from "./task.repository.js";
import { ownedTaskFilter } from "./taskOwnership.js";
import { categoryQueries, CATEGORY_ERROR } from "../categories/index.js";
import { projectQueries } from "../projects/index.js";
import {
  normalizeTaskDateInput,
  todayRange,
} from "../../shared/utils/dateTime.js";
import { AppError } from "../../shared/errors/AppError.js";
import { COMMON_ERROR } from "../../shared/errors/commonErrors.js";
import { TASK_ERROR } from "./task.errors.js";
import { TASK_STATUSES } from "../../shared/constants/taskStatus.js";
import type { ITaskDocument } from "./task.types.js";
import type { IUserDocument } from "../users/index.js";
import {
  DEFAULT_PAGE_NO,
  DEFAULT_PAGE_SIZE,
} from "../../shared/types/PagingParameter.js";
import type { ResponsePage } from "../../shared/types/ResponsePage.js";
import {
  parseSortString,
  calculateSkip,
  buildResponsePage,
} from "../../shared/utils/pagingUtils.js";

interface ResolveResult<T> {
  shouldUpdate: boolean;
  value?: T | null;
  error?: string;
}

const resolveCategory = async (
  categoryId: string | undefined,
  userId: mongoose.Types.ObjectId | string,
): Promise<mongoose.Types.ObjectId> => {
  if (categoryId) {
    const category = await categoryQueries.findById(categoryId);
    if (!category || category.userId.toString() !== userId.toString()) {
      throw new AppError(TASK_ERROR.CATEGORY_NOT_FOUND);
    }
    return categoryId as unknown as mongoose.Types.ObjectId;
  }

  const uncategorized = await categoryQueries.findByUserAndName(
    userId,
    "Uncategorized",
  );
  if (!uncategorized)
    throw new AppError(CATEGORY_ERROR.DEFAULT_CATEGORY_UNAVAILABLE);
  return uncategorized._id;
};

const resolveProject = async (
  projectId: string | undefined | null,
  userId: mongoose.Types.ObjectId | string,
  currentProjectId: mongoose.Types.ObjectId | string | null = null,
): Promise<ResolveResult<mongoose.Types.ObjectId>> => {
  if (projectId === undefined) return { shouldUpdate: false };
  if (projectId === "" || projectId === null)
    return { shouldUpdate: true, value: null };

  const project = await projectQueries.findById(projectId);
  if (!project || project.userId.toString() !== userId.toString()) {
    throw new AppError(TASK_ERROR.PROJECT_NOT_FOUND);
  }

  const normalizedCurrent: string | null = currentProjectId
    ? currentProjectId.toString()
    : null;
  const normalizedNext = project._id.toString();
  if (project.status === "completed" && normalizedNext !== normalizedCurrent) {
    throw new AppError(TASK_ERROR.PROJECT_COMPLETED);
  }

  return { shouldUpdate: true, value: project._id };
};

const buildTaskAccessQuery = async (
  user: IUserDocument,
): Promise<Record<string, unknown>> => {
  return ownedTaskFilter(user._id.toString());
};

const parseDateRangeQuery = (
  queryParams: Record<string, unknown>,
): { filter?: Record<string, unknown>; error?: string } => {
  const { startDate, endDate } = queryParams;
  if (startDate === undefined && endDate === undefined) return {};

  if (!startDate || !endDate) {
    return {
      error: "Both startDate and endDate are required for date range filtering",
    };
  }

  const parsedStart = normalizeTaskDateInput(startDate).value;
  const parsedEnd = normalizeTaskDateInput(endDate).value;
  if (!parsedStart || !parsedEnd) return { error: "Invalid date range" };
  if (parsedStart > parsedEnd) {
    return { error: "startDate must be before or equal to endDate" };
  }

  return { filter: { dueDate: { $gte: parsedStart, $lte: parsedEnd } } };
};

// Both the generic editor and guarded actions use the same event timestamps.
// Capture legacy timestamps before a metadata edit advances updatedAt.
function lifecycleFields(
  task: ITaskDocument,
  status: ITaskDocument["status"],
  dueDate: Date | null | undefined,
) {
  const eventTime =
    status === task.status ? (task.updatedAt ?? task.createdAt) : new Date();
  const completedAt =
    status === "completed"
      ? (status === task.status && task.completedAt) || eventTime
      : null;
  const givenUpAt =
    status === "given-up"
      ? (status === task.status && task.givenUpAt) || eventTime
      : null;
  return {
    status,
    completedAt,
    givenUpAt,
    isOverDue: Boolean(completedAt && dueDate && completedAt > dueDate),
  };
}

async function transition(
  id: mongoose.Types.ObjectId | string,
  user: IUserDocument,
  status: "in-progress" | "completed" | "given-up",
) {
  const task = await taskRepository.findOne({
    $and: [await ownedTaskFilter(user._id.toString()), { _id: id }],
  });
  if (!task) throw new AppError(TASK_ERROR.NOT_FOUND);
  if (status === "in-progress") {
    if (task.status !== "pending") throw new AppError(TASK_ERROR.CANNOT_START);
  } else if (task.status !== "in-progress") {
    throw new AppError(
      status === "completed"
        ? TASK_ERROR.CANNOT_FINISH
        : TASK_ERROR.CANNOT_GIVE_UP,
    );
  }
  Object.assign(task, lifecycleFields(task, status, task.dueDate));
  await task.save();
  return taskRepository.findByIdPopulated(id);
}

export const taskService = {
  async create(
    data: Record<string, unknown>,
    userId: mongoose.Types.ObjectId | string,
    initialStatus: "pending" | "in-progress" = "in-progress",
  ): Promise<ITaskDocument | null> {
    const categoryId = await resolveCategory(
      data.categoryId as string | undefined,
      userId,
    );
    const projectUpdate = await resolveProject(
      data.projectId as string | undefined | null,
      userId,
    );

    const startDate = normalizeTaskDateInput(data.startDate);
    const dueDate = normalizeTaskDateInput(data.dueDate);

    if (startDate.error || dueDate.error) {
      throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
    }

    const task = await taskRepository.create({
      title: data.title,
      description: data.description,
      status: initialStatus,
      priority: data.priority,
      categoryId,
      projectId: projectUpdate.shouldUpdate ? projectUpdate.value : null,
      startDate: startDate.shouldUpdate ? startDate.value : undefined,
      dueDate: dueDate.shouldUpdate ? dueDate.value : undefined,
      deadlineChangedAt: new Date(),
    });

    return taskRepository.findByIdPopulated(task._id);
  },

  async getAll(
    user: IUserDocument,
    queryParams: Record<string, unknown>,
  ): Promise<ResponsePage<ITaskDocument>> {
    const accessQuery = await buildTaskAccessQuery(user);
    const filters: Record<string, unknown> = {};
    const dateRange = parseDateRangeQuery(queryParams);
    if (dateRange.error) throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
    if (dateRange.filter) Object.assign(filters, dateRange.filter);

    // Server-side search (title + description)
    if (
      queryParams.search &&
      typeof queryParams.search === "string" &&
      queryParams.search.trim()
    ) {
      const escaped = queryParams.search
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const searchRegex = new RegExp(escaped, "i");
      filters.$or = [{ title: searchRegex }, { description: searchRegex }];
    }

    // Server-side status filter
    if (queryParams.status && typeof queryParams.status === "string") {
      filters.status = queryParams.status;
    }

    // Server-side project filter
    if (queryParams.projectId && typeof queryParams.projectId === "string") {
      filters.projectId =
        queryParams.projectId === "standalone" ? null : queryParams.projectId;
    }

    // Keep user filters separate so they cannot overwrite access restrictions.
    const query: Record<string, unknown> =
      Object.keys(filters).length === 0
        ? accessQuery
        : { $and: [accessQuery, filters] };

    // Pagination
    const pageNo = Number(queryParams.pageNo) || DEFAULT_PAGE_NO;
    const pageSize = Number(queryParams.pageSize) || DEFAULT_PAGE_SIZE;
    const sort = parseSortString(queryParams.sort as string | undefined, {
      dueDate: 1,
      createdAt: -1,
    });
    const skip = calculateSkip(pageNo, pageSize);

    const { data, totalCount } = await taskRepository.findPaginated(query, {
      skip,
      limit: pageSize,
      sort,
    });

    return buildResponsePage(data, totalCount, pageNo, pageSize);
  },

  // MCP read semantics match getAll; REST ownership/mutation rules stay separate.
  async getReadableById(
    id: mongoose.Types.ObjectId | string,
    user: IUserDocument,
  ): Promise<ITaskDocument> {
    const access = await buildTaskAccessQuery(user);
    const { data } = await taskRepository.findPaginated(
      { $and: [access, { _id: id }] },
      { skip: 0, limit: 1, sort: { _id: 1 } },
    );
    if (!data[0]) throw new AppError(TASK_ERROR.NOT_FOUND);
    return data[0];
  },

  async getById(
    id: mongoose.Types.ObjectId | string,
    user: IUserDocument,
  ): Promise<ITaskDocument> {
    const task = await taskRepository.findOnePopulated({
      $and: [await buildTaskAccessQuery(user), { _id: id }],
    });
    if (!task) throw new AppError(TASK_ERROR.NOT_FOUND);
    return task;
  },

  async update(
    id: mongoose.Types.ObjectId | string,
    data: Record<string, unknown>,
    user: IUserDocument,
  ): Promise<ITaskDocument | null> {
    const task = await taskRepository.findOne({
      $and: [await buildTaskAccessQuery(user), { _id: id }],
    });
    if (!task) throw new AppError(TASK_ERROR.NOT_FOUND);

    const update: Record<string, unknown> = {};

    if (data.title !== undefined) update.title = data.title;
    if (data.description !== undefined) update.description = data.description;

    if (data.status !== undefined) {
      if (!TASK_STATUSES.includes(data.status as string))
        throw new AppError(TASK_ERROR.STATUS_INVALID);
      update.status = data.status;
    }

    if (data.priority !== undefined) update.priority = data.priority;

    if (data.categoryId !== undefined) {
      if (
        data.categoryId === "uncategorized" ||
        data.categoryId === "" ||
        data.categoryId === null
      ) {
        const uncategorized = await categoryQueries.findByUserAndName(
          user._id,
          "Uncategorized",
        );
        if (!uncategorized)
          throw new AppError(CATEGORY_ERROR.DEFAULT_CATEGORY_UNAVAILABLE);
        update.categoryId = uncategorized._id;
      } else {
        const newCategory = await categoryQueries.findById(
          data.categoryId as string,
        );
        if (
          !newCategory ||
          newCategory.userId.toString() !== user._id.toString()
        ) {
          throw new AppError(TASK_ERROR.CATEGORY_NOT_FOUND);
        }
        update.categoryId = data.categoryId;
      }
    }

    const projectUpdate = await resolveProject(
      data.projectId as string | undefined | null,
      user._id,
      task.projectId,
    );
    if (projectUpdate.error) throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
    if (projectUpdate.shouldUpdate) update.projectId = projectUpdate.value;

    const startDate = normalizeTaskDateInput(data.startDate);
    const dueDate = normalizeTaskDateInput(data.dueDate);
    if (startDate.error || dueDate.error) {
      throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
    }
    if (startDate.shouldUpdate) update.startDate = startDate.value;
    if (dueDate.shouldUpdate) update.dueDate = dueDate.value;

    if (
      !(update.categoryId ?? task.categoryId) &&
      !(update.projectId !== undefined ? update.projectId : task.projectId)
    ) {
      throw new AppError(TASK_ERROR.CATEGORY_NOT_FOUND);
    }

    if (Object.keys(update).length === 0) {
      throw new AppError(TASK_ERROR.NO_FIELDS_TO_UPDATE);
    }

    const existingDue = task.dueDate;
    const nextDue = dueDate.shouldUpdate ? dueDate.value : existingDue;
    const dueChanged =
      dueDate.shouldUpdate &&
      ((existingDue == null && nextDue != null) ||
        (existingDue != null && nextDue == null) ||
        (existingDue != null &&
          nextDue != null &&
          existingDue.getTime() !== nextDue.getTime()));
    if (dueChanged) update.deadlineChangedAt = new Date();

    if (
      update.status !== undefined ||
      dueDate.shouldUpdate ||
      task.status === "completed" ||
      task.status === "given-up"
    ) {
      const fields = lifecycleFields(
        task,
        (update.status as ITaskDocument["status"] | undefined) ?? task.status,
        dueDate.shouldUpdate ? dueDate.value : task.dueDate,
      );
      if (update.status === undefined) {
        // Do not overwrite a concurrent status transition on metadata-only edits.
        if (task.status === "completed" && !task.completedAt)
          update.completedAt = fields.completedAt;
        if (task.status === "given-up" && !task.givenUpAt)
          update.givenUpAt = fields.givenUpAt;
        if (dueDate.shouldUpdate) update.isOverDue = fields.isOverDue;
      } else Object.assign(update, fields);
    }
    return taskRepository.updateByIdPopulated(id, update);
  },

  finish(id: mongoose.Types.ObjectId | string, user: IUserDocument) {
    return transition(id, user, "completed");
  },
  start(id: mongoose.Types.ObjectId | string, user: IUserDocument) {
    return transition(id, user, "in-progress");
  },
  giveUp(id: mongoose.Types.ObjectId | string, user: IUserDocument) {
    return transition(id, user, "given-up");
  },
  async delete(
    id: mongoose.Types.ObjectId | string,
    user: IUserDocument,
  ): Promise<void> {
    const task = await taskRepository.findOne({
      $and: [await buildTaskAccessQuery(user), { _id: id }],
    });
    if (!task) throw new AppError(TASK_ERROR.NOT_FOUND);

    await taskRepository.deleteById(id);
  },

  async getTodayDeadlines(
    user: IUserDocument,
    queryParams: Record<string, unknown> = {},
  ): Promise<ResponsePage<ITaskDocument>> {
    const dueDate = todayRange(queryParams.timeZone as string | undefined);
    const baseQuery = await buildTaskAccessQuery(user);

    const pageNo = Number(queryParams.pageNo) || DEFAULT_PAGE_NO;
    const pageSize = Number(queryParams.pageSize) || DEFAULT_PAGE_SIZE;
    const sort = parseSortString(queryParams.sort as string | undefined, {
      dueDate: 1,
      createdAt: -1,
    });
    const skip = calculateSkip(pageNo, pageSize);

    const query = {
      ...baseQuery,
      dueDate,
      status: { $nin: ["completed", "given-up"] },
    };

    const { data, totalCount } = await taskRepository.findPaginated(query, {
      skip,
      limit: pageSize,
      sort,
    });

    return buildResponsePage(data, totalCount, pageNo, pageSize);
  },

  async getByStatus(
    user: IUserDocument,
    status: string,
    queryParams: Record<string, unknown> = {},
  ): Promise<ResponsePage<ITaskDocument>> {
    const baseQuery = await buildTaskAccessQuery(user);

    const pageNo = Number(queryParams.pageNo) || DEFAULT_PAGE_NO;
    const pageSize = Number(queryParams.pageSize) || DEFAULT_PAGE_SIZE;
    const sort = parseSortString(queryParams.sort as string | undefined, {
      dueDate: 1,
      createdAt: -1,
    });
    const skip = calculateSkip(pageNo, pageSize);

    const query = { ...baseQuery, status };

    const { data, totalCount } = await taskRepository.findPaginated(query, {
      skip,
      limit: pageSize,
      sort,
    });

    return buildResponsePage(data, totalCount, pageNo, pageSize);
  },

  async getByCategory(
    user: IUserDocument,
    categoryId: string,
    queryParams: Record<string, unknown> = {},
  ): Promise<ResponsePage<ITaskDocument>> {
    const baseQuery = await buildTaskAccessQuery(user);

    const pageNo = Number(queryParams.pageNo) || DEFAULT_PAGE_NO;
    const pageSize = Number(queryParams.pageSize) || DEFAULT_PAGE_SIZE;
    const sort = parseSortString(queryParams.sort as string | undefined, {
      dueDate: 1,
      createdAt: -1,
    });
    const skip = calculateSkip(pageNo, pageSize);

    const query = { ...baseQuery, categoryId };

    const { data, totalCount } = await taskRepository.findPaginated(query, {
      skip,
      limit: pageSize,
      sort,
    });

    return buildResponsePage(data, totalCount, pageNo, pageSize);
  },
};
