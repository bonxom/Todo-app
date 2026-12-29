import mongoose from "mongoose";
import { referenceId } from "../../shared/utils/entitySerialization.js";
import { categoryRepository } from "./category.repository.js";
import { userQueries } from "../users/index.js";
import { AppError } from "../../shared/errors/AppError.js";
import { CATEGORY_ERROR } from "./category.errors.js";
import { mapDatabaseError } from "../../shared/errors/errorGuards.js";
import { ICategoryDocument } from "./category.types.js";
import { IUserDocument } from "../users/index.js";

const requireOwned = (
  category: ICategoryDocument | null,
  user: IUserDocument,
): ICategoryDocument => {
  if (!category || referenceId(category.userId) !== user._id.toString()) {
    throw new AppError(CATEGORY_ERROR.NOT_FOUND);
  }
  return category;
};

export const categoryService = {
  async create(
    data: Record<string, unknown>,
    userId: mongoose.Types.ObjectId | string,
  ): Promise<ICategoryDocument> {
    const existing = await categoryRepository.findByUserAndName(
      userId,
      data.name as string,
    );
    if (existing) {
      throw new AppError(CATEGORY_ERROR.NAME_EXISTED);
    }

    let category: ICategoryDocument;
    try {
      category = await categoryRepository.create({
        name: data.name,
        ...(data.description !== undefined
          ? { description: data.description }
          : {}),
        userId,
      });
    } catch (error: unknown) {
      throw mapDatabaseError(error, CATEGORY_ERROR.NAME_EXISTED);
    }
    await userQueries.appendCategoryIds(userId, [category._id]);
    return category;
  },

  async getAll(user: IUserDocument): Promise<ICategoryDocument[]> {
    return categoryRepository.findByUser(user._id);
  },

  async getById(
    id: mongoose.Types.ObjectId | string,
    user: IUserDocument,
  ): Promise<ICategoryDocument> {
    const category = await categoryRepository.findByIdPopulated(id);
    return requireOwned(category, user);
  },

  async update(
    id: mongoose.Types.ObjectId | string,
    data: Record<string, unknown>,
    user: IUserDocument,
  ): Promise<ICategoryDocument | null> {
    const category = requireOwned(await categoryRepository.findById(id), user);

    if (category.name === "Uncategorized") {
      throw new AppError(CATEGORY_ERROR.UNCATEGORIZED_CATEGORY_IMMUTABLE);
    }

    const update: Record<string, unknown> = {};
    if (data.name !== undefined) update.name = data.name;
    if (data.description !== undefined) update.description = data.description;
    if (Object.keys(update).length === 0) {
      throw new AppError(CATEGORY_ERROR.NO_FIELDS_TO_UPDATE);
    }

    try {
      const updated = await categoryRepository.updateById(id, update);
      if (!updated) throw new AppError(CATEGORY_ERROR.NOT_FOUND);
      return updated;
    } catch (error: unknown) {
      if (error instanceof AppError) throw error;
      throw mapDatabaseError(error, CATEGORY_ERROR.NAME_EXISTED);
    }
  },

  async delete(
    id: mongoose.Types.ObjectId | string,
    user: IUserDocument,
  ): Promise<void> {
    const category = requireOwned(await categoryRepository.findById(id), user);

    if (category.name === "Uncategorized") {
      throw new AppError(CATEGORY_ERROR.UNCATEGORIZED_CATEGORY_IMMUTABLE);
    }

    await categoryRepository.deleteById(id);
    await userQueries.removeCategoryIds(category.userId, [id]);
  },
};
