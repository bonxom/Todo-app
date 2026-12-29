import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  api,
  app,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";
import { migrateAdminAccess } from "../src/modules/users/index.js";

const users = () => mongoose.connection.collection("users");

interface AccountAccessGuardDocument {
  _id: string;
  [key: string]: unknown;
}

const findAccountAccessGuard = async (): Promise<{
  collectionName: string;
  document: AccountAccessGuardDocument;
} | null> => {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Migration test database is not connected");
  const collections = await db
    .listCollections({}, { nameOnly: true })
    .toArray();
  for (const { name } of collections) {
    const document = await db
      .collection<AccountAccessGuardDocument>(name)
      .findOne({ _id: "account-access" });
    if (document) return { collectionName: name, document };
  }
  return null;
};

describe.skipIf(!hasChatTestMongo())("admin account access migration", () => {
  beforeAll(setupAdminDb);
  afterAll(teardownAdminDb);
  beforeEach(async () => {
    await seedAccounts();
  });

  it("never returns password or internal access fields from login or registration", async () => {
    const accounts = await seedAccounts();
    const login = await request(app)
      .post("/api/auth/login")
      .send({
        email: accounts.admin.email,
        password: accounts.admin.password,
      })
      .expect(200);
    const loginText = JSON.stringify(login.body);
    expect(loginText).not.toContain(accounts.admin.password);
    expect(login.body.user).not.toHaveProperty("password");
    for (const field of [
      "sessionVersion",
      "accessRevision",
      "status",
      "nameKey",
      "emailKey",
      "restoredAt",
    ]) {
      expect(login.body.user).not.toHaveProperty(field);
    }

    const email = `fresh-${randomUUID()}@example.test`;
    const register = await request(app)
      .post("/api/auth/register")
      .send({
        email,
        password: accounts.user.password,
        name: "Fresh Profile",
        dob: "1992-07-04",
        nationality: "Vietnam",
      })
      .expect(201);
    expect(JSON.stringify(register.body)).not.toContain(accounts.user.password);
    expect(register.body.user).not.toHaveProperty("password");
    for (const field of [
      "sessionVersion",
      "accessRevision",
      "status",
      "nameKey",
      "emailKey",
      "restoredAt",
    ]) {
      expect(register.body.user).not.toHaveProperty(field);
    }

    const me = await api(accounts.user.token).get("/api/auth/me").expect(200);
    expect(JSON.stringify(me.body)).not.toContain(accounts.user.password);
    for (const field of [
      "password",
      "sessionVersion",
      "accessRevision",
      "status",
      "nameKey",
      "emailKey",
      "restoredAt",
    ]) {
      expect(me.body).not.toHaveProperty(field);
    }
    expect(me.body.email).toBe(accounts.user.email);
  });

  it("stores access defaults and normalized keys on raw account documents", async () => {
    const accounts = await seedAccounts();
    const email = `raw-${randomUUID()}@example.test`;
    const register = await request(app)
      .post("/api/auth/register")
      .send({
        email,
        password: accounts.user.password,
        name: "Raw Profile",
        dob: "1992-07-04",
        nationality: "Vietnam",
      })
      .expect(201);
    const raw = await users().findOne({ email });
    expect(raw).toMatchObject({
      status: "ACTIVE",
      sessionVersion: 0,
      accessRevision: 0,
      nameKey: "raw profile",
      emailKey: email,
    });
    const token = register.body.token as string;

    const updatedEmail = `updated-${randomUUID()}@example.test`;
    const update = await api(token)
      .put("/api/auth/update-info")
      .send({ name: "  Cafe\u0301  ", email: updatedEmail })
      .expect(200);
    expect(update.body.user).not.toHaveProperty("password");
    expect(update.body.user).not.toHaveProperty("sessionVersion");
    expect(update.body.user).not.toHaveProperty("accessRevision");
    expect(update.body.user).not.toHaveProperty("status");
    expect(update.body.user).not.toHaveProperty("nameKey");
    expect(update.body.user).not.toHaveProperty("emailKey");
    const rawUpdated = await users().findOne({ email: updatedEmail });
    expect(rawUpdated).toMatchObject({
      nameKey: "caf\u00e9",
      emailKey: updatedEmail,
    });
  });

  it("backfills raw legacy documents once, preserves state, and initializes guard and indexes", async () => {
    const markerIndex = `legacy_marker_${randomUUID().replaceAll("-", "")}`;
    await users().createIndex({ name: 1 }, { name: markerIndex });

    const at = new Date("2026-01-02T03:04:05.006Z");
    const legacyId = new mongoose.Types.ObjectId();
    const suspendedId = new mongoose.Types.ObjectId();
    const existingId = new mongoose.Types.ObjectId();
    await users().insertMany([
      {
        _id: legacyId,
        name: "  Legacy MixedCase  ",
        email: "Legacy.Mixed@Example.TEST",
        role: "USER",
        createdAt: at,
        updatedAt: at,
      },
      {
        _id: suspendedId,
        name: "Suspended Admin",
        email: "Suspended.Admin@Example.TEST",
        role: "ADMIN",
        status: "SUSPENDED",
        sessionVersion: 4,
        accessRevision: 9,
        createdAt: at,
        updatedAt: at,
      },
      {
        _id: existingId,
        name: "Existing Counters",
        email: "existing@example.test",
        role: "USER",
        status: "ACTIVE",
        sessionVersion: 2,
        accessRevision: 5,
        createdAt: at,
        updatedAt: at,
      },
    ]);

    await migrateAdminAccess();

    expect(await users().findOne({ _id: legacyId })).toMatchObject({
      role: "USER",
      status: "ACTIVE",
      sessionVersion: 0,
      accessRevision: 0,
      nameKey: "legacy mixedcase",
      emailKey: "legacy.mixed@example.test",
      createdAt: at,
      updatedAt: at,
    });
    expect(
      await mongoose.connection
        .collection("categories")
        .countDocuments({ userId: legacyId }),
    ).toBe(0);
    expect(await users().findOne({ _id: suspendedId })).toMatchObject({
      status: "SUSPENDED",
      sessionVersion: 4,
      accessRevision: 9,
      createdAt: at,
      updatedAt: at,
    });
    expect(await users().findOne({ _id: existingId })).toMatchObject({
      status: "ACTIVE",
      sessionVersion: 2,
      accessRevision: 5,
      createdAt: at,
      updatedAt: at,
    });

    const guard = await findAccountAccessGuard();
    expect(guard).not.toBeNull();
    if (!guard) {
      throw new Error("Migration did not initialize the account-access guard");
    }

    const indexes = await users().indexes();
    expect(indexes.some((index) => index.key?.nameKey === 1)).toBe(true);
    expect(indexes.some((index) => index.key?.emailKey === 1)).toBe(true);
    expect(indexes).toContainEqual(
      expect.objectContaining({ name: markerIndex }),
    );

    const before = await Promise.all(
      [legacyId, suspendedId, existingId].map((id) =>
        users().findOne({ _id: id }),
      ),
    );
    await migrateAdminAccess();
    const after = await Promise.all(
      [legacyId, suspendedId, existingId].map((id) =>
        users().findOne({ _id: id }),
      ),
    );
    expect(after).toEqual(before);
    expect(await findAccountAccessGuard()).toEqual(guard);
  });

  it("isolates repeated fixture seeds to exactly two admins", async () => {
    const accounts = await seedAccounts();
    expect(accounts.admin.email).not.toBe(accounts.user.email);
    expect(await users().countDocuments({})).toBe(4);
    expect(await users().countDocuments({ role: "ADMIN" })).toBe(2);
    expect(await users().countDocuments({ role: "USER" })).toBe(2);
  });
});
