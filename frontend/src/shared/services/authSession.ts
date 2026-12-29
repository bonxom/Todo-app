import i18n from "../i18n";
import axios from "axios";
import { env } from "../../config/env";
import { useAuthStore } from "../../stores/useAuthStore";
import { ApiError } from "./apiError";
import { readAuthSnapshot } from "./authStorage";
import { resetUserCache } from "./sessionCache";

export const AUTH_SESSION_REVOKED = "AUTH_SESSION_REVOKED";

let refreshPromise: Promise<string> | null = null;
let terminalFailurePromise: Promise<void> | null = null;
let terminalFailureRevision: number | null = null;

export const isExpired = (token: string): boolean => {
  try {
    const payload = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    return (
      typeof payload.exp === "number" &&
      payload.exp * 1000 <= Date.now() + 30_000
    );
  } catch {
    return false;
  }
};

const redirectToLogin = (): void => {
  if (typeof window === "undefined") return;
  const currentPath = window.location.pathname;
  if (!["/login", "/register"].includes(currentPath)) {
    window.location.replace("/login");
  }
};

export interface TerminalAuthFailureOptions {
  /** Session revision the failed request belonged to. */
  sessionRevision?: number;
}

export const handleTerminalAuthFailure = (
  options: TerminalAuthFailureOptions = {},
): Promise<void> => {
  const expectedRevision = options.sessionRevision;
  const current = useAuthStore.getState();

  // A stale response must never clear a newer session.
  if (
    expectedRevision !== undefined &&
    current.sessionRevision !== expectedRevision
  ) {
    return Promise.resolve();
  }
  if (!current.token && !current.refreshToken) {
    redirectToLogin();
    return Promise.resolve();
  }
  if (
    terminalFailurePromise &&
    terminalFailureRevision === current.sessionRevision
  ) {
    return terminalFailurePromise;
  }

  const revision = current.sessionRevision;
  terminalFailureRevision = revision;
  terminalFailurePromise = (async () => {
    try {
      await resetUserCache();
    } finally {
      const latest = useAuthStore.getState();
      if (latest.sessionRevision === revision) {
        if (latest.token || latest.refreshToken) {
          latest.clearSession();
        }
        redirectToLogin();
      }
    }
  })().finally(() => {
    if (terminalFailureRevision === revision) {
      terminalFailurePromise = null;
      terminalFailureRevision = null;
    }
  });

  return terminalFailurePromise;
};

export const refreshAccessToken = (): Promise<string> => {
  if (refreshPromise) return refreshPromise;
  const revision = useAuthStore.getState().sessionRevision;
  const previousToken = useAuthStore.getState().token;

  const rotate = async (): Promise<string> => {
    const stored = readAuthSnapshot();
    if (
      useAuthStore.getState().sessionRevision !== revision ||
      !stored.refreshToken
    ) {
      throw new ApiError(i18n.t("network.changed"), 401, "http");
    }
    if (
      stored.token &&
      stored.token !== previousToken &&
      !isExpired(stored.token)
    ) {
      useAuthStore.getState().updateTokens({
        accessToken: stored.token,
        refreshToken: stored.refreshToken,
      });
      return stored.token;
    }
    const response = await axios.post(
      `${env.serverUrl || ""}/api/auth/refresh`,
      {
        refreshToken: stored.refreshToken,
      },
      { timeout: 30000 },
    );
    const accessToken = response.data.accessToken || response.data.token;
    if (typeof accessToken !== "string" || !accessToken) {
      throw new ApiError(i18n.t("network.refresh"), 502, "http");
    }
    if (
      useAuthStore.getState().sessionRevision !== revision ||
      readAuthSnapshot().refreshToken !== stored.refreshToken
    ) {
      throw new ApiError(i18n.t("network.changed"), 401, "http");
    }
    useAuthStore
      .getState()
      .updateTokens({ accessToken, refreshToken: response.data.refreshToken });
    return accessToken;
  };

  refreshPromise = Promise.resolve(
    typeof navigator !== "undefined" && navigator.locks
      ? navigator.locks.request("orbit-auth-refresh", rotate)
      : rotate(),
  )
    .then((token) => token)
    .catch(async (error) => {
      const status = error?.response?.status ?? error?.status;
      const serverCode =
        typeof error?.response?.data?.code === "string"
          ? (error.response.data.code as string)
          : typeof error?.serverCode === "string"
            ? (error.serverCode as string)
            : undefined;
      if (
        [401, 403].includes(status) &&
        useAuthStore.getState().sessionRevision === revision
      ) {
        await handleTerminalAuthFailure({ sessionRevision: revision });
      }
      if (error instanceof ApiError) {
        throw error;
      }
      throw new ApiError(
        error?.response?.data?.message ||
          error?.message ||
          i18n.t("network.generic"),
        status,
        "http",
        error?.code,
        error,
        serverCode,
      );
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
};

export const getAccessToken = async (): Promise<string | null> => {
  const token = useAuthStore.getState().token;
  if (token && !isExpired(token)) {
    return token;
  }
  if (useAuthStore.getState().refreshToken) {
    return await refreshAccessToken();
  }
  return null;
};
