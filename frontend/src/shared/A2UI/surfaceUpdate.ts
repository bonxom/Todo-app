import type { SurfacePayload } from "./catalogRegistry";

const PRESENTATION_COMPONENT_TYPES = new Set([
  "Column",
  "Row",
  "Card",
  "Text",
  "Stat",
  "Table",
  "Chart",
  "Diagram",
]);

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

type UpdateComponentsMessage = {
  updateComponents: {
    surfaceId: string;
    components: Array<Record<string, unknown>>;
  };
};

type UpdateDataModelMessage = {
  updateDataModel: {
    surfaceId: string;
    path: string;
    value: Record<string, unknown>;
  };
};

function assertValidEnvelopeStructure(payload: SurfacePayload) {
  if (!Array.isArray(payload.messages) || payload.messages.length < 3) {
    throw new Error("Surface payload must contain initial v0.9 messages");
  }
  const createMsg = payload.messages[0] as
    | { createSurface?: { surfaceId?: unknown; catalogId?: unknown } }
    | undefined;
  if (
    createMsg?.createSurface?.surfaceId !== payload.surfaceId ||
    createMsg?.createSurface?.catalogId !== payload.catalogId
  ) {
    throw new Error("createSurface mismatch in candidate payload");
  }
  const compMsg = payload.messages[1] as UpdateComponentsMessage | undefined;
  if (
    !compMsg?.updateComponents ||
    compMsg.updateComponents.surfaceId !== payload.surfaceId ||
    !Array.isArray(compMsg.updateComponents.components)
  ) {
    throw new Error("updateComponents missing or mismatched");
  }
  const dataMsg = payload.messages[2] as UpdateDataModelMessage | undefined;
  if (
    !dataMsg?.updateDataModel ||
    dataMsg.updateDataModel.surfaceId !== payload.surfaceId ||
    dataMsg.updateDataModel.path !== "/" ||
    typeof dataMsg.updateDataModel.value !== "object" ||
    dataMsg.updateDataModel.value === null ||
    Array.isArray(dataMsg.updateDataModel.value)
  ) {
    throw new Error("updateDataModel root entry missing or invalid");
  }

  return {
    components: compMsg.updateComponents.components,
    dataValue: dataMsg.updateDataModel.value,
  };
}

function stableJson(value: unknown): string {
  return JSON.stringify(value);
}

/**
 * Diff two validated surface envelopes and emit minimal presentation component upserts
 * and /display/* data updates without touching existing controls, forms, actions, or results.
 */
export function createSurfaceUpdate(
  previous: SurfacePayload,
  next: SurfacePayload,
): Record<string, unknown>[] {
  if (
    previous.surfaceId !== next.surfaceId ||
    previous.catalogId !== next.catalogId
  ) {
    throw new Error("Surface update cannot change surfaceId or catalogId");
  }

  const prevParsed = assertValidEnvelopeStructure(previous);
  const nextParsed = assertValidEnvelopeStructure(next);

  const prevComponentsById = new Map<string, Record<string, unknown>>();
  for (const comp of prevParsed.components) {
    if (typeof comp.id === "string") {
      prevComponentsById.set(comp.id, comp);
    }
  }

  const nextIds = new Set<string>();
  const changedComponents: Array<Record<string, unknown>> = [];

  for (const nextComp of nextParsed.components) {
    const id = nextComp.id;
    const nextType = nextComp.component;
    if (typeof id !== "string" || typeof nextType !== "string") {
      throw new Error("Component entry missing id or component type");
    }
    nextIds.add(id);

    const prevComp = prevComponentsById.get(id);
    if (!prevComp) {
      if (!PRESENTATION_COMPONENT_TYPES.has(nextType)) {
        throw new Error(
          `Cannot introduce non-presentation component '${id}' (${nextType}) via surface update`,
        );
      }
      changedComponents.push(nextComp);
      continue;
    }

    if (stableJson(prevComp) !== stableJson(nextComp)) {
      const prevType = prevComp.component;
      if (
        typeof prevType !== "string" ||
        !PRESENTATION_COMPONENT_TYPES.has(prevType) ||
        !PRESENTATION_COMPONENT_TYPES.has(nextType)
      ) {
        throw new Error(
          `Cannot mutate non-presentation component '${id}' (${String(prevType)})`,
        );
      }
      changedComponents.push(nextComp);
    }
  }

  for (const prevId of prevComponentsById.keys()) {
    if (!nextIds.has(prevId)) {
      throw new Error(`Cannot delete component '${prevId}' via surface update`);
    }
  }

  // Ensure server-owned forms/formState/actionState/actionRecovery/results definitions are untouched.
  for (const immutableRootKey of [
    "forms",
    "formState",
    "actionState",
    "actionRecovery",
    "results",
  ]) {
    if (
      stableJson(prevParsed.dataValue[immutableRootKey] ?? null) !==
      stableJson(nextParsed.dataValue[immutableRootKey] ?? null)
    ) {
      throw new Error(
        `Cannot mutate root '${immutableRootKey}' via surface update`,
      );
    }
  }

  const prevDisplay =
    (prevParsed.dataValue.display as Record<string, unknown> | undefined) ?? {};
  const nextDisplay =
    (nextParsed.dataValue.display as Record<string, unknown> | undefined) ?? {};

  for (const prop of Object.getOwnPropertyNames(nextDisplay)) {
    if (FORBIDDEN_KEYS.has(prop)) {
      throw new Error(`Forbidden display key '${prop}'`);
    }
  }
  for (const prevKey of Object.keys(prevDisplay)) {
    if (!Object.prototype.hasOwnProperty.call(nextDisplay, prevKey)) {
      throw new Error(
        `Cannot delete display key '${prevKey}' via surface update`,
      );
    }
  }

  const operations: Record<string, unknown>[] = [];
  if (changedComponents.length > 0) {
    operations.push({
      version: "v0.9",
      updateComponents: {
        surfaceId: next.surfaceId,
        components: changedComponents,
      },
    });
  }

  for (const [key, value] of Object.entries(nextDisplay)) {
    if (
      !Object.prototype.hasOwnProperty.call(prevDisplay, key) ||
      stableJson(prevDisplay[key]) !== stableJson(value)
    ) {
      operations.push({
        version: "v0.9",
        updateDataModel: {
          surfaceId: next.surfaceId,
          path: `/display/${key}`,
          value,
        },
      });
    }
  }

  return operations;
}
