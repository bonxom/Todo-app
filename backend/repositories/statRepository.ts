import { Temporal } from "@js-temporal/polyfill";
import { dayRange } from "../src/shared/utils/dateTime.js";
import type { Types } from "mongoose";
import Task from "../models/Task.js";
import Category from "../src/modules/categories/category.model.js";
import Project from "../src/modules/projects/project.model.js";
import type { IUserDocument } from "../src/modules/users/index.js";
import type { ITask } from "../types/ITask.js";
import {
  ACTIVE_STATUSES,
  FINISHED_STATUSES,
} from "../src/shared/constants/taskStatus.js";

interface StatGroup {
  _id: {
    status: ITask["status"];
    day: string | null;
    categoryId: Types.ObjectId | null;
  };
  count: number;
  overdue: number;
  high: number;
  tomorrow: number;
  noDeadline: number;
  stale: number;
  categoryName?: string;
}

async function scope(user: IUserDocument) {
  if (user.role === "ADMIN") return {};
  const categories = await Category.distinct("_id", { userId: user._id });
  const projects = await Project.distinct("_id", { userId: user._id });
  return {
    $or: [
      { categoryId: { $in: categories } },
      { projectId: { $in: projects } },
    ],
  };
}
const eventDate = (field: string) => ({
  $ifNull: [field, "$updatedAt", "$createdAt"],
});
const completedDate = eventDate("$completedAt");
const active = { $in: ["$status", ACTIVE_STATUSES] };
const finished = { $in: ["$status", FINISHED_STATUSES] };

export const statRepository = {
  async groups(user: IUserDocument, timeZone: string, now: Date) {
    const tomorrow = dayRange(
      Temporal.Instant.fromEpochMilliseconds(now.getTime())
        .toZonedDateTimeISO(timeZone)
        .toPlainDate()
        .add({ days: 1 }),
      timeZone,
    );
    const weekAgo = new Date(now.getTime() - 7 * 86400000);
    return Task.aggregate<StatGroup>([
      { $match: await scope(user) },
      {
        $group: {
          _id: {
            status: "$status",
            categoryId: { $cond: [finished, "$categoryId", null] },
            day: {
              $cond: [
                finished,
                {
                  $dateToString: {
                    format: "%Y-%m-%d",
                    timezone: timeZone,
                    date: {
                      $cond: [
                        { $eq: ["$status", "completed"] },
                        completedDate,
                        eventDate("$givenUpAt"),
                      ],
                    },
                  },
                },
                null,
              ],
            },
          },
          count: { $sum: 1 },
          overdue: {
            $sum: {
              $cond: [
                {
                  $and: [
                    active,
                    { $eq: [{ $type: "$dueDate" }, "date"] },
                    { $lt: ["$dueDate", now] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          tomorrow: {
            $sum: {
              $cond: [
                {
                  $and: [
                    active,
                    { $gte: ["$dueDate", tomorrow.$gte] },
                    { $lt: ["$dueDate", tomorrow.$lt] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          noDeadline: {
            $sum: {
              $cond: [
                {
                  $and: [
                    active,
                    { $eq: [{ $ifNull: ["$dueDate", null] }, null] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          stale: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "in-progress"] },
                    { $lte: ["$updatedAt", weekAgo] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          high: {
            $sum: {
              $cond: [{ $and: [active, { $eq: ["$priority", "High"] }] }, 1, 0],
            },
          },
        },
      },
      {
        $lookup: {
          from: Category.collection.name,
          localField: "_id.categoryId",
          foreignField: "_id",
          as: "category",
        },
      },
      {
        $project: {
          count: 1,
          overdue: 1,
          high: 1,
          tomorrow: 1,
          noDeadline: 1,
          stale: 1,
          categoryName: { $first: "$category.name" },
        },
      },
    ]);
  },
  async completed(user: IUserDocument, range: { $gte: Date; $lt: Date }) {
    return Task.find({
      ...(await scope(user)),
      status: "completed",
      $expr: {
        $and: [
          { $gte: [completedDate, range.$gte] },
          { $lt: [completedDate, range.$lt] },
        ],
      },
    })
      .populate({ path: "categoryId", select: "name", ordered: true })
      .populate({ path: "projectId", select: "name", ordered: true });
  },
};
