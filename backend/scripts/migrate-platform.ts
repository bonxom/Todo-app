import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../src/shared/config/db.js";
import { migratePlatform } from "../src/modules/platform/index.js";

const countOrThrow = async (collectionName: string): Promise<number> => {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database connection is not ready");
  return db.collection(collectionName).countDocuments({});
};

try {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required");
  await connectDB();
  await migratePlatform();

  const counts = {
    announcements: await countOrThrow("platform_announcements"),
    events: await countOrThrow("platform_events"),
  };
  console.log(JSON.stringify(counts));
} catch (error: unknown) {
  console.error(
    "Platform migration failed:",
    error instanceof Error ? error.name : "unknown error",
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
