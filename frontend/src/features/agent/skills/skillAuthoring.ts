import { z } from "zod";
export const draftSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  instructions: z.string().trim().min(1).max(10000),
  revision: z.string().optional(),
});
