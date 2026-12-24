import { todayRange } from "../../../shared/utils/dateTime.js";
import mongoose from "mongoose";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import "../../categories/index.js";
import "../../projects/index.js";
import "../../tasks/index.js";
import Stat from "../stat.model.js";
import type { IUserDocument } from "../../users/index.js";
import { statService } from "../stat.service.js";
const Category = mongoose.model("Category");
const Project = mongoose.model("Project");
const Task = mongoose.model("Task");

const uri = process.env.ORBIT_MCP_TEST_MONGO_URI;
describe.skipIf(!uri)("task-derived statistics", () => {
  beforeAll(async () => {
    if (!uri || !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(uri))
      throw new Error("Use disposable loopback URI");
    await mongoose.connect(uri, {
      dbName: "orbit_stat_" + process.pid + "_" + Date.now(),
    });
  });
  afterAll(async () => {
    if (mongoose.connection.readyState) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });
  it("counts only active local tomorrow deadlines and stale in-progress work", async () => {
    const user = {
      _id: new mongoose.Types.ObjectId(),
      role: "USER",
    } as IUserDocument;
    const category = await Category.create({ name: "Other", userId: user._id });
    const zone = "Asia/Ho_Chi_Minh";
    const { $lt: midnight } = todayRange(zone);
    const base = {
      title: "Deadline",
      categoryId: category._id,
      dueDate: midnight,
    };
    await Task.insertMany([
      base,
      { ...base, status: "completed" },
      { ...base, dueDate: new Date(midnight.getTime() + 86400000) },
      { ...base, status: "in-progress", dueDate: null, updatedAt: new Date(0) },
    ]);
    expect(await statService.getStats(user, zone)).toMatchObject({
      tomorrowCount: 1,
      staleCount: 1,
      noDeadlineCount: 1,
    });
  });
  it("counts active tasks across pages and matches drill-down at local midnight", async () => {
    const user = {
      _id: new mongoose.Types.ObjectId(),
      role: "USER",
    } as IUserDocument;
    const category = await Category.create({ name: "Work", userId: user._id });
    const project = await Project.create({ name: "Plan", userId: user._id });
    const base = {
      title: "test",
      categoryId: category._id,
      priority: "High",
      dueDate: new Date(0),
    };
    await Task.insertMany([
      ...Array.from({ length: 11 }, () => base),
      { ...base, categoryId: null, projectId: project._id, dueDate: null },
      { ...base, categoryId: new mongoose.Types.ObjectId() },
      {
        ...base,
        status: "given-up",
        givenUpAt: new Date("2026-02-01T16:59:59Z"),
      },
      {
        ...base,
        status: "completed",
        completedAt: new Date("2026-02-01T17:00:00Z"),
      },
    ]);
    const zone = "Asia/Ho_Chi_Minh";
    const stats = await statService.getStats(user, zone);
    expect(stats).toMatchObject({
      totalTasks: 14,
      overdueCount: 11,
      noDeadlineCount: 1,
      tomorrowCount: 0,
      staleCount: 0,
      highPriorityCount: 12,
      completedTasks: 1,
      givenUpTasks: 1,
    });
    expect(stats.dailyStats).toMatchObject([
      { givenUpTasks: 1 },
      {
        date: new Date("2026-02-02T00:00:00Z"),
        completedOfEachCategory: [{ categoryName: "Work", count: 1 }],
      },
    ]);
    expect(
      await statService.getCompletedTasksByDate(user, "2026-02-02", zone),
    ).toHaveLength(1);
    expect(
      await statService.getCompletedTasksByDate(user, "2026-02-01", zone),
    ).toHaveLength(0);
    expect(await Stat.countDocuments()).toBe(0);
  });
});
