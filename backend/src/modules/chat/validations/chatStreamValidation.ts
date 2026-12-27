import { pageContextSchema, pageContextOf } from "./pageContext.js";
import { skillContextSchema } from "../../skills/index.js";
import { z } from "zod";
import { normalizeTimeZone } from "../utils/agentTimeContext.js";
import { interactionSelectionSchema } from "./aiValidation.js";

export const startChatTurnParamsSchema = z.object({
  conversationId: z.uuid(),
});

export const startChatTurnBodySchema = z
  .object({
    pageContext: pageContextSchema.optional(),
    skillContext: skillContextSchema.optional(),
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
  })
  .refine(
    (body) => !(body.pageContext && body.skillContext),
    "Only one context may be attached",
  )
  .transform(({ skillContext, ...body }) =>
    skillContext
      ? { ...body, pageContext: pageContextOf({ skillContext }) }
      : body,
  );

export type StartChatTurnBody = z.infer<typeof startChatTurnBodySchema>;

export const chatTurnParamsSchema = z.object({
  conversationId: z.uuid(),
  turnId: z.string().min(1),
});

export const chatEventsParamsSchema = z.object({
  conversationId: z.uuid(),
  turnId: z.string().min(1),
});

export const cancelChatTurnParamsSchema = z.object({
  conversationId: z.uuid(),
  turnId: z.string().min(1),
});

export const retryChatTurnBodySchema = z.object({
  requestId: z.uuid(),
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
});

export type RetryChatTurnBody = z.infer<typeof retryChatTurnBodySchema>;

export const editChatTurnBodySchema = z.object({
  requestId: z.uuid(),
  userInput: z
    .string()
    .min(1)
    .max(2000)
    .refine((value) => Boolean(value.trim()), "A text message is required"),
  mode: z.enum(["auto", "ask"]).optional(),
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
});

export type EditChatTurnBody = z.infer<typeof editChatTurnBodySchema>;
