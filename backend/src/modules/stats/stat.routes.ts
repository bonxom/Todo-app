import express from "express";
import { getStats, getCompletedTasksByDate } from "./stat.controller.js";
import { protect } from "../auth/index.js";
import { validate } from "../../shared/middlewares/validate.js";
import {
  completedTasksQuerySchema,
  statsQuerySchema,
} from "./stat.validation.js";

const router = express.Router();

router.get("/", protect, validate({ query: statsQuerySchema }), getStats);
router.get(
  "/completed-tasks",
  protect,
  validate({ query: completedTasksQuerySchema }),
  getCompletedTasksByDate,
);

export default router;
