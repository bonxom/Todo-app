import { recordScan } from "../../shared/libs/healthPort.js";
import { notificationRepository } from "./notificationRepository.js";
import { pushSubscriptionRepository } from "./pushSubscriptionRepository.js";

export async function initNotificationIndexes(): Promise<void> {
  await notificationRepository.initIndexes();
}

export async function initPushSubscriptionIndexes(): Promise<void> {
  await pushSubscriptionRepository.initIndexes();
}

export async function runNotificationWorkerLoop(
  run: () => Promise<unknown>,
  signal: AbortSignal,
  intervalMs = 60_000,
): Promise<void> {
  while (!signal.aborted) {
    try {
      await run();
    } catch {
      recordScan(false, 0, 0);
      console.error("Notification scan failed; retrying on next interval");
    }
    if (signal.aborted) break;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, intervalMs);
      signal.addEventListener("abort", done, { once: true });
      if (signal.aborted) done();
    });
  }
}
