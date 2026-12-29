import { randomUUID } from "node:crypto";
import http from "node:http";
import { unlinkSync, writeFileSync } from "node:fs";

const HARNESS_PORT = 3012;
const JWT_SECRET = "test-jwt-secret-for-admin-browser-harness-123456789";
const REQUESTED_ADMIN_WRITES = process.env.ADMIN_WRITES_ENABLED ?? "true";
const REQUESTED_SYSTEM_SKILLS_CATALOG =
  process.env.SYSTEM_SKILLS_CATALOG_ENABLED ?? "false";
const REQUESTED_SUPPORT_DIAGNOSTICS =
  process.env.SUPPORT_DIAGNOSTICS_ENABLED ?? "false";

process.env.NODE_ENV = "test";
process.env.PORT = String(HARNESS_PORT);
process.env.HOST = "127.0.0.1";
process.env.ALLOWED_ORIGINS =
  process.env.ALLOWED_ORIGINS ??
  "http://127.0.0.1:5000,http://localhost:5000,http://127.0.0.1:5173,http://localhost:5173";
process.env.JWT_SECRET = JWT_SECRET;
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET ??
  "test-jwt-refresh-secret-admin-browser-harness-123456789";
process.env.JWT_ACCESS_EXPIRES_IN = process.env.JWT_ACCESS_EXPIRES_IN ?? "1h";
process.env.JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN ?? "7d";
process.env.SALT_ROUNDS = process.env.SALT_ROUNDS ?? "10";
process.env.AI_API_KEY = process.env.AI_API_KEY ?? "fixture-only-key";
process.env.AI_MODEL_NAME = process.env.AI_MODEL_NAME ?? "fixture";
process.env.ADMIN_WRITES_ENABLED = REQUESTED_ADMIN_WRITES;
process.env.SYSTEM_SKILLS_CATALOG_ENABLED = REQUESTED_SYSTEM_SKILLS_CATALOG;
process.env.SUPPORT_DIAGNOSTICS_ENABLED = REQUESTED_SUPPORT_DIAGNOSTICS;

// adminFixture imports the Express app while loading, and app composition reads
// its environment at import time, so the harness environment must be set first.
const { app, seedAccounts, setupAdminDb, teardownAdminDb } =
  await import("./adminFixture.js");
// The public usage barrel also loads quota configuration; keep it behind harness env setup.
const { usageWriter } = await import("../../src/modules/usage/index.js");
// Loading after env setup follows the harness's established import boundary.
const { importSystemSkills } =
  await import("../../src/modules/skills/index.js");

async function ensureSystemSkillCatalog(): Promise<void> {
  if (REQUESTED_SYSTEM_SKILLS_CATALOG !== "true") return;
  await importSystemSkills({ apply: true });
}

type AccountKey = "admin" | "peer" | "user" | "other";

export interface AdminHarnessAccount {
  id: string;
  email: string;
  password: string;
  token: string;
}

export type AdminHarnessAccounts = Record<AccountKey, AdminHarnessAccount>;

export interface AdminBrowserHarnessState {
  server: http.Server;
  accounts: AdminHarnessAccounts;
  stop: () => Promise<void>;
}

export const adminHarnessStatePath = (): string =>
  `/tmp/orbit-admin-browser-${process.getuid?.() ?? 0}.json`;

function removeAdminHarnessState(): void {
  try {
    unlinkSync(adminHarnessStatePath());
  } catch {
    // The state file may already be absent or removed on shutdown.
  }
}

function normalizeAccounts(input: unknown): AdminHarnessAccounts {
  const record = input as
    Record<string, Partial<AdminHarnessAccount>> | undefined;
  const pick = (key: AccountKey): AdminHarnessAccount => {
    const account = record?.[key];
    if (
      !account ||
      typeof account.id !== "string" ||
      typeof account.email !== "string" ||
      typeof account.password !== "string" ||
      typeof account.token !== "string"
    ) {
      throw new Error(
        `Admin harness fixture did not return a complete ${key} account`,
      );
    }
    return {
      id: account.id,
      email: account.email,
      password: account.password,
      token: account.token,
    };
  };
  return {
    admin: pick("admin"),
    peer: pick("peer"),
    user: pick("user"),
    other: pick("other"),
  };
}

async function listen(server: http.Server): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const onError = (error: Error) => {
    server.off("listening", onListening);
    reject(error);
  };
  const onListening = () => {
    server.off("error", onError);
    resolve();
  };
  server.once("error", onError);
  server.once("listening", onListening);
  server.listen(HARNESS_PORT, "127.0.0.1");
  return promise;
}

async function closeServer(server: http.Server): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  server.close(() => resolve());
  server.closeAllConnections?.();
  return promise;
}

export async function startAdminBrowserHarness(): Promise<AdminBrowserHarnessState> {
  process.env.ADMIN_WRITES_ENABLED = REQUESTED_ADMIN_WRITES;
  process.env.SYSTEM_SKILLS_CATALOG_ENABLED = REQUESTED_SYSTEM_SKILLS_CATALOG;
  process.env.SUPPORT_DIAGNOSTICS_ENABLED = REQUESTED_SUPPORT_DIAGNOSTICS;
  await setupAdminDb();
  process.env.ADMIN_WRITES_ENABLED = REQUESTED_ADMIN_WRITES;
  process.env.SYSTEM_SKILLS_CATALOG_ENABLED = REQUESTED_SYSTEM_SKILLS_CATALOG;
  process.env.SUPPORT_DIAGNOSTICS_ENABLED = REQUESTED_SUPPORT_DIAGNOSTICS;

  const server = http.createServer(app);
  let stateWritten = false;
  try {
    await ensureSystemSkillCatalog();
    // Fixture roles stay admin+peer ACTIVE ADMIN (admin recovery, peer delegated)
    // and user+other USER, matching the live console target expectations.
    const accounts = normalizeAccounts(await seedAccounts());
    process.env.ADMIN_WRITES_ENABLED = REQUESTED_ADMIN_WRITES;
    process.env.SYSTEM_SKILLS_CATALOG_ENABLED = REQUESTED_SYSTEM_SKILLS_CATALOG;
    process.env.SUPPORT_DIAGNOSTICS_ENABLED = REQUESTED_SUPPORT_DIAGNOSTICS;
    await ensureSystemSkillCatalog();
    await listen(server);

    const attemptId = randomUUID();
    const startedAt = new Date();
    await usageWriter.start({
      attemptId,
      ownerId: accounts.user.id,
      groupId: randomUUID(),
      groupStartedAt: startedAt,
      startedAt,
      feature: "chat",
      model: "fixture-model",
    });
    await usageWriter.finish({
      attemptId,
      outcome: "success",
      finishedAt: startedAt,
      latencyMs: 0,
      inputTokens: 3,
      outputTokens: 2,
    });

    writeFileSync(
      adminHarnessStatePath(),
      JSON.stringify({
        admin: accounts.admin,
        peer: accounts.peer,
        user: accounts.user,
        other: accounts.other,
        port: HARNESS_PORT,
        writesEnabled: REQUESTED_ADMIN_WRITES === "true",
        supportDiagnosticsEnabled: REQUESTED_SUPPORT_DIAGNOSTICS === "true",
      }),
      { encoding: "utf8", mode: 0o600, flag: "wx" },
    );
    stateWritten = true;

    let stopped = false;
    const stop = async (): Promise<void> => {
      if (stopped) return;
      stopped = true;
      await closeServer(server);
      if (stateWritten) {
        stateWritten = false;
        removeAdminHarnessState();
      }
      await teardownAdminDb();
    };

    return { server, accounts, stop };
  } catch (error) {
    await closeServer(server);
    if (stateWritten) {
      stateWritten = false;
      removeAdminHarnessState();
    }
    await teardownAdminDb().catch(() => undefined);
    throw error;
  }
}

export async function stopAdminBrowserHarness(
  state: AdminBrowserHarnessState,
): Promise<void> {
  await state.stop();
}

const isStandalone =
  process.argv[1]?.endsWith("adminBrowserHarness.ts") ||
  process.argv[1]?.endsWith("adminBrowserHarness.js");

if (isStandalone) {
  startAdminBrowserHarness()
    .then((state) => {
      console.log(`HARNESS_READY PORT=${HARNESS_PORT}`);
      let stopping = false;
      const shutdown = async () => {
        if (stopping) return;
        stopping = true;
        await state.stop();
        process.exit(0);
      };
      process.once("SIGINT", () => void shutdown());
      process.once("SIGTERM", () => void shutdown());
    })
    .catch((error: unknown) => {
      console.error(
        "Admin browser harness failed to start:",
        error instanceof Error ? error.message : "unknown error",
      );
      process.exit(1);
    });
}
