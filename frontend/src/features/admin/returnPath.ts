const FALLBACK_PATH = "/v2/dashboard";
const RETURN_STORAGE_KEY = "orbit.admin.return";

const EXACT_V2_PATHS = new Set([
  "/v2/dashboard",
  "/v2/calendar",
  "/v2/statistics",
  "/v2/notifications",
  "/v2/settings",
  "/v2/agents",
  "/v2/agents/skills",
]);

const EXACT_V1_PATHS = new Set([
  "/dashboard",
  "/calendar",
  "/categories",
  "/statistics",
  "/settings",
  "/profile",
  "/notifications",
  "/agent",
  "/agent/skills",
  "/agent/skills/new",
]);

const REDIRECT_PARAM_PATTERN =
  /^(redirect|redirect_uri|redirecturl|return|returnto|return_to|next|url|target|continue|callback)$/i;

function isAllowedSkillChild(pathname: string, prefix: string): boolean {
  if (!pathname.startsWith(prefix)) return false;
  const rest = pathname.slice(prefix.length);
  return rest.length > 0 && !rest.includes("/");
}

function isAllowedPersonalPath(pathname: string): boolean {
  if (pathname === "/v2") return true;
  if (EXACT_V2_PATHS.has(pathname)) return true;
  if (isAllowedSkillChild(pathname, "/v2/agents/skills/")) return true;
  if (EXACT_V1_PATHS.has(pathname)) return true;
  if (isAllowedSkillChild(pathname, "/agent/skills/")) return true;
  return false;
}

function hasControlOrWhitespace(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) <= 0x1f) return true;
  }
  return /\s/.test(value);
}

function isSafeSearch(search: string): boolean {
  if (!search) return true;
  if (!search.startsWith("?") || search.length === 1) return false;
  if (search.includes("\\") || hasControlOrWhitespace(search)) return false;
  const params = new URLSearchParams(search.slice(1));
  for (const [key, value] of params) {
    if (REDIRECT_PARAM_PATTERN.test(key)) return false;
    if (
      value.includes("\\") ||
      value.includes("//") ||
      /^[a-z][a-z0-9+.-]*:/i.test(value)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Accepts only recognized internal personal routes. Anything else falls back to
 * the V2 dashboard; admin/auth routes and arbitrary redirect URLs are rejected.
 */
export function safePersonalPath(value: string): string {
  if (typeof value !== "string") return FALLBACK_PATH;
  const candidate = value.trim();
  if (!candidate || candidate !== value) return FALLBACK_PATH;
  if (
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.startsWith("/\\") ||
    candidate.includes("\\") ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate) ||
    hasControlOrWhitespace(candidate)
  ) {
    return FALLBACK_PATH;
  }

  let url: URL;
  try {
    url = new URL(candidate, "http://orbit.local");
  } catch {
    return FALLBACK_PATH;
  }
  if (url.origin !== "http://orbit.local") return FALLBACK_PATH;

  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  if (!isAllowedPersonalPath(pathname)) return FALLBACK_PATH;
  if (!isSafeSearch(url.search)) return FALLBACK_PATH;
  if (url.hash && (/[\\\s]/.test(url.hash) || url.hash.includes("//"))) {
    return FALLBACK_PATH;
  }

  const resolvedPath = pathname === "/v2" ? "/v2/dashboard" : pathname;
  return `${resolvedPath}${url.search}${url.hash}`;
}

type StoredReturn = {
  actorId: string;
  path: string;
};

/** Stores the last safe personal path for the active account in this tab session. */
export function rememberReturnPath(actorId: string, path: string): void {
  if (!actorId) return;
  try {
    const record: StoredReturn = {
      actorId,
      path: safePersonalPath(path),
    };
    sessionStorage.setItem(RETURN_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Session storage can be unavailable; the dashboard fallback still works.
  }
}

/** Clears the stored return path, e.g. when the signed-in account changes. */
export function clearReturnPath(): void {
  try {
    sessionStorage.removeItem(RETURN_STORAGE_KEY);
  } catch {
    // Session storage can be unavailable.
  }
}

/** Reads the last safe path for this account; other accounts fall back. */
export function readReturnPath(actorId: string): string {
  if (!actorId) return FALLBACK_PATH;
  try {
    const raw = sessionStorage.getItem(RETURN_STORAGE_KEY);
    if (!raw) return FALLBACK_PATH;
    const parsed = JSON.parse(raw) as Partial<StoredReturn>;
    if (parsed.actorId !== actorId) {
      sessionStorage.removeItem(RETURN_STORAGE_KEY);
      return FALLBACK_PATH;
    }
    return typeof parsed.path === "string"
      ? safePersonalPath(parsed.path)
      : FALLBACK_PATH;
  } catch {
    return FALLBACK_PATH;
  }
}
