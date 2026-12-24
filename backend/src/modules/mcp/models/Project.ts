import { z } from "zod";
import { projectDtoSchema, type ProjectDto } from "../../projects/index.js";
import { pageInfo } from "./common.js";

export { projectDtoSchema, type ProjectDto };

export const projectPageOutputSchema = z.strictObject({
  pageInfo,
  data: z.array(projectDtoSchema),
});

export { listPageInputSchema, type ListPageInput } from "./common.js";
