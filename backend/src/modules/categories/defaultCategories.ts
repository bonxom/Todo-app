import mongoose from "mongoose";
import { userQueries } from "../users/index.js";
import Category from "./category.model.js";

const initCategory: string[] = ["Work", "Personal", "Health", "Uncategorized"];

export const createDefaultCategories = async (
  userId: mongoose.Types.ObjectId,
): Promise<void> => {
  try {
    const user = await userQueries.findById(userId);
    if (!user) {
      console.error("Cannot create default categories: user not found.");
      return;
    }
    const categoryIds: mongoose.Types.ObjectId[] = [];
    for (const categoryName of initCategory) {
      const existingCategory = await Category.findByUserAndName(
        userId,
        categoryName,
      );
      if (!existingCategory) {
        const newCategory = await Category.create({
          userId: userId,
          name: categoryName,
          description: `Default ${categoryName} category`,
        });
        categoryIds.push(newCategory._id);
      } else if (!user.categories.includes(existingCategory._id)) {
        categoryIds.push(existingCategory._id);
      }
    }
    if (categoryIds.length > 0) {
      await userQueries.appendCategoryIds(userId, categoryIds);
    }
  } catch {
    console.error("Failed to create default categories.");
  }
};
