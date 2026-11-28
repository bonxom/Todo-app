import type {
  FormSubmitInput,
  FormValue,
  FormValues,
} from "@/shared/types/A2UI/uiForm";

export const MAX_FORM_SURFACE_SESSIONS = 20;
export const MAX_CONVERSATION_FORM_DRAFT_BYTES = 64 * 1024;

export type UiFormConflictState = {
  baseUpdatedAt?: string;
  message: string;
};

export type UiFormSession = {
  values: FormValues;
  baseline: FormValues;
  baseUpdatedAt?: string;
  dirty: boolean;
  errors: Record<string, string>;
  pending: FormSubmitInput | null;
  conflict: UiFormConflictState | null;
  generation: number;
};

export type UiFormSessionEntry =
  | UiFormSession
  | { forms: Record<string, UiFormSession> };

const sessionConversationIndex = new WeakMap<
  Map<string, unknown>,
  Map<string, string>
>();

const activeSurfaceRegistry = new WeakMap<
  Map<string, unknown>,
  Map<string, number>
>();

const surfaceListeners = new WeakMap<
  Map<string, unknown>,
  Map<string, Set<() => void>>
>();

const mapListeners = new WeakMap<Map<string, unknown>, Set<() => void>>();

function notifySessionListeners(
  map: Map<string, unknown>,
  surfaceId?: string,
): void {
  if (surfaceId) {
    const perSurface = surfaceListeners.get(map)?.get(surfaceId);
    if (perSurface) {
      for (const listener of perSurface) listener();
    }
  }
  const all = mapListeners.get(map);
  if (all) {
    for (const listener of all) listener();
  }
}

export function subscribeUiFormSession(
  map: Map<string, unknown>,
  surfaceId: string,
  listener: () => void,
): () => void {
  let bySurface = surfaceListeners.get(map);
  if (!bySurface) {
    bySurface = new Map();
    surfaceListeners.set(map, bySurface);
  }
  let listeners = bySurface.get(surfaceId);
  if (!listeners) {
    listeners = new Set();
    bySurface.set(surfaceId, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) bySurface.delete(surfaceId);
  };
}

export function subscribeUiFormSessionMap(
  map: Map<string, unknown>,
  listener: () => void,
): () => void {
  let listeners = mapListeners.get(map);
  if (!listeners) {
    listeners = new Set();
    mapListeners.set(map, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function registerActiveFormSurface(
  map: Map<string, unknown>,
  surfaceId: string,
): () => void {
  let counts = activeSurfaceRegistry.get(map);
  if (!counts) {
    counts = new Map();
    activeSurfaceRegistry.set(map, counts);
  }
  counts.set(surfaceId, (counts.get(surfaceId) ?? 0) + 1);
  return () => {
    const next = (counts.get(surfaceId) ?? 1) - 1;
    if (next <= 0) counts.delete(surfaceId);
    else counts.set(surfaceId, next);
  };
}

export function clearUiFormSessions(map: Map<string, unknown>): void {
  map.clear();
  sessionConversationIndex.get(map)?.clear();
  notifySessionListeners(map);
}

const computeDirty = (values: FormValues, baseline: FormValues): boolean => {
  const keys = new Set([...Object.keys(values), ...Object.keys(baseline)]);
  for (const key of keys) {
    if (values[key] !== baseline[key]) return true;
  }
  return false;
};

const isSessionHeld = (sess: UiFormSession): boolean =>
  sess.dirty ||
  sess.pending !== null ||
  sess.conflict !== null ||
  Object.keys(sess.errors).length > 0;

const isEntryDirty = (entry: unknown): boolean => {
  if (!entry || typeof entry !== "object") return false;
  if (
    "dirty" in entry &&
    typeof (entry as { dirty: unknown }).dirty === "boolean"
  ) {
    return isSessionHeld(entry as UiFormSession);
  }
  if (
    "forms" in entry &&
    typeof (entry as { forms?: unknown }).forms === "object"
  ) {
    const forms = (entry as { forms: Record<string, UiFormSession> }).forms;
    return Object.values(forms).some(isSessionHeld);
  }
  return false;
};

const utf8JsonBytes = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value)).length;

export function createUiFormSession(
  baseline: FormValues,
  baseUpdatedAt?: string,
  generation = 0,
): UiFormSession {
  const clonedBaseline = { ...baseline };
  return {
    values: { ...clonedBaseline },
    baseline: clonedBaseline,
    ...(baseUpdatedAt !== undefined ? { baseUpdatedAt } : {}),
    dirty: false,
    errors: {},
    pending: null,
    conflict: null,
    generation,
  };
}

export function editUiFormField(
  session: UiFormSession,
  fieldKey: string,
  value: FormValue,
): UiFormSession {
  const nextValues: FormValues = {
    ...session.values,
    [fieldKey]: value,
  };
  const nextErrors = { ...session.errors };
  delete nextErrors[fieldKey];
  return {
    ...session,
    values: nextValues,
    dirty: computeDirty(nextValues, session.baseline),
    errors: nextErrors,
    conflict: null,
  };
}

export function freezeUiFormSubmit(
  session: UiFormSession,
  request: { requestId: string; actionId: string },
): UiFormSession {
  const frozenValues = { ...session.values };
  return {
    ...session,
    values: { ...session.values },
    pending: {
      requestId: request.requestId,
      actionId: request.actionId,
      values: frozenValues,
      ...(session.baseUpdatedAt !== undefined
        ? { baseUpdatedAt: session.baseUpdatedAt }
        : {}),
    },
  };
}

export function storeUiFormSession<T>(
  map: Map<string, T>,
  conversationId: string,
  surfaceId: string,
  entry: T,
  options?: { activeSurfaceIds?: ReadonlySet<string> },
): { ok: boolean; reason?: "surface_limit" | "byte_limit" } {
  const rawMap = map as Map<string, unknown>;
  let convLookup = sessionConversationIndex.get(rawMap);
  if (!convLookup) {
    convLookup = new Map<string, string>();
    sessionConversationIndex.set(rawMap, convLookup);
  }

  // Enforce 64 KiB serialized draft cap per conversation (even when overwriting existing surface)
  let convBytes = utf8JsonBytes(entry);
  for (const [existingKey, existingValue] of map.entries()) {
    if (existingKey === surfaceId) continue;
    const ownerConv = convLookup.get(existingKey);
    if (ownerConv === conversationId) {
      convBytes += utf8JsonBytes(existingValue);
    }
  }
  if (convBytes > MAX_CONVERSATION_FORM_DRAFT_BYTES) {
    return { ok: false, reason: "byte_limit" };
  }

  if (!map.has(surfaceId) && map.size >= MAX_FORM_SURFACE_SESSIONS) {
    const activeCounts = activeSurfaceRegistry.get(rawMap);
    // Evict oldest clean, inactive session first
    let evictedKey: string | undefined;
    for (const [existingKey, existingValue] of map.entries()) {
      const isActive =
        Boolean(options?.activeSurfaceIds?.has(existingKey)) ||
        (activeCounts?.get(existingKey) ?? 0) > 0;
      if (!isActive && !isEntryDirty(existingValue)) {
        evictedKey = existingKey;
        break;
      }
    }
    if (!evictedKey) {
      return { ok: false, reason: "surface_limit" };
    }
    map.delete(evictedKey);
    convLookup.delete(evictedKey);
  }

  map.set(surfaceId, entry);
  convLookup.set(surfaceId, conversationId);
  notifySessionListeners(rawMap, surfaceId);
  return { ok: true };
}
