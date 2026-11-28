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
  UiFormSession | { forms: Record<string, UiFormSession> };

const sessionConversationIndex = new WeakMap<
  Map<string, unknown>,
  Map<string, string>
>();

const computeDirty = (values: FormValues, baseline: FormValues): boolean => {
  const keys = new Set([...Object.keys(values), ...Object.keys(baseline)]);
  for (const key of keys) {
    if (values[key] !== baseline[key]) return true;
  }
  return false;
};

const isEntryDirty = (entry: unknown): boolean => {
  if (!entry || typeof entry !== "object") return false;
  if (
    "dirty" in entry &&
    typeof (entry as { dirty: unknown }).dirty === "boolean"
  ) {
    const sess = entry as UiFormSession;
    return sess.dirty || sess.pending !== null;
  }
  if (
    "forms" in entry &&
    typeof (entry as { forms?: unknown }).forms === "object"
  ) {
    const forms = (entry as { forms: Record<string, UiFormSession> }).forms;
    return Object.values(forms).some((s) => s.dirty || s.pending !== null);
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
): { ok: boolean; reason?: "surface_limit" | "byte_limit" } {
  let convLookup = sessionConversationIndex.get(map as Map<string, unknown>);
  if (!convLookup) {
    convLookup = new Map<string, string>();
    sessionConversationIndex.set(map as Map<string, unknown>, convLookup);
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
    // Evict oldest clean session first
    let evictedKey: string | undefined;
    for (const [existingKey, existingValue] of map.entries()) {
      if (!isEntryDirty(existingValue)) {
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
  return { ok: true };
}
