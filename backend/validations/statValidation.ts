import { timeZoneSchema } from "../src/shared/validations/commonValidation.js";
import { z } from "zod";
import { DATE_KEY_PATTERN } from "../src/shared/constants/datePatterns.js";

export const statsQuerySchema = z.object({ timeZone: timeZoneSchema });
export const completedTasksQuerySchema = statsQuerySchema.extend({
  date: z
    .string()
    .regex(DATE_KEY_PATTERN, "A valid date in YYYY-MM-DD format is required"),
});
