import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../src/shared/config/db.js";
import {
  initNotificationIndexes,
  notificationGenerationService,
} from "../src/modules/notifications/index.js";
try {
  await connectDB();
  await initNotificationIndexes();
  console.log(await notificationGenerationService.generateNotifications());
} catch {
  console.error("Notification generation failed");
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
