import mongoose from "mongoose";
import User from "./user.model.js";
import { IUserDocument } from "./user.types.js";
import { normalizeAccountKey } from "./accountKeys.js";

const PROFILE_SELECT =
  "-password -nameKey -emailKey -restoredAt -status -sessionVersion -accessRevision";
const AUTH_SELECT = "-password -nameKey -emailKey -restoredAt";
const PROFILE_UPDATE_FIELDS = [
  "email",
  "name",
  "dob",
  "nationality",
  "avatarUrl",
] as const;

export const userRepository = {
  findById(
    id: mongoose.Types.ObjectId | string,
  ): Promise<IUserDocument | null> {
    return User.findById(id);
  },

  findByIdWithPassword(
    id: mongoose.Types.ObjectId | string,
  ): Promise<IUserDocument | null> {
    return User.findById(id).select("+password");
  },

  findByIdPopulated(
    id: mongoose.Types.ObjectId | string,
  ): Promise<IUserDocument | null> {
    const ownerId = mongoose.isObjectIdOrHexString(id)
      ? new mongoose.Types.ObjectId(String(id))
      : id;
    return User.findById(id)
      .select(PROFILE_SELECT)
      .populate({
        path: "categories",
        select: "name description",
        match: { userId: ownerId },
      });
  },

  findByEmail(email: string): Promise<IUserDocument | null> {
    const key = normalizeAccountKey(email);
    return User.findOne({ $or: [{ emailKey: key }, { email: key }] });
  },

  findByEmailWithPassword(email: string): Promise<IUserDocument | null> {
    const key = normalizeAccountKey(email);
    return User.findOne({ $or: [{ emailKey: key }, { email: key }] }).select(
      "+password",
    );
  },

  create(data: Record<string, unknown>): Promise<IUserDocument> {
    const payload: Record<string, unknown> = {
      email: data.email,
      password: data.password,
      name: data.name,
      role: data.role === "ADMIN" ? "ADMIN" : "USER",
      status: "ACTIVE",
      sessionVersion: 0,
      accessRevision: 0,
      avatarUrl: typeof data.avatarUrl === "string" ? data.avatarUrl : "",
    };
    if (data.dob !== undefined) payload.dob = data.dob;
    if (data.nationality !== undefined) payload.nationality = data.nationality;
    return User.create(payload);
  },

  updateById(
    id: mongoose.Types.ObjectId | string,
    update: Record<string, unknown>,
  ): Promise<IUserDocument | null> {
    const fields: Record<string, unknown> = {};
    for (const key of PROFILE_UPDATE_FIELDS) {
      if (update[key] !== undefined) fields[key] = update[key];
    }
    if (typeof fields.email === "string") {
      fields.email = fields.email.trim().toLowerCase();
    }
    if (typeof fields.name === "string") {
      const name = fields.name.trim();
      fields.name = name;
      fields.nameKey = normalizeAccountKey(name);
    }
    if (typeof fields.email === "string") {
      fields.emailKey = normalizeAccountKey(fields.email);
    }
    if (Object.keys(fields).length === 0) {
      return User.findById(id).select(PROFILE_SELECT);
    }
    return User.findByIdAndUpdate(
      id,
      { $set: fields },
      { new: true, runValidators: true },
    ).select(PROFILE_SELECT);
  },

  findUserByIdForAuth(
    id: mongoose.Types.ObjectId | string,
  ): Promise<IUserDocument | null> {
    return User.findById(id).select(AUTH_SELECT);
  },

  addCategory(
    userId: mongoose.Types.ObjectId | string,
    categoryId: mongoose.Types.ObjectId,
  ): Promise<IUserDocument | null> {
    return User.findByIdAndUpdate(userId, {
      $push: { categories: categoryId },
    });
  },

  removeCategory(
    userId: mongoose.Types.ObjectId | string,
    categoryId: mongoose.Types.ObjectId | string,
  ): Promise<IUserDocument | null> {
    return User.findByIdAndUpdate(userId, {
      $pull: { categories: categoryId },
    });
  },
};
