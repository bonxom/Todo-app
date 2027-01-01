import { getAiModel } from "./env.js";

export interface ContextConfig {
  windowTokens: number;
  outputReserve: number;
  input: number;
  summaryRatio: number;
  targetRatio: number;
  summaryModel: string;
  summaryWindow: number;
  summaryOutput: number;
  summaryInput: number;
}

const DEFAULTS = {
  windowTokens: 300_000,
  outputReserve: 16_000,
  summaryRatio: 0.75,
  targetRatio: 0.5,
  summaryWindow: 128_000,
  summaryOutput: 4_000,
} as const;

const parseInteger = (
  key: string,
  fallback: number,
  minimum: number,
): number => {
  const raw = process.env[key];
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      `${key} must be an integer greater than or equal to ${minimum}`,
    );
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new Error(
      `${key} must be an integer greater than or equal to ${minimum}`,
    );
  }
  return value;
};

const parseRatio = (
  key: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number => {
  const raw = process.env[key];
  if (raw === undefined) return fallback;
  const value = Number(raw.trim());
  if (!Number.isFinite(value) || value <= minimum || value >= maximum) {
    throw new Error(
      `${key} must be strictly between ${minimum} and ${maximum}`,
    );
  }
  return value;
};

export function readContextConfig(): ContextConfig {
  const windowTokens = parseInteger(
    "AI_CONTEXT_WINDOW_TOKENS",
    DEFAULTS.windowTokens,
    8_000,
  );
  const outputReserve = parseInteger(
    "AI_CONTEXT_OUTPUT_RESERVE_TOKENS",
    DEFAULTS.outputReserve,
    1,
  );
  if (outputReserve >= windowTokens) {
    throw new Error(
      "AI_CONTEXT_OUTPUT_RESERVE_TOKENS must be strictly below AI_CONTEXT_WINDOW_TOKENS",
    );
  }

  const summaryRatio = parseRatio(
    "AI_CONTEXT_SUMMARY_RATIO",
    DEFAULTS.summaryRatio,
    0.6,
    0.9,
  );
  const targetRatio = parseRatio(
    "AI_CONTEXT_SUMMARY_TARGET_RATIO",
    DEFAULTS.targetRatio,
    0,
    0.6,
  );
  if (targetRatio >= summaryRatio) {
    throw new Error(
      "AI_CONTEXT_SUMMARY_TARGET_RATIO must be lower than AI_CONTEXT_SUMMARY_RATIO",
    );
  }

  const activeModel = getAiModel() ?? "";
  const rawSummaryModel = process.env.AI_SUMMARY_MODEL;
  const trimmedSummaryModel = rawSummaryModel?.trim();
  const summaryModel = trimmedSummaryModel || activeModel;

  const configuredSummaryWindow = parseInteger(
    "AI_SUMMARY_CONTEXT_WINDOW_TOKENS",
    DEFAULTS.summaryWindow,
    8_000,
  );
  const summaryWindow =
    summaryModel === activeModel
      ? Math.min(configuredSummaryWindow, windowTokens)
      : configuredSummaryWindow;

  const summaryOutput = parseInteger(
    "AI_SUMMARY_MAX_OUTPUT_TOKENS",
    DEFAULTS.summaryOutput,
    1,
  );
  if (summaryOutput >= summaryWindow) {
    throw new Error(
      "AI_SUMMARY_MAX_OUTPUT_TOKENS must be strictly below the effective summary window",
    );
  }

  return {
    windowTokens,
    outputReserve,
    input: windowTokens - outputReserve,
    summaryRatio,
    targetRatio,
    summaryModel,
    summaryWindow,
    summaryOutput,
    summaryInput: summaryWindow - summaryOutput,
  };
}
