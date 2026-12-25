import { describe, expect, it, vi } from "vitest";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { createTeamsDriver } from "../drivers/teamsDriver.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function callToolJson(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; json: Record<string, unknown> }> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content;
  const first = Array.isArray(content) ? content[0] : undefined;
  const text =
    first &&
    typeof first === "object" &&
    first !== null &&
    "text" in first &&
    typeof first.text === "string"
      ? first.text
      : "";
  return { isError: result.isError === true, json: JSON.parse(text) };
}

function teamMessage(options: {
  id: string;
  messageType?: string;
  createdDateTime?: string;
  content?: string;
  contentType?: string;
  author?: string;
  mentions?: string[];
  attachments?: Array<{ name: string; contentType: string }>;
}) {
  return {
    id: options.id,
    messageType: options.messageType ?? "message",
    subject: `Subject ${options.id}`,
    from: {
      user: { displayName: options.author ?? "Alice", id: "user-alice" },
    },
    createdDateTime: options.createdDateTime ?? "2026-01-01T10:00:00Z",
    body: {
      contentType: options.contentType ?? "html",
      content: options.content ?? `<p>Body ${options.id}</p>`,
    },
    mentions: (options.mentions ?? []).map((name) => ({
      mentioned: { user: { displayName: name } },
    })),
    attachments: options.attachments ?? [],
  };
}

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function createDriver(fetchImpl: FetchLike) {
  return createTeamsDriver({
    userId: "user-1",
    connectionId: "conn-1",
    fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
    getToken: async () => "token-teams",
    touchLastUsed: async () => undefined,
  });
}

describe("teams MCP driver", () => {
  it("lists chats with members, last message preview and optional chatType filter", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      urls.push(input.toString());
      return jsonResponse({
        value: [
          {
            id: "chat-1",
            topic: "Project Sync",
            chatType: "group",
            members: [{ displayName: "Alice" }, { displayName: "Bob" }],
            lastUpdatedDateTime: "2026-01-05T09:00:00Z",
            lastMessagePreview: {
              content: "<p>See you tomorrow</p>",
              createdDateTime: "2026-01-05T09:00:00Z",
            },
          },
        ],
      });
    });
    const driver = createDriver(fetchImpl);
    const handle = await driver.connect({
      signal: new AbortController().signal,
      timeoutMs: 3000,
    });
    try {
      expect(driver.id).toBe("teams");
      expect(driver.displayName).toBe("Microsoft Teams");
      const tools = await handle.client.listTools();
      expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
        "teams_get_channel_messages",
        "teams_get_chat_messages",
        "teams_list_channels",
        "teams_list_chats",
      ]);

      const { isError, json } = await callToolJson(
        handle.client,
        "teams_list_chats",
        { maxResults: 5, chatType: "group" },
      );
      expect(isError).toBe(false);
      expect(json.source).toBe("teams");
      expect(json.untrustedExternalContent).toBe(true);
      const data = json.data as { chats: Array<Record<string, unknown>> };
      expect(data.chats).toEqual([
        {
          chatId: "chat-1",
          topic: "Project Sync",
          chatType: "group",
          members: ["Alice", "Bob"],
          lastUpdatedDateTime: "2026-01-05T09:00:00Z",
          lastMessagePreview: "See you tomorrow",
        },
      ]);
      const url = new URL(urls[0]);
      expect(url.pathname).toBe("/v1.0/me/chats");
      expect(url.searchParams.get("$top")).toBe("5");
      expect(url.searchParams.get("$expand")).toBe(
        "members,lastMessagePreview",
      );
      expect(url.searchParams.get("$filter")).toBe("chatType eq 'group'");

      await callToolJson(handle.client, "teams_list_chats", {});
      const allUrl = new URL(urls[1]);
      expect(allUrl.searchParams.get("$filter")).toBeNull();
    } finally {
      await handle.close();
    }
  });

  it("filters system events, sanitizes HTML, extracts mentions/attachments, caps aggregate body", async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL) =>
      jsonResponse({
        value: [
          teamMessage({ id: "sys-1", messageType: "systemEventMessage" }),
          teamMessage({
            id: "m1",
            content:
              '<p>Hello <at id="0">Bob</at></p><script>alert(1)</script><span style="display:none">hidden</span>',
            mentions: ["Bob"],
            attachments: [{ name: "spec.pdf", contentType: "application/pdf" }],
          }),
          teamMessage({ id: "m2", content: `<p>${"z".repeat(30_000)}</p>` }),
          teamMessage({ id: "m3", content: "<p>after cap</p>" }),
        ],
      }),
    );
    const driver = createDriver(fetchImpl);
    const handle = await driver.connect({
      signal: new AbortController().signal,
      timeoutMs: 3000,
    });
    try {
      const { isError, json } = await callToolJson(
        handle.client,
        "teams_get_chat_messages",
        { chatId: "chat/1", maxResults: 10 },
      );
      expect(isError).toBe(false);
      const data = json.data as {
        chatId: string;
        messages: Array<{
          id: string;
          from: string;
          body: string;
          truncated: boolean;
          mentions: string[];
          attachments: Array<Record<string, string>>;
        }>;
      };
      expect(data.chatId).toBe("chat/1");
      expect(data.messages.map((message) => message.id)).toEqual([
        "m1",
        "m2",
        "m3",
      ]);
      expect(data.messages[0].body).toContain("Hello");
      expect(data.messages[0].body).not.toContain("alert(1)");
      expect(data.messages[0].body).not.toContain("hidden");
      expect(data.messages[0].from).toBe("Alice");
      expect(data.messages[0].mentions).toEqual(["Bob"]);
      expect(data.messages[0].attachments).toEqual([
        { name: "spec.pdf", contentType: "application/pdf" },
      ]);
      expect(data.messages[1].truncated).toBe(true);
      expect(data.messages[1].body.length).toBe(12_000);
      expect(data.messages[2].body).toBe("after cap");
      const totalChars = data.messages.reduce(
        (sum, message) => sum + message.body.length,
        0,
      );
      expect(totalChars).toBeLessThanOrEqual(24_000);
      const url = new URL(String(fetchImpl.mock.calls[0]?.[0]));
      expect(url.pathname).toBe("/v1.0/me/chats/chat%2F1/messages");
      expect(url.searchParams.get("$top")).toBe("10");
    } finally {
      await handle.close();
    }
  });

  it("filters joined teams case-insensitively and fetches channels with concurrency cap 4", async () => {
    const teams = Array.from({ length: 10 }, (_, index) => ({
      id: `team-${index + 1}`,
      displayName:
        index % 2 === 0 ? `Alpha Team ${index + 1}` : `Beta Squad ${index + 1}`,
      description: `Description ${index + 1}`,
    }));
    let active = 0;
    let maxActive = 0;
    const channelCalls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input.toString());
      if (url.pathname === "/v1.0/me/joinedTeams") {
        return jsonResponse({ value: teams });
      }
      channelCalls.push(url.pathname);
      active += 1;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active -= 1;
      const teamId = url.pathname.split("/")[3];
      return jsonResponse({
        value: [
          {
            id: `ch-${teamId}`,
            displayName: `General ${teamId}`,
            description: "General channel",
            membershipType: "standard",
          },
        ],
      });
    });
    const driver = createDriver(fetchImpl);
    const handle = await driver.connect({
      signal: new AbortController().signal,
      timeoutMs: 3000,
    });
    try {
      const { isError, json } = await callToolJson(
        handle.client,
        "teams_list_channels",
        { teamQuery: "ALPHA", maxTeams: 10 },
      );
      expect(isError).toBe(false);
      const data = json.data as {
        teams: Array<{
          teamId: string;
          displayName: string;
          description: string;
          channels: Array<Record<string, string>>;
        }>;
      };
      expect(data.teams).toHaveLength(5);
      expect(
        data.teams.every((team) => team.displayName.startsWith("Alpha")),
      ).toBe(true);
      expect(data.teams[0].channels).toEqual([
        {
          channelId: "ch-team-1",
          displayName: "General team-1",
          description: "General channel",
          membershipType: "standard",
        },
      ]);
      expect(channelCalls).toHaveLength(5);
      expect(maxActive).toBeLessThanOrEqual(4);
      expect(maxActive).toBeGreaterThan(1);
      const joinedUrl = new URL(String(fetchImpl.mock.calls[0][0]));
      expect(joinedUrl.pathname).toBe("/v1.0/me/joinedTeams");
      expect(joinedUrl.searchParams.get("$top")).toBe("10");
    } finally {
      await handle.close();
    }
  });

  it("fetches bounded replies for the 5 latest posts within the 24_000-char aggregate cap", async () => {
    const posts = Array.from({ length: 7 }, (_, index) =>
      teamMessage({
        id: `post-${index + 1}`,
        content: `<p>Post ${index + 1} ${"p".repeat(1000)}</p>`,
      }),
    );
    const replyCalls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input.toString());
      if (url.pathname.endsWith("/replies")) {
        replyCalls.push(url.pathname);
        const segments = url.pathname.split("/");
        const postId = segments[segments.length - 2];
        if (postId === "post-1") {
          return jsonResponse({
            value: [
              teamMessage({
                id: "r2",
                createdDateTime: "2026-01-01T12:00:00Z",
                content: `<p>${"r".repeat(20_000)}</p>`,
              }),
              teamMessage({
                id: "r1",
                createdDateTime: "2026-01-01T11:00:00Z",
                content: "<p>First reply</p>",
              }),
            ],
          });
        }
        return jsonResponse({
          value: [
            teamMessage({
              id: `reply-${postId}`,
              content: "<p>Reply body</p>",
            }),
          ],
        });
      }
      return jsonResponse({ value: posts });
    });
    const driver = createDriver(fetchImpl);
    const handle = await driver.connect({
      signal: new AbortController().signal,
      timeoutMs: 3000,
    });
    try {
      const { isError, json } = await callToolJson(
        handle.client,
        "teams_get_channel_messages",
        {
          teamId: "team-1",
          channelId: "channel-1",
          maxResults: 7,
          includeReplies: true,
        },
      );
      expect(isError).toBe(false);
      const data = json.data as {
        teamId: string;
        channelId: string;
        messages: Array<{
          id: string;
          body: string;
          truncated: boolean;
          replies?: Array<{
            id: string;
            body: string;
            truncated: boolean;
            createdDateTime: string | null;
          }>;
        }>;
      };
      expect(data.messages).toHaveLength(7);
      expect(replyCalls).toHaveLength(5);
      expect(data.messages[0].replies?.map((reply) => reply.id)).toEqual([
        "r1",
        "r2",
      ]);
      expect(data.messages[0].replies?.[0].body).toBe("First reply");
      expect(data.messages[1].replies).toHaveLength(1);
      expect(data.messages[5].replies).toBeUndefined();
      expect(data.messages[6].replies).toBeUndefined();
      const allBodies = data.messages.flatMap((message) => [
        message.body,
        ...(message.replies ?? []).map((reply) => reply.body),
      ]);
      const totalChars = allBodies.reduce((sum, body) => sum + body.length, 0);
      expect(totalChars).toBeLessThanOrEqual(24_000);
      expect(
        data.messages
          .flatMap((message) => message.replies ?? [])
          .some((reply) => reply.truncated),
      ).toBe(true);
      const replyCallUrl = fetchImpl.mock.calls
        .map((call) => new URL(String(call[0])))
        .find((url) => url.pathname.endsWith("/replies"));
      expect(replyCallUrl).toBeDefined();
      const repliesUrl = replyCallUrl ?? new URL("https://invalid.example");
      expect(repliesUrl.pathname).toMatch(
        /^\/v1\.0\/teams\/team-1\/channels\/channel-1\/messages\/post-\d+\/replies$/,
      );
      expect(repliesUrl.searchParams.get("$top")).toBe("5");
    } finally {
      await handle.close();
    }
  });

  it("omits replies when includeReplies is false and normalizes upstream failures", async () => {
    let status = 0;
    const fetchImpl = vi.fn(async () => {
      if (status === 0) {
        return jsonResponse({
          value: [teamMessage({ id: "post-1", content: "<p>Hi</p>" })],
        });
      }
      return jsonResponse({ error: { message: "raw-chat-body-leak" } }, status);
    });
    const driver = createDriver(fetchImpl);
    const handle = await driver.connect({
      signal: new AbortController().signal,
      timeoutMs: 3000,
    });
    try {
      const ok = await callToolJson(
        handle.client,
        "teams_get_channel_messages",
        { teamId: "team-1", channelId: "channel-1" },
      );
      expect(ok.isError).toBe(false);
      const data = ok.json.data as { messages: Array<Record<string, unknown>> };
      expect(data.messages[0].replies).toBeUndefined();
      expect(fetchImpl).toHaveBeenCalledTimes(1);

      const cases: Array<[number, string]> = [
        [401, "CONNECTOR_REAUTH_REQUIRED"],
        [403, "CONNECTOR_PERMISSION_DENIED"],
        [429, "CONNECTOR_RATE_LIMITED"],
        [500, "CONNECTOR_UPSTREAM_ERROR"],
      ];
      for (const [httpStatus, expectedCode] of cases) {
        status = httpStatus;
        const failed = await callToolJson(
          handle.client,
          "teams_list_chats",
          {},
        );
        expect(failed.isError).toBe(true);
        expect(failed.json.source).toBe("teams");
        const error = failed.json.error as { code: string; message: string };
        expect(error.code).toBe(expectedCode);
        expect(error.message).not.toContain("raw-chat-body-leak");
      }
    } finally {
      await handle.close();
    }
  });
});
