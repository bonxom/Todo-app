import mongoose, { Schema } from "mongoose";
import { ICategoryDocument, ICategoryModel } from "./category.types.js";
import { AppError } from "../../shared/errors/AppError.js";
import { CATEGORY_ERROR } from "../../shared/errors/definitions/categoryErrors.js";

const categorySchema = new Schema<ICategoryDocument, ICategoryModel>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
  },
  { timestamps: true },
);

categorySchema.index({ userId: 1, name: 1 }, { unique: true });

categorySchema.statics.findByUserAndName = function (
  userId: mongoose.Types.ObjectId | string,
  name: string,
) {
  return this.findOne({ userId, name });
};

categorySchema.pre("findOneAndDelete", async function () {
  const Task = mongoose.model("Task");
  const Category = mongoose.model<ICategoryDocument, ICategoryModel>(
    "Category",
  );
  const categoryToDelete = await this.model.findOne(this.getQuery());

  if (categoryToDelete) {
    const tasks = await Task.find({
      categoryId: categoryToDelete._id,
    }).lean();
    if (tasks.length > 0) {
      const projectIds = tasks
        .map((task: Record<string, unknown>) => task.projectId)
        .filter((id) => id !== null && id !== undefined);
      const projects =
        projectIds.length > 0
          ? await mongoose
              .model("Project")
              .find({ _id: { $in: projectIds } })
              .lean()
          : [];
      const ownedProjectIds = new Set(
        projects
          .filter(
            (project: Record<string, unknown>) =>
              String(project.userId) === String(categoryToDelete.userId),
          )
          .map((project: Record<string, unknown>) => String(project._id)),
      );
      const inconsistent = tasks.some(
        (task: Record<string, unknown>) =>
          task.projectId !== null &&
          task.projectId !== undefined &&
          !ownedProjectIds.has(String(task.projectId)),
      );
      if (inconsistent) {
        throw new AppError(CATEGORY_ERROR.CONFLICT);
      }
    }
    const uncategorizedCategory = await Category.findOne({
      userId: categoryToDelete.userId,
      name: "Uncategorized",
    });
    if (tasks.length > 0 && !uncategorizedCategory) {
      throw new AppError(CATEGORY_ERROR.CONFLICT);
    }
    await Task.updateMany(
      { categoryId: categoryToDelete._id },
      { $set: { categoryId: uncategorizedCategory?._id || null } },
    );
  }
});

const Category = mongoose.model<ICategoryDocument, ICategoryModel>(
  "Category",
  categorySchema,
);
export default Category;
