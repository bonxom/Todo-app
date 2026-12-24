import { z } from "zod";
import {
  categoryDtoSchema,
  type CategoryDto,
} from "../../src/modules/categories/index.js";
import { pageInfo } from "./common.js";

export { categoryDtoSchema, type CategoryDto };

export const categoryPageOutputSchema = z.strictObject({
  pageInfo,
  data: z.array(categoryDtoSchema),
});

export { listPageInputSchema, type ListPageInput } from "./common.js";
