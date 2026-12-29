import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../src/shared/config/db.js";
import { migrateSupport } from "../src/modules/users/index.js";

const countCollection = async (collectionName: string): Promise<number> => {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database connection is not ready");
  return db.collection(collectionName).countDocuments({});
};

try {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required");
  await connectDB();
  await migrateSupport();

  console.log(
    JSON.stringify({
      consents: await countCollection("support_consents"),
      events: await countCollection("support_events"),
    }),
  );
} catch (error: unknown) {
  console.error(
    "Support migration failed:",
    error instanceof Error ? error.message : "unknown error",
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
