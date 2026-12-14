import { z } from "zod";
import { normalizeTimeZone } from "../utils/agentTimeContext.js";
export const taskOpeningSchema = {
  params: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/i) }),
  body: z.strictObject({ locale: z.enum(["en", "vi"]) }),
};
export const generateTasksSchema = z.object({
  userRequirement: z.string().min(1, "userRequirement is required").max(2000),
});

export const chatSchema = z.object({
  userInput: z.string().min(1, "userInput is required").max(2000),
});

export type GenerateTasksInput = z.infer<typeof generateTasksSchema>;
export type ChatInput = z.infer<typeof chatSchema>;

export const interactionSelectionSchema = z
  .strictObject({
    interactionId: z.uuid(),
    optionId: z.string().trim().min(1).max(100).optional(),
    customAnswer: z.string().trim().min(1).max(2000).optional(),
    cancel: z.literal(true).optional(),
  })
  .refine(
    (value) =>
      [
        Boolean(value.optionId),
        Boolean(value.customAnswer),
        Boolean(value.cancel),
      ].filter(Boolean).length === 1,
    { message: "Provide exactly one option, custom answer or cancellation" },
  );

export const conversationChatSchema = chatSchema.extend({
  userInput: z
    .string()
    .min(1)
    .max(2000)
    .refine((value) => Boolean(value.trim()), "A text message is required"),
  attachmentIds: z
    .array(z.uuid())
    .max(4)
    .refine(
      (ids) => new Set(ids).size === ids.length,
      "Attachment IDs must be unique",
    )
    .optional(),
  conversationId: z.uuid(),
  requestId: z.uuid(),
  mode: z.enum(["auto", "ask"]).default("auto"),
  intent: z.enum(["task_proposal"]).optional(),
  timeZone: z
    .string()
    .max(100)
    .refine(
      (value) => {
        try {
          normalizeTimeZone(value);
          return true;
        } catch {
          return false;
        }
      },
      { message: "Invalid IANA time zone" },
    )
    .optional(),
  selection: interactionSelectionSchema.optional(),
});
const projectIdSchema = z
  .string()
  .regex(/^[a-f0-9]{24}$/i, "Invalid project ID format");

export const conversationCreateSchema = z.object({
  conversationId: z.uuid(),
  projectId: projectIdSchema.optional(),
});
export const conversationParamsSchema = z.object({ conversationId: z.uuid() });
export const conversationQuerySchema = z.object({
  before: z.coerce.number().int().positive().optional(),
});

export const listConversationsQuerySchema = z.object({
  cursor: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
});

export const conversationContextSchema = z.strictObject({
  projectId: projectIdSchema.nullable(),
});
