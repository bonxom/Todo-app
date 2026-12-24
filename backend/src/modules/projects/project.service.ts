import mongoose from "mongoose";
import { projectRepository } from "./project.repository.js";
import { AppError } from "../../shared/errors/AppError.js";
import { COMMON_ERROR } from "../../shared/errors/commonErrors.js";
import { PROJECT_ERROR } from "./project.errors.js";
import { mapDatabaseError } from "../../shared/errors/errorGuards.js";
import { PROJECT_STATUSES } from "../../shared/constants/projectStatus.js";
import { IProjectDocument } from "./project.types.js";
import { IUserDocument } from "../users/index.js";
import {
  getProjectTaskReadPort,
  type ProjectSummary,
} from "./project.ports.js";

interface ProjectWithSummary extends Record<string, unknown> {
  summary: ProjectSummary;
}

const createEmptySummary = (): ProjectSummary => ({
  totalTasks: 0,
  finishedTasks: 0,
  pendingTasks: 0,
  inProgressTasks: 0,
  completedTasks: 0,
  givenUpTasks: 0,
  scheduledTasks: 0,
  canComplete: false,
  completionRate: 0,
});

const computeSummaryMap = async (
  projectIds: mongoose.Types.ObjectId[],
): Promise<Map<string, ProjectSummary>> =>
  getProjectTaskReadPort().summarizeByProjectIds(projectIds);

const getSingleSummary = async (
  projectId: mongoose.Types.ObjectId,
): Promise<ProjectSummary> => {
  const map = await computeSummaryMap([projectId]);
  return map.get(projectId.toString()) || createEmptySummary();
};

const withSummary = (
  project: IProjectDocument,
  summary: ProjectSummary,
): ProjectWithSummary => ({
  ...project.toObject(),
  summary,
});

const getOwnerId = (project: IProjectDocument): string | null =>
  (project.userId as unknown as Record<string, unknown>)?._id?.toString?.() ||
  project.userId?.toString?.() ||
  null;

const canAccess = (project: IProjectDocument, user: IUserDocument): boolean =>
  user.role === "ADMIN" || getOwnerId(project) === user._id.toString();

const normalizeColor = (color: unknown): { value?: string; error?: string } => {
  if (color === undefined) return { value: undefined };
  if (typeof color !== "string" || !/^#[0-9A-Fa-f]{6}$/.test(color.trim())) {
    return { error: "Project color must be a six-digit hex color" };
  }
  return { value: color.trim().toUpperCase() };
};

export const projectService = {
  async create(
    data: Record<string, unknown>,
    userId: mongoose.Types.ObjectId | string,
  ): Promise<ProjectWithSummary> {
    if (typeof data.name !== "string" || !data.name.trim()) {
      throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
    }

    const normalizedColor = normalizeColor(data.color);
    if (normalizedColor.error) throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);

    const existing = await projectRepository.findByUserAndName(
      userId,
      data.name.trim(),
    );
    if (existing) throw new AppError(PROJECT_ERROR.NAME_EXISTED);

    let project: IProjectDocument;
    try {
      project = await projectRepository.create({
        userId,
        name: data.name.trim(),
        description: data.description,
        color: normalizedColor.value,
      });
    } catch (error: unknown) {
      throw mapDatabaseError(error, PROJECT_ERROR.NAME_EXISTED);
    }

    return withSummary(project, createEmptySummary());
  },

  async getAll(user: IUserDocument): Promise<ProjectWithSummary[]> {
    const projects =
      user.role === "ADMIN"
        ? await projectRepository.findAllPopulated()
        : await projectRepository.findByUserPopulated(user._id);

    const summaryMap = await computeSummaryMap(projects.map((p) => p._id));

    return projects.map((project) =>
      withSummary(
        project,
        summaryMap.get(project._id.toString()) || createEmptySummary(),
      ),
    );
  },

  async getById(
    id: mongoose.Types.ObjectId | string,
    user: IUserDocument,
  ): Promise<ProjectWithSummary> {
    const project = await projectRepository.findByIdPopulated(id);
    if (!project) throw new AppError(PROJECT_ERROR.NOT_FOUND);
    if (!canAccess(project, user))
      throw new AppError(PROJECT_ERROR.ACCESS_DENIED);

    const summary = await getSingleSummary(project._id);
    return withSummary(project, summary);
  },

  async update(
    id: mongoose.Types.ObjectId | string,
    data: Record<string, unknown>,
    user: IUserDocument,
  ): Promise<ProjectWithSummary> {
    const project = await projectRepository.findById(id);
    if (!project) throw new AppError(PROJECT_ERROR.NOT_FOUND);
    if (!canAccess(project, user))
      throw new AppError(PROJECT_ERROR.ACCESS_DENIED);

    const update: Record<string, unknown> = {};

    if (data.name !== undefined) {
      if (typeof data.name !== "string" || !data.name.trim()) {
        throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
      }
      update.name = data.name.trim();
    }

    if (data.description !== undefined) update.description = data.description;

    const normalizedColor = normalizeColor(data.color);
    if (normalizedColor.error) throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
    if (normalizedColor.value !== undefined)
      update.color = normalizedColor.value;

    if (data.status !== undefined) {
      if (!PROJECT_STATUSES.includes(data.status as string))
        throw new AppError(PROJECT_ERROR.STATUS_INVALID);

      if (data.status === "completed") {
        if (project.status === "completed") {
          throw new AppError(PROJECT_ERROR.ALREADY_COMPLETED);
        }
        const eligible =
          await getProjectTaskReadPort().isProjectCompletionEligible(
            project._id,
          );
        if (!eligible) {
          throw new AppError(PROJECT_ERROR.CANNOT_BE_COMPLETED);
        }
      }

      update.status = data.status;
    }

    if (Object.keys(update).length === 0) {
      throw new AppError(PROJECT_ERROR.NO_FIELDS_TO_UPDATE);
    }

    let updated: IProjectDocument | null;
    try {
      updated = await projectRepository.updateByIdPopulated(id, update);
    } catch (error: unknown) {
      throw mapDatabaseError(error, PROJECT_ERROR.NAME_EXISTED);
    }
    if (!updated) throw new AppError(PROJECT_ERROR.NOT_FOUND);
    const summary = await getSingleSummary(updated._id);
    return withSummary(updated, summary);
  },

  async delete(
    id: mongoose.Types.ObjectId | string,
    user: IUserDocument,
  ): Promise<void> {
    const project = await projectRepository.findById(id);
    if (!project) throw new AppError(PROJECT_ERROR.NOT_FOUND);
    if (!canAccess(project, user))
      throw new AppError(PROJECT_ERROR.ACCESS_DENIED);

    await projectRepository.deleteById(id);
  },

  async getProjectTasks(
    id: mongoose.Types.ObjectId | string,
    user: IUserDocument,
  ): Promise<{
    project: ProjectWithSummary;
    summary: ProjectSummary;
    tasks: unknown[];
  }> {
    const project = await projectRepository.findByIdPopulated(id);
    if (!project) throw new AppError(PROJECT_ERROR.NOT_FOUND);
    if (!canAccess(project, user))
      throw new AppError(PROJECT_ERROR.ACCESS_DENIED);

    const tasks = await getProjectTaskReadPort().findPopulatedByProjectId(
      project._id,
    );

    const summary = await getSingleSummary(project._id);

    return { project: withSummary(project, summary), summary, tasks };
  },
};
