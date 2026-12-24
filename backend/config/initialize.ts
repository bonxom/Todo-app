import mongoose from "mongoose";
import User from "../src/modules/users/user.model.js";
import Category from "../models/Category.js";

const initCategory: string[] = ["Work", "Personal", "Health", "Uncategorized"];

export const createDefaultCategories = async (
  userId: mongoose.Types.ObjectId,
  userEmail: string,
): Promise<void> => {
  try {
    const user = await User.findById(userId);
    if (!user) {
      console.error(`   User with ID ${String(userId)} not found.`);
      return;
    }
    if (user.name === "Admin") {
      console.log(`   Skipping default categories for admin user ${userEmail}`);
      return;
    }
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
        user.categories.push(newCategory._id);
        console.log(
          `   Created default category '${categoryName}' for user ${userEmail}`,
        );
      } else {
        if (!user.categories.includes(existingCategory._id)) {
          user.categories.push(existingCategory._id);
        }
      }
    }
    await user.save();
  } catch (error: unknown) {
    console.error(
      `   Error creating default categories for user ${userEmail}:`,
      (error as Error).message,
    );
  }
};
