import mongoose from "mongoose";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getRegistry = vi.hoisted(() => vi.fn());
const connectDB = vi.hoisted(() => vi.fn());

vi.mock("../src/shared/config/db.js", () => ({
  connectDB,
}));

vi.mock("../src/modules/skills/registry.js", async () => {
  const actual = await vi.importActual<
    typeof import("../src/modules/skills/registry.js")
  >("../src/modules/skills/registry.js");
  return {
    ...actual,
    getSkillRegistry: getRegistry,
  };
});

describe("application skill readiness", () => {
  beforeEach(() => {
    for (const modelName of Object.keys(mongoose.models)) {
      mongoose.deleteModel(modelName);
    }
    vi.resetModules();
    vi.clearAllMocks();
    process.env.MONGO_URI = "mongodb://test.invalid/todo";
    process.env.JWT_SECRET = "test-access-secret";
    process.env.JWT_REFRESH_SECRET = "test-refresh-secret";
    process.env.JWT_ACCESS_EXPIRES_IN = "15m";
    process.env.JWT_REFRESH_EXPIRES_IN = "7d";
    process.env.SALT_ROUNDS = "10";
    process.env.MCP_ENABLED = "false";
    connectDB.mockResolvedValue({});
    getRegistry.mockResolvedValue({
      list: () => [],
      read: () => {
        throw new Error("unused");
      },
      documents: () => [],
    });
  });

  it("fails health readiness when baseline guidance cannot load without leaking internals", async () => {
    getRegistry.mockRejectedValueOnce(
      new Error("invalid developer skill assets"),
    );
    const { default: app } = await import("../src/app.js");
    const response = await request(app).get("/healthz");
    expect(response.status).toBe(503);
    expect(response.body).not.toHaveProperty("stack");
    expect(JSON.stringify(response.body)).not.toContain(
      "invalid developer skill assets",
    );
    expect(connectDB).not.toHaveBeenCalled();
  });

  it("retries readiness after failure and shares one initialization across concurrent requests", async () => {
    getRegistry.mockRejectedValueOnce(new Error("transient skill failure"));
    const { default: app } = await import("../src/app.js");

    const first = await request(app).get("/healthz");
    expect(first.status).toBe(503);

    getRegistry.mockResolvedValueOnce({
      list: () => [],
      read: () => {
        throw new Error("unused");
      },
      documents: () => [],
    });

    const [a, b] = await Promise.all([
      request(app).get("/healthz"),
      request(app).get("/healthz"),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body).toEqual({ ok: true });
    expect(b.body).toEqual({ ok: true });
    expect(getRegistry).toHaveBeenCalledTimes(2);
    expect(connectDB).toHaveBeenCalledTimes(1);
  });

  it("keeps disabled MCP outside readiness and REST middleware", async () => {
    const { default: app } = await import("../src/app.js");
    const response = await request(app)
      .post("/mcp")
      .set("Origin", "https://untrusted.invalid")
      .send({});
    expect(response.status).toBe(404);
    expect(getRegistry).not.toHaveBeenCalled();
    expect(connectDB).not.toHaveBeenCalled();
  });
});
