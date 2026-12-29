import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { migratePlatform } from "../../src/modules/platform/index.js";
import { ensureQuotaIndexes } from "../../src/modules/usage/index.js";
import {
  migrateAdminAccess,
  migrateSupport,
} from "../../src/modules/users/index.js";
import { migrateAccountEntitlements } from "../../src/modules/entitlements/index.js";
import { connectChatTestMongo, getChatTestMongoUri } from "./chatMongo.js";

// The app reads MCP configuration when it is imported. The admin suites use a
// real app, including the protected `/mcp` mount, so establish the test-only
// environment before importing it.
process.env.HOST ??= "127.0.0.1";
process.env.NODE_ENV ??= "test";
process.env.MCP_ENABLED = "true";
process.env.PORT ??= "3011";
process.env.JWT_SECRET ??= "orbit-admin-test-access-secret";
process.env.JWT_REFRESH_SECRET ??= "orbit-admin-test-refresh-secret";
process.env.JWT_ACCESS_EXPIRES_IN ??= "15m";
process.env.JWT_REFRESH_EXPIRES_IN ??= "7d";
process.env.SALT_ROUNDS ??= "4";
process.env.ADMIN_WRITES_ENABLED ??= "true";
delete process.env.LEGACY_SESSION_CUTOFF;

// App composition reads env when loaded; test env must be set first.
const { default: app } = await import("../../src/app.js");
// Loading after env setup follows the fixture's established import boundary.
const { importSystemSkills } =
  await import("../../src/modules/skills/index.js");
export { app };

interface SeededIdentity {
  id: string;
  email: string;
}

interface SeededAccount {
  id: string;
  token: string;
  refreshToken: string;
  email: string;
  password: string;
}

interface SeededAccounts {
  admin: SeededAccount;
  peer: SeededAccount;
  user: SeededAccount;
  other: SeededAccount;
}

const FIXTURE_STAFF_CAPABILITIES = [
  "overview.read",
  "accounts.read",
  "accounts.manage",
  "audit.read",
  "usage.read",
  "quotas.read",
  "quotas.manage",
  "health.read",
  "announcements.read",
  "announcements.manage",
  "controls.read",
  "controls.manage",
  "skills.read",
  "skills.manage",
  "staff.read",
  "staff.manage",
  "accounts.readPlans",
  "accounts.managePlans",
  "support.read",
] as const;

let activeDbName: string | undefined;

const usersCollection = () => mongoose.connection.collection("users");

interface AccountAccessGuard {
  _id: string;
  [key: string]: unknown;
}

const clearCollectionsPreservingGuard = async (): Promise<void> => {
  const db = mongoose.connection.db;
  if (
    !db ||
    !activeDbName ||
    !activeDbName.startsWith("orbit_admin_test_") ||
    mongoose.connection.name !== activeDbName ||
    db.databaseName !== activeDbName
  ) {
    throw new Error(
      "Refusing to clear collections outside the active orbit_admin_test_ fixture database",
    );
  }
  const collections = await db
    .listCollections({}, { nameOnly: true })
    .toArray();
  for (const { name } of collections) {
    if (name.startsWith("system.")) continue;
    const collection = db.collection<AccountAccessGuard>(name);
    if (name === "platform_guard") {
      await collection.deleteMany({ _id: { $ne: "platform" } });
      continue;
    }
    if (name === "support_guard") {
      await collection.deleteMany({ _id: { $ne: "support" } });
      continue;
    }
    if (name.toLowerCase().includes("audit")) {
      await collection.deleteMany({});
      continue;
    }
    if (await collection.findOne({ _id: "account-access" })) {
      await collection.deleteMany({ _id: { $ne: "account-access" } });
      continue;
    }
    await collection.deleteMany({});
  }
};

export async function setupAdminDb(): Promise<void> {
  if (
    activeDbName &&
    mongoose.connection.readyState === 1 &&
    mongoose.connection.name === activeDbName
  ) {
    return;
  }

  process.env.JWT_ACCESS_EXPIRES_IN = "15m";
  process.env.JWT_REFRESH_EXPIRES_IN = "7d";
  process.env.SALT_ROUNDS = "4";
  process.env.ADMIN_WRITES_ENABLED ??= "true";
  process.env.MCP_ENABLED = "true";
  process.env.HOST = "127.0.0.1";
  process.env.NODE_ENV = "test";
  delete process.env.LEGACY_SESSION_CUTOFF;

  const dbName = await connectChatTestMongo("orbit_admin_test");
  activeDbName = dbName;
  process.env.MONGO_URI = getChatTestMongoUri();
  process.env.MONGO_NAME = dbName;
  await Promise.all(
    Object.values(mongoose.models).map((model) => model.init()),
  );
  await migrateAdminAccess();
  await migrateSupport();
  await migratePlatform();
  await migrateAccountEntitlements();
  await ensureQuotaIndexes();
  await ensureSystemSkillCatalog();
}

async function ensureSystemSkillCatalog(): Promise<void> {
  if (process.env.SYSTEM_SKILLS_CATALOG_ENABLED !== "true") return;
  await importSystemSkills({ apply: true });
}

export async function teardownAdminDb(): Promise<void> {
  const dbName = activeDbName;
  activeDbName = undefined;
  if (mongoose.connection.readyState === 0) return;
  const db = mongoose.connection.db;
  if (
    !db ||
    !dbName ||
    !dbName.startsWith("orbit_admin_test_") ||
    mongoose.connection.name !== dbName ||
    db.databaseName !== dbName
  ) {
    throw new Error(
      "Refusing to drop a database outside the active orbit_admin_test_ fixture database",
    );
  }
  try {
    await db.dropDatabase();
  } finally {
    await mongoose.disconnect();
  }
}

export function api(token: string) {
  const authorization = `Bearer ${token}`;
  return {
    get: (path: string) =>
      request(app).get(path).set("Authorization", authorization),
    post: (path: string) =>
      request(app).post(path).set("Authorization", authorization),
    put: (path: string) =>
      request(app).put(path).set("Authorization", authorization),
    patch: (path: string) =>
      request(app).patch(path).set("Authorization", authorization),
    delete: (path: string) =>
      request(app).delete(path).set("Authorization", authorization),
  };
}

async function registerIdentity(
  name: string,
  email: string,
  password: string,
): Promise<SeededIdentity> {
  await request(app)
    .post("/api/auth/register")
    .send({
      email,
      password,
      name,
      dob: "1994-03-12",
      nationality: "Vietnam",
    })
    .expect(201);

  const stored = await usersCollection().findOne({ email });
  if (!stored)
    throw new Error("Registered admin fixture account was not stored");
  return { id: stored._id.toString(), email };
}

async function setRole(id: string, role: "ADMIN" | "USER"): Promise<void> {
  await usersCollection().updateOne(
    { _id: new mongoose.Types.ObjectId(id) },
    { $set: { role } },
  );
}

async function loginAccount(
  identity: SeededIdentity,
  password: string,
): Promise<SeededAccount> {
  const response = await request(app)
    .post("/api/auth/login")
    .send({ email: identity.email, password })
    .expect(200);
  const token = (response.body.token ?? response.body.accessToken) as
    string | undefined;
  const refreshToken = response.body.refreshToken as string | undefined;
  if (!token || !refreshToken) {
    throw new Error("Login did not return access and refresh tokens");
  }
  return {
    id: identity.id,
    token,
    refreshToken,
    email: identity.email,
    password,
  };
}

async function seedExplicitStaffGrants(
  adminId: string,
  peerId: string,
): Promise<void> {
  const staffAccess = mongoose.connection.collection("admin_staff_access");
  const now = new Date();
  const write = async (accountId: string, recovery: boolean): Promise<void> => {
    await staffAccess.updateOne(
      { accountId: new mongoose.Types.ObjectId(accountId) },
      {
        $set: {
          accountId: new mongoose.Types.ObjectId(accountId),
          recovery,
          capabilities: [...FIXTURE_STAFF_CAPABILITIES],
          revision: 0,
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true },
    );
  };
  await write(adminId, true);
  await write(peerId, false);
}

export async function seedAccounts(
  options: { staff?: boolean } = {},
): Promise<SeededAccounts> {
  await clearCollectionsPreservingGuard();
  await ensureSystemSkillCatalog();

  const suffix = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  const uniquePassword = (): string =>
    `Orbit-${randomBytes(18).toString("base64url")}`;
  const adminPassword = uniquePassword();
  const peerPassword = uniquePassword();
  const userPassword = uniquePassword();
  const otherPassword = uniquePassword();
  const admin = await registerIdentity(
    `Admin Sentinel ${suffix}`,
    `admin-${suffix}@example.test`,
    adminPassword,
  );
  const peer = await registerIdentity(
    `Peer Sentinel ${suffix}`,
    `peer-${suffix}@example.test`,
    peerPassword,
  );
  const user = await registerIdentity(
    `User Sentinel ${suffix}`,
    `user-${suffix}@example.test`,
    userPassword,
  );
  const other = await registerIdentity(
    `Other Sentinel ${suffix}`,
    `other-${suffix}@example.test`,
    otherPassword,
  );

  await Promise.all([setRole(admin.id, "ADMIN"), setRole(peer.id, "ADMIN")]);
  await migrateAdminAccess();
  if (options.staff !== false) {
    await seedExplicitStaffGrants(admin.id, peer.id);
  }

  return {
    admin: await loginAccount(admin, adminPassword),
    peer: await loginAccount(peer, peerPassword),
    user: await loginAccount(user, userPassword),
    other: await loginAccount(other, otherPassword),
  };
}
