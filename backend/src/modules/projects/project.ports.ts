import type mongoose from "mongoose";

export interface ProjectSummary {
  totalTasks: number;
  finishedTasks: number;
  pendingTasks: number;
  inProgressTasks: number;
  completedTasks: number;
  givenUpTasks: number;
  scheduledTasks: number;
  canComplete: boolean;
  completionRate: number;
}

export interface ProjectTaskReadPort {
  summarizeByProjectIds(
    projectIds: mongoose.Types.ObjectId[],
  ): Promise<Map<string, ProjectSummary>>;
  isProjectCompletionEligible(
    projectId: mongoose.Types.ObjectId,
  ): Promise<boolean>;
  findPopulatedByProjectId(
    projectId: mongoose.Types.ObjectId,
  ): Promise<unknown[]>;
}

let configuredPort: ProjectTaskReadPort | undefined;

export function configureProjectTaskReadPort(port: ProjectTaskReadPort): void {
  configuredPort = port;
}

export function getProjectTaskReadPort(): ProjectTaskReadPort {
  if (!configuredPort) {
    throw new Error(
      "ProjectTaskReadPort has not been configured. Call wireModules() during application startup.",
    );
  }
  return configuredPort;
}
