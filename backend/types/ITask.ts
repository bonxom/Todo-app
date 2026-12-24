import { Document, Model, Types } from "mongoose";
import type { ICategory } from "../src/modules/categories/index.js";
import type { IProject } from "../src/modules/projects/index.js";
import type { IUser } from "../src/modules/users/user.types.js";

export interface ITask {
  title: string;
  description?: string;
  status: "pending" | "in-progress" | "completed" | "given-up";
  priority: "Low" | "Medium" | "High";
  categoryId: Types.ObjectId | null;
  projectId: Types.ObjectId | null;
  startDate: Date;
  dueDate?: Date;
  completedAt?: Date;
  givenUpAt?: Date;
  isOverDue: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ITaskDocument extends ITask, Document {}

export type ITaskModel = Model<ITaskDocument>;
