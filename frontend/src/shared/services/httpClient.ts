import i18n from "../i18n";
import axios, {
  type AxiosError,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from "axios";
import { env } from "../../config/env";
import { useAuthStore } from "../../stores/useAuthStore";
import {
  ApiError,
  normalizeQuotaError,
  readRetryAfterHeader,
  type ValidationIssueDetail,
} from "./apiError";
import {
  AUTH_SESSION_REVOKED,
  handleTerminalAuthFailure,
  isExpired,
  refreshAccessToken,
} from "./authSession";

export type RequestOptions = Pick<
  AxiosRequestConfig,
  "signal" | "headers" | "params"
>;

type AuthRequestConfig = InternalAxiosRequestConfig & {
  _retry?: boolean;
  _authSessionRevision?: number;
};

const axiosInstance = axios.create({
  baseURL: env.serverUrl,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
});

const SENSITIVE_API_PATTERN = /(?:^|\/)api\/(?:admin|auth)(?:\/|\?|$)/;

const canDebug = (url: string | undefined): boolean =>
  env.apiDebug && !!url && !SENSITIVE_API_PATTERN.test(url);

const normalizeToApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) {
    return error;
  }

  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<{
      message?: string;
      code?: unknown;
      details?: unknown;
    }>;
    const status = axiosErr.response?.status;
    const data = axiosErr.response?.data;
    const backendMessage =
      typeof data?.message === "string" ? data.message : undefined;
    const serverCode = typeof data?.code === "string" ? data.code : undefined;
    const details = Array.isArray(data?.details)
      ? data.details.filter(
          (item): item is ValidationIssueDetail =>
            typeof item === "object" &&
            item !== null &&
            "fieldName" in item &&
            typeof (item as { fieldName?: unknown }).fieldName === "string" &&
            "message" in item &&
            typeof (item as { message?: unknown }).message === "string",
        )
      : undefined;

    if (
      axiosErr.code === "ECONNABORTED" ||
      axiosErr.message?.toLowerCase().includes("timeout")
    ) {
      return new ApiError(
        backendMessage || i18n.t("network.timeout"),
        status,
        "timeout",
        axiosErr.code,
        axiosErr,
        serverCode,
        details?.length ? details : undefined,
      );
    }

    if (!axiosErr.response) {
      if (axiosErr.request) {
        return new ApiError(
          i18n.t("network.noResponse"),
          undefined,
          "network",
          axiosErr.code,
          axiosErr,
        );
      }
      return new ApiError(
        axiosErr.message || i18n.t("network.error"),
        undefined,
        "network",
        axiosErr.code,
        axiosErr,
      );
    }

    const quota = normalizeQuotaError(
      status,
      serverCode,
      readRetryAfterHeader(axiosErr.response.headers),
    );
    return new ApiError(
      quota?.message ??
        backendMessage ??
        axiosErr.message ??
        i18n.t("network.generic"),
      status,
      "http",
      axiosErr.code,
      axiosErr,
      serverCode,
      details?.length ? details : undefined,
      quota?.retryAfterSeconds,
    );
  }

  if (error instanceof Error) {
    return new ApiError(error.message, undefined, "http", undefined, error);
  }

  return new ApiError(
    i18n.t("unexpectedError"),
    undefined,
    "http",
    undefined,
    error,
  );
};

const isPublicAuthEndpoint = (url: string) =>
  ["login", "register", "refresh", "logout"].some((name) =>
    url.includes(`/api/auth/${name}`),
  );

const requestRevision = (
  config: InternalAxiosRequestConfig | undefined,
): number | undefined =>
  (config as AuthRequestConfig | undefined)?._authSessionRevision;

// Request interceptor
axiosInstance.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    if (canDebug(config.url)) {
      console.log("Request:", config.method?.toUpperCase(), config.url);
      console.log("Request data:", config.data);
      console.log("Base URL:", config.baseURL);
    }

    // AI endpoints timeout is 10 minutes (600,000ms)
    if (config.url?.includes("/api/ai/")) {
      config.timeout = 600000;
    }

    let token = useAuthStore.getState().token;
    if (
      !isPublicAuthEndpoint(config.url ?? "") &&
      useAuthStore.getState().refreshToken &&
      (!token || isExpired(token))
    ) {
      token = await refreshAccessToken();
    }
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    } else {
      delete config.headers.Authorization;
    }
    (config as AuthRequestConfig)._authSessionRevision =
      useAuthStore.getState().sessionRevision;

    return config;
  },
  (error) => {
    if (canDebug(error?.config?.url)) {
      console.error("Request error:", error);
    }
    return Promise.reject(normalizeToApiError(error));
  },
);

// Response interceptor
axiosInstance.interceptors.response.use(
  (response) => {
    if (canDebug(response.config.url)) {
      console.log("Response received:", response.status, response.data);
    }
    return response;
  },
  async (error) => {
    const originalRequest = error?.config as AuthRequestConfig | undefined;

    if (canDebug(originalRequest?.url)) {
      console.error("Response error:", error);
    }

    if (!axios.isAxiosError(error) || !error.response) {
      return Promise.reject(normalizeToApiError(error));
    }

    const { status, data } = error.response;
    const requestUrl = originalRequest?.url ?? "";
    const serverCode =
      typeof data?.code === "string" ? (data.code as string) : undefined;

    if (status === 401) {
      // A rejected current password is not an expired or revoked session.
      if (
        serverCode === "USER_0003" &&
        requestUrl === "/api/auth/change-password"
      ) {
        return Promise.reject(
          new ApiError(
            i18n.t("settings:profile.incorrectCurrentPassword"),
            status,
            "http",
            error.code,
            undefined,
            serverCode,
          ),
        );
      }
      if (isPublicAuthEndpoint(requestUrl)) {
        return Promise.reject(normalizeToApiError(error));
      }

      const revision = requestRevision(originalRequest);

      if (serverCode === AUTH_SESSION_REVOKED) {
        await handleTerminalAuthFailure({ sessionRevision: revision });
        return Promise.reject(normalizeToApiError(error));
      }

      if (!originalRequest || originalRequest._retry) {
        if (
          revision === undefined ||
          useAuthStore.getState().sessionRevision === revision
        ) {
          await handleTerminalAuthFailure({ sessionRevision: revision });
        }
        return Promise.reject(normalizeToApiError(error));
      }

      if (
        revision !== undefined &&
        useAuthStore.getState().sessionRevision !== revision
      ) {
        return Promise.reject(normalizeToApiError(error));
      }

      originalRequest._retry = true;
      // A late 401 may belong to the token that another request already replaced.
      const currentToken = useAuthStore.getState().token;
      if (
        currentToken &&
        originalRequest.headers.Authorization !== `Bearer ${currentToken}`
      ) {
        return axiosInstance(originalRequest);
      }
      if (!useAuthStore.getState().refreshToken) {
        await handleTerminalAuthFailure({ sessionRevision: revision });
        return Promise.reject(normalizeToApiError(error));
      }
      await refreshAccessToken();
      if (
        revision !== undefined &&
        useAuthStore.getState().sessionRevision !== revision
      ) {
        return Promise.reject(normalizeToApiError(error));
      }
      return axiosInstance(originalRequest);
    }

    return Promise.reject(normalizeToApiError(error));
  },
);

export default axiosInstance;
