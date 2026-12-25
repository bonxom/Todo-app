import { describe, expect, it, vi } from "vitest";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { createOutlookDriver } from "../drivers/outlookDriver.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

interface FetchCall {
  url: string;
  headers: Record<string, string>;
}

function requestHeaders(init: RequestInit | undefined): Record<string, string> {
  const raw = init?.headers;
  const out: Record<string, string> = {};
  if (!raw || Array.isArray(raw) || raw instanceof Headers) return out;
  for (const [key, value] of Object.entries(raw))
    out[key.toLowerCase()] = value;
  return out;
}

async function callToolJson(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; json: Record<string, unknown> }> {
  const result = await client.callTool({
    name,
    arguments: args,
  });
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

function graphMessage(options: {
  id: string;
  conversationId?: string;
  subject?: string;
  isRead?: boolean;
  hasAttachments?: boolean;
  receivedDateTime?: string;
  body?: { contentType: string; content: string };
}) {
  return {
    id: options.id,
    conversationId: options.conversationId ?? "conv-1",
    subject: options.subject ?? `Subject ${options.id}`,
    from: {
      emailAddress: { name: "Alice", address: "alice@example.com" },
    },
    toRecipients: [
      { emailAddress: { name: "Bob", address: "bob@example.com" } },
    ],
    ccRecipients: [
      { emailAddress: { name: "Carol", address: "carol@example.com" } },
    ],
    receivedDateTime: options.receivedDateTime ?? "2026-01-01T10:00:00Z",
    bodyPreview: `preview ${options.id}`,
    isRead: options.isRead ?? true,
    importance: "normal",
    hasAttachments: options.hasAttachments ?? false,
    ...(options.body ? { body: options.body } : {}),
  };
}

describe("outlook MCP driver", () => {
  it("uses $search + ConsistencyLevel without $orderby and post-filters unreadOnly/fromDateTime", async () => {
    const calls: FetchCall[] = [];
    const fetchImpl = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: input.toString(), headers: requestHeaders(init) });
        return jsonResponse({
          value: [
            graphMessage({ id: "m1", isRead: false }),
            graphMessage({ id: "m2", isRead: true }),
            graphMessage({
              id: "m3",
              isRead: false,
              receivedDateTime: "2025-01-01T00:00:00Z",
            }),
          ],
          "@odata.nextLink":
            "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$skiptoken=abc",
        });
      },
    );
    const driver = createOutlookDriver({
      userId: "user-1",
      connectionId: "conn-1",
      fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
      getToken: async () => "token-ms",
      touchLastUsed: async () => undefined,
    });
    const handle = await driver.connect({
      signal: new AbortController().signal,
      timeoutMs: 3000,
    });
    try {
      expect(driver.id).toBe("outlook");
      expect(driver.displayName).toBe("Outlook Mail");
      const tools = await handle.client.listTools();
      expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
        "outlook_get_message",
        "outlook_get_thread",
        "outlook_search_messages",
      ]);

      const { isError, json } = await callToolJson(
        handle.client,
        "outlook_search_messages",
        {
          query: "budget report",
          unreadOnly: true,
          fromDateTime: "2026-01-01T00:00:00Z",
          maxResults: 5,
        },
      );
      expect(isError).toBe(false);
      expect(json.source).toBe("outlook");
      expect(json.untrustedExternalContent).toBe(true);
      const data = json.data as {
        messages: Array<Record<string, unknown>>;
        nextSkipToken: string | null;
      };
      expect(data.messages.map((message) => message.id)).toEqual(["m1"]);
      expect(data.messages[0]).toMatchObject({
        id: "m1",
        conversationId: "conv-1",
        from: "Alice <alice@example.com>",
        to: "Bob <bob@example.com>",
        subject: "Subject m1",
        isRead: false,
        importance: "normal",
        hasAttachments: false,
      });
      expect(data.nextSkipToken).toBe("abc");

      expect(calls).toHaveLength(1);
      const url = new URL(calls[0].url);
      expect(url.pathname).toBe("/v1.0/me/mailFolders/inbox/messages");
      expect(url.searchParams.get("$search")).toBe('"budget report"');
      expect(url.searchParams.get("$orderby")).toBeNull();
      expect(url.searchParams.get("$top")).toBe("5");
      expect(url.searchParams.get("$select")).toContain("bodyPreview");
      expect(calls[0].headers["consistencylevel"]).toBe("eventual");
      expect(calls[0].headers["authorization"]).toBe("Bearer token-ms");
    } finally {
      await handle.close();
    }
  });

  it("uses $filter + $orderby receivedDateTime desc without query and supports folder all", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      urls.push(input.toString());
      return jsonResponse({ value: [graphMessage({ id: "m1" })] });
    });
    const driver = createOutlookDriver({
      userId: "user-1",
      connectionId: "conn-1",
      fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
      getToken: async () => "token-ms",
      touchLastUsed: async () => undefined,
    });
    const handle = await driver.connect({
      signal: new AbortController().signal,
      timeoutMs: 3000,
    });
    try {
      await callToolJson(handle.client, "outlook_search_messages", {
        folder: "sentitems",
        unreadOnly: true,
        fromDateTime: "2026-01-02T00:00:00Z",
      });
      const url = new URL(urls[0]);
      expect(url.pathname).toBe("/v1.0/me/mailFolders/sentitems/messages");
      expect(url.searchParams.get("$search")).toBeNull();
      expect(url.searchParams.get("$orderby")).toBe("receivedDateTime desc");
      expect(url.searchParams.get("$filter")).toBe(
        "isRead eq false and receivedDateTime ge 2026-01-02T00:00:00Z",
      );

      await callToolJson(handle.client, "outlook_search_messages", {
        folder: "all",
      });
      const allUrl = new URL(urls[1]);
      expect(allUrl.pathname).toBe("/v1.0/me/messages");
      expect(allUrl.searchParams.get("$orderby")).toBe("receivedDateTime desc");
      expect(allUrl.searchParams.get("$filter")).toBeNull();
    } finally {
      await handle.close();
    }
  });

  it("fetches sanitized HTML body and attachment metadata when hasAttachments is true", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input.toString());
      if (url.pathname.endsWith("/attachments")) {
        return jsonResponse({
          value: [
            {
              name: "deck.pptx",
              contentType: "application/vnd.ms-powerpoint",
              size: 4096,
            },
          ],
        });
      }
      return jsonResponse({
        ...graphMessage({
          id: "msg-1",
          hasAttachments: true,
          body: {
            contentType: "html",
            content: `<div>Hello <b>team</b><script>alert(1)</script><span style="display:none">hidden payload</span></div>`,
          },
        }),
      });
    });
    const driver = createOutlookDriver({
      userId: "user-1",
      connectionId: "conn-1",
      fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
      getToken: async () => "token-ms",
      touchLastUsed: async () => undefined,
    });
    const handle = await driver.connect({
      signal: new AbortController().signal,
      timeoutMs: 3000,
    });
    try {
      const { isError, json } = await callToolJson(
        handle.client,
        "outlook_get_message",
        { messageId: "msg-1" },
      );
      expect(isError).toBe(false);
      const data = json.data as {
        body: string;
        truncated: boolean;
        cc: string;
        attachments: Array<Record<string, unknown>>;
      };
      expect(data.body).toContain("Hello team");
      expect(data.body).not.toContain("alert(1)");
      expect(data.body).not.toContain("hidden payload");
      expect(data.truncated).toBe(false);
      expect(data.cc).toBe("Carol <carol@example.com>");
      expect(data.attachments).toEqual([
        {
          filename: "deck.pptx",
          mimeType: "application/vnd.ms-powerpoint",
          sizeBytes: 4096,
        },
      ]);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      const attachmentUrl = new URL(String(fetchImpl.mock.calls[1][0]));
      expect(attachmentUrl.pathname).toBe(
        "/v1.0/me/messages/msg-1/attachments",
      );
      expect(attachmentUrl.searchParams.get("$select")).toBe(
        "name,contentType,size",
      );

      const bigFetch = vi.fn(async () =>
        jsonResponse(
          graphMessage({
            id: "msg-2",
            body: {
              contentType: "html",
              content: `<p>${"x".repeat(15_000)}</p>`,
            },
          }),
        ),
      );
      const bigDriver = createOutlookDriver({
        userId: "user-1",
        connectionId: "conn-1",
        fetchImpl: bigFetch as unknown as typeof globalThis.fetch,
        getToken: async () => "token-ms",
        touchLastUsed: async () => undefined,
      });
      const bigHandle = await bigDriver.connect({
        signal: new AbortController().signal,
        timeoutMs: 3000,
      });
      try {
        const big = await callToolJson(
          bigHandle.client,
          "outlook_get_message",
          {
            messageId: "msg-2",
          },
        );
        const bigData = big.json.data as { body: string; truncated: boolean };
        expect(bigData.truncated).toBe(true);
        expect(bigData.body.length).toBe(12_000);
      } finally {
        await bigHandle.close();
      }
    } finally {
      await handle.close();
    }
  });

  it("queries threads with escaped OData quotes, no $orderby, sorts chronologically and caps aggregate body", async () => {
    const requestedUrls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      requestedUrls.push(input.toString());
      return jsonResponse({
        value: [
          graphMessage({
            id: "late",
            conversationId: "conv'1",
            receivedDateTime: "2026-01-03T10:00:00Z",
            body: { contentType: "text", content: "L".repeat(10_000) },
          }),
          graphMessage({
            id: "early",
            conversationId: "conv'1",
            receivedDateTime: "2026-01-01T10:00:00Z",
            body: { contentType: "text", content: "E".repeat(10_000) },
          }),
          graphMessage({
            id: "middle",
            conversationId: "conv'1",
            receivedDateTime: "2026-01-02T10:00:00Z",
            body: { contentType: "text", content: "M".repeat(10_000) },
          }),
        ],
      });
    });
    const driver = createOutlookDriver({
      userId: "user-1",
      connectionId: "conn-1",
      fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
      getToken: async () => "token-ms",
      touchLastUsed: async () => undefined,
    });
    const handle = await driver.connect({
      signal: new AbortController().signal,
      timeoutMs: 3000,
    });
    try {
      const { isError, json } = await callToolJson(
        handle.client,
        "outlook_get_thread",
        { conversationId: "conv'1", maxMessages: 5 },
      );
      expect(isError).toBe(false);
      const data = json.data as {
        conversationId: string;
        totalMessages: number;
        messages: Array<{ id: string; body: string; truncated: boolean }>;
      };
      expect(data.messages.map((message) => message.id)).toEqual([
        "early",
        "middle",
        "late",
      ]);
      expect(data.totalMessages).toBe(3);
      const totalChars = data.messages.reduce(
        (sum, message) => sum + message.body.length,
        0,
      );
      expect(totalChars).toBeLessThanOrEqual(24_000);
      expect(data.messages[2].truncated).toBe(true);

      const url = new URL(requestedUrls[0]);
      expect(url.pathname).toBe("/v1.0/me/messages");
      expect(url.searchParams.get("$filter")).toBe(
        "conversationId eq 'conv''1'",
      );
      expect(url.searchParams.get("$orderby")).toBeNull();
      expect(url.searchParams.get("$top")).toBe("5");
    } finally {
      await handle.close();
    }
  });

  it("normalizes 401/403/429 and timeout failures to connector codes", async () => {
    let status = 401;
    let mode: "status" | "timeout" = "status";
    const fetchImpl = vi.fn(async () => {
      if (mode === "timeout") {
        throw new DOMException("The operation was aborted", "AbortError");
      }
      return jsonResponse(
        {
          error: { code: "raw", message: "raw-body-leak Bearer secret-token" },
        },
        status,
      );
    });
    const driver = createOutlookDriver({
      userId: "user-1",
      connectionId: "conn-1",
      fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
      getToken: async () => "secret-token",
      touchLastUsed: async () => undefined,
    });
    const handle = await driver.connect({
      signal: new AbortController().signal,
      timeoutMs: 3000,
    });
    try {
      const cases: Array<[number, string]> = [
        [401, "CONNECTOR_REAUTH_REQUIRED"],
        [403, "CONNECTOR_PERMISSION_DENIED"],
        [429, "CONNECTOR_RATE_LIMITED"],
        [503, "CONNECTOR_UPSTREAM_ERROR"],
      ];
      for (const [httpStatus, expectedCode] of cases) {
        mode = "status";
        status = httpStatus;
        const { isError, json } = await callToolJson(
          handle.client,
          "outlook_search_messages",
          {},
        );
        expect(isError).toBe(true);
        expect(json.source).toBe("outlook");
        const error = json.error as { code: string; message: string };
        expect(error.code).toBe(expectedCode);
        expect(error.message).not.toContain("raw-body-leak");
        expect(JSON.stringify(json)).not.toContain("secret-token");
      }
      mode = "timeout";
      const timeout = await callToolJson(
        handle.client,
        "outlook_search_messages",
        {},
      );
      expect(timeout.isError).toBe(true);
      expect((timeout.json.error as { code: string }).code).toBe(
        "CONNECTOR_TIMEOUT",
      );
    } finally {
      await handle.close();
    }
  });
});
