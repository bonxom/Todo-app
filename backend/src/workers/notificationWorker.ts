import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../shared/config/db.js";
import {
  initNotificationIndexes,
  initPushSubscriptionIndexes,
  notificationGenerationService,
  runNotificationWorkerLoop,
} from "../modules/notifications/index.js";
import { startHealthMonitoring } from "../modules/monitoring/index.js";
const controller = new AbortController();
const stop = () => controller.abort();
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
let stopHealth: (() => Promise<void>) | undefined;
try {
  await connectDB();
  await initNotificationIndexes();
  await initPushSubscriptionIndexes();
  stopHealth = startHealthMonitoring("worker");
  await runNotificationWorkerLoop(async () => {
    console.log(await notificationGenerationService.generateNotifications());
  }, controller.signal);
} catch {
  console.error("Notification worker failed to start");
  process.exitCode = 1;
} finally {
  process.removeListener("SIGTERM", stop);
  process.removeListener("SIGINT", stop);
  await stopHealth?.();
  await mongoose.disconnect();
}
