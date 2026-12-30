import type { AuthSession, AuthSnapshot, User } from "../types/domain";

const AUTH_TOKEN_KEY = "token";
const AUTH_REFRESH_TOKEN_KEY = "refreshToken";
const AUTH_USER_KEY = "user";

const canUseStorage = (): boolean =>
  typeof window !== "undefined" && typeof window.localStorage !== "undefined";

const TAB_SESSION = "orbit.tabSession";
const activeStorage = () =>
  sessionStorage.getItem(TAB_SESSION) ? sessionStorage : localStorage;

export const getStoredToken = (): string | null => {
  if (!canUseStorage()) return null;
  return activeStorage().getItem(AUTH_TOKEN_KEY);
};

export const getStoredRefreshToken = (): string | null => {
  if (!canUseStorage()) return null;
  return activeStorage().getItem(AUTH_REFRESH_TOKEN_KEY);
};

export const getStoredUser = (): User | null => {
  if (!canUseStorage()) return null;
  const storedUser = activeStorage().getItem(AUTH_USER_KEY);
  if (!storedUser) return null;
  try {
    return JSON.parse(storedUser) as User;
  } catch {
    activeStorage().removeItem(AUTH_USER_KEY);
    return null;
  }
};

export const readAuthSnapshot = (): AuthSnapshot => ({
  token: getStoredToken(),
  refreshToken: getStoredRefreshToken(),
  user: getStoredUser(),
});

export const persistAuthSession = (
  session: AuthSession,
  remember = true,
): AuthSnapshot => {
  if (!canUseStorage()) {
    const effectiveToken = session.accessToken || session.token || null;
    return {
      token: effectiveToken,
      refreshToken: session.refreshToken || null,
      user: session.user || null,
    };
  }

  const effectiveToken = session.accessToken || session.token || null;

  clearStoredAuth();
  if (!remember) sessionStorage.setItem(TAB_SESSION, "1");
  if (effectiveToken) {
    activeStorage().setItem(AUTH_TOKEN_KEY, effectiveToken);
  } else {
    activeStorage().removeItem(AUTH_TOKEN_KEY);
  }

  if (session.refreshToken) {
    activeStorage().setItem(AUTH_REFRESH_TOKEN_KEY, session.refreshToken);
  } else {
    activeStorage().removeItem(AUTH_REFRESH_TOKEN_KEY);
  }

  if (session.user) {
    activeStorage().setItem(AUTH_USER_KEY, JSON.stringify(session.user));
  } else {
    activeStorage().removeItem(AUTH_USER_KEY);
  }

  return readAuthSnapshot();
};

export const updateStoredTokens = (tokens: {
  token?: string;
  accessToken?: string;
  refreshToken?: string;
}): { token: string | null; refreshToken: string | null } => {
  if (!canUseStorage()) {
    return {
      token: tokens.accessToken || tokens.token || null,
      refreshToken: tokens.refreshToken || null,
    };
  }

  const effectiveToken = tokens.accessToken || tokens.token;
  if (effectiveToken) {
    activeStorage().setItem(AUTH_TOKEN_KEY, effectiveToken);
  }

  if (tokens.refreshToken) {
    activeStorage().setItem(AUTH_REFRESH_TOKEN_KEY, tokens.refreshToken);
  }

  return {
    token: getStoredToken(),
    refreshToken: getStoredRefreshToken(),
  };
};

export const updateStoredUser = (user: User | null): void => {
  if (!canUseStorage()) return;
  if (!user) {
    activeStorage().removeItem(AUTH_USER_KEY);
  } else {
    activeStorage().setItem(AUTH_USER_KEY, JSON.stringify(user));
  }
};

export const clearStoredAuth = (): void => {
  if (!canUseStorage()) return;
  for (const storage of [sessionStorage, localStorage]) {
    storage.removeItem(AUTH_TOKEN_KEY);
    storage.removeItem(AUTH_REFRESH_TOKEN_KEY);
    storage.removeItem(AUTH_USER_KEY);
  }
  sessionStorage.removeItem(TAB_SESSION);
};
