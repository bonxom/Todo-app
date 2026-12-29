import mongoose from "mongoose";
import Task from "./task.model.js";
import type { ITaskDocument } from "./task.types.js";

const TASK_POPULATE = [
  {
    path: "categoryId",
    ordered: true,
    select: "name userId",
    populate: { path: "userId", select: "name email" },
  },
  {
    path: "projectId",
    ordered: true,
    select: "name description color status userId",
    populate: { path: "userId", select: "name email" },
  },
];

export const taskRepository = {
  findById(
    id: mongoose.Types.ObjectId | string,
  ): Promise<ITaskDocument | null> {
    return Task.findById(id);
  },

  findByIdPopulated(
    id: mongoose.Types.ObjectId | string,
  ): Promise<ITaskDocument | null> {
    return Task.findById(id).populate(TASK_POPULATE);
  },

  find(
    query: Record<string, unknown> = {},
    options: { sort?: Record<string, 1 | -1> } = {},
  ): Promise<ITaskDocument[]> {
    return Task.find(query).sort(options.sort || { dueDate: 1, createdAt: -1 });
  },

  findPopulated(
    query: Record<string, unknown> = {},
    options: { sort?: Record<string, 1 | -1> } = {},
  ): Promise<ITaskDocument[]> {
    return Task.find(query)
      .sort(options.sort || { dueDate: 1, createdAt: -1 })
      .populate(TASK_POPULATE);
  },

  findOne(query: Record<string, unknown>): Promise<ITaskDocument | null> {
    return Task.findOne(query);
  },

  findOnePopulated(
    query: Record<string, unknown>,
  ): Promise<ITaskDocument | null> {
    return Task.findOne(query).populate(TASK_POPULATE);
  },

  count(query: Record<string, unknown>): Promise<number> {
    return Task.countDocuments(query);
  },

  create(data: Record<string, unknown>): Promise<ITaskDocument> {
    return Task.create(data);
  },

  updateById(
    id: mongoose.Types.ObjectId | string,
    update: Record<string, unknown>,
  ): Promise<ITaskDocument | null> {
    return Task.findByIdAndUpdate(
      id,
      { $set: update },
      { new: true, runValidators: true },
    );
  },

  updateByIdPopulated(
    id: mongoose.Types.ObjectId | string,
    update: Record<string, unknown>,
  ): Promise<ITaskDocument | null> {
    return Task.findByIdAndUpdate(
      id,
      { $set: update },
      { new: true, runValidators: true },
    ).populate(TASK_POPULATE);
  },

  deleteById(
    id: mongoose.Types.ObjectId | string,
  ): Promise<ITaskDocument | null> {
    return Task.findByIdAndDelete(id);
  },

  async findPaginated(
    query: Record<string, unknown>,
    paging: { skip: number; limit: number; sort: Record<string, 1 | -1> },
  ): Promise<{ data: ITaskDocument[]; totalCount: number }> {
    const [data, totalCount] = await Promise.all([
      Task.find(query)
        .sort(paging.sort)
        .skip(paging.skip)
        .limit(paging.limit)
        .populate(TASK_POPULATE),
      Task.countDocuments(query),
    ]);
    return { data, totalCount };
  },

  aggregate(
    pipeline: mongoose.PipelineStage[],
  ): Promise<Array<Record<string, unknown>>> {
    return Task.aggregate(pipeline);
  },
};
