import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type {
  ConnectorTrustLevel,
  McpConnectorDriver,
  McpConnectorHandle,
} from "../drivers/types.js";
import {
  isAbortOrTimeoutError,
  mapUpstreamFailure,
  type UpstreamFailure,
} from "../drivers/upstreamError.js";

export const PRIMARY_CONNECTOR_ID = "orbit";
export const EXTERNAL_CONNECT_TIMEOUT_MS = 3_000;
export const EXTERNAL_TOOL_MAX_TIMEOUT_MS = 12_000;
export const TURN_BUDGET_RESERVE_MS = 12_000;
export const PRIMARY_CONNECT_TIMEOUT_MS = 10_000;

const RESERVED_INTERNAL_TOOL_NAMES: Record<string, true> = {
  load_skill: true,
  read_skill: true,
  read_skill_document: true,
  list_skills: true,
  write_skill: true,
  propose_skill: true,
  grill_user: true,
  analyze_image: true,
  propose_tasks: true,
  suggest_replies: true,
  present_ui: true,
  present_interactive_ui: true,
  present_workspace_actions: true,
  emit_reply_block: true,
  update_reply_surface: true,
  read_attachment: true,
  search_attachment: true,
};

export const EXTERNAL_CONNECTOR_TOOL_NAMES: ReadonlySet<string> = new Set([
  "gmail_search_messages",
  "gmail_get_message",
  "gmail_get_thread",
  "outlook_search_messages",
  "outlook_get_message",
  "outlook_get_thread",
  "teams_list_chats",
  "teams_get_chat_messages",
  "teams_list_channels",
  "teams_get_channel_messages",
]);

export function isExternalConnectorTool(name: string): boolean {
  return (
    EXTERNAL_CONNECTOR_TOOL_NAMES.has(name) ||
    /^(gmail|outlook|teams)_/.test(name) ||
    /^ext_[a-z0-9_]+__/.test(name)
  );
}

export interface HubToolDescriptor {
  name: string;
  originalName: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  driverId: string;
  driverDisplayName: string;
  kind: McpConnectorDriver["kind"];
  trustLevel: ConnectorTrustLevel;
  readOnly: boolean;
}

export interface DegradedConnector {
  driverId: string;
  displayName: string;
  reason: string;
  code: "CONNECTOR_TIMEOUT" | "CONNECTOR_UPSTREAM_ERROR";
}

export interface McpConnectorHubOpenResult {
  tools: HubToolDescriptor[];
  degradedConnectors: DegradedConnector[];
}

export interface McpConnectorHub {
  open(options?: { signal?: AbortSignal }): Promise<McpConnectorHubOpenResult>;
  getToolMeta(toolName: string): HubToolDescriptor | undefined;
  callTool(
    toolName: string,
    args: Record<string, unknown>,
    options: { signal?: AbortSignal; remainingMs: number },
  ): Promise<CallToolResult>;
  close(): Promise<void>;
}

export interface CreateMcpConnectorHubOptions {
  primaryDriver: McpConnectorDriver;
  externalDrivers: McpConnectorDriver[];
}

interface RoutedTool {
  descriptor: HubToolDescriptor;
  handle: McpConnectorHandle;
}

interface DriverTool {
  exposedName: string;
  originalName: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
}

class ConnectorAbortError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AbortError";
  }
}

function toolError(
  code: string,
  message: string,
  source?: string,
): CallToolResult {
  const payload = source
    ? { source, error: { code, message } }
    : { error: { code, message } };
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify(payload),
      },
    ],
  };
}

function failureToToolError(
  failure: UpstreamFailure,
  source?: string,
): CallToolResult {
  return toolError(failure.code, failure.message, source);
}

function isTimeoutLike(error: unknown): boolean {
  if (isAbortOrTimeoutError(error)) return true;
  if (!(error instanceof Error)) return false;
  if ("code" in error && error.code === -32001) return true;
  return /timed? ?out/i.test(error.message);
}

function toToolFailure(error: unknown): UpstreamFailure {
  if (isTimeoutLike(error)) {
    return mapUpstreamFailure({
      error: new DOMException("External tool timed out", "TimeoutError"),
    });
  }
  return mapUpstreamFailure({ error });
}

function remoteToolPrefix(driver: McpConnectorDriver): string {
  if (driver.toolPrefix) return driver.toolPrefix;
  const slug = driver.id.replace(/^remote:/, "").replace(/[^a-zA-Z0-9]+/g, "_");
  return `ext_${slug || "connector"}__`;
}

async function raceWithTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  outerSignal: AbortSignal | undefined,
  timeoutMessage: string,
  onLateResolve?: (value: T) => void,
): Promise<T> {
  if (outerSignal?.aborted) {
    throw new ConnectorAbortError("Operation aborted");
  }
  const controller = new AbortController();
  const { promise: timeoutPromise, reject: rejectTimeout } =
    Promise.withResolvers<never>();
  let finished = false;
  let abandoned = false;

  const fail = (error: ConnectorAbortError) => {
    if (finished) return;
    finished = true;
    abandoned = true;
    controller.abort(error);
    rejectTimeout(error);
  };

  const timer = setTimeout(
    () => fail(new ConnectorAbortError(timeoutMessage)),
    Math.max(0, timeoutMs),
  );
  const onOuterAbort = () => fail(new ConnectorAbortError("Operation aborted"));
  outerSignal?.addEventListener("abort", onOuterAbort, { once: true });

  const operationPromise = Promise.resolve().then(() =>
    operation(controller.signal),
  );
  operationPromise.then(
    (value) => {
      if (abandoned && onLateResolve) onLateResolve(value);
    },
    () => {},
  );

  try {
    const value = await Promise.race([operationPromise, timeoutPromise]);
    finished = true;
    return value;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener("abort", onOuterAbort);
  }
}

function isReservedExternalName(
  name: string,
  primaryNames: ReadonlySet<string>,
): boolean {
  if (primaryNames.has(name)) return true;
  if (Object.hasOwn(RESERVED_INTERNAL_TOOL_NAMES, name)) return true;
  return name.startsWith("orbit_");
}

function normalizeInputSchema(schema: unknown): Record<string, unknown> {
  if (schema && typeof schema === "object") {
    return schema as Record<string, unknown>;
  }
  return { type: "object", properties: {} };
}

async function listDriverTools(
  driver: McpConnectorDriver,
  handle: McpConnectorHandle,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<DriverTool[]> {
  const result = await raceWithTimeout(
    (requestSignal) =>
      handle.client.listTools(undefined, {
        signal: requestSignal,
        timeout: timeoutMs,
      }),
    timeoutMs,
    signal,
    "Connector listTools timed out",
  );
  const isRemote = driver.kind === "remote_http";
  const prefix = isRemote ? remoteToolPrefix(driver) : "";
  const out: DriverTool[] = [];

  for (const tool of result.tools ?? []) {
    if (
      isRemote &&
      driver.readOnly &&
      tool.annotations?.readOnlyHint !== true
    ) {
      continue;
    }
    if (!tool.name) continue;
    const exposedName =
      prefix && !tool.name.startsWith(prefix)
        ? `${prefix}${tool.name}`
        : tool.name;
    out.push({
      exposedName,
      originalName: tool.name,
      description: tool.description,
      inputSchema: normalizeInputSchema(tool.inputSchema),
      readOnly: isRemote
        ? tool.annotations?.readOnlyHint === true
        : driver.readOnly,
    });
  }
  return out;
}

interface DriverConnection {
  handle: McpConnectorHandle;
  tools: DriverTool[];
}

async function connectDriver(
  driver: McpConnectorDriver,
  signal: AbortSignal,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<McpConnectorHandle> {
  return raceWithTimeout(
    (connectSignal) => driver.connect({ signal: connectSignal, timeoutMs }),
    timeoutMs,
    signal,
    timeoutMessage,
    (handle) => {
      void Promise.resolve()
        .then(() => handle.close())
        .catch(() => {});
    },
  );
}

async function connectAndListTools(
  driver: McpConnectorDriver,
  signal: AbortSignal,
  timeoutMs: number,
  connectTimeoutMessage: string,
): Promise<DriverConnection> {
  const handle = await connectDriver(
    driver,
    signal,
    timeoutMs,
    connectTimeoutMessage,
  );
  try {
    const tools = await listDriverTools(driver, handle, signal, timeoutMs);
    return { handle, tools };
  } catch (error) {
    await Promise.resolve()
      .then(() => handle.close())
      .catch(() => {});
    throw error;
  }
}

export function createMcpConnectorHub(
  options: CreateMcpConnectorHubOptions,
): McpConnectorHub {
  const { primaryDriver, externalDrivers } = options;
  const handles = new Map<string, McpConnectorHandle>();
  const routes = new Map<string, RoutedTool>();
  const metas = new Map<string, HubToolDescriptor>();

  async function open(openOptions?: {
    signal?: AbortSignal;
  }): Promise<McpConnectorHubOpenResult> {
    if (handles.size > 0) {
      const stale = [...handles.values()];
      handles.clear();
      routes.clear();
      metas.clear();
      await Promise.allSettled(
        stale.map((handle) => Promise.resolve().then(() => handle.close())),
      );
    } else {
      routes.clear();
      metas.clear();
    }
    const outerSignal = openOptions?.signal;
    if (outerSignal?.aborted) {
      throw new ConnectorAbortError("Operation aborted");
    }
    const controller = new AbortController();
    const onOuterAbort = () => controller.abort(outerSignal?.reason);
    outerSignal?.addEventListener("abort", onOuterAbort, { once: true });

    const primaryPromise = connectAndListTools(
      primaryDriver,
      controller.signal,
      PRIMARY_CONNECT_TIMEOUT_MS,
      "Primary connector connect timed out",
    );
    primaryPromise.then(undefined, (error) => controller.abort(error));
    const externalSettledPromise = Promise.allSettled(
      externalDrivers.map((driver) =>
        connectAndListTools(
          driver,
          controller.signal,
          EXTERNAL_CONNECT_TIMEOUT_MS,
          `Connector ${driver.id} connect timed out`,
        ),
      ),
    );

    let primary: DriverConnection;
    try {
      primary = await primaryPromise;
    } catch (error) {
      const settled = await externalSettledPromise;
      await Promise.allSettled(
        settled.flatMap((result) =>
          result.status === "fulfilled"
            ? [Promise.resolve().then(() => result.value.handle.close())]
            : [],
        ),
      );
      outerSignal?.removeEventListener("abort", onOuterAbort);
      throw error;
    }
    const externalSettled = await externalSettledPromise;
    outerSignal?.removeEventListener("abort", onOuterAbort);

    const tools: HubToolDescriptor[] = [];
    const degradedConnectors: DegradedConnector[] = [];
    handles.set(primaryDriver.id, primary.handle);
    const primaryNames = new Set(primary.tools.map((tool) => tool.exposedName));

    for (const tool of primary.tools) {
      const descriptor: HubToolDescriptor = {
        name: tool.exposedName,
        originalName: tool.originalName,
        description: tool.description,
        inputSchema: tool.inputSchema,
        driverId: primaryDriver.id,
        driverDisplayName: primaryDriver.displayName,
        kind: primaryDriver.kind,
        trustLevel: primaryDriver.trustLevel,
        readOnly: primaryDriver.readOnly,
      };
      metas.set(descriptor.name, descriptor);
      routes.set(descriptor.name, { descriptor, handle: primary.handle });
      tools.push(descriptor);
    }

    externalSettled.forEach((result, index) => {
      const driver = externalDrivers[index];
      if (result.status === "rejected") {
        const timedOut = isTimeoutLike(result.reason);
        degradedConnectors.push({
          driverId: driver.id,
          displayName: driver.displayName,
          reason: timedOut
            ? "Connector connect timed out."
            : "Connector failed to connect.",
          code: timedOut ? "CONNECTOR_TIMEOUT" : "CONNECTOR_UPSTREAM_ERROR",
        });
        return;
      }

      const { handle, tools: driverTools } = result.value;
      handles.set(driver.id, handle);
      for (const tool of driverTools) {
        const exposedName = tool.exposedName;
        if (
          routes.has(exposedName) ||
          isReservedExternalName(exposedName, primaryNames)
        ) {
          continue;
        }
        const descriptor: HubToolDescriptor = {
          name: exposedName,
          originalName: tool.originalName,
          description: tool.description,
          inputSchema: tool.inputSchema,
          driverId: driver.id,
          driverDisplayName: driver.displayName,
          kind: driver.kind,
          trustLevel: driver.trustLevel,
          readOnly: tool.readOnly,
        };
        metas.set(exposedName, descriptor);
        routes.set(exposedName, { descriptor, handle });
        tools.push(descriptor);
      }
    });

    return { tools, degradedConnectors };
  }

  function getToolMeta(toolName: string): HubToolDescriptor | undefined {
    return metas.get(toolName);
  }

  async function callExternalTool(
    descriptor: HubToolDescriptor,
    handle: McpConnectorHandle,
    args: Record<string, unknown>,
    callOptions: { signal?: AbortSignal; remainingMs: number },
  ): Promise<CallToolResult> {
    const budgetMs = Math.min(
      EXTERNAL_TOOL_MAX_TIMEOUT_MS,
      callOptions.remainingMs - TURN_BUDGET_RESERVE_MS,
    );
    if (budgetMs <= 0) {
      return failureToToolError(
        mapUpstreamFailure({
          error: new DOMException("Turn budget exhausted", "TimeoutError"),
        }),
        descriptor.driverId,
      );
    }
    try {
      return await raceWithTimeout(
        (requestSignal) =>
          handle.client
            .callTool(
              { name: descriptor.originalName, arguments: args },
              undefined,
              { signal: requestSignal, timeout: budgetMs },
            )
            .then((result) => result as CallToolResult),
        budgetMs,
        callOptions.signal,
        "External tool timed out",
      );
    } catch (error) {
      return failureToToolError(toToolFailure(error), descriptor.driverId);
    }
  }

  async function callTool(
    toolName: string,
    args: Record<string, unknown>,
    callOptions: { signal?: AbortSignal; remainingMs: number },
  ): Promise<CallToolResult> {
    const routed = routes.get(toolName);
    if (!routed) {
      return toolError(
        "CONNECTOR_NOT_FOUND",
        `Tool ${toolName} is not available.`,
      );
    }
    const { descriptor, handle } = routed;
    if (descriptor.driverId !== primaryDriver.id) {
      return callExternalTool(descriptor, handle, args, callOptions);
    }
    try {
      return (await handle.client.callTool(
        { name: descriptor.originalName, arguments: args },
        undefined,
        { signal: callOptions.signal },
      )) as CallToolResult;
    } catch (error) {
      if (isTimeoutLike(error)) {
        return failureToToolError(
          mapUpstreamFailure({
            error: new DOMException("Tool call timed out", "TimeoutError"),
          }),
          descriptor.driverId,
        );
      }
      return toolError(
        "CONNECTOR_UPSTREAM_ERROR",
        "Tool execution failed.",
        descriptor.driverId,
      );
    }
  }

  async function close(): Promise<void> {
    const entries = [...handles.values()];
    handles.clear();
    routes.clear();
    metas.clear();
    await Promise.allSettled(
      entries.map((handle) => Promise.resolve().then(() => handle.close())),
    );
  }

  return { open, getToolMeta, callTool, close };
}
