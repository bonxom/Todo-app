import mongoose, { Schema } from "mongoose";
import { IProjectDocument, IProjectModel } from "./project.types.js";
import { AppError } from "../../shared/errors/AppError.js";
import { PROJECT_ERROR } from "../../shared/errors/definitions/projectErrors.js";

const projectSchema = new Schema<IProjectDocument, IProjectModel>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: "" },
    color: {
      type: String,
      trim: true,
      default: "#E5E7EB",
      validate: {
        validator: (value: string) => /^#[0-9A-Fa-f]{6}$/.test(value),
        message: "Project color must be a six-digit hex color",
      },
    },
    status: { type: String, enum: ["active", "completed"], default: "active" },
  },
  { timestamps: true },
);

projectSchema.index({ userId: 1, name: 1 }, { unique: true });
projectSchema.index({ userId: 1, status: 1 });

projectSchema.statics.findByUserAndName = function (
  userId: mongoose.Types.ObjectId | string,
  name: string,
) {
  return this.findOne({ userId, name });
};

projectSchema.pre("findOneAndDelete", async function () {
  const Task = mongoose.model("Task");
  const projectToDelete = await this.model.findOne(this.getQuery());

  if (projectToDelete) {
    const tasks = await Task.find({
      projectId: projectToDelete._id,
    }).lean();
    if (tasks.length > 0) {
      const categoryIds = tasks
        .map((task: Record<string, unknown>) => task.categoryId)
        .filter((id) => id !== null && id !== undefined);
      const categories =
        categoryIds.length > 0
          ? await mongoose
              .model("Category")
              .find({ _id: { $in: categoryIds } })
              .lean()
          : [];
      const ownedCategoryIds = new Set(
        categories
          .filter(
            (category: Record<string, unknown>) =>
              String(category.userId) === String(projectToDelete.userId),
          )
          .map((category: Record<string, unknown>) => String(category._id)),
      );
      const inconsistent = tasks.some(
        (task: Record<string, unknown>) =>
          task.categoryId !== null &&
          task.categoryId !== undefined &&
          !ownedCategoryIds.has(String(task.categoryId)),
      );
      if (inconsistent) {
        throw new AppError(PROJECT_ERROR.CONFLICT);
      }
    }
    await Task.updateMany(
      { projectId: projectToDelete._id },
      { $set: { projectId: null } },
    );
  }
});

const Project = mongoose.model<IProjectDocument, IProjectModel>(
  "Project",
  projectSchema,
);
export default Project;
