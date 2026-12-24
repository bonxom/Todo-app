import mongoose from "mongoose";
import { taskRepository } from "../repositories/taskRepository.js";
import { categoryRepository } from "../repositories/categoryRepository.js";
import { projectRepository } from "../repositories/projectRepository.js";
import {
  normalizeTaskDateInput,
  todayRange,
} from "../src/shared/utils/dateTime.js";
import { AppError } from "../src/shared/errors/AppError.js";
import { COMMON_ERROR } from "../src/shared/errors/commonErrors.js";
import { CATEGORY_ERROR } from "../error/definitions/categoryErrors.js";
import { TASK_ERROR } from "../error/definitions/taskErrors.js";
import { TASK_STATUSES } from "../src/shared/constants/taskStatus.js";
import { ITaskDocument } from "../types/ITask.js";
import { IUserDocument } from "../src/modules/users/index.js";
import {
  DEFAULT_PAGE_NO,
  DEFAULT_PAGE_SIZE,
} from "../src/shared/types/PagingParameter.js";
import type { ResponsePage } from "../src/shared/types/ResponsePage.js";
import {
  parseSortString,
  calculateSkip,
  buildResponsePage,
} from "../src/shared/utils/pagingUtils.js";

interface ResolveResult<T> {
  shouldUpdate: boolean;
  value?: T | null;
  error?: string;
}

interface PopulatedUserId {
  _id: mongoose.Types.ObjectId;
}

interface PopulatedCategoryRef {
  _id: mongoose.Types.ObjectId;
  name: string;
  userId?: mongoose.Types.ObjectId | PopulatedUserId;
}

interface PopulatedProjectRef {
  _id: mongoose.Types.ObjectId;
  userId?: mongoose.Types.ObjectId | PopulatedUserId;
}

const resolveCategory = async (
  categoryId: string | undefined,
  userId: mongoose.Types.ObjectId | string,
): Promise<mongoose.Types.ObjectId> => {
  if (categoryId) {
    const category = await categoryRepository.findById(categoryId);
    if (!category || category.userId.toString() !== userId.toString()) {
      throw new AppError(TASK_ERROR.CATEGORY_NOT_FOUND);
    }
    return categoryId as unknown as mongoose.Types.ObjectId;
  }

  const uncategorized = await categoryRepository.findByUserAndName(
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
  currentProjectId: mongoose.Types.ObjectId | null = null,
): Promise<ResolveResult<mongoose.Types.ObjectId>> => {
  if (projectId === undefined) return { shouldUpdate: false };
  if (projectId === "" || projectId === null)
    return { shouldUpdate: true, value: null };

  const project = await projectRepository.findById(projectId);
  if (!project || project.userId.toString() !== userId.toString()) {
    throw new AppError(TASK_ERROR.PROJECT_NOT_FOUND);
  }

  const normalizedCurrent: string | null =
    currentProjectId?.toString?.() || null;
  const normalizedNext = project._id.toString();
  if (project.status === "completed" && normalizedNext !== normalizedCurrent) {
    throw new AppError(TASK_ERROR.PROJECT_COMPLETED);
  }

  return { shouldUpdate: true, value: project._id };
};

const buildTaskAccessQuery = async (
  user: IUserDocument,
): Promise<Record<string, unknown>> => {
  if (user.role === "ADMIN") return {};

  const [userCategories, userProjects] = await Promise.all([
    categoryRepository.findByUser(user._id),
    projectRepository.findByUser(user._id),
  ]);

  const clauses: Array<Record<string, unknown>> = [];
  if (userCategories.length > 0) {
    clauses.push({ categoryId: { $in: userCategories.map((c) => c._id) } });
  }
  if (userProjects.length > 0) {
    clauses.push({ projectId: { $in: userProjects.map((p) => p._id) } });
  }

  if (clauses.length === 0) return { _id: { $in: [] } };
  if (clauses.length === 1) return clauses[0];
  return { $or: clauses };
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
  const task = await taskRepository.findByIdPopulated(id);
  if (!task) throw new AppError(TASK_ERROR.NOT_FOUND);
  verifyOwnership(task, user);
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

const getOwnerId = (task: ITaskDocument): string | null => {
  const categoryOwner = (
    task.categoryId as unknown as PopulatedCategoryRef | null
  )?.userId as PopulatedUserId | mongoose.Types.ObjectId | undefined;
  const categoryOwnerId =
    (categoryOwner as PopulatedUserId)?._id?.toString() ||
    (categoryOwner as mongoose.Types.ObjectId)?.toString?.();
  if (categoryOwnerId) return categoryOwnerId;

  const projectOwner = (task.projectId as unknown as PopulatedProjectRef | null)
    ?.userId as PopulatedUserId | mongoose.Types.ObjectId | undefined;
  return (
    (projectOwner as PopulatedUserId)?._id?.toString() ||
    (projectOwner as mongoose.Types.ObjectId)?.toString?.() ||
    null
  );
};

const verifyOwnership = (task: ITaskDocument, user: IUserDocument): void => {
  if (user.role === "ADMIN") return;
  if (getOwnerId(task) !== user._id.toString()) {
    throw new AppError(TASK_ERROR.ACCESS_DENIED);
  }
};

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
    const task = await taskRepository.findByIdPopulated(id);
    if (!task) throw new AppError(TASK_ERROR.NOT_FOUND);
    verifyOwnership(task, user);
    return task;
  },

  async update(
    id: mongoose.Types.ObjectId | string,
    data: Record<string, unknown>,
    user: IUserDocument,
  ): Promise<ITaskDocument | null> {
    const task = await taskRepository.findByIdPopulated(id);
    if (!task) throw new AppError(TASK_ERROR.NOT_FOUND);
    verifyOwnership(task, user);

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
        const uncategorized = await categoryRepository.findByUserAndName(
          user._id,
          "Uncategorized",
        );
        if (!uncategorized)
          throw new AppError(CATEGORY_ERROR.DEFAULT_CATEGORY_UNAVAILABLE);
        update.categoryId = uncategorized._id;
      } else {
        const newCategory = await categoryRepository.findById(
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

    const projectRef = task.projectId as unknown as PopulatedProjectRef | null;
    const currentProjectId: mongoose.Types.ObjectId | null =
      projectRef?._id || (task.projectId as mongoose.Types.ObjectId) || null;
    const projectUpdate = await resolveProject(
      data.projectId as string | undefined | null,
      user._id,
      currentProjectId,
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

    if (Object.keys(update).length === 0) {
      throw new AppError(TASK_ERROR.NO_FIELDS_TO_UPDATE);
    }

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
    const task = await taskRepository.findByIdPopulated(id);
    if (!task) throw new AppError(TASK_ERROR.NOT_FOUND);
    verifyOwnership(task, user);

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
