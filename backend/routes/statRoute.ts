import express from "express";
import {
  getStats,
  getCompletedTasksByDate,
} from "../controllers/statController.js";
import { protect } from "../src/modules/auth/index.js";
import { validate } from "../src/shared/middlewares/validate.js";
import {
  completedTasksQuerySchema,
  statsQuerySchema,
} from "../validations/statValidation.js";

const router = express.Router();

router.get("/", protect, validate({ query: statsQuerySchema }), getStats);
router.get(
  "/completed-tasks",
  protect,
  validate({ query: completedTasksQuerySchema }),
  getCompletedTasksByDate,
);

export default router;
