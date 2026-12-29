import mongoose from "mongoose";
import User from "./user.model.js";
import { userRepository } from "./user.repository.js";
import type { IUserDocument } from "./user.types.js";

export const userQueries = {
  findById(
    id: mongoose.Types.ObjectId | string,
  ): Promise<IUserDocument | null> {
    return userRepository.findById(id);
  },

  findByIdWithPassword(
    id: mongoose.Types.ObjectId | string,
  ): Promise<IUserDocument | null> {
    return userRepository.findByIdWithPassword(id);
  },

  findByIdPopulated(
    id: mongoose.Types.ObjectId | string,
  ): Promise<IUserDocument | null> {
    return userRepository.findByIdPopulated(id);
  },

  findByEmail(email: string): Promise<IUserDocument | null> {
    return userRepository.findByEmail(email);
  },

  findByEmailWithPassword(email: string): Promise<IUserDocument | null> {
    return userRepository.findByEmailWithPassword(email);
  },

  createUser(data: Record<string, unknown>): Promise<IUserDocument> {
    return userRepository.create(data);
  },

  updateById(
    id: mongoose.Types.ObjectId | string,
    update: Record<string, unknown>,
  ): Promise<IUserDocument | null> {
    return userRepository.updateById(id, update);
  },

  async appendCategoryIds(
    userId: mongoose.Types.ObjectId | string,
    categoryIds: readonly mongoose.Types.ObjectId[],
  ): Promise<IUserDocument | null> {
    if (categoryIds.length === 0) {
      return User.findById(userId);
    }
    if (categoryIds.length === 1) {
      return userRepository.addCategory(userId, categoryIds[0]);
    }
    return User.findByIdAndUpdate(userId, {
      $push: { categories: { $each: [...categoryIds] } },
    });
  },

  async removeCategoryIds(
    userId: mongoose.Types.ObjectId | string,
    categoryIds: readonly (mongoose.Types.ObjectId | string)[],
  ): Promise<IUserDocument | null> {
    if (categoryIds.length === 0) {
      return User.findById(userId);
    }
    if (categoryIds.length === 1) {
      return userRepository.removeCategory(userId, categoryIds[0]);
    }
    return User.findByIdAndUpdate(userId, {
      $pull: { categories: { $in: [...categoryIds] } },
    });
  },

  findUserByIdForAuth(
    id: mongoose.Types.ObjectId | string,
  ): Promise<IUserDocument | null> {
    return userRepository.findUserByIdForAuth(id);
  },
};
