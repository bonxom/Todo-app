import { z } from "zod";
export const draftSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  instructions: z.string().trim().min(1).max(10000),
  draftId: z.string().uuid().optional(),
  draftRevision: z.number().int().positive().optional(),
  expiresAt: z.string().optional(),
  enabled: z.boolean().optional(),
  revision: z.string().optional(),
});
