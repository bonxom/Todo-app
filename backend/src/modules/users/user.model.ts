import mongoose, { Schema } from "mongoose";
import bcrypt from "bcryptjs";
import { IUserDocument, IUserModel } from "./user.types.js";
import { runUserCreatedHooks } from "./user.hooks.js";
import { normalizeAccountKey } from "./accountKeys.js";
import { ACCOUNT_DELETE_CONFLICT } from "./user.errors.js";
import { AppError } from "../../shared/errors/AppError.js";

const userSchema = new Schema<IUserDocument, IUserModel>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true },
    dob: { type: Date },
    nationality: { type: String, trim: true },
    role: { type: String, enum: ["USER", "ADMIN"], default: "USER" },
    plan: { type: String, enum: ["FREE", "PRO"], default: "FREE" },
    planRevision: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ["ACTIVE", "SUSPENDED"],
      default: "ACTIVE",
    },
    sessionVersion: { type: Number, default: 0, min: 0 },
    accessRevision: { type: Number, default: 0, min: 0 },
    nameKey: { type: String },
    emailKey: { type: String },
    restoredAt: { type: Date, default: null },
    categories: [{ type: Schema.Types.ObjectId, ref: "Category" }],
    avatarUrl: { type: String, default: "" },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        const safe = ret as Partial<IUserDocument>;
        delete safe.password;
        delete safe.status;
        delete safe.sessionVersion;
        delete safe.accessRevision;
        delete safe.nameKey;
        delete safe.emailKey;
        delete safe.restoredAt;
        return ret;
      },
    },
  },
);

userSchema.index({ nameKey: 1 }, { name: "users_name_key" });
userSchema.index({ emailKey: 1 }, { name: "users_email_key" });
userSchema.index({ createdAt: -1, _id: -1 }, { name: "users_newest" });
userSchema.index(
  { role: 1, status: 1, createdAt: -1, _id: -1 },
  { name: "users_role_status_time" },
);

userSchema.pre("validate", function () {
  this.nameKey = normalizeAccountKey(this.name ?? "");
  this.emailKey = normalizeAccountKey(this.email ?? "");
});

userSchema.pre("save", async function () {
  (this.$locals as Record<string, unknown>).wasNew = this.isNew;

  if (!this.isModified("password")) return;

  const salt = await bcrypt.genSalt(
    parseInt(process.env.SALT_ROUNDS as string, 10),
  );
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.post("save", async function (doc: IUserDocument) {
  const wasNew = (this.$locals as Record<string, boolean | undefined>).wasNew;
  if (wasNew) {
    await runUserCreatedHooks(doc._id as mongoose.Types.ObjectId, doc.email);
  }
});

userSchema.methods.comparePassword = async function (
  plainPassword: string,
): Promise<boolean> {
  return bcrypt.compare(plainPassword, this.password);
};

userSchema.pre("findOneAndDelete", async function () {
  const session = this.getOptions().session ?? undefined;
  const Category = mongoose.model("Category");
  const Project = mongoose.model("Project");
  const Task = mongoose.model("Task");

  const userQuery = this.model.findOne(this.getQuery());
  if (session) userQuery.session(session);
  const userToDelete = await userQuery;

  if (!userToDelete) return;

  const categoryQuery = Category.find({ userId: userToDelete._id });
  if (session) categoryQuery.session(session);
  const categories = await categoryQuery;
  const categoryIds = categories.map(
    (cat: { _id: mongoose.Types.ObjectId }) => cat._id,
  );

  const projectQuery = Project.find({ userId: userToDelete._id });
  if (session) projectQuery.session(session);
  const projects = await projectQuery;
  const projectIds = projects.map(
    (project: { _id: mongoose.Types.ObjectId }) => project._id,
  );

  const taskDeleteConditions: Array<Record<string, unknown>> = [];
  if (categoryIds.length > 0) {
    taskDeleteConditions.push({ categoryId: { $in: categoryIds } });
  }
  if (projectIds.length > 0) {
    taskDeleteConditions.push({ projectId: { $in: projectIds } });
  }

  if (taskDeleteConditions.length > 0) {
    const touchedOr =
      taskDeleteConditions.length === 1
        ? taskDeleteConditions[0]
        : { $or: taskDeleteConditions };
    const foreignConditions: Array<Record<string, unknown>> = [
      categoryIds.length > 0
        ? { categoryId: { $ne: null, $nin: categoryIds } }
        : { categoryId: { $ne: null } },
      projectIds.length > 0
        ? { projectId: { $ne: null, $nin: projectIds } }
        : { projectId: { $ne: null } },
    ];
    const inconsistentQuery = Task.findOne({
      $and: [touchedOr, { $or: foreignConditions }],
    }).select("_id");
    if (session) inconsistentQuery.session(session);
    const inconsistent = await inconsistentQuery;
    if (inconsistent) {
      throw new AppError(ACCOUNT_DELETE_CONFLICT);
    }

    const taskDelete = Task.deleteMany(touchedOr);
    if (session) taskDelete.session(session);
    await taskDelete;
  }

  const projectDelete = Project.deleteMany({ userId: userToDelete._id });
  if (session) projectDelete.session(session);
  await projectDelete;

  const categoryDelete = Category.deleteMany({ userId: userToDelete._id });
  if (session) categoryDelete.session(session);
  await categoryDelete;
});

const User = mongoose.model<IUserDocument, IUserModel>("User", userSchema);
export default User;
