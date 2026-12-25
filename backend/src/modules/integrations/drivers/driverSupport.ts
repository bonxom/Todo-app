import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { tokenRefreshService } from "../oauth/tokenRefreshService.js";
import { externalConnectionRepository } from "../repositories/externalConnection.repository.js";
import {
  sanitizeExternalPlainText,
  wrapUntrustedExternalResult,
  type ExternalIntegrationSource,
} from "../sanitize/externalContentSanitizer.js";
import type { McpConnectorHandle } from "./types.js";
import { toConnectorFailure, type UpstreamFailure } from "./upstreamError.js";

export interface ConnectorDriverDeps {
  userId: string;
  connectionId: string;
  fetchImpl?: typeof globalThis.fetch;
  getToken?: (signal?: AbortSignal) => Promise<string>;
  touchLastUsed?: () => Promise<unknown>;
}

export interface ConnectorDriverDefinition {
  id: "gmail" | "outlook" | "teams";
  displayName: string;
  registerTools(server: McpServer, deps: ConnectorDriverDeps): void;
}

export function resolveFetch(
  deps: ConnectorDriverDeps,
): typeof globalThis.fetch {
  return deps.fetchImpl ?? globalThis.fetch;
}

export function resolveGetToken(
  deps: ConnectorDriverDeps,
): (signal?: AbortSignal) => Promise<string> {
  if (deps.getToken) return deps.getToken;
  return async (signal) => {
    const result = await tokenRefreshService.getValidAccessToken(
      deps.connectionId,
      deps.userId,
      { signal },
    );
    return result.accessToken;
  };
}

export async function bearerHeaders(
  getToken: (signal?: AbortSignal) => Promise<string>,
  signal: AbortSignal,
): Promise<Record<string, string>> {
  const token = await getToken(signal);
  return { Authorization: `Bearer ${token}` };
}

export function buildUrl(
  base: string,
  path: string,
  params?: Record<string, string | undefined | null>,
): string {
  const url = new URL(`${base}${path}`);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await fn(items[currentIndex], currentIndex);
    }
  });
  await Promise.all(workers);
  return results;
}

export function cleanText(value: unknown, maxChars = 500): string {
  if (typeof value !== "string" || value.length === 0) return "";
  return sanitizeExternalPlainText(value, maxChars).text;
}

export function cleanId(value: unknown): string {
  if (typeof value !== "string") return "";
  // Strip ASCII control (C0) and DEL characters from provider-supplied IDs.
  // eslint-disable-next-line no-control-regex -- C0 controls are the point of this strip
  const controlChars = /[\x00-\x1F\x7F]/g;
  return value.replaceAll(controlChars, "").slice(0, 512);
}

export interface GraphEmailAddress {
  name?: string | null;
  address?: string | null;
}

export interface GraphRecipient {
  emailAddress?: GraphEmailAddress | null;
}

export function formatGraphRecipient(
  recipient: GraphRecipient | null | undefined,
): string {
  const email = recipient?.emailAddress;
  if (!email) return "";
  const name = cleanText(email.name ?? "", 120);
  const address = cleanText(email.address ?? "", 200);
  if (name && address) return `${name} <${address}>`;
  return name || address;
}

export function formatGraphRecipientList(
  list: readonly GraphRecipient[] | null | undefined,
): string {
  return (list ?? []).map(formatGraphRecipient).filter(Boolean).join(", ");
}

function successResult<T>(
  source: ExternalIntegrationSource,
  data: T,
): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(wrapUntrustedExternalResult(source, data)),
      },
    ],
  };
}

function errorResult(
  source: ExternalIntegrationSource,
  failure: UpstreamFailure,
): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify({
          source,
          error: { code: failure.code, message: failure.message },
        }),
      },
    ],
  };
}

function touchLastUsedBestEffort(deps: ConnectorDriverDeps): void {
  try {
    const pending = deps.touchLastUsed
      ? deps.touchLastUsed()
      : externalConnectionRepository.touchLastUsed(
          deps.connectionId,
          deps.userId,
        );
    void Promise.resolve(pending).catch(() => {});
  } catch {
    // Best-effort telemetry must never fail a tool call.
  }
}

export async function runConnectorTool<T>(
  source: ExternalIntegrationSource,
  deps: ConnectorDriverDeps,
  signal: AbortSignal | undefined,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<CallToolResult> {
  touchLastUsedBestEffort(deps);
  const effectiveSignal = signal ?? new AbortController().signal;
  try {
    const data = await operation(effectiveSignal);
    return successResult(source, data);
  } catch (error) {
    return errorResult(source, toConnectorFailure(error));
  }
}

export async function openInMemoryDriver(
  definition: ConnectorDriverDefinition,
  deps: ConnectorDriverDeps,
  options: { signal: AbortSignal; timeoutMs: number },
): Promise<McpConnectorHandle> {
  if (options.signal?.aborted) {
    throw (
      options.signal.reason ??
      new DOMException("Driver connection aborted", "AbortError")
    );
  }
  const server = new McpServer({
    name: `${definition.id}-mcp-server`,
    version: "1.0.0",
  });
  definition.registerTools(server, deps);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client(
    { name: `${definition.id}-mcp-client`, version: "1.0.0" },
    { capabilities: {} },
  );
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
  } catch (error) {
    await Promise.allSettled([client.close(), server.close()]);
    throw error;
  }
  return {
    client,
    async close() {
      await Promise.allSettled([client.close(), server.close()]);
    },
  };
}

export const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;
