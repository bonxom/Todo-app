import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import MockAdapter from "axios-mock-adapter";
import axiosInstance from "../httpClient";
import { chatStreamService } from "../chatStreamService";
import { ApiError } from "../apiError";
import { setLanguage } from "../../i18n";
import { useAuthStore } from "@/stores/useAuthStore";

type QuotaApiError = ApiError & {
  readonly retryAfterSeconds?: number;
};

const RAW_SENTINEL = "RAW_SENTINEL_7f3a private@example.com notes.txt";

const captureApiError = async (
  request: Promise<unknown>,
): Promise<ApiError> => {
  try {
    await request;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error("Expected the request to reject with ApiError");
};

describe("quota admission error normalization", () => {
  let mock: MockAdapter;
  let rootMock: MockAdapter;

  beforeEach(() => {
    mock = new MockAdapter(axiosInstance);
    rootMock = new MockAdapter(axios);
    rootMock.onPost(new RegExp("/api/auth/refresh")).reply(500, {});
    localStorage.clear();
    useAuthStore.getState().clearSession();
    useAuthStore.getState().setSession({
      accessToken: "valid-token",
      refreshToken: "valid-refresh",
    });
  });

  afterEach(async () => {
    mock.restore();
    rootMock.restore();
    vi.unstubAllGlobals();
    await setLanguage("en");
    useAuthStore.getState().clearSession();
  });

  it.each([
    ["en", "Daily AI operation limit reached"],
    ["vi", "Đã đạt giới hạn lượt sử dụng AI trong ngày"],
  ] as const)(
    "normalizes 429 AI_QUOTA_EXCEEDED in %s, keeps Retry-After seconds, and never retries the denied request",
    async (language, expectedMessage) => {
      const url = "/api/ai/conversations/conv-429/turns";
      mock
        .onPost(url)
        .reply(
          429,
          { code: "AI_QUOTA_EXCEEDED", message: RAW_SENTINEL },
          { "Retry-After": "45" },
        );
      await setLanguage(language);
      const sessionBefore = useAuthStore.getState();

      const error = await captureApiError(
        axiosInstance.post(url, { userInput: "hello" }),
      );

      expect(error).toBeInstanceOf(ApiError);
      expect(error.kind).toBe("http");
      expect(error.status).toBe(429);
      expect(error.serverCode).toBe("AI_QUOTA_EXCEEDED");
      expect(error.message).toBe(expectedMessage);
      expect(error.message).not.toBe(RAW_SENTINEL);
      expect(error.message).not.toContain("private@example.com");
      expect(error.message).not.toContain("RAW_SENTINEL");
      expect((error as QuotaApiError).retryAfterSeconds).toBe(45);

      expect(mock.history.post).toHaveLength(1);
      expect(rootMock.history.post).toHaveLength(0);
      expect(useAuthStore.getState().token).toBe(sessionBefore.token);
      expect(useAuthStore.getState().refreshToken).toBe(
        sessionBefore.refreshToken,
      );
      expect(useAuthStore.getState().sessionRevision).toBe(
        sessionBefore.sessionRevision,
      );
    },
  );

  it.each([
    ["en", "AI temporarily unavailable"],
    ["vi", "AI tạm thời không khả dụng"],
  ] as const)(
    "normalizes 503 AI_QUOTA_UNAVAILABLE in %s without retrying or leaking raw details",
    async (language, expectedMessage) => {
      const url = "/api/ai/conversations/conv-503/turns";
      mock
        .onPost(url)
        .reply(
          503,
          { code: "AI_QUOTA_UNAVAILABLE", message: RAW_SENTINEL },
          { "Retry-After": "12" },
        );
      await setLanguage(language);
      const sessionBefore = useAuthStore.getState();

      const error = await captureApiError(
        axiosInstance.post(url, { userInput: "hello" }),
      );

      expect(error.status).toBe(503);
      expect(error.serverCode).toBe("AI_QUOTA_UNAVAILABLE");
      expect(error.message).toBe(expectedMessage);
      expect(error.message).not.toContain("RAW_SENTINEL");
      expect(error.message).not.toContain("private@example.com");
      expect((error as QuotaApiError).retryAfterSeconds).toBeUndefined();

      expect(mock.history.post).toHaveLength(1);
      expect(rootMock.history.post).toHaveLength(0);
      expect(useAuthStore.getState().token).toBe(sessionBefore.token);
      expect(useAuthStore.getState().refreshToken).toBe(
        sessionBefore.refreshToken,
      );
    },
  );

  it.each([
    [
      413,
      "STORAGE_QUOTA_EXCEEDED",
      "en",
      /storage|space|file|attachment|upload/i,
    ],
    [
      413,
      "STORAGE_QUOTA_EXCEEDED",
      "vi",
      /bộ nhớ|dung lượng|lưu trữ|tệp|đính kèm|tải lên/i,
    ],
    [
      503,
      "STORAGE_QUOTA_UNAVAILABLE",
      "en",
      /storage|space|file|attachment|upload/i,
    ],
    [
      503,
      "STORAGE_QUOTA_UNAVAILABLE",
      "vi",
      /bộ nhớ|dung lượng|lưu trữ|tệp|đính kèm|tải lên/i,
    ],
  ] as const)(
    "normalizes %i %s in %s to a safe localized message",
    async (status, serverCode, language, localizedPattern) => {
      const url = "/api/ai/conversations/conv-storage/attachments";
      mock.onPost(url).reply(status, {
        code: serverCode,
        message: RAW_SENTINEL,
        details: {
          plan: "FREE",
          limitBytes: 100000000,
          usedBytes: 100000000,
          incomingBytes: 10,
        },
      });
      await setLanguage(language);
      const sessionBefore = useAuthStore.getState();

      const error = await captureApiError(
        axiosInstance.post(url, new FormData()),
      );

      expect(error.status).toBe(status);
      expect(error.serverCode).toBe(serverCode);
      expect(error.message).toBeTruthy();
      expect(error.message).not.toBe(RAW_SENTINEL);
      expect(error.message).not.toContain("RAW_SENTINEL");
      expect(error.message).not.toContain("private@example.com");
      expect(error.message).not.toContain("notes.txt");
      expect(error.message).toMatch(localizedPattern);
      expect((error as QuotaApiError).retryAfterSeconds).toBeUndefined();

      expect(mock.history.post).toHaveLength(1);
      expect(rootMock.history.post).toHaveLength(0);
      expect(useAuthStore.getState().token).toBe(sessionBefore.token);
      expect(useAuthStore.getState().refreshToken).toBe(
        sessionBefore.refreshToken,
      );
    },
  );

  it.each([
    ["en", 429, "AI_QUOTA_EXCEEDED", "Daily AI operation limit reached", 17],
    [
      "vi",
      503,
      "AI_QUOTA_UNAVAILABLE",
      "AI tạm thời không khả dụng",
      undefined,
    ],
  ] as const)(
    "normalizes SSE pre-stream %i %s in %s without refreshing the session",
    async (language, status, serverCode, expectedMessage, retryAfter) => {
      await setLanguage(language);
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ code: serverCode, message: RAW_SENTINEL }),
          {
            status,
            headers: {
              "Content-Type": "application/json",
              ...(retryAfter !== undefined
                ? { "Retry-After": String(retryAfter) }
                : {}),
            },
          },
        ),
      );
      vi.stubGlobal("fetch", fetchMock);
      const onEvent = vi.fn();
      const sessionBefore = useAuthStore.getState();

      const error = await captureApiError(
        chatStreamService.subscribeTurn({
          conversationId: "conv-sse",
          turnId: "turn-sse",
          after: 0,
          signal: new AbortController().signal,
          onEvent,
        }),
      );

      expect(error).toBeInstanceOf(ApiError);
      expect(error.status).toBe(status);
      expect(error.serverCode).toBe(serverCode);
      expect(error.message).toBe(expectedMessage);
      expect(error.message).not.toContain("RAW_SENTINEL");
      expect(error.message).not.toContain("private@example.com");
      expect((error as QuotaApiError).retryAfterSeconds).toBe(retryAfter);
      expect(onEvent).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(rootMock.history.post).toHaveLength(0);
      expect(useAuthStore.getState().token).toBe(sessionBefore.token);
      expect(useAuthStore.getState().refreshToken).toBe(
        sessionBefore.refreshToken,
      );
      expect(useAuthStore.getState().sessionRevision).toBe(
        sessionBefore.sessionRevision,
      );
    },
  );

  it("does not retry with or clear a newer session when a stale request receives a quota denial", async () => {
    const url = "/api/ai/conversations/conv-stale/turns";
    mock.onPost(url).reply(async () => {
      useAuthStore.getState().setSession({
        accessToken: "newer-token",
        refreshToken: "newer-refresh",
      });
      return [
        429,
        { code: "AI_QUOTA_EXCEEDED", message: RAW_SENTINEL },
        { "Retry-After": "8" },
      ];
    });
    const sessionBefore = useAuthStore.getState();

    const error = await captureApiError(
      axiosInstance.post(url, { userInput: "stale request" }),
    );

    expect(error.status).toBe(429);
    expect(error.serverCode).toBe("AI_QUOTA_EXCEEDED");
    expect(error.message).toBe("Daily AI operation limit reached");
    expect((error as QuotaApiError).retryAfterSeconds).toBe(8);
    expect(mock.history.post).toHaveLength(1);
    expect(rootMock.history.post).toHaveLength(0);
    expect(useAuthStore.getState().token).toBe("newer-token");
    expect(useAuthStore.getState().refreshToken).toBe("newer-refresh");
    expect(useAuthStore.getState().sessionRevision).toBe(
      sessionBefore.sessionRevision + 1,
    );
  });
});
