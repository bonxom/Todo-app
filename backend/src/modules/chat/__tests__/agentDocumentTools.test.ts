import type { ChatCompletionFunctionTool } from "openai/resources/chat/completions.js";
import { describe, expect, it } from "vitest";
import {
  documentTools,
  readArgs,
  searchArgs,
} from "../agent/services/agentDocumentTools.js";

const attachmentId = "74d41021-c164-4250-b262-3d93dba7ebcf";

type ArgsSchema = Pick<typeof readArgs, "safeParse">;
type FunctionTool = ChatCompletionFunctionTool;
type PropertiesMap = Record<string, unknown>;
type ToolSchema = {
  type: string;
  additionalProperties: boolean;
  properties: PropertiesMap;
  required?: string[];
};

function propertyKeys(value: unknown): string[] {
  if (!value || typeof value !== "object" || !("properties" in value)) {
    return [];
  }
  const properties = value.properties;
  return properties && typeof properties === "object"
    ? Object.keys(properties).sort()
    : [];
}

function requiredKeysOf(value: unknown): string[] {
  if (!value || typeof value !== "object" || !("required" in value)) {
    return [];
  }
  const required = value.required;
  return Array.isArray(required)
    ? required.filter((key): key is string => typeof key === "string").sort()
    : [];
}

function expectRejected(schema: ArgsSchema, values: unknown[]) {
  for (const value of values) {
    expect(schema.safeParse(value).success).toBe(false);
  }
}

function requiredKeys(
  schema: ArgsSchema,
  complete: Record<string, unknown>,
): string[] {
  return Object.keys(complete)
    .filter((key) => {
      const withoutKey = Object.fromEntries(
        Object.entries(complete).filter(([candidate]) => candidate !== key),
      );
      return !schema.safeParse(withoutKey).success;
    })
    .sort();
}

function toolByName(tools: FunctionTool[], name: string): FunctionTool {
  const tool = tools.find(
    (entry) => entry.type === "function" && entry.function.name === name,
  );
  if (!tool) throw new Error(`Missing document tool ${name}`);
  return tool;
}

describe("agentDocumentTools schemas", () => {
  it("parses strict read and search arguments with real UUIDs", () => {
    expect(readArgs.safeParse({ attachmentId }).success).toBe(true);
    expect(
      readArgs.safeParse({
        attachmentId,
        start: 2,
        end: 4,
        cursor: { unit: 3, offset: 0 },
      }).success,
    ).toBe(true);
    expect(
      readArgs.safeParse({
        attachmentId,
        start: 2,
        end: 4,
        cursor: { unit: 2, offset: 5 },
      }).success,
    ).toBe(true);
    expect(
      readArgs.safeParse({
        attachmentId,
        start: 3,
        end: 3,
      }).success,
    ).toBe(true);
    expect(searchArgs.parse({ attachmentId, query: "  hạn  " })).toMatchObject({
      query: "hạn",
    });
    expect(
      searchArgs.safeParse({
        attachmentId,
        query: "deadline",
        cursor: { unit: 2, offset: 0 },
      }).success,
    ).toBe(true);
  });

  it("rejects unknown fields, injected identity and storage selectors", () => {
    const baseRead = { attachmentId };
    const baseSearch = { attachmentId, query: "deadline" };

    for (const extra of [
      { userId: "other" },
      { conversationId: "other-conversation" },
      { objectKey: "private-key" },
      { bucketKey: "private-key" },
      { path: "/tmp/file" },
      { url: "https://example.test/file" },
      { name: "override.txt" },
      { mimeType: "text/plain" },
      { offset: 0 },
    ]) {
      expect(readArgs.safeParse({ ...baseRead, ...extra }).success).toBe(false);
      expect(searchArgs.safeParse({ ...baseSearch, ...extra }).success).toBe(
        false,
      );
    }
  });

  it("rejects mixed and legacy selectors", () => {
    for (const legacy of [
      { pages: [1, 2] },
      { startLine: 1 },
      { startLine: 1, endLine: 2 },
      { row: 1 },
      { startChunk: 0 },
      { maxChunks: 3 },
      { query: "deadline" },
    ]) {
      expect(readArgs.safeParse({ attachmentId, ...legacy }).success).toBe(
        false,
      );
    }
    for (const legacy of [
      { start: 1 },
      { end: 2 },
      { pages: [1, 2] },
      { startLine: 1 },
      { row: 1 },
    ]) {
      expect(
        searchArgs.safeParse({ attachmentId, query: "deadline", ...legacy })
          .success,
      ).toBe(false);
    }
    expect(readArgs.safeParse({ attachmentId: "not-a-uuid" }).success).toBe(
      false,
    );
    expect(readArgs.safeParse({ attachmentId, start: 4, end: 2 }).success).toBe(
      false,
    );
    expect(
      readArgs.safeParse({
        attachmentId,
        cursor: { unit: 2, offset: 0 },
      }).success,
    ).toBe(true);
    expect(
      readArgs.safeParse({
        attachmentId,
        start: 5,
        cursor: { unit: 4, offset: 0 },
      }).success,
    ).toBe(false);
    expect(
      readArgs.safeParse({
        attachmentId,
        end: 3,
        cursor: { unit: 4, offset: 0 },
      }).success,
    ).toBe(false);
  });

  it("rejects negative, zero, unsafe, fractional and malformed positions", () => {
    for (const value of [
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
      "1",
    ]) {
      expect(readArgs.safeParse({ attachmentId, start: value }).success).toBe(
        false,
      );
      expect(readArgs.safeParse({ attachmentId, end: value }).success).toBe(
        false,
      );
      expect(
        searchArgs.safeParse({
          attachmentId,
          query: "deadline",
          cursor: { unit: value, offset: 0 },
        }).success,
      ).toBe(false);
    }

    for (const offset of [
      -1,
      0.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
      "0",
    ]) {
      expect(
        readArgs.safeParse({
          attachmentId,
          cursor: { unit: 1, offset },
        }).success,
      ).toBe(false);
    }

    for (const cursor of [
      {},
      { unit: 1 },
      { offset: 0 },
      { unit: 1, offset: 0, userId: "other" },
      { unit: 1, offset: 0, objectKey: "private-key" },
    ]) {
      expect(readArgs.safeParse({ attachmentId, cursor }).success).toBe(false);
      expect(
        searchArgs.safeParse({ attachmentId, query: "deadline", cursor })
          .success,
      ).toBe(false);
    }

    expect(
      searchArgs.safeParse({
        attachmentId,
        query: "deadline",
        cursor: { unit: 1, offset: 1 },
      }).success,
    ).toBe(false);
  });

  it("validates trimmed single-line literal queries between 1 and 200 code points", () => {
    expectRejected(searchArgs, [
      { attachmentId, query: "" },
      { attachmentId, query: "   " },
      { attachmentId, query: "\n" },
      { attachmentId, query: "line one\nline two" },
      { attachmentId, query: "line one\rline two" },
      { attachmentId, query: "a".repeat(201) },
      { attachmentId, query: "😀".repeat(201) },
      { attachmentId, query: 123 },
      { attachmentId, query: null },
      { attachmentId, query: ["deadline"] },
      { attachmentId, query: { text: "deadline" } },
      { attachmentId },
    ]);

    expect(searchArgs.safeParse({ attachmentId, query: ".*" }).success).toBe(
      true,
    );
    expect(
      searchArgs.safeParse({ attachmentId, query: "a".repeat(200) }).success,
    ).toBe(true);
    expect(
      searchArgs.safeParse({ attachmentId, query: "😀".repeat(200) }).success,
    ).toBe(true);
    expect(
      searchArgs.safeParse({ attachmentId, query: `${"a".repeat(200)}   ` })
        .success,
    ).toBe(true);
  });
});

describe("agentDocumentTools function schemas", () => {
  it("exports both internal OpenAI function tools with strict matching schemas", () => {
    expect(documentTools).toHaveLength(2);
    expect(documentTools.map((tool) => tool.function.name).sort()).toEqual([
      "read_attachment",
      "search_attachment",
    ]);

    const sampleValues = {
      read_attachment: {
        attachmentId,
        start: 1,
        end: 2,
        cursor: { unit: 1, offset: 0 },
      },
      search_attachment: {
        attachmentId,
        query: "deadline",
        cursor: { unit: 1, offset: 0 },
      },
    } as const;
    for (const [name, schema] of [
      ["read_attachment", readArgs],
      ["search_attachment", searchArgs],
    ] as const) {
      const tool = toolByName(documentTools, name);
      const parameters = tool.function.parameters as ToolSchema;
      expect(tool.type).toBe("function");
      expect(parameters.type).toBe("object");
      expect(parameters.additionalProperties).toBe(false);
      const propertyNames = propertyKeys(parameters);
      const complete = { ...sampleValues[name] };
      expect(Object.keys(complete).sort()).toEqual(propertyNames);
      expect(requiredKeysOf(parameters)).toEqual(
        requiredKeys(schema, complete),
      );
      expect(parameters.properties).not.toHaveProperty("userId");
      expect(parameters.properties).not.toHaveProperty("objectKey");
      expect(parameters.properties).not.toHaveProperty("url");
      expect(parameters.properties).not.toHaveProperty("path");
    }

    const readTool = toolByName(documentTools, "read_attachment");
    const readParameters = readTool.function.parameters as ToolSchema;
    expect(readParameters.required).toEqual(["attachmentId"]);
    const readProperties = readParameters.properties;
    expect(Object.keys(readProperties).sort()).toEqual([
      "attachmentId",
      "cursor",
      "end",
      "start",
    ]);
    expect(readProperties.attachmentId).toMatchObject({
      type: "string",
      format: "uuid",
    });
    for (const field of ["start", "end"]) {
      expect(readProperties[field]).toMatchObject({ type: "integer" });
    }

    const searchTool = toolByName(documentTools, "search_attachment");
    const searchParameters = searchTool.function.parameters as ToolSchema;
    expect([...(searchParameters.required ?? [])].sort()).toEqual([
      "attachmentId",
      "query",
    ]);
    const searchProperties = searchParameters.properties;
    expect(Object.keys(searchProperties).sort()).toEqual([
      "attachmentId",
      "cursor",
      "query",
    ]);
    expect(searchProperties.attachmentId).toMatchObject({
      type: "string",
      format: "uuid",
    });
    expect(searchProperties.query).toMatchObject({
      type: "string",
    });

    for (const tool of [readTool, searchTool]) {
      const cursor = (tool.function.parameters as ToolSchema).properties.cursor;
      expect(cursor).toMatchObject({
        type: "object",
        additionalProperties: false,
      });
      expect(propertyKeys(cursor)).toEqual(["offset", "unit"]);
      expect(requiredKeysOf(cursor)).toEqual(["offset", "unit"]);
      expect(cursor).toMatchObject({
        properties: {
          unit: { type: "integer" },
          offset: { type: "integer" },
        },
      });
    }
  });
});
