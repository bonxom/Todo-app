import { existsSync, readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

export type AdminHarnessActor = "admin" | "peer" | "user" | "other";
export type AdminHarnessUiVersion = "v1" | "v2";
export type AdminHarnessLanguage = "en" | "vi";

export interface AdminHarnessAccount {
  id: string;
  email: string;
  password: string;
  token: string;
}

export interface AdminHarness {
  admin: AdminHarnessAccount;
  peer: AdminHarnessAccount;
  user: AdminHarnessAccount;
  other: AdminHarnessAccount;
  port?: number;
  writesEnabled?: boolean;
}

export interface LoginAdminOptions {
  version?: AdminHarnessUiVersion;
  language?: AdminHarnessLanguage;
  redirectTo?: string;
}

export const ADMIN_HARNESS_SERVER_URL = "http://127.0.0.1:3012";

export const adminHarnessStatePath = (): string =>
  `/tmp/orbit-admin-browser-${process.getuid?.() ?? 0}.json`;

export function hasAdminHarness(): boolean {
  return existsSync(adminHarnessStatePath());
}

export function readAdminHarness(): AdminHarness {
  const path = adminHarnessStatePath();
  if (!existsSync(path)) {
    throw new Error(
      `Missing admin browser harness state at ${path}. Start backend/test/helpers/adminBrowserHarness.ts first.`,
    );
  }
  const parsed = JSON.parse(
    readFileSync(path, "utf-8"),
  ) as Partial<AdminHarness>;
  const actors: AdminHarnessActor[] = ["admin", "peer", "user", "other"];
  for (const actor of actors) {
    const account = parsed[actor];
    if (
      !account ||
      typeof account.id !== "string" ||
      typeof account.email !== "string" ||
      typeof account.password !== "string" ||
      typeof account.token !== "string"
    ) {
      throw new Error(`Admin harness state is missing account "${actor}"`);
    }
  }
  return parsed as AdminHarness;
}

export function adminConsoleEnabled(): boolean {
  return process.env.VITE_ADMIN_CONSOLE_ENABLED === "true";
}

export function requireAdminHarness(): boolean {
  return process.env.ORBIT_REQUIRE_ADMIN_HARNESS === "1";
}

/**
 * Logs in through the real login form, not a seeded token, then leaves the
 * requested UI version preference set for subsequent personal navigation.
 */
export async function loginAdmin(
  page: Page,
  who: AdminHarnessActor,
  options: LoginAdminOptions = {},
): Promise<AdminHarnessAccount> {
  const harness = readAdminHarness();
  const account = harness[who];
  const version = options.version ?? "v2";
  const language = options.language ?? "en";

  await page.addInitScript(
    ({ uiVersion, lang }) => {
      localStorage.setItem("orbit.ui-version", uiVersion);
      localStorage.setItem("orbit.language", lang);
    },
    { uiVersion: version, lang: language },
  );

  await page.goto("/login");
  await expect(page.locator('input[name="email"]')).toBeVisible();
  await page.locator('input[name="email"]').fill(account.email);
  await page.locator('input[name="password"]').fill(account.password);
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login\/?$/);
  if (options.redirectTo) {
    await page.goto(options.redirectTo);
  }
  return account;
}
