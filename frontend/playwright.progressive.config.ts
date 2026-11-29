import { defineConfig } from "@playwright/test";

const frontendPort = Number(process.env.ORBIT_LIVE_FRONTEND_PORT || 5000);
const frontendOrigin = `http://127.0.0.1:${frontendPort}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: /progressive-ui-live\.spec\.ts/,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: frontendOrigin,
    trace: "on-first-retry",
  },
  webServer: {
    command: `pnpm dev --host 127.0.0.1 --port ${frontendPort} --strictPort`,
    url: frontendOrigin,
    reuseExistingServer: !process.env.ORBIT_LIVE_FRONTEND_PORT,
    env: {
      ...process.env,
      VITE_SERVER_URL: "http://127.0.0.1:4011",
    },
  },
});
