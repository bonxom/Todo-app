import axiosInstance from "./httpClient";
import { env } from "../../config/env";
import {
  AUTH_SESSION_REVOKED,
  getAccessToken,
  handleTerminalAuthFailure,
  refreshAccessToken,
} from "./authSession";
import { useAuthStore } from "../../stores/useAuthStore";
import {
  ApiError,
  normalizeQuotaError,
  readRetryAfterHeader,
} from "./apiError";
import type { ChatStreamEvent, TurnSnapshot } from "../types/chatStream";
import type { ChatPayload } from "../types/domain";

function parseAndEmitFrame(
  frame: string,
  onEvent: (event: ChatStreamEvent) => void,
): void {
  if (frame.length > 32 * 1024)
    throw new ApiError("SSE frame exceeds size limit", 0, "http");
  if (!frame.trim()) return;

  const lines = frame.split(/\r\n|\r|\n/);
  let eventId: string | undefined;
  let eventType = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith(":")) {
      // Comment line, ignore (e.g. heartbeat)
      continue;
    }
    if (line.startsWith("id:")) {
      eventId = line.slice(3).trim();
    } else if (line.startsWith("event:")) {
      eventType = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0) {
    return;
  }

  const rawData = dataLines.join("\n");
  try {
    const parsed = JSON.parse(rawData);
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.version === 1 &&
      Number.isSafeInteger(parsed.seq) &&
      parsed.seq > 0 &&
      typeof parsed.turnId === "string" &&
      parsed.turnId.length > 0 &&
      parsed.turnId.length <= 200
    ) {
      onEvent({
        id: eventId ?? String(parsed.seq),
        event: eventType,
        data: parsed,
      });
    }
  } catch {
    // Malformed JSON rejected safely to avoid crashing consumers
  }
}

export const chatStreamService = {
  async startTurn(payload: ChatPayload): Promise<TurnSnapshot> {
    let timeZone = payload.timeZone;
    if (!timeZone) {
      try {
        timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        /* The server supplies its fallback time zone. */
      }
    }
    const response = await axiosInstance.post<{ data: TurnSnapshot }>(
      `/api/ai/conversations/${payload.conversationId}/turns`,
      {
        userInput: payload.userInput,
        pageContext: payload.pageContext,
        requestId: payload.requestId,
        mode: payload.mode,
        intent: payload.intent,
        selection: payload.selection,
        attachmentIds: payload.attachmentIds,
        timeZone,
      },
    );
    if (!response.data?.data?.turnId) {
      throw new ApiError(
        "Endpoint not found or invalid turn response",
        404,
        "http",
      );
    }
    return response.data.data;
  },

  async getTurn(conversationId: string, turnId: string): Promise<TurnSnapshot> {
    const response = await axiosInstance.get<{ data: TurnSnapshot }>(
      `/api/ai/conversations/${conversationId}/turns/${turnId}`,
    );
    return response.data.data;
  },

  async cancelTurn(
    conversationId: string,
    turnId: string,
  ): Promise<TurnSnapshot> {
    const response = await axiosInstance.post<{ data: TurnSnapshot }>(
      `/api/ai/conversations/${conversationId}/turns/${turnId}/cancel`,
      {},
    );
    return response.data.data;
  },

  async retryTurn(
    conversationId: string,
    turnId: string,
    payload: { requestId: string; timeZone?: string },
  ): Promise<TurnSnapshot> {
    let timeZone = payload.timeZone;
    if (!timeZone) {
      try {
        timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        /* The server supplies its fallback time zone. */
      }
    }
    const response = await axiosInstance.post<{ data: TurnSnapshot }>(
      `/api/ai/conversations/${conversationId}/turns/${turnId}/retry`,
      {
        requestId: payload.requestId,
        timeZone,
      },
    );
    if (!response.data?.data?.turnId) {
      throw new ApiError(
        "Endpoint not found or invalid turn response",
        404,
        "http",
      );
    }
    return response.data.data;
  },

  async editTurn(
    conversationId: string,
    turnId: string,
    payload: {
      requestId: string;
      userInput: string;
      mode?: "auto" | "ask";
      timeZone?: string;
    },
  ): Promise<TurnSnapshot> {
    let timeZone = payload.timeZone;
    if (!timeZone) {
      try {
        timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        /* The server supplies its fallback time zone. */
      }
    }
    const response = await axiosInstance.post<{ data: TurnSnapshot }>(
      `/api/ai/conversations/${conversationId}/turns/${turnId}/edit`,
      {
        requestId: payload.requestId,
        userInput: payload.userInput,
        mode: payload.mode,
        timeZone,
      },
    );
    if (!response.data?.data?.turnId) {
      throw new ApiError(
        "Endpoint not found or invalid turn response",
        404,
        "http",
      );
    }
    return response.data.data;
  },

  async subscribeTurn(options: {
    conversationId: string;
    turnId: string;
    after: number;
    signal: AbortSignal;
    onEvent(event: ChatStreamEvent): void;
  }): Promise<void> {
    const { conversationId, turnId, after, signal, onEvent } = options;

    if (signal.aborted) {
      return;
    }

    const url = `${env.serverUrl || ""}/api/ai/conversations/${conversationId}/turns/${turnId}/events?after=${after}`;
    const sessionRevision = useAuthStore.getState().sessionRevision;
    const isCurrentSession = () =>
      useAuthStore.getState().sessionRevision === sessionRevision;

    const readError = async (response: Response) => {
      let message = `HTTP ${response.status}`;
      let serverCode: string | undefined;
      try {
        const errorJson = await response.json();
        if (typeof errorJson?.message === "string") {
          message = errorJson.message;
        } else if (typeof errorJson?.error === "string") {
          message = errorJson.error;
        }
        if (typeof errorJson?.code === "string") {
          serverCode = errorJson.code;
        }
      } catch {
        // Non-JSON error body
      }
      const quota = normalizeQuotaError(
        response.status,
        serverCode,
        readRetryAfterHeader(response.headers),
      );
      return {
        message: quota?.message ?? message,
        serverCode,
        retryAfterSeconds: quota?.retryAfterSeconds,
      };
    };

    const fetchStream = async (authToken: string | null) => {
      return fetch(url, {
        method: "GET",
        headers: {
          Accept: "text/event-stream",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        signal,
      });
    };

    let token = await getAccessToken();
    if (!isCurrentSession()) {
      return;
    }

    let response = await fetchStream(token);
    if (!isCurrentSession()) {
      return;
    }

    if (response.status === 401) {
      const failure = await readError(response);
      if (failure.serverCode === AUTH_SESSION_REVOKED) {
        await handleTerminalAuthFailure({ sessionRevision });
        throw new ApiError(
          failure.message,
          401,
          "http",
          undefined,
          undefined,
          failure.serverCode,
        );
      }
      // Attempt token refresh and retry opening stream once
      try {
        token = await refreshAccessToken();
      } catch (error) {
        if (!isCurrentSession()) {
          return;
        }
        throw error;
      }
      if (!isCurrentSession()) {
        return;
      }
      response = await fetchStream(token);
      if (!isCurrentSession()) {
        return;
      }
      if (response.status === 401) {
        const retryFailure = await readError(response);
        if (retryFailure.serverCode === AUTH_SESSION_REVOKED) {
          await handleTerminalAuthFailure({ sessionRevision });
          throw new ApiError(
            retryFailure.message,
            401,
            "http",
            undefined,
            undefined,
            retryFailure.serverCode,
          );
        }
      }
    }

    if (!response.ok) {
      const failure = await readError(response);
      throw new ApiError(
        failure.message,
        response.status,
        "http",
        undefined,
        undefined,
        failure.serverCode,
        undefined,
        failure.retryAfterSeconds,
      );
    }

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/event-stream")) {
      throw new ApiError(
        `Expected text/event-stream but received ${contentType}`,
        response.status,
        "http",
      );
    }

    if (!response.body) {
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    const onAbort = () => {
      reader.cancel().catch(() => {});
    };
    signal.addEventListener("abort", onAbort, { once: true });

    try {
      while (!signal.aborted && isCurrentSession()) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });

        let match: RegExpExecArray | null;
        while ((match = /(?:\r\n\r\n|\n\n|\r\r)/.exec(buffer)) !== null) {
          const frameText = buffer.slice(0, match.index);
          buffer = buffer.slice(match.index + match[0].length);
          if (signal.aborted || !isCurrentSession()) {
            return;
          }
          parseAndEmitFrame(frameText, (event) => {
            if (signal.aborted || !isCurrentSession()) {
              return;
            }
            onEvent(event);
          });
        }
        if (buffer.length > 32 * 1024)
          throw new ApiError("SSE frame exceeds size limit", 0, "http");
      }
    } finally {
      signal.removeEventListener("abort", onAbort);
      try {
        await reader.cancel();
      } catch {
        // Ignore already cancelled errors
      }
      reader.releaseLock();
    }
  },
};
