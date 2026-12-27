import type { ChatCompletionFunctionTool } from "openai/resources/chat/completions.js";
import { z } from "zod";

const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

const unitIndex = z.number().int().positive().max(MAX_SAFE_INTEGER);
const cursorSchema = z.strictObject({
  unit: unitIndex,
  offset: z.number().int().min(0).max(MAX_SAFE_INTEGER),
});
const searchCursorSchema = z.strictObject({
  unit: unitIndex,
  offset: z.literal(0),
});

export const readArgs = z
  .strictObject({
    attachmentId: z.uuid(),
    start: unitIndex.optional(),
    end: unitIndex.optional(),
    cursor: cursorSchema.optional(),
  })
  .refine(
    (args) =>
      args.start === undefined ||
      args.end === undefined ||
      args.start <= args.end,
    { message: "start must not exceed end", path: ["end"] },
  )
  .refine(
    (args) =>
      !args.cursor ||
      (args.cursor.unit >= (args.start ?? 1) &&
        (args.end === undefined || args.cursor.unit <= args.end)),
    { message: "cursor must fall within the selected range", path: ["cursor"] },
  );

export const searchArgs = z.strictObject({
  attachmentId: z.uuid(),
  query: z
    .string()
    .trim()
    .min(1)
    .refine((value) => Array.from(value).length <= 200, {
      message: "query must be at most 200 code points",
    })
    .refine((value) => !/[\r\n\u2028\u2029]/.test(value), {
      message: "query must be single-line",
    }),
  cursor: searchCursorSchema.optional(),
});

export const documentTools: ChatCompletionFunctionTool[] = [
  {
    type: "function",
    function: {
      name: "read_attachment",
      description:
        "Read a document attached to this conversation (TXT, Markdown, CSV or text-bearing PDF) by inclusive 1-based line, record or page range. Use attachmentId from attached file metadata (current or earlier turns). Returns bounded windows with a cursor to continue.",
      parameters: {
        type: "object",
        properties: {
          attachmentId: {
            type: "string",
            format: "uuid",
            description:
              "The UUID attachmentId of an attached document in this conversation.",
          },
          start: {
            type: "integer",
            minimum: 1,
            maximum: MAX_SAFE_INTEGER,
            description:
              "First 1-based line, record or page to read. Defaults to 1.",
          },
          end: {
            type: "integer",
            minimum: 1,
            maximum: MAX_SAFE_INTEGER,
            description:
              "Last 1-based line, record or page to read (inclusive). Defaults to the end of the document.",
          },
          cursor: {
            type: "object",
            properties: {
              unit: {
                type: "integer",
                minimum: 1,
                maximum: MAX_SAFE_INTEGER,
                description: "1-based unit to resume from.",
              },
              offset: {
                type: "integer",
                minimum: 0,
                maximum: MAX_SAFE_INTEGER,
                description:
                  "Zero-based Unicode code-point offset within the unit.",
              },
            },
            required: ["unit", "offset"],
            additionalProperties: false,
            description:
              "Next cursor from a previous read_attachment window within the same range.",
          },
        },
        required: ["attachmentId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_attachment",
      description:
        "Search a document attached to this conversation (TXT, Markdown, CSV or text-bearing PDF) for a literal, case-insensitive, accent-sensitive query. Returns up to 20 matches per call with unit locations and a cursor to continue scanning.",
      parameters: {
        type: "object",
        properties: {
          attachmentId: {
            type: "string",
            format: "uuid",
            description:
              "The UUID attachmentId of an attached document in this conversation.",
          },
          query: {
            type: "string",
            minLength: 1,
            maxLength: 200,
            description:
              "Literal single-line search text, 1 to 200 characters.",
          },
          cursor: {
            type: "object",
            properties: {
              unit: {
                type: "integer",
                minimum: 1,
                maximum: MAX_SAFE_INTEGER,
                description: "1-based unit to resume scanning from.",
              },
              offset: {
                type: "integer",
                minimum: 0,
                maximum: 0,
                description: "Always 0 for search cursors.",
              },
            },
            required: ["unit", "offset"],
            additionalProperties: false,
            description:
              "Next cursor from a previous search_attachment window.",
          },
        },
        required: ["attachmentId", "query"],
        additionalProperties: false,
      },
    },
  },
];
