import { Document, Model, Types } from "mongoose";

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
  deadlineChangedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ITaskDocument extends ITask, Document {}

export type ITaskModel = Model<ITaskDocument>;
