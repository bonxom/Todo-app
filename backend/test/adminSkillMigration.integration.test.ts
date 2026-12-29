import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";

type Doc = Record<string, unknown>;
type StoredDoc = Doc & { _id: string | mongoose.Types.ObjectId };
type RawDb = Record<string, StoredDoc[]>;
type Path = Array<string | number>;

interface Summary {
  id: string;
  description: string;
  version: string;
  activation?: string;
}
interface SkillDoc {
  skillId: string;
  document: string;
  version: string;
  uri: string;
  text: string;
}
interface Registry {
  list(): Summary[];
  read(skillId: string, document?: string): SkillDoc;
  documents(): SkillDoc[];
}
interface SkillsApi {
  importSystemSkills(options: { apply: boolean }): Promise<unknown>;
  readCatalogHead(): Promise<number>;
  getPublishedRegistry(generation?: number): Promise<Registry>;
  loadSkillRegistry(root: URL): Promise<Registry>;
}

const SKILL_IDS = ["conversation", "orbit-workspace", "ui-composition"];
const HASH = /^[a-f0-9]{64}$/;

async function skillsApi(): Promise<SkillsApi> {
  // Dynamic lookup keeps RED a behavior failure until the barrel gains these exports.
  const module = (await import("../src/modules/skills/index.js")) as Record<
    string,
    unknown
  >;
  const names = [
    "importSystemSkills",
    "readCatalogHead",
    "getPublishedRegistry",
    "loadSkillRegistry",
  ];
  const missing = names.filter((name) => typeof module[name] !== "function");
  expect(missing, "skills public barrel exports").toEqual([]);
  if (missing.length) throw new Error(`Missing exports: ${missing.join(", ")}`);
  return module as unknown as SkillsApi;
}

function db() {
  const database = mongoose.connection.db;
  if (!database) throw new Error("Test database is not connected");
  return database;
}

function rawCollection(name: string) {
  return db().collection<StoredDoc>(name);
}

async function rawDb(): Promise<RawDb> {
  const result: RawDb = {};
  const names = (await db().listCollections({}, { nameOnly: true }).toArray())
    .map((c) => c.name)
    .filter((name) => !name.startsWith("system."))
    .sort();
  for (const name of names) {
    result[name] = await rawCollection(name).find({}).toArray();
  }
  return result;
}

function normalize(value: unknown): unknown {
  if (value instanceof Date) return { date: value.toISOString() };
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    const row = value as Doc;
    if (row._bsontype === "ObjectId") return { oid: String(value) };
    if (row._bsontype !== undefined) return String(value);
    return Object.fromEntries(
      Object.keys(row)
        .sort()
        .map((key) => [key, normalize(row[key])]),
    );
  }
  return value;
}

async function snapshot(): Promise<unknown> {
  const raw = await rawDb();
  return Object.fromEntries(
    Object.entries(raw).map(([name, docs]) => [
      name,
      docs
        .map((doc) => JSON.stringify(normalize(doc)))
        .sort()
        .map((item) => JSON.parse(item)),
    ]),
  );
}

function strings(value: unknown, result = new Set<string>()): Set<string> {
  if (typeof value === "string") result.add(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, result));
  else if (value && typeof value === "object") {
    Object.values(value as Doc).forEach((v) => strings(v, result));
  }
  return result;
}

function findPaths(
  value: unknown,
  test: (value: unknown) => boolean,
  path: Path = [],
  result: Path[] = [],
): Path[] {
  if (test(value)) result.push(path);
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      findPaths(item, test, [...path, index], result),
    );
  } else if (
    value &&
    typeof value === "object" &&
    !(value instanceof Date) &&
    !("_bsontype" in value)
  ) {
    for (const [key, child] of Object.entries(value as Doc)) {
      findPaths(child, test, [...path, key], result);
    }
  }
  return result;
}

function parentAt(root: unknown, path: Path): Record<Path[number], unknown> {
  let current = root;
  for (const part of path.slice(0, -1)) {
    current = (current as Record<Path[number], unknown>)[part];
  }
  return current as Record<Path[number], unknown>;
}

function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

async function findCatalogRecord(): Promise<{
  collection: string;
  doc: StoredDoc;
} | null> {
  for (const [collection, docs] of Object.entries(await rawDb())) {
    for (const doc of docs) {
      const paths = findPaths(
        doc,
        (v) => typeof v === "string" && SKILL_IDS.includes(v),
      );
      if (paths.length) return { collection, doc };
    }
  }
  return null;
}

async function insertDuplicateCatalogDoc(): Promise<boolean> {
  const found = await findCatalogRecord();
  if (!found) return false;
  const copy = structuredClone(found.doc);
  copy._id = new mongoose.Types.ObjectId();
  const keys = findPaths(copy, (v) => typeof v === "string" && HASH.test(v));
  for (const key of keys) {
    parentAt(copy, key)[key[key.length - 1]] = "f".repeat(64);
  }
  try {
    await rawCollection(found.collection).insertOne(copy);
    return true;
  } catch (error) {
    if (isDuplicateKey(error)) return false;
    throw error;
  }
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);
beforeEach(async () => {
  await seedAccounts();
});

describe.skipIf(!hasChatTestMongo())("system skill import (T23a)", () => {
  it("dry-runs the validated source without any database writes", async () => {
    const skills = await skillsApi();
    const before = await snapshot();
    await skills.importSystemSkills({ apply: false });
    expect(await snapshot()).toEqual(before);
  });

  it("installs original versions, checksums, metadata and documents", async () => {
    const skills = await skillsApi();
    const source = await skills.loadSkillRegistry(
      new URL("../src/modules/skills/content/", import.meta.url),
    );
    await skills.importSystemSkills({ apply: true });

    const head = await skills.readCatalogHead();
    expect(head).toBeGreaterThan(0);
    const current = await skills.getPublishedRegistry();
    const pinned = await skills.getPublishedRegistry(head);
    expect(pinned.list()).toEqual(current.list());
    expect(pinned.documents()).toEqual(current.documents());
    expect(current.list()).toEqual(source.list());
    expect(current.documents()).toEqual(source.documents());
    expect(
      current
        .list()
        .map((item) => item.id)
        .sort(),
    ).toEqual(SKILL_IDS);
    const stored = strings(await rawDb());
    for (const item of source.list()) {
      const document = source.read(item.id);
      expect(current.read(item.id)).toEqual(document);
      expect(item.version).toMatch(HASH);
      expect(stored.has(item.version)).toBe(true);
      expect(stored.has(item.description)).toBe(true);
      expect(stored.has(document.text)).toBe(true);
    }
  });

  it("does not mutate releases or move the head when applied twice", async () => {
    const skills = await skillsApi();
    await skills.importSystemSkills({ apply: true });
    const head = await skills.readCatalogHead();
    const before = await snapshot();
    await skills.importSystemSkills({ apply: true });
    expect(await skills.readCatalogHead()).toBe(head);
    expect(await snapshot()).toEqual(before);
  });

  it("refuses a stored checksum mismatch without changing data", async () => {
    const skills = await skillsApi();
    const source = await skills.loadSkillRegistry(
      new URL("../src/modules/skills/content/", import.meta.url),
    );
    await skills.importSystemSkills({ apply: true });
    const versions = new Set(source.list().map((item) => item.version));
    let changed = false;
    for (const [collection, docs] of Object.entries(await rawDb())) {
      for (const doc of docs) {
        const paths = findPaths(
          doc,
          (v) => typeof v === "string" && versions.has(v),
        );
        if (!paths.length) continue;
        const path = paths[0];
        parentAt(doc, path)[path[path.length - 1]] = "0".repeat(64);
        await rawCollection(collection).replaceOne({ _id: doc._id }, doc);
        changed = true;
        break;
      }
      if (changed) break;
    }
    expect(changed).toBe(true);
    const corrupted = await snapshot();
    await expect(skills.importSystemSkills({ apply: true })).rejects.toThrow();
    expect(await snapshot()).toEqual(corrupted);
  });

  it("refuses duplicate catalog entries without repairing them", async () => {
    const skills = await skillsApi();
    await skills.importSystemSkills({ apply: true });
    expect(await insertDuplicateCatalogDoc()).toBe(true);
    const duplicated = await snapshot();
    await expect(skills.importSystemSkills({ apply: true })).rejects.toThrow();
    expect(await snapshot()).toEqual(duplicated);
  });

  it("refuses a partial catalog and leaves the remainder untouched", async () => {
    const skills = await skillsApi();
    await skills.importSystemSkills({ apply: true });
    const found = await findCatalogRecord();
    expect(found).not.toBeNull();
    if (!found) return;
    await rawCollection(found.collection).deleteOne({ _id: found.doc._id });
    const partial = await snapshot();
    await expect(skills.importSystemSkills({ apply: true })).rejects.toThrow();
    expect(await snapshot()).toEqual(partial);
  });
});
