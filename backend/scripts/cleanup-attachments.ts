import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../src/shared/config/db.js";
import { readStorageConfig } from "../src/shared/config/storage.js";
import { attachmentService } from "../src/modules/attachments/index.js";
try {
  if (!readStorageConfig()) throw new Error("Configure MinIO before cleanup");
  await connectDB();
  const result = await attachmentService.cleanup();
  console.log(result);
  if (result.failed) process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
