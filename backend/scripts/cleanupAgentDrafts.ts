import "dotenv/config";
import mongoose from "mongoose";
import { cleanupDrafts } from "../src/modules/skills/index.js";
import { wireModules } from "../src/bootstrap.js";
wireModules();
const apply = process.argv.includes("--apply");
if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required");
await mongoose.connect(process.env.MONGO_URI, {
  dbName: process.env.MONGO_NAME,
});
try {
  console.log({
    dryRun: !apply,
    count: await cleanupDrafts(new Date(), !apply),
  });
} finally {
  await mongoose.disconnect();
}
