import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../src/shared/config/db.js";
import { migrateAccountEntitlements } from "../src/modules/entitlements/accountPlan.js";

try {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required");
  await connectDB();
  const result = await migrateAccountEntitlements();
  console.log(JSON.stringify(result));
} catch (error: unknown) {
  console.error(
    "Account entitlements migration failed:",
    error instanceof Error ? error.name : "unknown error",
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
