import { createHash } from "node:crypto";
import { z } from "zod";

export type ControlKey =
  "suggestedReplies.enabled" | "suggestedReplies.maxCount";

export type Rollout =
  | { mode: "ALL" }
  | { mode: "GROUP"; groupCount: number; activeGroups: number[] };

export type ControlValue = boolean | number;

export type ControlValueType = "BOOLEAN" | "INTEGER";

export type ControlDefinition = {
  readonly key: ControlKey;
  readonly valueType: ControlValueType;
  readonly allowedValues: readonly ControlValue[];
  readonly unconfiguredDefault: () => ControlValue;
  readonly safeFallback: ControlValue;
  readonly parseValue: (value: unknown) => ControlValue;
};

const envSuggestedRepliesEnabled = (): boolean =>
  (process.env.CHAT_SUGGESTED_REPLIES_ENABLED ?? "true") === "true";

const booleanSchema = z.boolean();
const maxCountSchema = z.number().int().min(1).max(4);

const groupRolloutSchema = z
  .object({
    mode: z.literal("GROUP"),
    groupCount: z.number().int().min(2).max(20),
    activeGroups: z
      .array(z.number().int().min(0).max(19))
      .refine(
        (groups) => new Set(groups).size === groups.length,
        "activeGroups must be unique",
      ),
  })
  .strict();

const allRolloutSchema = z.object({ mode: z.literal("ALL") }).strict();

const rolloutSchema = z.union([allRolloutSchema, groupRolloutSchema]);

const controlInputSchema = z
  .object({
    value: z.union([z.boolean(), z.number()]),
    rollout: rolloutSchema,
  })
  .strict();

export type ParsedControl = {
  key: ControlKey;
  value: ControlValue;
  rollout: Rollout;
};

const CONTROL_DEFINITIONS: readonly ControlDefinition[] = [
  {
    key: "suggestedReplies.enabled",
    valueType: "BOOLEAN",
    allowedValues: [true, false],
    unconfiguredDefault: envSuggestedRepliesEnabled,
    safeFallback: false,
    parseValue: (value) => booleanSchema.parse(value),
  },
  {
    key: "suggestedReplies.maxCount",
    valueType: "INTEGER",
    allowedValues: [1, 2, 3, 4],
    unconfiguredDefault: () => 4,
    safeFallback: 4,
    parseValue: (value) => maxCountSchema.parse(value),
  },
];

const definitionsByKey = new Map<ControlKey, ControlDefinition>(
  CONTROL_DEFINITIONS.map((definition) => [definition.key, definition]),
);

export const controlRegistry = (): readonly ControlDefinition[] =>
  CONTROL_DEFINITIONS;

export const isControlKey = (key: string): key is ControlKey =>
  definitionsByKey.has(key as ControlKey);

export const controlDefinition = (key: ControlKey): ControlDefinition => {
  const definition = definitionsByKey.get(key);
  if (!definition) throw new Error("unknown_control");
  return definition;
};

export function normalizeRollout(rollout: Rollout): Rollout {
  if (rollout.mode === "ALL") return { mode: "ALL" };
  return {
    mode: "GROUP",
    groupCount: rollout.groupCount,
    activeGroups: [...rollout.activeGroups].sort((a, b) => a - b),
  };
}

export function parseControl(key: string, raw: unknown): ParsedControl {
  if (!isControlKey(key)) throw new Error("unknown_control");
  const definition = definitionsByKey.get(key)!;
  const input = controlInputSchema.parse(raw);
  const value = definition.parseValue(input.value);
  const rollout = input.rollout;
  if (rollout.mode === "GROUP") {
    for (const group of rollout.activeGroups) {
      if (group >= rollout.groupCount) {
        throw new Error("invalid_active_group");
      }
    }
  }
  return {
    key,
    value,
    rollout: normalizeRollout(rollout),
  };
}

export function controlCohort(
  key: ControlKey,
  ownerId: string,
  groupCount: number,
): number {
  const digest = createHash("sha256")
    .update(`orbit-platform-v1:${key}:${ownerId}`)
    .digest();
  return digest.readUInt32BE(0) % groupCount;
}

export function rolloutIncludes(
  rollout: Rollout,
  key: ControlKey,
  ownerId: string,
): boolean {
  if (rollout.mode === "ALL") return true;
  return rollout.activeGroups.includes(
    controlCohort(key, ownerId, rollout.groupCount),
  );
}

export function parseControlValue(
  key: ControlKey,
  value: unknown,
): ControlValue {
  const definition = definitionsByKey.get(key);
  if (!definition) throw new Error("unknown_control");
  return definition.parseValue(value);
}
