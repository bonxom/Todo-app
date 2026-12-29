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
} from "vitest";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  api,
  app,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";

interface Account {
  id: string;
  token: string;
  email: string;
  password: string;
}
interface Accounts {
  admin: Account;
  peer: Account;
  user: Account;
  other: Account;
}
interface Registry {
  read(id: string): { version: string; text: string };
  list(): Array<{ id: string; activation?: string }>;
}
interface SkillsApi {
  importSystemSkills(options: { apply: boolean }): Promise<unknown>;
  readCatalogHead(): Promise<number>;
  getPublishedRegistry(generation?: number): Promise<Registry>;
}
interface VersionMeta {
  version: string;
  publicationId: string;
  description: string;
  activation: string;
  sequence: number;
  createdAt: string;
}
interface SkillDetail {
  id: string;
  description: string;
  activation: string;
  enabled: boolean;
  archived: boolean;
  revision: number;
  hasDraft: boolean;
  publishedVersion: string | null;
  publicationId: string | null;
  updatedAt: string;
  draft: {
    description: string;
    instructions: string;
    activation: string;
    revision: number;
  } | null;
  published: (VersionMeta & { instructions: string }) | null;
}
interface DetailBody {
  skill: SkillDetail;
  generation: number;
}
interface ListBody {
  items: SkillDetail[];
  generation: number;
  writesEnabled: boolean;
}

const BASE = "/api/admin/system-skills";
const SUMMARY_KEYS = [
  "activation",
  "archived",
  "description",
  "enabled",
  "hasDraft",
  "id",
  "publicationId",
  "publishedVersion",
  "revision",
  "updatedAt",
];
const DETAIL_KEYS = [...SUMMARY_KEYS, "draft", "published"].sort();
const DRAFT_KEYS = ["activation", "description", "instructions", "revision"];
const VERSION_META_KEYS = [
  "activation",
  "createdAt",
  "description",
  "publicationId",
  "sequence",
  "version",
];
const VERSION_KEYS = [...VERSION_META_KEYS, "instructions"].sort();
const AUDIT_KEYS = new Set([
  "_id",
  "__v",
  "actorId",
  "skillId",
  "operation",
  "previousRevision",
  "newRevision",
  "previousPublicationId",
  "newPublicationId",
  "requestId",
  "occurredAt",
]);
const SKILL = {
  description: "Admin guidance",
  instructions: "Admin guidance body",
  activation: "on_demand",
};

let accounts: Accounts;
let originalCatalogFlag: string | undefined;
let originalWritesFlag: string | undefined;

async function skillsApi(): Promise<SkillsApi> {
  // Dynamic lookup keeps RED a behavior assertion until the barrel exports them.
  const mod = (await import("../src/modules/skills/index.js")) as Record<
    string,
    unknown
  >;
  const names = [
    "importSystemSkills",
    "readCatalogHead",
    "getPublishedRegistry",
  ];
  const missing = names.filter((name) => typeof mod[name] !== "function");
  expect(missing, "skills public barrel exports").toEqual([]);
  if (missing.length) throw new Error(`Missing exports: ${missing.join(", ")}`);
  return mod as unknown as SkillsApi;
}

async function listed(token = accounts.admin.token): Promise<ListBody> {
  const res = await api(token)
    .get(BASE)
    .expect(200)
    .expect("Cache-Control", "private, no-store");
  expect(Object.keys(res.body).sort()).toEqual([
    "generation",
    "items",
    "writesEnabled",
  ]);
  return res.body as ListBody;
}

async function detail(id: string): Promise<DetailBody> {
  const res = await api(accounts.admin.token)
    .get(`${BASE}/${id}`)
    .expect(200)
    .expect("Cache-Control", "private, no-store");
  expect(Object.keys(res.body).sort()).toEqual(["generation", "skill"]);
  return res.body as DetailBody;
}

async function create(
  body: Record<string, unknown>,
  status = 201,
): Promise<DetailBody> {
  const res = await api(accounts.admin.token).post(BASE).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body as DetailBody;
}

async function saveDraft(
  id: string,
  body: Record<string, unknown>,
  status = 200,
  token = accounts.admin.token,
): Promise<DetailBody> {
  const res = await api(token).put(`${BASE}/${id}/draft`).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(res.headers["cache-control"]).toBe("private, no-store");
  return res.body as DetailBody;
}

async function act(
  id: string,
  body: Record<string, unknown>,
  status = 200,
  token = accounts.admin.token,
): Promise<DetailBody> {
  const res = await api(token).post(`${BASE}/${id}/actions`).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(res.headers["cache-control"]).toBe("private, no-store");
  return res.body as DetailBody;
}

async function versions(id: string): Promise<VersionMeta[]> {
  const res = await api(accounts.admin.token)
    .get(`${BASE}/${id}/versions`)
    .expect(200)
    .expect("Cache-Control", "private, no-store");
  expect(Object.keys(res.body)).toEqual(["items"]);
  for (const item of res.body.items as VersionMeta[])
    expect(Object.keys(item).sort()).toEqual(VERSION_META_KEYS);
  return res.body.items as VersionMeta[];
}

async function versionText(id: string, hash: string): Promise<string> {
  const res = await api(accounts.admin.token)
    .get(`${BASE}/${id}/versions/${hash}`)
    .expect(200)
    .expect("Cache-Control", "private, no-store");
  expect(Object.keys(res.body)).toEqual(["version"]);
  expect(Object.keys(res.body.version).sort()).toEqual(VERSION_KEYS);
  return res.body.version.instructions as string;
}

async function auditRows(): Promise<Array<Record<string, unknown>>> {
  return mongoose.connection
    .collection("system_skill_audits")
    .find({})
    .sort({ occurredAt: 1, _id: 1 })
    .toArray();
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);
beforeEach(async () => {
  originalCatalogFlag = process.env.SYSTEM_SKILLS_CATALOG_ENABLED;
  originalWritesFlag = process.env.ADMIN_WRITES_ENABLED;
  accounts = await seedAccounts();
  process.env.ADMIN_WRITES_ENABLED = "true";
  process.env.SYSTEM_SKILLS_CATALOG_ENABLED = "true";
  await (await skillsApi()).importSystemSkills({ apply: true });
});
afterEach(() => {
  if (originalCatalogFlag === undefined)
    delete process.env.SYSTEM_SKILLS_CATALOG_ENABLED;
  else process.env.SYSTEM_SKILLS_CATALOG_ENABLED = originalCatalogFlag;
  if (originalWritesFlag === undefined) delete process.env.ADMIN_WRITES_ENABLED;
  else process.env.ADMIN_WRITES_ENABLED = originalWritesFlag;
});

describe.skipIf(!hasChatTestMongo())("admin system skills (T23b)", () => {
  it("gates catalog and writes flags, authorization, and revoked sessions", async () => {
    delete process.env.SYSTEM_SKILLS_CATALOG_ENABLED;
    const off = await api(accounts.admin.token).get(BASE).expect(404);
    expect(off.headers["cache-control"]).toBe("private, no-store");
    await api(accounts.admin.token)
      .post(BASE)
      .send({ id: "gate", ...SKILL })
      .expect(404);

    process.env.SYSTEM_SKILLS_CATALOG_ENABLED = "true";
    await request(app).get(BASE).expect(401);
    await api(accounts.user.token).get(BASE).expect(403);
    await api(accounts.user.token)
      .post(BASE)
      .send({ id: "gate", ...SKILL })
      .expect(403);

    process.env.ADMIN_WRITES_ENABLED = "false";
    expect((await listed()).writesEnabled).toBe(false);
    const blocked = await api(accounts.admin.token)
      .post(BASE)
      .send({ id: "gate", ...SKILL })
      .expect(503);
    expect(blocked.body).toEqual({
      code: "ADMIN_WRITES_DISABLED",
      message: expect.any(String),
    });
    await api(accounts.admin.token)
      .put(`${BASE}/conversation/draft`)
      .send({
        expectedRevision: 0,
        description: "d",
        instructions: "i",
        activation: "always",
      })
      .expect(503);
    process.env.ADMIN_WRITES_ENABLED = "true";

    await mongoose.connection
      .collection("users")
      .updateOne(
        { _id: new mongoose.Types.ObjectId(accounts.admin.id) },
        { $inc: { sessionVersion: 1 } },
      );
    const revoked = await api(accounts.admin.token).get(BASE).expect(401);
    expect(revoked.body.code).toBe("AUTH_SESSION_REVOKED");
    expect(revoked.headers["cache-control"]).toBe("private, no-store");
  });

  it("serves strict metadata, isolates drafts, publishes, and rolls back as new releases", async () => {
    const skills = await skillsApi();
    const head = await skills.readCatalogHead();
    const baseline = await skills.getPublishedRegistry();
    const original = baseline.read("conversation");
    const list = await listed();
    expect(list).toMatchObject({ generation: head, writesEnabled: true });
    expect(list.items.map((item) => item.id)).toEqual([
      "conversation",
      "orbit-workspace",
      "ui-composition",
    ]);
    for (const item of list.items) {
      expect(Object.keys(item).sort()).toEqual([...SUMMARY_KEYS].sort());
      expect(item).toMatchObject({
        archived: false,
        enabled: true,
        hasDraft: false,
        revision: 0,
        publishedVersion: baseline.read(item.id).version,
      });
    }
    const first = await versions("conversation");
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ sequence: 1, version: original.version });
    expect(await versionText("conversation", original.version)).toBe(
      original.text,
    );
    await api(accounts.admin.token)
      .get(`${BASE}/conversation/versions/${"0".repeat(64)}`)
      .expect(404);

    const edited = `${original.text}\nAdministrator guidance.`;
    const saved = await saveDraft("conversation", {
      expectedRevision: 0,
      description: "Admin conversation",
      instructions: edited,
      activation: "always",
    });
    expect(saved.generation).toBe(head);
    expect(Object.keys(saved.skill).sort()).toEqual(DETAIL_KEYS);
    expect(saved.skill).toMatchObject({ hasDraft: true, enabled: true });
    expect(Object.keys(saved.skill.draft!).sort()).toEqual(DRAFT_KEYS);
    expect(saved.skill.draft).toMatchObject({
      description: "Admin conversation",
      instructions: edited,
      activation: "always",
    });
    expect(
      (await skills.getPublishedRegistry()).read("conversation").version,
    ).toBe(original.version);
    expect(JSON.stringify(await listed())).not.toContain(
      "Administrator guidance.",
    );
    expect(await versions("conversation")).toHaveLength(1);
    await api(accounts.user.token).get(`${BASE}/conversation`).expect(403);
    await saveDraft(
      "conversation",
      {
        expectedRevision: 0,
        description: "Stale",
        instructions: "Stale",
        activation: "always",
      },
      409,
    );

    const published = await act("conversation", {
      action: "PUBLISH",
      expectedRevision: saved.skill.revision,
    });
    expect(published.generation).toBeGreaterThan(head);
    expect(published.skill).toMatchObject({
      description: "Admin conversation",
      activation: "always",
      enabled: true,
      archived: false,
      hasDraft: false,
      draft: null,
    });
    expect(published.skill.published?.instructions).toBe(edited);
    expect(published.skill.published?.version).toBe(
      published.skill.publishedVersion,
    );
    expect(published.skill.publishedVersion).not.toBe(original.version);
    expect(
      (await skills.getPublishedRegistry()).read("conversation"),
    ).toMatchObject({
      version: published.skill.publishedVersion,
      text: edited,
    });
    const afterPublish = await versions("conversation");
    expect(afterPublish.map((item) => item.sequence)).toEqual([2, 1]);
    expect(afterPublish[0]?.version).toBe(published.skill.publishedVersion);
    expect(new Set(afterPublish.map((item) => item.publicationId)).size).toBe(
      2,
    );
    expect(await versionText("conversation", afterPublish[0]!.version)).toBe(
      edited,
    );
    await act(
      "conversation",
      { action: "PUBLISH", expectedRevision: saved.skill.revision },
      409,
    );

    const rolled = await act("conversation", {
      action: "ROLLBACK",
      expectedRevision: published.skill.revision,
      version: original.version,
    });
    expect(rolled.generation).toBeGreaterThan(published.generation);
    expect(rolled.skill).toMatchObject({ enabled: true });
    expect(rolled.skill.published).toMatchObject({
      version: original.version,
      instructions: original.text,
      sequence: 3,
    });
    expect(
      (await skills.getPublishedRegistry()).read("conversation").version,
    ).toBe(original.version);
    const history = await versions("conversation");
    expect(history.map((item) => item.sequence)).toEqual([3, 2, 1]);
    expect(new Set(history.map((item) => item.publicationId)).size).toBe(3);
    expect(
      await versionText("conversation", published.skill.publishedVersion!),
    ).toBe(edited);
  });

  it("protects baseline, slugs, immutable IDs, schema and private skills", async () => {
    const skills = await skillsApi();
    const conversation = (await skills.getPublishedRegistry()).read(
      "conversation",
    );
    for (const id of [
      "conversation",
      "orbit-workspace",
      "ui-composition",
      "ielts",
      "gym",
    ])
      await create({ id, ...SKILL }, 409);
    for (const bad of [
      { id: "Bad_Slug", ...SKILL },
      { id: "ok-slug", ...SKILL, description: "" },
      { id: "ok-slug", ...SKILL, instructions: "   " },
      { id: "ok-slug", ...SKILL, activation: "sometimes" },
      { id: "ok-slug", ...SKILL, permissions: ["recovery"] },
      { id: "ok-slug", ...SKILL, tools: ["orbit_web_search"] },
      { id: "ok-slug", ...SKILL, description: "d".repeat(501) },
      { id: "ok-slug", ...SKILL, instructions: "i".repeat(10_001) },
    ])
      await create(bad, 400);

    const draft = (await detail("conversation")).skill;
    await act(
      "conversation",
      { action: "DISABLE", expectedRevision: draft.revision },
      409,
    );
    await act(
      "conversation",
      { action: "ARCHIVE", expectedRevision: draft.revision },
      409,
    );

    const personalRes = await api(accounts.user.token)
      .post("/api/ai/skills")
      .send({
        name: "conversation",
        description: "Private guidance",
        instructions: "PRIVATE-PERSONAL-GUIDANCE",
        enabled: true,
      });
    expect([200, 201]).toContain(personalRes.status);
    const personal = await mongoose
      .model("UserSkill")
      .collection.find({})
      .toArray();
    expect(personal).toHaveLength(1);

    await saveDraft(
      "conversation",
      {
        expectedRevision: 0,
        id: "renamed",
        description: "Change",
        instructions: "Change body",
        activation: "always",
      },
      400,
    );
    const nextDraft = (
      await saveDraft("conversation", {
        expectedRevision: 0,
        description: "Change",
        instructions: "Change body",
        activation: "on_demand",
      })
    ).skill;
    await act(
      "conversation",
      { action: "PUBLISH", expectedRevision: nextDraft.revision },
      409,
    );
    await act(
      "conversation",
      { action: "DISABLE", expectedRevision: nextDraft.revision },
      409,
    );
    await act(
      "conversation",
      { action: "ARCHIVE", expectedRevision: nextDraft.revision },
      409,
    );
    await act(
      "conversation",
      { action: "ROLLBACK", expectedRevision: nextDraft.revision },
      400,
    );
    await act(
      "conversation",
      {
        action: "PUBLISH",
        expectedRevision: nextDraft.revision,
        version: conversation.version,
      },
      400,
    );
    await act(
      "conversation",
      { action: "NOT_AN_ACTION", expectedRevision: nextDraft.revision },
      400,
    );
    await act("missing-skill", { action: "PUBLISH", expectedRevision: 0 }, 404);
    await api(accounts.admin.token)
      .put(`${BASE}/missing-skill/draft`)
      .send({
        expectedRevision: 0,
        description: "d",
        instructions: "i",
        activation: "on_demand",
      })
      .expect(404);
    await api(accounts.admin.token)
      .get(`${BASE}/missing-skill/versions`)
      .expect(404);

    const discarded = await act("conversation", {
      action: "DISCARD_DRAFT",
      expectedRevision: nextDraft.revision,
    });
    expect(discarded.skill.hasDraft).toBe(false);
    expect(
      (await skills.getPublishedRegistry()).read("conversation"),
    ).toMatchObject({ version: conversation.version, text: conversation.text });
    expect(
      (await listed()).items.find((item) => item.id === "conversation"),
    ).toMatchObject({
      activation: "always",
      enabled: true,
      archived: false,
      hasDraft: false,
    });
    expect((await detail("conversation")).skill.publishedVersion).toBe(
      conversation.version,
    );
    await act(
      "conversation",
      { action: "DISABLE", expectedRevision: discarded.skill.revision },
      409,
    );
    await act(
      "conversation",
      { action: "ARCHIVE", expectedRevision: discarded.skill.revision },
      409,
    );

    const temp = await create({ id: "temp-optional", ...SKILL });
    expect(temp.skill).toMatchObject({
      enabled: false,
      archived: false,
      hasDraft: true,
      published: null,
      publishedVersion: null,
    });
    const archived = await act("temp-optional", {
      action: "ARCHIVE",
      expectedRevision: temp.skill.revision,
    });
    expect(archived.skill.archived).toBe(true);
    expect(
      (await listed()).items.some((item) => item.id === "temp-optional"),
    ).toBe(true);
    await create({ id: "temp-optional", ...SKILL }, 409);
    const restored = await act("temp-optional", {
      action: "RESTORE",
      expectedRevision: archived.skill.revision,
    });
    expect(restored.skill).toMatchObject({
      archived: false,
      enabled: false,
      published: null,
      publishedVersion: null,
    });
    expect(
      await mongoose.model("UserSkill").collection.find({}).toArray(),
    ).toEqual(personal);
  });

  it("serializes concurrent edits and always-loaded budget publications", async () => {
    const skills = await skillsApi();
    const head = await skills.readCatalogHead();
    const [a, b] = await Promise.all([
      api(accounts.admin.token).put(`${BASE}/orbit-workspace/draft`).send({
        expectedRevision: 0,
        description: "Admin revision",
        instructions: "Admin draft",
        activation: "on_demand",
      }),
      api(accounts.peer.token).put(`${BASE}/orbit-workspace/draft`).send({
        expectedRevision: 0,
        description: "Peer revision",
        instructions: "Peer draft",
        activation: "on_demand",
      }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const winner = a.status === 200 ? a : b;
    const saved = (await detail("orbit-workspace")).skill;
    expect(saved).toMatchObject({
      hasDraft: true,
      description: saved.published!.description,
      draft: { description: winner.body.skill.draft.description },
    });
    expect(saved.description).not.toBe(saved.draft!.description);
    expect(await skills.readCatalogHead()).toBe(head);

    const heavy = async (id: string, size: number) =>
      (
        await create({
          id,
          description: id,
          instructions: id[0]!.repeat(size),
          activation: "always",
        })
      ).skill;
    const aSkill = await heavy("heavy-a", 10_000);
    expect(
      (
        await act("heavy-a", {
          action: "PUBLISH",
          expectedRevision: aSkill.revision,
        })
      ).generation,
    ).toBeGreaterThan(head);
    const bSkill = await heavy("heavy-b", 6_000);
    const cSkill = await heavy("heavy-c", 6_000);
    const beforeRace = await skills.readCatalogHead();
    const [raceB, raceC] = await Promise.all([
      api(accounts.admin.token)
        .post(`${BASE}/heavy-b/actions`)
        .send({ action: "PUBLISH", expectedRevision: bSkill.revision }),
      api(accounts.admin.token)
        .post(`${BASE}/heavy-c/actions`)
        .send({ action: "PUBLISH", expectedRevision: cSkill.revision }),
    ]);
    expect([raceB.status, raceC.status].sort()).toEqual([200, 409]);
    expect(await skills.readCatalogHead()).toBeGreaterThan(beforeRace);
    const active = await skills.getPublishedRegistry();
    const ids = active.list().map((item) => item.id);
    const alwaysChars = active
      .list()
      .filter((item) => item.activation === "always")
      .reduce((sum, item) => sum + active.read(item.id).text.length, 0);
    expect(alwaysChars).toBeLessThanOrEqual(30_000);
    const winnerId = raceB.status === 200 ? "heavy-b" : "heavy-c";
    const loserId = winnerId === "heavy-b" ? "heavy-c" : "heavy-b";
    expect(ids).toContain(winnerId);
    expect(ids).not.toContain(loserId);
    const loser = (await detail(loserId)).skill;
    expect(loser).toMatchObject({ hasDraft: true, published: null });
    await act(
      loserId,
      { action: "PUBLISH", expectedRevision: loser.revision },
      409,
    );
  });

  it("writes metadata-only audits and rolls back failed audit transactions", async () => {
    const skills = await skillsApi();
    const original = (await skills.getPublishedRegistry()).read(
      "orbit-workspace",
    );
    const head = await skills.readCatalogHead();
    const saved = await saveDraft("orbit-workspace", {
      expectedRevision: 0,
      description: "PRIVATE_DESC_MARKER",
      instructions: "PRIVATE_BODY_MARKER private",
      activation: "on_demand",
    });
    expect((await auditRows()).length).toBeGreaterThanOrEqual(1);
    const releases = mongoose.connection.collection("system_skill_releases");
    const releaseCount = await releases.countDocuments({
      skillId: "orbit-workspace",
    });
    const beforeAudits = (await auditRows()).length;
    const collections = [
      mongoose.connection.collection("system_skill_audits"),
      mongoose.model("SystemSkillAudit").collection,
    ].filter((collection, index, all) => all.indexOf(collection) === index);
    const originals = collections.map((collection) => ({
      collection,
      insertOne: collection.insertOne.bind(collection),
      insertMany: collection.insertMany.bind(collection),
    }));
    const fail = () => Promise.reject(new Error("audit unavailable"));
    let failed;
    try {
      for (const { collection } of originals) {
        collection.insertOne = fail as typeof collection.insertOne;
        collection.insertMany = fail as typeof collection.insertMany;
      }
      failed = await api(accounts.admin.token)
        .post(`${BASE}/orbit-workspace/actions`)
        .send({ action: "PUBLISH", expectedRevision: saved.skill.revision });
    } finally {
      for (const { collection, insertOne, insertMany } of originals) {
        collection.insertOne = insertOne;
        collection.insertMany = insertMany;
      }
    }
    expect(failed.status).toBeGreaterThanOrEqual(500);
    expect(failed.headers["cache-control"]).toBe("private, no-store");
    const unchanged = await detail("orbit-workspace");
    expect(unchanged.skill).toMatchObject({
      revision: saved.skill.revision,
      hasDraft: true,
      publishedVersion: original.version,
    });
    expect(unchanged.skill.published?.version).toBe(original.version);
    expect(unchanged.generation).toBe(head);
    expect(await skills.readCatalogHead()).toBe(head);
    expect(
      (await skills.getPublishedRegistry()).read("orbit-workspace").version,
    ).toBe(original.version);
    expect(await releases.countDocuments({ skillId: "orbit-workspace" })).toBe(
      releaseCount,
    );
    expect((await auditRows()).length).toBe(beforeAudits);

    const published = await act("orbit-workspace", {
      action: "PUBLISH",
      expectedRevision: saved.skill.revision,
    });
    expect(published.skill).toMatchObject({ draft: null, hasDraft: false });
    const rows = await auditRows();
    expect(rows.length).toBeGreaterThan(beforeAudits);
    for (const row of rows) {
      for (const key of Object.keys(row))
        expect(AUDIT_KEYS.has(key), `unexpected audit field ${key}`).toBe(true);
      expect(String(row.actorId)).toBe(accounts.admin.id);
      expect(typeof row.skillId).toBe("string");
      expect(typeof row.operation).toBe("string");
      expect(typeof row.requestId).toBe("string");
      expect(String(row.requestId).length).toBeGreaterThan(0);
      expect(row.occurredAt).toBeInstanceOf(Date);
    }
    expect(rows[rows.length - 1]).toMatchObject({
      skillId: "orbit-workspace",
      previousRevision: saved.skill.revision,
      newRevision: published.skill.revision,
      previousPublicationId: `pub_orbit-workspace_1`,
      newPublicationId: published.skill.published?.publicationId,
    });
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain("PRIVATE_DESC_MARKER");
    expect(serialized).not.toContain("PRIVATE_BODY_MARKER");
    for (const row of rows)
      for (const field of [
        "description",
        "instructions",
        "diff",
        "body",
        "content",
      ])
        expect(row).not.toHaveProperty(field);
  });

  it("preserves disabled state, archives without freeing slugs, and keeps import reruns idempotent", async () => {
    const skills = await skillsApi();
    const resolve = async (id: string) =>
      (await skills.getPublishedRegistry())
        .list()
        .map((item) => item.id)
        .includes(id);
    const v2 = await saveDraft("orbit-workspace", {
      expectedRevision: 0,
      description: "Version two",
      instructions: "Version two guidance",
      activation: "on_demand",
    });
    const pub2 = await act("orbit-workspace", {
      action: "PUBLISH",
      expectedRevision: v2.skill.revision,
    });
    const v3 = await saveDraft("orbit-workspace", {
      expectedRevision: pub2.skill.revision,
      description: "Version three",
      instructions: "Version three guidance",
      activation: "on_demand",
    });
    const pub3 = await act("orbit-workspace", {
      action: "PUBLISH",
      expectedRevision: v3.skill.revision,
    });
    const disabled = await act("orbit-workspace", {
      action: "DISABLE",
      expectedRevision: pub3.skill.revision,
    });
    expect(disabled.skill).toMatchObject({
      enabled: false,
      archived: false,
      publishedVersion: pub3.skill.publishedVersion,
    });
    expect(disabled.generation).toBeGreaterThan(pub3.generation);

    const v4 = await saveDraft("orbit-workspace", {
      expectedRevision: disabled.skill.revision,
      description: "Version four",
      instructions: "Version four guidance",
      activation: "on_demand",
    });
    const pub4 = await act("orbit-workspace", {
      action: "PUBLISH",
      expectedRevision: v4.skill.revision,
    });
    expect(pub4.skill.enabled).toBe(false);
    expect(pub4.generation).toBeGreaterThan(disabled.generation);
    expect(pub4.skill.published?.instructions).toBe("Version four guidance");
    const rolled = await act("orbit-workspace", {
      action: "ROLLBACK",
      expectedRevision: pub4.skill.revision,
      version: pub2.skill.publishedVersion!,
    });
    expect(rolled.skill.enabled).toBe(false);
    expect(rolled.skill.published).toMatchObject({
      version: pub2.skill.publishedVersion,
      instructions: "Version two guidance",
    });
    const history = await versions("orbit-workspace");
    expect(history.map((item) => item.sequence)).toEqual([5, 4, 3, 2, 1]);
    expect(new Set(history.map((item) => item.publicationId)).size).toBe(5);
    expect(new Set(history.map((item) => item.version)).size).toBe(4);

    const enabled = await act("orbit-workspace", {
      action: "ENABLE",
      expectedRevision: rolled.skill.revision,
    });
    expect(enabled.skill.enabled).toBe(true);
    expect(
      (await skills.getPublishedRegistry()).read("orbit-workspace"),
    ).toMatchObject({
      version: pub2.skill.publishedVersion,
      text: "Version two guidance",
    });
    const back = await act("orbit-workspace", {
      action: "ROLLBACK",
      expectedRevision: enabled.skill.revision,
      version: pub3.skill.publishedVersion!,
    });
    expect(back.skill.enabled).toBe(true);
    expect(
      (await skills.getPublishedRegistry()).read("orbit-workspace").version,
    ).toBe(pub3.skill.publishedVersion);
    const archived = await act("orbit-workspace", {
      action: "ARCHIVE",
      expectedRevision: back.skill.revision,
    });
    expect(archived.skill).toMatchObject({ archived: true, enabled: false });
    expect(await resolve("orbit-workspace")).toBe(false);
    expect(
      (await listed()).items.find((item) => item.id === "orbit-workspace")
        ?.archived,
    ).toBe(true);
    const restored = await act("orbit-workspace", {
      action: "RESTORE",
      expectedRevision: archived.skill.revision,
    });
    expect(restored.skill).toMatchObject({
      archived: false,
      enabled: false,
      publishedVersion: pub3.skill.publishedVersion,
    });
    expect(await resolve("orbit-workspace")).toBe(false);
    const reenabled = await act("orbit-workspace", {
      action: "ENABLE",
      expectedRevision: restored.skill.revision,
    });
    expect(reenabled.skill.enabled).toBe(true);
    expect(
      (await skills.getPublishedRegistry()).read("orbit-workspace").version,
    ).toBe(pub3.skill.publishedVersion);

    const beforeImport = {
      list: await listed(),
      versions: await versions("orbit-workspace"),
      head: await skills.readCatalogHead(),
      skill: (await detail("orbit-workspace")).skill,
    };
    await skills.importSystemSkills({ apply: true });
    expect(await listed()).toEqual(beforeImport.list);
    expect(await versions("orbit-workspace")).toEqual(beforeImport.versions);
    expect(await skills.readCatalogHead()).toBe(beforeImport.head);
    expect((await detail("orbit-workspace")).skill).toEqual(beforeImport.skill);
  });
});
