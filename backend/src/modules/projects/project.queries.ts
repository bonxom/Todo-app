import mongoose from "mongoose";
import Project from "./project.model.js";
import { projectRepository } from "./project.repository.js";
import type { IProjectDocument } from "./project.types.js";

export const projectQueries = {
  findById(
    id: mongoose.Types.ObjectId | string,
  ): Promise<IProjectDocument | null> {
    return projectRepository.findById(id);
  },

  findByIdLean(id: mongoose.Types.ObjectId | string) {
    return Project.findById(id).lean();
  },

  findByIds(
    ids: readonly (mongoose.Types.ObjectId | string)[],
  ): Promise<IProjectDocument[]> {
    return Project.find({ _id: { $in: [...ids] } });
  },

  findByUserId(
    userId: mongoose.Types.ObjectId | string,
  ): Promise<IProjectDocument[]> {
    return projectRepository.findByUser(userId);
  },

  findOwnedById(
    id: mongoose.Types.ObjectId | string,
    userId: mongoose.Types.ObjectId | string,
  ) {
    return projectRepository.findOwnedById(id, userId);
  },

  async findOwnedProjectIds(
    userId: mongoose.Types.ObjectId | string,
  ): Promise<mongoose.Types.ObjectId[]> {
    return (await Project.distinct("_id", {
      userId,
    })) as mongoose.Types.ObjectId[];
  },

  collectionName(): string {
    return Project.collection.name;
  },
};

export const countOwnedProjects = async (ownerId: string): Promise<number> =>
  await Project.countDocuments({ userId: ownerId });
