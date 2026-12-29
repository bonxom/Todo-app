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

const users = () => mongoose.connection.collection("users");

const accountInput = (email = `legacy-${randomUUID()}@example.test`) => ({
  email,
  password: "OrbitFixture!2345",
  name: "Legacy Account",
  dob: "1990-01-01",
  nationality: "Vietnam",
});

describe.skipIf(!hasChatTestMongo())("retired legacy account API", () => {
  beforeAll(setupAdminDb);
  afterAll(teardownAdminDb);
  beforeEach(async () => {
    await seedAccounts();
  });

  const methods = [
    ["post", "/api/users"],
    ["get", "/api/users"],
    ["get", "/api/users/{id}"],
    ["put", "/api/users/{id}"],
    ["delete", "/api/users/{id}"],
  ] as const;

  it("returns uniform 410 to authenticated ADMIN for every method without requiring valid input", async () => {
    const accounts = await seedAccounts();
    const adminClient = api(accounts.admin.token);
    const body = {
      email: `changed-${randomUUID()}@example.test`,
      name: "Changed",
      role: "ADMIN",
      status: "SUSPENDED",
      sessionVersion: 99,
      accessRevision: 99,
      nameKey: "changed",
      emailKey: "changed",
    };

    for (const [method, template] of methods) {
      const path = template.replace("{id}", accounts.user.id);
      const response = await adminClient[method](path).send(body);
      expect(response.status, `${method.toUpperCase()} ${path}`).toBe(410);
      expect(response.body).toEqual({
        code: expect.any(String),
        message: expect.any(String),
      });
      expect(JSON.stringify(response.body)).not.toContain(accounts.user.email);
      expect(JSON.stringify(response.body)).not.toContain("Changed");
    }

    const raw = await users().findOne({
      _id: new mongoose.Types.ObjectId(accounts.user.id),
    });
    expect(raw).toMatchObject({
      email: accounts.user.email,
      role: "USER",
      status: "ACTIVE",
      sessionVersion: 0,
      accessRevision: 0,
    });

    for (const [method, template] of methods) {
      for (const id of [
        "not-an-object-id",
        new mongoose.Types.ObjectId().toString(),
      ]) {
        const path = template.replace("{id}", id);
        const invalid = await adminClient[method](path)
          .send({ unknownField: true })
          .expect(410);
        expect(invalid.body).toEqual({
          code: expect.any(String),
          message: expect.any(String),
        });
      }
    }
  });

  it("returns 401 or 403 to anonymous and USER callers for every method", async () => {
    const accounts = await seedAccounts();
    const userClient = api(accounts.user.token);
    const body = { email: `legacy-${randomUUID()}@example.test` };

    for (const [method, template] of methods) {
      const path = template.replace("{id}", accounts.user.id);

      const anonymous =
        method === "get" || method === "delete"
          ? await request(app)[method](path)
          : await request(app)[method](path).send(body);
      expect(
        anonymous.status,
        `anonymous ${method.toUpperCase()} ${path}`,
      ).toBe(401);
      expect(JSON.stringify(anonymous.body)).not.toContain(accounts.user.email);
      expect(JSON.stringify(anonymous.body)).not.toContain("Legacy");

      const userResponse = await userClient[method](path).send(body);
      expect(userResponse.status, `USER ${method.toUpperCase()} ${path}`).toBe(
        403,
      );
      expect(JSON.stringify(userResponse.body)).not.toContain(
        accounts.user.email,
      );
    }
  });

  it("keeps legitimate profile and password self-service while rejecting privileged fields", async () => {
    const accounts = await seedAccounts();
    const userToken = accounts.user.token;
    const email = `profile-${randomUUID()}@example.test`;
    const originalToken = await request(app)
      .post("/api/auth/login")
      .send({ email: accounts.user.email, password: accounts.user.password })
      .expect(200);
    expect(originalToken.body.refreshToken).toEqual(expect.any(String));

    for (const payload of [
      { name: "Forged Role", role: "ADMIN" },
      { name: "Forged Status", status: "SUSPENDED" },
      { name: "Forged Version", sessionVersion: 12 },
      { name: "Forged Revision", accessRevision: 12 },
      {
        name: "Forged Keys",
        nameKey: "forged",
        emailKey: "forged@example.test",
      },
      { email: "forged@example.test", password: "OrbitFixture!2345" },
    ]) {
      const response = await api(userToken)
        .put("/api/auth/update-info")
        .send(payload);
      expect(response.status).toBe(400);
      expect(JSON.stringify(response.body)).not.toContain("Forged");
    }

    const rawBefore = await users().findOne({
      _id: new mongoose.Types.ObjectId(accounts.user.id),
    });
    expect(rawBefore).toMatchObject({
      name: expect.any(String),
      role: "USER",
      status: "ACTIVE",
      sessionVersion: 0,
      accessRevision: 0,
    });

    const update = await api(userToken)
      .put("/api/auth/update-info")
      .send({ name: "  Updated Name  ", email })
      .expect(200);
    expect(update.body.user).toMatchObject({
      name: "Updated Name",
      email,
      role: "USER",
      nationality: "Vietnam",
    });
    expect(update.body.user).not.toHaveProperty("status");
    expect(update.body.user).not.toHaveProperty("sessionVersion");
    expect(update.body.user).not.toHaveProperty("accessRevision");

    const rawUpdated = await users().findOne({ email });
    expect(rawUpdated).toMatchObject({
      nameKey: "updated name",
      emailKey: email,
      role: "USER",
      status: "ACTIVE",
      sessionVersion: 0,
      accessRevision: 0,
    });
    expect(rawUpdated).not.toHaveProperty("updatedAt", rawBefore?.updatedAt);

    const changePassword = await api(userToken)
      .put("/api/auth/change-password")
      .send({
        currentPassword: accounts.user.password,
        newPassword: "NewOrbitFixture!2345",
      })
      .expect(200);
    expect(changePassword.body.message).toEqual(expect.any(String));
    await request(app)
      .post("/api/auth/login")
      .send({ email, password: "NewOrbitFixture!2345" })
      .expect(200);
  });

  it("rejects registration fields with privileged names and only creates USER accounts", async () => {
    const accounts = await seedAccounts();
    for (const extras of [
      { role: "ADMIN" },
      { status: "SUSPENDED" },
      { sessionVersion: 4 },
      { accessRevision: 4 },
      { nameKey: "raw", emailKey: "raw@example.test" },
    ]) {
      const email = `register-${randomUUID()}@example.test`;
      const response = await request(app)
        .post("/api/auth/register")
        .send({ ...accountInput(email), ...extras });
      expect(response.status).toBe(400);
      expect(await users().findOne({ email })).toBeNull();
    }

    const email = `user-register-${randomUUID()}@example.test`;
    const registered = await request(app)
      .post("/api/auth/register")
      .send(accountInput(email))
      .expect(201);
    expect(registered.body.user.role).toBe("USER");
    expect(await users().findOne({ email })).toMatchObject({
      role: "USER",
      status: "ACTIVE",
      sessionVersion: 0,
      accessRevision: 0,
      nameKey: "legacy account",
      emailKey: email,
    });

    expect(accounts.admin.id).not.toBe(accounts.peer.id);
  });

  it("rejects ADMIN self-delete with no deletion or cascade", async () => {
    const accounts = await seedAccounts();
    const adminId = new mongoose.Types.ObjectId(accounts.admin.id);
    await mongoose.connection.collection("tasks").insertOne({
      title: `Private admin task ${randomUUID()}`,
      description: `Admin sentinel ${accounts.admin.id}`,
      categoryId: null,
      projectId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const response = await api(accounts.admin.token)
      .delete("/api/auth/self-delete")
      .expect(403);
    expect(response.body).toEqual({
      code: expect.any(String),
      message: expect.any(String),
    });
    expect(await users().findOne({ _id: adminId })).not.toBeNull();
    expect(
      await mongoose.connection
        .collection("tasks")
        .countDocuments({ title: /Private admin task/ }),
    ).toBe(1);
  });

  it("keeps USER self-delete scoped to the authenticated account", async () => {
    const accounts = await seedAccounts();
    const targetId = new mongoose.Types.ObjectId(accounts.other.id);
    const sentinel = `Other sentinel ${randomUUID()}`;
    await mongoose.connection.collection("tasks").insertOne({
      title: sentinel,
      description: "owned by other",
      categoryId: null,
      projectId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const response = await api(accounts.other.token)
      .delete("/api/auth/self-delete")
      .expect(200);
    expect(response.body).toEqual({ message: "User deleted successfully" });
    expect(await users().findOne({ _id: targetId })).toBeNull();
    expect(
      await users().findOne({
        _id: new mongoose.Types.ObjectId(accounts.user.id),
      }),
    ).not.toBeNull();
  });
});
