import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  app,
  setupAdminDb,
  teardownAdminDb,
  seedAccounts,
  api,
} from "./helpers/adminFixture.js";
import Task from "../src/modules/tasks/task.model.js";
import Category from "../src/modules/categories/category.model.js";
import Project from "../src/modules/projects/project.model.js";
import User from "../src/modules/users/user.model.js";
import Stat from "../src/modules/stats/stat.model.js";
import { McpWriteReceipt } from "../src/modules/tasks/taskCommand.repository.js";
import {
  workspaceBatchSchema,
  workspaceCommandService,
} from "../src/modules/tasks/index.js";

type Account = {
  id: string;
  token: string;
  refreshToken: string;
  email: string;
  password: string;
};
type Accounts = {
  admin: Account;
  peer: Account;
  user: Account;
  other: Account;
};
type OwnerKey = "user" | "admin";
type OutsiderKey = "admin" | "peer" | "user" | "other";

const oid = () => new mongoose.Types.ObjectId();
const idOf = (value: unknown): string =>
  String(
    (value as { _id?: unknown; id?: unknown } | null)?._id ??
      (value as { id?: unknown } | null)?.id ??
      value,
  );

function expectSameError(
  actual: { status: number; body: { code?: unknown; message?: unknown } },
  missing: { status: number; body: { code?: unknown; message?: unknown } },
) {
  expect(actual.status).toBe(missing.status);
  expect(actual.body.code).toBe(missing.body.code);
  expect(actual.body.message).toBe(missing.body.message);
}

async function makeCategory(userId: string, name?: string) {
  const doc = await Category.create({
    userId,
    name: name ?? `category-${randomUUID()}`,
  });
  return doc._id;
}

async function makeProject(userId: string, name?: string, status = "active") {
  const doc = await Project.create({
    userId,
    name: name ?? `project-${randomUUID()}`,
    status,
  });
  return doc._id;
}

async function seedOwnershipFixture(
  ownerId: string,
  otherId: string,
  options: { foreignTask?: boolean } = {},
) {
  const prefix = randomUUID().slice(0, 8);
  const ownerCatName = `${prefix}-owner-category`;
  const ownerProjectName = `${prefix}-owner-project`;
  const otherCatName = `${prefix}-other-category`;
  const otherProjectName = `${prefix}-other-project`;
  const ownerCat = await makeCategory(ownerId, ownerCatName);
  const ownerProject = await makeProject(ownerId, ownerProjectName);
  const otherCat = await makeCategory(otherId, otherCatName);
  const otherProject = await makeProject(otherId, otherProjectName);
  const danglingCategory = oid();
  const danglingProject = oid();
  const now = new Date();
  const titles = {
    categoryOnly: `${prefix}-category-only`,
    projectOnly: `${prefix}-project-only`,
    both: `${prefix}-both-owned`,
    mixedCategory: `${prefix}-mixed-category-own`,
    mixedProject: `${prefix}-mixed-project-own`,
    danglingCategory: `${prefix}-dangling-category`,
    danglingProject: `${prefix}-dangling-project`,
    danglingBoth: `${prefix}-dangling-both`,
    parentless: `${prefix}-parentless`,
    foreign: `${prefix}-foreign`,
  };
  const docs = await Task.create([
    {
      title: titles.categoryOnly,
      categoryId: ownerCat,
      projectId: null,
      dueDate: now,
      priority: "High",
    },
    {
      title: titles.projectOnly,
      categoryId: null,
      projectId: ownerProject,
      dueDate: now,
    },
    {
      title: titles.both,
      categoryId: ownerCat,
      projectId: ownerProject,
      dueDate: now,
    },
    {
      title: titles.mixedCategory,
      categoryId: ownerCat,
      projectId: otherProject,
      dueDate: now,
    },
    {
      title: titles.mixedProject,
      categoryId: otherCat,
      projectId: ownerProject,
      dueDate: now,
    },
    {
      title: titles.danglingCategory,
      categoryId: danglingCategory,
      projectId: ownerProject,
      dueDate: now,
    },
    {
      title: titles.danglingProject,
      categoryId: ownerCat,
      projectId: danglingProject,
      dueDate: now,
    },
    {
      title: titles.danglingBoth,
      categoryId: danglingCategory,
      projectId: danglingProject,
      dueDate: now,
    },
    {
      title: titles.parentless,
      categoryId: null,
      projectId: null,
      dueDate: now,
    },
    ...(options.foreignTask === false
      ? []
      : [
          {
            title: titles.foreign,
            categoryId: otherCat,
            projectId: otherProject,
            dueDate: now,
          },
        ]),
  ]);
  const idByTitle = Object.fromEntries(
    docs.map((task) => [task.title, String(task._id)]),
  );
  return {
    prefix,
    ownerCat,
    ownerProject,
    otherCat,
    otherProject,
    ownerCatName,
    ownerProjectName,
    otherCatName,
    otherProjectName,
    titles,
    idByTitle,
    cleanTitles: [titles.categoryOnly, titles.projectOnly, titles.both].sort(),
    foreignId:
      options.foreignTask === false ? undefined : idByTitle[titles.foreign],
  };
}

async function assertReadIsolation(
  ownerKey: OwnerKey,
  outsiderKeys: [OutsiderKey, OutsiderKey],
) {
  const accounts = (await seedAccounts()) as Accounts;
  const owner = accounts[ownerKey];
  const outsider = accounts[outsiderKeys[0]];
  const secondOutsider = accounts[outsiderKeys[1]];
  const fixture = await seedOwnershipFixture(owner.id, outsider.id);

  const ownerList = await api(owner.token).get("/api/tasks?pageSize=100");
  expect(ownerList.status).toBe(200);
  const ownerData = ownerList.body.data as Array<Record<string, unknown>>;
  expect(ownerData.map((task) => task.title).sort()).toEqual(
    fixture.cleanTitles,
  );

  const cleanSearch = await api(owner.token).get(
    `/api/tasks?pageSize=100&search=${encodeURIComponent(fixture.titles.categoryOnly)}`,
  );
  expect(cleanSearch.status).toBe(200);
  expect(
    (cleanSearch.body.data as Array<{ title: string }>).map((t) => t.title),
  ).toEqual([fixture.titles.categoryOnly]);

  for (const hiddenTitle of [
    fixture.titles.mixedCategory,
    fixture.titles.mixedProject,
    fixture.titles.danglingCategory,
    fixture.titles.danglingProject,
    fixture.titles.danglingBoth,
    fixture.titles.parentless,
    fixture.titles.foreign,
  ]) {
    const hidden = await api(owner.token).get(
      `/api/tasks?pageSize=100&search=${encodeURIComponent(hiddenTitle)}`,
    );
    expect(hidden.status).toBe(200);
    expect(hidden.body.data).toEqual([]);
    expect(hidden.body.pageInfo.totalCount).toBe(0);
  }

  const calendar = await api(owner.token).get(
    "/api/tasks/today-deadlines?timeZone=UTC&pageSize=100",
  );
  expect(calendar.status).toBe(200);
  expect(
    (calendar.body.data as Array<{ title: string }>)
      .map((task) => task.title)
      .sort(),
  ).toEqual(fixture.cleanTitles);

  const both = ownerData.find((task) => task.title === fixture.titles.both);
  expect(both).toMatchObject({
    categoryId: expect.objectContaining({ name: fixture.ownerCatName }),
    projectId: expect.objectContaining({ name: fixture.ownerProjectName }),
  });
  const nestedText = JSON.stringify(ownerList.body);
  expect(nestedText).not.toContain(fixture.otherCatName);
  expect(nestedText).not.toContain(fixture.otherProjectName);
  expect(nestedText).not.toContain(fixture.titles.foreign);

  const detailId = fixture.idByTitle[fixture.titles.both];
  const detail = await api(owner.token).get(`/api/tasks/${detailId}`);
  expect(detail.status).toBe(200);
  expect(detail.body.title).toBe(fixture.titles.both);

  const missingId = String(oid());
  const missingDetail = await api(owner.token).get(`/api/tasks/${missingId}`);
  expectSameError(
    await api(owner.token).get(`/api/tasks/${fixture.foreignId}`),
    missingDetail,
  );
  for (const hiddenTitle of [
    fixture.titles.mixedCategory,
    fixture.titles.mixedProject,
    fixture.titles.danglingCategory,
    fixture.titles.danglingProject,
    fixture.titles.danglingBoth,
    fixture.titles.parentless,
  ]) {
    expectSameError(
      await api(owner.token).get(
        `/api/tasks/${fixture.idByTitle[hiddenTitle]}`,
      ),
      missingDetail,
    );
  }

  const missingOutsider = await api(outsider.token).get(
    `/api/tasks/${missingId}`,
  );
  expectSameError(
    await api(outsider.token).get(`/api/tasks/${detailId}`),
    missingOutsider,
  );
  const outsiderList = await api(outsider.token).get("/api/tasks?pageSize=100");
  expect(outsiderList.status).toBe(200);
  expect(
    (outsiderList.body.data as Array<{ title: string }>)
      .map((task) => task.title)
      .sort(),
  ).toEqual([fixture.titles.foreign]);
  const secondList = await api(secondOutsider.token).get(
    "/api/tasks?pageSize=100",
  );
  expect(secondList.status).toBe(200);
  expect(secondList.body.data).toEqual([]);
  expect(secondList.body.pageInfo.totalCount).toBe(0);

  const completedIds = [
    fixture.idByTitle[fixture.titles.both],
    fixture.idByTitle[fixture.titles.mixedCategory],
    fixture.foreignId,
  ]
    .filter((id): id is string => typeof id === "string")
    .map((id) => new mongoose.Types.ObjectId(id));
  await Task.updateMany(
    { _id: { $in: completedIds } },
    { $set: { status: "completed", completedAt: new Date() } },
  );
  const ownerStats = await api(owner.token).get("/api/stats?timeZone=UTC");
  expect(ownerStats.status).toBe(200);
  expect(ownerStats.body).toMatchObject({
    totalTasks: 3,
    completedTasks: 1,
    pendingTasks: 2,
  });
  expect(
    (ownerStats.body.dailyStats as Array<{ completedTasks?: number }>).reduce(
      (sum, day) => sum + (day.completedTasks ?? 0),
      0,
    ),
  ).toBe(1);
  expect(JSON.stringify(ownerStats.body)).not.toContain(fixture.otherCatName);

  const outsiderStats = await api(outsider.token).get(
    "/api/stats?timeZone=UTC",
  );
  expect(outsiderStats.status).toBe(200);
  expect(outsiderStats.body).toMatchObject({
    totalTasks: 1,
    completedTasks: 1,
    pendingTasks: 0,
  });
  const secondStats = await api(secondOutsider.token).get(
    "/api/stats?timeZone=UTC",
  );
  expect(secondStats.body).toMatchObject({
    totalTasks: 0,
    completedTasks: 0,
  });
}

async function assertProjectAndCascadeIsolation(
  ownerKey: OwnerKey,
  outsiderKey: OutsiderKey,
) {
  const accounts = (await seedAccounts()) as Accounts;
  const owner = accounts[ownerKey];
  const outsider = accounts[outsiderKey];
  const ownerCategoryRes = await api(owner.token)
    .post("/api/categories")
    .send({ name: `owner-cat-${randomUUID()}` });
  expect(ownerCategoryRes.status).toBe(201);
  const ownerCatId = idOf(ownerCategoryRes.body.category);
  const ownerProjectRes = await api(owner.token)
    .post("/api/projects")
    .send({ name: `owner-project-${randomUUID()}` });
  expect(ownerProjectRes.status).toBe(201);
  const ownerProjectId = idOf(ownerProjectRes.body.project);
  const outsiderCat = await makeCategory(outsider.id);
  const outsiderProject = await makeProject(outsider.id);

  const cleanProjectOnly = await Task.create({
    title: `clean-project-${randomUUID()}`,
    categoryId: null,
    projectId: ownerProjectId,
    status: "pending",
  });
  const cleanBoth = await Task.create({
    title: `clean-both-${randomUUID()}`,
    categoryId: ownerCatId,
    projectId: ownerProjectId,
    status: "pending",
  });
  const mixed = await Task.create({
    title: `mixed-project-${randomUUID()}`,
    categoryId: outsiderCat,
    projectId: ownerProjectId,
    status: "pending",
  });
  const mixedCategoryOwned = await Task.create({
    title: `mixed-category-${randomUUID()}`,
    categoryId: ownerCatId,
    projectId: outsiderProject,
    status: "pending",
  });

  const projects = await api(owner.token).get("/api/projects");
  expect(projects.status).toBe(200);
  const ownerProject = (projects.body as Array<Record<string, unknown>>).find(
    (project) => idOf(project) === ownerProjectId,
  );
  expect(ownerProject).toMatchObject({
    summary: expect.objectContaining({
      totalTasks: 2,
      pendingTasks: 2,
      canComplete: false,
    }),
  });

  const projectTasks = await api(owner.token).get(
    `/api/projects/${ownerProjectId}/tasks`,
  );
  expect(projectTasks.status).toBe(200);
  expect(
    (projectTasks.body.tasks as Array<{ title: string }>)
      .map((task) => task.title)
      .sort(),
  ).toEqual([cleanProjectOnly.title, cleanBoth.title].sort());
  expect(projectTasks.body.summary).toMatchObject({ totalTasks: 2 });

  const missingProjectId = String(oid());
  const missingProject = await api(outsider.token).get(
    `/api/projects/${missingProjectId}`,
  );
  expectSameError(
    await api(outsider.token).get(`/api/projects/${ownerProjectId}`),
    missingProject,
  );
  expectSameError(
    await api(outsider.token).get(`/api/projects/${missingProjectId}/tasks`),
    await api(owner.token).get(`/api/projects/${missingProjectId}/tasks`),
  );
  expectSameError(
    await api(outsider.token)
      .put(`/api/projects/${ownerProjectId}`)
      .send({ name: "stolen" }),
    await api(outsider.token)
      .put(`/api/projects/${missingProjectId}`)
      .send({ name: "stolen" }),
  );
  expectSameError(
    await api(outsider.token).delete(`/api/projects/${ownerProjectId}`),
    await api(outsider.token).delete(`/api/projects/${missingProjectId}`),
  );
  const missingCategory = await api(outsider.token).get(
    `/api/categories/${String(oid())}`,
  );
  expectSameError(
    await api(outsider.token).get(`/api/categories/${ownerCatId}`),
    missingCategory,
  );
  expectSameError(
    await api(outsider.token).delete(`/api/categories/${ownerCatId}`),
    await api(outsider.token).delete(`/api/categories/${String(oid())}`),
  );

  const incomplete = await api(owner.token)
    .put(`/api/projects/${ownerProjectId}`)
    .send({ status: "completed" });
  expect(incomplete.status).toBeGreaterThanOrEqual(400);
  expect(incomplete.status).toBeLessThan(500);

  for (const task of [cleanProjectOnly, cleanBoth]) {
    const start = await api(owner.token).put(`/api/tasks/${task._id}/start`);
    expect(start.status).toBe(200);
    const finish = await api(owner.token).put(`/api/tasks/${task._id}/finish`);
    expect(finish.status).toBe(200);
  }
  const completed = await api(owner.token)
    .put(`/api/projects/${ownerProjectId}`)
    .send({ status: "completed" });
  expect(completed.status).toBe(200);
  expect(completed.body.project.status).toBe("completed");

  const completedProjectTitle = `blocked-completed-${randomUUID()}`;
  const blockedCreate = await api(owner.token).post("/api/tasks").send({
    title: completedProjectTitle,
    projectId: ownerProjectId,
  });
  expect(blockedCreate.status).toBeGreaterThanOrEqual(400);
  expect(blockedCreate.status).toBeLessThan(500);
  expect(await Task.countDocuments({ title: completedProjectTitle })).toBe(0);

  const blockedProjectDelete = await api(owner.token).delete(
    `/api/projects/${ownerProjectId}`,
  );
  expect(blockedProjectDelete.status).toBeGreaterThanOrEqual(400);
  expect(blockedProjectDelete.status).toBeLessThan(500);
  expect(await Project.exists({ _id: ownerProjectId })).not.toBeNull();
  expect(String((await Task.findById(mixed._id))?.projectId)).toBe(
    ownerProjectId,
  );

  const blockedCategoryDelete = await api(owner.token).delete(
    `/api/categories/${ownerCatId}`,
  );
  expect(blockedCategoryDelete.status).toBeGreaterThanOrEqual(400);
  expect(blockedCategoryDelete.status).toBeLessThan(500);
  expect(await Category.exists({ _id: ownerCatId })).not.toBeNull();
  expect(
    String((await Task.findById(mixedCategoryOwned._id))?.categoryId),
  ).toBe(String(ownerCatId));

  const tempCategoryRes = await api(owner.token)
    .post("/api/categories")
    .send({ name: `temp-cat-${randomUUID()}` });
  expect(tempCategoryRes.status).toBe(201);
  const tempCategoryId = idOf(tempCategoryRes.body.category);
  const tempCategoryTask = await Task.create({
    title: `temp-cat-task-${randomUUID()}`,
    categoryId: tempCategoryId,
    projectId: null,
    status: "pending",
  });
  const categoryDelete = await api(owner.token).delete(
    `/api/categories/${tempCategoryId}`,
  );
  expect(categoryDelete.status).toBe(200);
  const uncategorized = await Category.findOne({
    userId: owner.id,
    name: "Uncategorized",
  });
  expect(uncategorized).not.toBeNull();
  expect(String((await Task.findById(tempCategoryTask._id))?.categoryId)).toBe(
    String(uncategorized?._id),
  );

  const tempProjectRes = await api(owner.token)
    .post("/api/projects")
    .send({ name: `temp-proj-${randomUUID()}` });
  expect(tempProjectRes.status).toBe(201);
  const tempProjectId = idOf(tempProjectRes.body.project);
  const tempProjectTask = await Task.create({
    title: `temp-proj-task-${randomUUID()}`,
    categoryId: null,
    projectId: tempProjectId,
    status: "pending",
  });
  const projectDelete = await api(owner.token).delete(
    `/api/projects/${tempProjectId}`,
  );
  expect(projectDelete.status).toBe(200);
  expect((await Task.findById(tempProjectTask._id))?.projectId).toBeNull();
}

async function assertWriteIsolation(
  ownerKey: OwnerKey,
  outsiderKey: OutsiderKey,
) {
  const accounts = (await seedAccounts()) as Accounts;
  const owner = accounts[ownerKey];
  const outsider = accounts[outsiderKey];
  const ownerDoc = await User.findById(owner.id);
  const outsiderDoc = await User.findById(outsider.id);
  expect(ownerDoc).not.toBeNull();
  expect(outsiderDoc).not.toBeNull();

  const ownerCategoryRes = await api(owner.token)
    .post("/api/categories")
    .send({ name: `write-cat-${randomUUID()}` });
  expect(ownerCategoryRes.status).toBe(201);
  const ownerCategoryId = idOf(ownerCategoryRes.body.category);
  const ownerProjectRes = await api(owner.token)
    .post("/api/projects")
    .send({ name: `write-proj-${randomUUID()}` });
  expect(ownerProjectRes.status).toBe(201);
  const ownerProjectId = idOf(ownerProjectRes.body.project);
  const outsiderCategoryId = await makeCategory(outsider.id);
  const outsiderProjectId = await makeProject(outsider.id);
  const completedProjectId = await makeProject(
    owner.id,
    undefined,
    "completed",
  );

  const ownerTaskRes = await api(owner.token)
    .post("/api/tasks")
    .send({
      title: `owner-task-${randomUUID()}`,
      categoryId: ownerCategoryId,
      projectId: ownerProjectId,
    });
  expect(ownerTaskRes.status).toBe(201);
  const ownerTaskId = idOf(ownerTaskRes.body.task);
  const originalTitle = ownerTaskRes.body.task.title as string;
  await Task.updateOne({ _id: ownerTaskId }, { $set: { status: "pending" } });

  const missingCategoryId = String(oid());
  const missingProjectId = String(oid());
  for (const [actor, body, missingBody] of [
    [
      outsider,
      { title: `foreign-cat-${randomUUID()}`, categoryId: ownerCategoryId },
      { title: `foreign-cat-${randomUUID()}`, categoryId: missingCategoryId },
    ],
    [
      outsider,
      { title: `foreign-proj-${randomUUID()}`, projectId: ownerProjectId },
      { title: `foreign-proj-${randomUUID()}`, projectId: missingProjectId },
    ],
    [
      outsider,
      {
        title: `foreign-both-${randomUUID()}`,
        categoryId: ownerCategoryId,
        projectId: outsiderProjectId,
      },
      {
        title: `foreign-both-${randomUUID()}`,
        categoryId: missingCategoryId,
        projectId: outsiderProjectId,
      },
    ],
  ] as const) {
    const foreign = await api(actor.token).post("/api/tasks").send(body);
    const missing = await api(actor.token).post("/api/tasks").send(missingBody);
    expectSameError(foreign, missing);
  }
  const completedProjectTitle = `ocomplete-${randomUUID()}`;
  const completedProjectCreate = await api(owner.token)
    .post("/api/tasks")
    .send({ title: completedProjectTitle, projectId: completedProjectId });
  expect(completedProjectCreate.status).toBeGreaterThanOrEqual(400);
  expect(completedProjectCreate.status).toBeLessThan(500);
  const blockedTitles = [
    ...(await Task.find({ title: /foreign-|ocomplete-/ }).lean()),
  ];
  expect(blockedTitles).toEqual([]);

  const defaultTitle = `default-task-${randomUUID()}`;
  const defaultTask = await api(owner.token)
    .post("/api/tasks")
    .send({ title: defaultTitle });
  expect(defaultTask.status).toBe(201);
  const ownUncategorized = await Category.findOne({
    userId: owner.id,
    name: "Uncategorized",
  });
  expect(idOf(defaultTask.body.task.categoryId)).toBe(
    String(ownUncategorized?._id),
  );

  const missingTaskId = String(oid());
  expectSameError(
    await api(outsider.token)
      .put(`/api/tasks/${ownerTaskId}`)
      .send({ title: "stolen" }),
    await api(outsider.token)
      .put(`/api/tasks/${missingTaskId}`)
      .send({ title: "stolen" }),
  );
  expect((await Task.findById(ownerTaskId))?.title).toBe(originalTitle);

  for (const [body, missingBody] of [
    [{ categoryId: outsiderCategoryId }, { categoryId: missingCategoryId }],
    [{ projectId: outsiderProjectId }, { projectId: missingProjectId }],
  ] as const) {
    expectSameError(
      await api(owner.token).put(`/api/tasks/${ownerTaskId}`).send(body),
      await api(owner.token).put(`/api/tasks/${ownerTaskId}`).send(missingBody),
    );
  }
  const unchangedTask = await Task.findById(ownerTaskId);
  expect(String(unchangedTask?.categoryId)).toBe(ownerCategoryId);
  expect(String(unchangedTask?.projectId)).toBe(ownerProjectId);

  const clearProject = await api(owner.token)
    .put(`/api/tasks/${ownerTaskId}`)
    .send({ projectId: null });
  expect(clearProject.status).toBe(200);
  expect((await Task.findById(ownerTaskId))?.projectId).toBeNull();
  const restoreProject = await api(owner.token)
    .put(`/api/tasks/${ownerTaskId}`)
    .send({ projectId: ownerProjectId });
  expect(restoreProject.status).toBe(200);
  expect(String((await Task.findById(ownerTaskId))?.projectId)).toBe(
    ownerProjectId,
  );

  expect((await Task.findById(ownerTaskId))?.status).toBe("pending");
  expectSameError(
    await api(outsider.token).put(`/api/tasks/${ownerTaskId}/start`),
    await api(outsider.token).put(`/api/tasks/${missingTaskId}/start`),
  );
  expect((await Task.findById(ownerTaskId))?.status).toBe("pending");
  const started = await api(owner.token).put(`/api/tasks/${ownerTaskId}/start`);
  expect(started.status).toBe(200);
  expect(started.body.task.status).toBe("in-progress");
  expectSameError(
    await api(outsider.token).put(`/api/tasks/${ownerTaskId}/finish`),
    await api(outsider.token).put(`/api/tasks/${missingTaskId}/finish`),
  );
  expect((await Task.findById(ownerTaskId))?.status).toBe("in-progress");
  const finished = await api(owner.token).put(
    `/api/tasks/${ownerTaskId}/finish`,
  );
  expect(finished.status).toBe(200);
  expect(finished.body.task.status).toBe("completed");

  const secondTaskRes = await api(owner.token)
    .post("/api/tasks")
    .send({ title: `give-up-task-${randomUUID()}` });
  expect(secondTaskRes.status).toBe(201);
  const secondTaskId = idOf(secondTaskRes.body.task);
  await Task.updateOne({ _id: secondTaskId }, { $set: { status: "pending" } });
  expect((await Task.findById(secondTaskId))?.status).toBe("pending");
  expect(
    (await api(owner.token).put(`/api/tasks/${secondTaskId}/start`)).status,
  ).toBe(200);
  const givenUp = await api(owner.token).put(
    `/api/tasks/${secondTaskId}/give-up`,
  );
  expect(givenUp.status).toBe(200);
  expect(givenUp.body.task.status).toBe("given-up");

  expectSameError(
    await api(outsider.token).delete(`/api/tasks/${ownerTaskId}`),
    await api(outsider.token).delete(`/api/tasks/${missingTaskId}`),
  );
  expect(await Task.exists({ _id: ownerTaskId })).not.toBeNull();
  const deleted = await api(owner.token).delete(`/api/tasks/${ownerTaskId}`);
  expect(deleted.status).toBe(200);
  expect(await Task.exists({ _id: ownerTaskId })).toBeNull();

  const ownerContext = { user: ownerDoc!, requestId: randomUUID() };
  const outsiderContext = { user: outsiderDoc!, requestId: randomUUID() };
  const bulkTaskTitle = `bulk-task-${randomUUID()}`;
  const ownerBatch = workspaceBatchSchema.parse({
    idempotencyKey: randomUUID(),
    commands: [
      {
        key: "project",
        action: "project.create",
        data: { name: `bulk-project-${randomUUID()}` },
      },
      {
        key: "category",
        action: "category.create",
        data: { name: `bulk-category-${randomUUID()}` },
      },
      {
        key: "task",
        action: "task.create",
        data: {
          title: bulkTaskTitle,
          projectId: "$project",
          categoryId: "$category",
        },
      },
    ],
  });
  const ownerBulk = await workspaceCommandService.execute(
    ownerBatch,
    ownerContext,
  );
  expect(ownerBulk.outcome).toBe("succeeded");
  expect(ownerBulk.results).toHaveLength(3);
  const bulkTaskId = String(ownerBulk.results[2]?.resource?.id);
  expect(await Task.findById(bulkTaskId)).not.toBeNull();

  const compareBulkTarget = async (
    command: (target: string) => Record<string, unknown>,
  ) => {
    const foreign = await workspaceCommandService.execute(
      workspaceBatchSchema.parse({
        idempotencyKey: randomUUID(),
        commands: [command(bulkTaskId)],
      }),
      outsiderContext,
    );
    const missing = await workspaceCommandService.execute(
      workspaceBatchSchema.parse({
        idempotencyKey: randomUUID(),
        commands: [command(missingTaskId)],
      }),
      outsiderContext,
    );
    expect(foreign.outcome).toBe("partial");
    expect(missing.outcome).toBe("partial");
    expect(foreign.failed?.code).toBe(missing.failed?.code);
  };
  await compareBulkTarget((target) => ({
    key: "update",
    action: "task.update",
    id: target,
    changes: { title: "bulk stolen" },
  }));
  await compareBulkTarget((target) => ({
    key: "delete",
    action: "task.delete",
    id: target,
  }));
  expect((await Task.findById(bulkTaskId))?.title).toBe(bulkTaskTitle);

  const foreignCreateTitle = `bulk-foreign-create-${randomUUID()}`;
  const missingCreateTitle = `bulk-missing-create-${randomUUID()}`;
  const foreignBulkCreate = await workspaceCommandService.execute(
    workspaceBatchSchema.parse({
      idempotencyKey: randomUUID(),
      commands: [
        {
          key: "create",
          action: "task.create",
          data: { title: foreignCreateTitle, categoryId: ownerCategoryId },
        },
      ],
    }),
    outsiderContext,
  );
  const missingBulkCreate = await workspaceCommandService.execute(
    workspaceBatchSchema.parse({
      idempotencyKey: randomUUID(),
      commands: [
        {
          key: "create",
          action: "task.create",
          data: { title: missingCreateTitle, categoryId: missingCategoryId },
        },
      ],
    }),
    outsiderContext,
  );
  expect(foreignBulkCreate.outcome).toBe("partial");
  expect(missingBulkCreate.outcome).toBe("partial");
  expect(foreignBulkCreate.failed?.code).toBe(missingBulkCreate.failed?.code);
  expect(
    await Task.countDocuments({
      title: { $in: [foreignCreateTitle, missingCreateTitle] },
    }),
  ).toBe(0);
}

async function assertOwnershipCounts(
  ownerKey: OwnerKey,
  otherKey: OutsiderKey,
) {
  const accounts = (await seedAccounts()) as Accounts;
  const owner = accounts[ownerKey];
  const other = accounts[otherKey];
  await seedOwnershipFixture(owner.id, other.id, { foreignTask: false });

  const tasksModule = (await import("../src/modules/tasks/index.js")) as Record<
    string,
    unknown
  >;
  const projectsModule =
    (await import("../src/modules/projects/index.js")) as Record<
      string,
      unknown
    >;
  const categoriesModule =
    (await import("../src/modules/categories/index.js")) as Record<
      string,
      unknown
    >;
  const countOwnedTasks = tasksModule.countOwnedTasks as
    ((ownerId: string) => Promise<number>) | undefined;
  const countOwnedProjects = projectsModule.countOwnedProjects as
    ((ownerId: string) => Promise<number>) | undefined;
  const countOwnedCategories = categoriesModule.countOwnedCategories as
    ((ownerId: string) => Promise<number>) | undefined;
  expect(countOwnedTasks).toBeTypeOf("function");
  expect(countOwnedProjects).toBeTypeOf("function");
  expect(countOwnedCategories).toBeTypeOf("function");
  if (!countOwnedTasks || !countOwnedProjects || !countOwnedCategories) return;

  expect(await countOwnedTasks(owner.id)).toBe(3);
  expect(await countOwnedTasks(other.id)).toBe(0);
  const unrelatedKeys = (["admin", "peer", "user", "other"] as const).filter(
    (key) => accounts[key].id !== owner.id && accounts[key].id !== other.id,
  );
  for (const key of unrelatedKeys) {
    expect(await countOwnedTasks(accounts[key].id)).toBe(0);
  }
  expect(await countOwnedProjects(owner.id)).toBe(1);
  expect(await countOwnedProjects(other.id)).toBe(1);
  expect(await countOwnedCategories(owner.id)).toBe(
    await Category.countDocuments({ userId: owner.id }),
  );
  expect(await countOwnedCategories(other.id)).toBe(
    await Category.countDocuments({ userId: other.id }),
  );
  expect(await countOwnedCategories(owner.id)).toBeLessThan(
    await Category.countDocuments({ userId: { $in: [owner.id, other.id] } }),
  );
}

describe.skipIf(!hasChatTestMongo())("admin personal ownership", () => {
  beforeAll(async () => {
    await setupAdminDb();
    await Promise.all([
      Task.init(),
      Category.init(),
      Project.init(),
      Stat.init(),
      McpWriteReceipt.init(),
    ]);
  });

  afterAll(async () => {
    await teardownAdminDb();
  });

  it("isolates user-owned lists, search, calendar, nested reads, details and stats from admins and users", async () => {
    await assertReadIsolation("user", ["admin", "other"]);
  });

  it("isolates admin-owned lists, search, calendar, nested reads, details and stats from admins and users", async () => {
    await assertReadIsolation("admin", ["user", "peer"]);
  });

  it("keeps project summaries, completion and cascades owner scoped for a USER owner", async () => {
    await assertProjectAndCascadeIsolation("user", "admin");
  });

  it("keeps project summaries, completion and cascades owner scoped for an ADMIN owner", async () => {
    await assertProjectAndCascadeIsolation("admin", "user");
  });

  it("enforces create, update, move, lifecycle, bulk and delete ownership for a USER owner", async () => {
    await assertWriteIsolation("user", "admin");
  });

  it("enforces create, update, move, lifecycle, bulk and delete ownership for an ADMIN owner", async () => {
    await assertWriteIsolation("admin", "user");
  });

  it("exports owner counts once per task/project/category for a USER owner", async () => {
    await assertOwnershipCounts("user", "other");
  });

  it("exports owner counts once per task/project/category for an ADMIN owner", async () => {
    await assertOwnershipCounts("admin", "user");
  });

  it("creates all four defaults once for a user named Admin and never resurrects deleted categories on later saves", async () => {
    const email = `admin-name-${randomUUID()}@example.test`;
    const registered = await request(app).post("/api/auth/register").send({
      email,
      password: "password123",
      name: "Admin",
      dob: "1990-01-01",
      nationality: "Vietnam",
    });
    expect(registered.status).toBe(201);
    const token = registered.body.token as string;
    const userId = String(registered.body.user._id ?? registered.body.user.id);

    const initial = await api(token).get("/api/categories");
    expect(initial.status).toBe(200);
    const initialNames = (initial.body as Array<{ name: string }>)
      .map((category) => category.name)
      .sort();
    expect(initialNames).toEqual([
      "Health",
      "Personal",
      "Uncategorized",
      "Work",
    ]);
    expect(new Set(initialNames).size).toBe(4);

    const health = (initial.body as Array<{ _id: string; name: string }>).find(
      (category) => category.name === "Health",
    );
    const deleted = await api(token).delete(`/api/categories/${idOf(health)}`);
    expect(deleted.status).toBe(200);
    const afterDelete = await api(token).get("/api/categories");
    expect(
      (afterDelete.body as Array<{ name: string }>)
        .map((category) => category.name)
        .sort(),
    ).toEqual(["Personal", "Uncategorized", "Work"]);

    const userDoc = await User.findById(userId);
    expect(userDoc).not.toBeNull();
    userDoc!.name = "Admin";
    userDoc!.nationality = "Vietnam";
    await userDoc!.save();
    await userDoc!.save();

    const afterSaves = await api(token).get("/api/categories");
    expect(
      (afterSaves.body as Array<{ name: string }>)
        .map((category) => category.name)
        .sort(),
    ).toEqual(["Personal", "Uncategorized", "Work"]);
    expect(await Category.countDocuments({ userId, name: "Health" })).toBe(0);
  });
});
