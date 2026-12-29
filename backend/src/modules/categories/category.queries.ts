import mongoose from "mongoose";
import Category from "./category.model.js";
import { categoryRepository } from "./category.repository.js";
import type { ICategoryDocument } from "./category.types.js";

export const categoryQueries = {
  findById(
    id: mongoose.Types.ObjectId | string,
  ): Promise<ICategoryDocument | null> {
    return categoryRepository.findById(id);
  },

  findByIdLean(id: mongoose.Types.ObjectId | string) {
    return Category.findById(id).lean();
  },

  findByIds(
    ids: readonly (mongoose.Types.ObjectId | string)[],
  ): Promise<ICategoryDocument[]> {
    return Category.find({ _id: { $in: [...ids] } });
  },

  findByUserId(
    userId: mongoose.Types.ObjectId | string,
  ): Promise<ICategoryDocument[]> {
    return categoryRepository.findByUser(userId);
  },

  findByUserAndName(
    userId: mongoose.Types.ObjectId | string,
    name: string,
  ): Promise<ICategoryDocument | null> {
    return categoryRepository.findByUserAndName(userId, name);
  },

  async findOwnedCategoryIds(
    userId: mongoose.Types.ObjectId | string,
  ): Promise<mongoose.Types.ObjectId[]> {
    return (await Category.distinct("_id", {
      userId,
    })) as mongoose.Types.ObjectId[];
  },

  findUncategorizedByUser(
    userId: mongoose.Types.ObjectId | string,
  ): Promise<ICategoryDocument | null> {
    return categoryRepository.findByUserAndName(userId, "Uncategorized");
  },

  collectionName(): string {
    return Category.collection.name;
  },
};

export const countOwnedCategories = async (ownerId: string): Promise<number> =>
  await Category.countDocuments({ userId: ownerId });
