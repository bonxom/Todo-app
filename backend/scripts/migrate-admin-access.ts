import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../src/shared/config/db.js";
import { migrateAdminAccess } from "../src/modules/users/index.js";
import AdminAudit from "../src/modules/admin/audit.model.js";

const countOrphanOwnedCollection = async (
  collectionName: string,
): Promise<number> => {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database connection is not ready");
  const rows = (await db
    .collection(collectionName)
    .aggregate([
      {
        $lookup: {
          from: "users",
          localField: "userId",
          foreignField: "_id",
          as: "_owner",
        },
      },
      { $match: { "_owner.0": { $exists: false } } },
      { $count: "count" },
    ])
    .toArray()) as unknown as Array<{ count?: number }>;
  return Number(rows[0]?.count ?? 0);
};

const countParentlessTasks = async (): Promise<number> => {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database connection is not ready");
  const rows = (await db
    .collection("tasks")
    .aggregate([
      {
        $match: {
          $and: [
            { $or: [{ categoryId: null }, { categoryId: { $exists: false } }] },
            { $or: [{ projectId: null }, { projectId: { $exists: false } }] },
          ],
        },
      },
      { $count: "count" },
    ])
    .toArray()) as unknown as Array<{ count?: number }>;
  return Number(rows[0]?.count ?? 0);
};

const countInconsistentTasks = async (): Promise<number> => {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database connection is not ready");
  const rows = (await db
    .collection("tasks")
    .aggregate([
      {
        $lookup: {
          from: "categories",
          localField: "categoryId",
          foreignField: "_id",
          as: "_category",
        },
      },
      {
        $lookup: {
          from: "projects",
          localField: "projectId",
          foreignField: "_id",
          as: "_project",
        },
      },
      {
        $project: {
          categoryId: 1,
          projectId: 1,
          categoryOwner: {
            $ifNull: [{ $arrayElemAt: ["$_category.userId", 0] }, null],
          },
          projectOwner: {
            $ifNull: [{ $arrayElemAt: ["$_project.userId", 0] }, null],
          },
        },
      },
      {
        $match: {
          $expr: {
            $or: [
              {
                $and: [
                  { $ne: ["$categoryId", null] },
                  { $eq: ["$categoryOwner", null] },
                ],
              },
              {
                $and: [
                  { $ne: ["$projectId", null] },
                  { $eq: ["$projectOwner", null] },
                ],
              },
              {
                $and: [
                  { $ne: ["$categoryOwner", null] },
                  { $ne: ["$projectOwner", null] },
                  { $ne: ["$categoryOwner", "$projectOwner"] },
                ],
              },
            ],
          },
        },
      },
      { $count: "count" },
    ])
    .toArray()) as unknown as Array<{ count?: number }>;
  return Number(rows[0]?.count ?? 0);
};

try {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required");
  await connectDB();
  await migrateAdminAccess();
  await AdminAudit.init();

  const db = mongoose.connection.db;
  if (!db) throw new Error("Database connection is not ready");

  const [
    activeAdmins,
    orphanCategories,
    orphanProjects,
    parentlessTasks,
    inconsistentTasks,
  ] = await Promise.all([
    db.collection("users").countDocuments({ role: "ADMIN", status: "ACTIVE" }),
    countOrphanOwnedCollection("categories"),
    countOrphanOwnedCollection("projects"),
    countParentlessTasks(),
    countInconsistentTasks(),
  ]);

  console.log(
    JSON.stringify({
      activeAdmins,
      missingOwnership: orphanCategories + orphanProjects + parentlessTasks,
      ambiguousOwnership: inconsistentTasks,
    }),
  );

  if (activeAdmins === 0) {
    console.error(
      "No active admin account exists; migration verification failed.",
    );
    process.exitCode = 1;
  }
} catch (error: unknown) {
  console.error(
    "Admin access migration failed:",
    error instanceof Error ? error.name : "unknown error",
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
