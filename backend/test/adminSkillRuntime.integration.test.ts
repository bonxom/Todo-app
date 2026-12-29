import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  api,
  app,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";
import {
  createAgentSkillSession,
  SystemSkillReleaseModel,
  type SkillRegistry,
} from "../src/modules/skills/index.js";
import {
  buildUiSkillRequirements,
  resolveUiCapability,
} from "../src/modules/chat/agent/services/agentUiService.js";
import Conversation from "../src/modules/chat/conversations/models/conversation.model.js";
import ChatTurn from "../src/modules/chat/streaming/models/ChatTurn.js";
import { chatTurnRepository } from "../src/modules/chat/streaming/repositories/chatTurnRepository.js";
import { recoverInterruptedRuns } from "../src/modules/chat/streaming/services/chatRunRecoveryService.js";

type SkillsApi = {
  importSystemSkills(options: {
    apply: boolean;
  }): Promise<{ applied: boolean; generation: number }>;
  readCatalogHead(): Promise<number>;
  getPublishedRegistry(generation?: number): Promise<SkillRegistry>;
  getSkillRegistry(generation?: number): Promise<SkillRegistry>;
};

async function skillsApi(): Promise<SkillsApi> {
  // Dynamic lookup keeps RED a behavior failure until the barrel exposes pinned reads.
  const module = (await import("../src/modules/skills/index.js")) as Record<
    string,
    unknown
  >;
  const names = [
    "importSystemSkills",
    "readCatalogHead",
    "getPublishedRegistry",
    "getSkillRegistry",
  ];
  const missing = names.filter((name) => typeof module[name] !== "function");
  expect(missing, "skills public barrel exports").toEqual([]);
  if (missing.length) throw new Error(`Missing exports: ${missing.join(", ")}`);
  return module as unknown as SkillsApi;
}

async function detail(token: string, id: string) {
  const res = await api(token)
    .get(`/api/admin/system-skills/${id}`)
    .expect(200);
  return res.body.skill as {
    revision: number;
    enabled: boolean;
    draft: unknown;
    published: {
      version: string;
      description: string;
      instructions: string;
      activation: string;
    };
  };
}

async function saveAndPublish(
  token: string,
  id: string,
  instructions: string,
): Promise<{ generation: number }> {
  const current = await detail(token, id);
  const saved = await api(token)
    .put(`/api/admin/system-skills/${id}/draft`)
    .send({
      expectedRevision: current.revision,
      description: current.published.description,
      instructions,
      activation: current.published.activation,
    })
    .expect(200);
  const published = await api(token)
    .post(`/api/admin/system-skills/${id}/actions`)
    .send({
      action: "PUBLISH",
      expectedRevision: saved.body.skill.revision as number,
    })
    .expect(200);
  return { generation: published.body.generation as number };
}

async function act(
  token: string,
  id: string,
  action: string,
  extra: Record<string, unknown> = {},
) {
  const current = await detail(token, id);
  const res = await api(token)
    .post(`/api/admin/system-skills/${id}/actions`)
    .send({ action, expectedRevision: current.revision, ...extra })
    .expect(200);
  return res.body as { generation: number; skill: typeof current };
}

async function createPublished(token: string, id: string) {
  await api(token)
    .post("/api/admin/system-skills")
    .send({
      id,
      description: "Admin-authored runtime guidance",
      instructions: "# Added later\n\nGuidance authored through the console.\n",
      activation: "on_demand",
    })
    .expect(201);
  return act(token, id, "PUBLISH");
}

async function rollback(token: string, id: string, version: string) {
  const current = await detail(token, id);
  if (current.draft !== null) {
    await act(token, id, "DISCARD_DRAFT");
  }
  return act(token, id, "ROLLBACK", { version });
}

async function mcpResourceUris(token: string): Promise<string[]> {
  const res = await request(app)
    .post("/mcp")
    .set("Authorization", `Bearer ${token}`)
    .set("Accept", "application/json, text/event-stream")
    .set("Host", `127.0.0.1:${process.env.PORT ?? "3011"}`)
    .send({ jsonrpc: "2.0", id: 1, method: "resources/list", params: {} });
  expect(res.status).toBe(200);
  expect(res.body.error).toBeUndefined();
  return ((res.body.result?.resources ?? []) as Array<{ uri: string }>).map(
    (resource) => resource.uri,
  );
}

let seeded: {
  admin: { token: string };
  user: { id: string; token: string };
  other: { token: string };
};

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);
beforeEach(async () => {
  seeded = await seedAccounts();
});
afterEach(() => vi.unstubAllEnvs());

describe.skipIf(!hasChatTestMongo())("system skill runtime (T23c)", () => {
  it("switches two pinned readers to a published generation without restart", async () => {
    const skills = await skillsApi();
    await skills.importSystemSkills({ apply: true });
    vi.stubEnv("SYSTEM_SKILLS_CATALOG_ENABLED", "true");
    const oldHead = await skills.readCatalogHead();
    const readerA = await skills.getPublishedRegistry(oldHead);
    const oldVersion = readerA.read("conversation").version;
    const oldText = readerA.read("conversation").text;
    const marker = "\nRuntime pin check generation two.";

    const { generation } = await saveAndPublish(
      seeded.admin.token,
      "conversation",
      `${oldText}${marker}`,
    );
    expect(generation).toBeGreaterThan(oldHead);

    const pinnedA = await skills.getSkillRegistry(oldHead);
    expect(pinnedA.read("conversation").version).toBe(oldVersion);
    expect(pinnedA.read("conversation").text).not.toContain(marker);
    const fresh = await skills.getSkillRegistry();
    expect(fresh.read("conversation").text).toContain(marker);
    expect(fresh.read("conversation").version).not.toBe(oldVersion);
    const published = await skills.getPublishedRegistry(generation);
    expect(published.read("conversation").version).toBe(
      fresh.read("conversation").version,
    );
  });

  it("pins a claimed turn, its tool guidance and recovery to the claim generation", async () => {
    const skills = await skillsApi();
    await skills.importSystemSkills({ apply: true });
    vi.stubEnv("SYSTEM_SKILLS_CATALOG_ENABLED", "true");
    const oldHead = await skills.readCatalogHead();
    const oldText = (await skills.getPublishedRegistry(oldHead)).read(
      "conversation",
    ).text;
    const conversationId = randomUUID();
    await Conversation.create({
      _id: conversationId,
      userId: new mongoose.Types.ObjectId(seeded.user.id),
      title: "Runtime pin",
    });
    const claim = await chatTurnRepository.claim(
      seeded.user.id,
      conversationId,
      "runtime-pin-claim",
      "Hello",
    );
    const turn = (
      "toObject" in claim.turn ? claim.turn.toObject() : claim.turn
    ) as { _id: string; skillGeneration?: number };
    expect(turn.skillGeneration).toBe(oldHead);

    const marker = "\nPublished after the turn was claimed.";
    await saveAndPublish(
      seeded.admin.token,
      "conversation",
      `${oldText}${marker}`,
    );
    const pinned = await skills.getSkillRegistry(turn.skillGeneration);
    const pinnedDoc = createAgentSkillSession(pinned).load("conversation");
    expect(pinnedDoc.text).toBe(oldText);
    const freshDoc = createAgentSkillSession(
      await skills.getSkillRegistry(),
    ).load("conversation");
    expect(freshDoc.text).toContain(marker);

    await recoverInterruptedRuns("runtime-instance-a");
    const recovered = await ChatTurn.findById(turn._id)
      .select("status skillGeneration")
      .lean<{ status: string; skillGeneration?: number } | null>();
    expect(recovered?.status).toBe("interrupted");
    expect(recovered?.skillGeneration).toBe(oldHead);
    const resumed = await skills.getSkillRegistry(recovered?.skillGeneration);
    expect(resumed.read("conversation").version).toBe(pinnedDoc.version);
  });

  it("fails closed when the catalog flag is enabled before late migration", async () => {
    vi.stubEnv("SYSTEM_SKILLS_CATALOG_ENABLED", "true");
    const skills = await skillsApi();
    await expect(skills.getPublishedRegistry()).rejects.toMatchObject({
      code: "SKILL_CATALOG_UNAVAILABLE",
    });
    await expect(skills.getSkillRegistry()).rejects.toMatchObject({
      code: expect.stringMatching(/^SKILL_CATALOG_/),
    });

    await skills.importSystemSkills({ apply: true });
    expect(await skills.readCatalogHead()).toBe(1);
    const registry = await skills.getSkillRegistry();
    expect(registry.read("conversation").skillId).toBe("conversation");
    expect((await skills.getPublishedRegistry()).list()).toEqual(
      registry.list(),
    );
  });

  it("fails closed on database corruption and unknown generations without file fallback", async () => {
    const skills = await skillsApi();
    await skills.importSystemSkills({ apply: true });
    vi.stubEnv("SYSTEM_SKILLS_CATALOG_ENABLED", "true");
    const head = await skills.readCatalogHead();
    await expect(skills.getPublishedRegistry(head + 50)).rejects.toMatchObject({
      code: "SKILL_CATALOG_UNAVAILABLE",
    });
    await SystemSkillReleaseModel.collection.updateMany(
      { skillId: "conversation" },
      { $set: { version: "0".repeat(64) } },
    );
    await expect(skills.getPublishedRegistry()).rejects.toMatchObject({
      code: "SKILL_CATALOG_CORRUPT",
    });
    await expect(skills.getSkillRegistry()).rejects.toMatchObject({
      code: "SKILL_CATALOG_CORRUPT",
    });
  });

  it("disables UI capability for dependent tools only and rollback does not reactivate", async () => {
    const skills = await skillsApi();
    await skills.importSystemSkills({ apply: true });
    vi.stubEnv("SYSTEM_SKILLS_CATALOG_ENABLED", "true");
    const original = await skills.getPublishedRegistry();
    const uiVersion = original.read("ui-composition").version;

    const disabled = await act(seeded.admin.token, "ui-composition", "DISABLE");
    expect(disabled.generation).toBeGreaterThan(1);
    const disabledRegistry = await skills.getSkillRegistry(disabled.generation);
    expect(disabledRegistry.list().map((skill) => skill.id)).not.toContain(
      "ui-composition",
    );
    const capability = resolveUiCapability(disabledRegistry);
    expect(capability.enabled).toBe(false);
    const requirements = buildUiSkillRequirements(disabledRegistry, capability);
    expect(requirements.size).toBe(0);
    const session = createAgentSkillSession(disabledRegistry, requirements);
    const snapshot = session.snapshot("req-1", []);
    expect(session.canExpose("present_ui", snapshot)).toBe(false);
    expect(session.canExpose("orbit_list_tasks", snapshot)).toBe(true);

    const rolled = await rollback(
      seeded.admin.token,
      "ui-composition",
      uiVersion,
    );
    expect(rolled.generation).toBeGreaterThan(disabled.generation);
    expect(rolled.skill.enabled).toBe(false);
    expect(rolled.skill.published.version).toBe(uiVersion);
    const rolledRegistry = await skills.getSkillRegistry(rolled.generation);
    expect(rolledRegistry.list().map((skill) => skill.id)).not.toContain(
      "ui-composition",
    );
    expect(resolveUiCapability(rolledRegistry).enabled).toBe(false);
  });

  it("exposes only approved MCP resources and isolates personal ownership", async () => {
    const skills = await skillsApi();
    await skills.importSystemSkills({ apply: true });
    vi.stubEnv("SYSTEM_SKILLS_CATALOG_ENABLED", "true");
    await createPublished(seeded.admin.token, "runtime-extra");

    const uris = await mcpResourceUris(seeded.user.token);
    expect(uris).not.toContain("skill://runtime-extra/SKILL.md");
    expect([...uris].sort()).toEqual(
      [
        "skill://conversation/SKILL.md",
        "skill://orbit-workspace/SKILL.md",
        "skill://ui-composition/SKILL.md",
      ].sort(),
    );

    const personal = await api(seeded.user.token)
      .post("/api/ai/skills")
      .send({
        name: "runtime-extra",
        description: "User-owned lookalike",
        instructions: "Private guidance for one owner",
      })
      .expect(201);
    const personalId = personal.body.data.id as string;
    await api(seeded.user.token)
      .get(`/api/ai/skills/${personalId}`)
      .expect(200);
    await api(seeded.other.token)
      .get(`/api/ai/skills/${personalId}`)
      .expect(404);
    await api(seeded.user.token).get("/api/admin/system-skills").expect(403);
    const list = await api(seeded.admin.token)
      .get("/api/admin/system-skills")
      .expect(200);
    expect(
      (list.body.items as Array<{ id: string }>).map((item) => item.id),
    ).toContain("runtime-extra");
    expect(list.body.items).toHaveLength(4);
  });

  it("rolls back to the file-backed reader and hides the catalog when the flag is off", async () => {
    const skills = await skillsApi();
    await skills.importSystemSkills({ apply: true });
    vi.stubEnv("SYSTEM_SKILLS_CATALOG_ENABLED", "true");
    const marker = "\nDatabase-only publication.";
    const base = (await skills.getPublishedRegistry()).read(
      "conversation",
    ).text;
    await saveAndPublish(
      seeded.admin.token,
      "conversation",
      `${base}${marker}`,
    );

    vi.stubEnv("SYSTEM_SKILLS_CATALOG_ENABLED", "false");
    await api(seeded.admin.token).get("/api/admin/system-skills").expect(404);
    await api(seeded.admin.token)
      .post("/api/admin/system-skills")
      .send({
        id: "blocked-while-off",
        description: "Blocked",
        instructions: "# Blocked",
        activation: "on_demand",
      })
      .expect(404);
    const fileRegistry = await skills.getSkillRegistry();
    expect(fileRegistry.read("conversation").text).not.toContain(marker);
  });

  it("allows reads and rejects writes with 503 when admin writes are disabled", async () => {
    const skills = await skillsApi();
    await skills.importSystemSkills({ apply: true });
    vi.stubEnv("SYSTEM_SKILLS_CATALOG_ENABLED", "true");
    vi.stubEnv("ADMIN_WRITES_ENABLED", "false");

    const list = await api(seeded.admin.token)
      .get("/api/admin/system-skills")
      .expect(200);
    expect(list.body).toMatchObject({
      generation: 1,
      writesEnabled: false,
    });
    const blocked = await api(seeded.admin.token)
      .post("/api/admin/system-skills")
      .send({
        id: "write-blocked",
        description: "Writes are disabled",
        instructions: "# Write blocked",
        activation: "on_demand",
      })
      .expect(503);
    expect(blocked.body.error?.code ?? blocked.body.code).toBe(
      "ADMIN_WRITES_DISABLED",
    );
  });
});
