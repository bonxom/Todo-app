import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../shared/config/db.js";
import {
  initNotificationIndexes,
  initPushSubscriptionIndexes,
  notificationGenerationService,
  runNotificationWorkerLoop,
} from "../modules/notifications/index.js";
const controller = new AbortController();
const stop = () => controller.abort();
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
try {
  await connectDB();
  await initNotificationIndexes();
  await initPushSubscriptionIndexes();
  await runNotificationWorkerLoop(async () => {
    console.log(await notificationGenerationService.generateNotifications());
  }, controller.signal);
} catch {
  console.error("Notification worker failed to start");
  process.exitCode = 1;
} finally {
  process.removeListener("SIGTERM", stop);
  process.removeListener("SIGINT", stop);
  await mongoose.disconnect();
}
