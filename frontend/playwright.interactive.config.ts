import { defineConfig, devices } from "@playwright/test";

const frontendPort = Number(process.env.ORBIT_LIVE_FRONTEND_PORT || 5000);
const frontendUrl = `http://127.0.0.1:${frontendPort}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "interactive-task-actions-live.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: frontendUrl,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `pnpm exec vite --host 127.0.0.1 --port ${frontendPort}`,
    cwd: import.meta.dirname,
    url: frontendUrl,
    reuseExistingServer: false,
    env: {
      VITE_SERVER_URL: "http://127.0.0.1:4011",
    },
  },
});
