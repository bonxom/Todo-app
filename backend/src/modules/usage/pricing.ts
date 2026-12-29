export type ModelRate = {
  inputMicroUsdPerMillionTokens: number;
  outputMicroUsdPerMillionTokens: number;
};

export type PriceVersion = {
  version: string;
  effectiveFrom: string;
  rates: Record<string, ModelRate>;
};

export type UsagePricingEvent = {
  startedAt: Date;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
};

// Server-owned, append-only table. Add new immutable versions on deploy;
// never edit a version already used. No rates are invented here.
export const PRICE_VERSIONS: readonly PriceVersion[] = Object.freeze([]);

const MEGA_TOKENS = 1_000_000n;
const HALF = 500_000n;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

const isSafeNonNegativeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

interface ResolvedVersion {
  readonly effectiveMs: number;
  readonly version: PriceVersion;
  readonly order: number;
}

const resolveVersions = (prices: readonly PriceVersion[]): ResolvedVersion[] =>
  prices.flatMap((version, order) => {
    if (!version || typeof version !== "object") return [];
    if (typeof version.effectiveFrom !== "string") return [];
    const effectiveMs = Date.parse(version.effectiveFrom);
    if (!Number.isFinite(effectiveMs)) return [];
    return [{ effectiveMs, version, order }];
  });

const selectVersion = (
  startedAt: Date,
  prices: readonly PriceVersion[],
): PriceVersion | null => {
  if (!(startedAt instanceof Date) || Number.isNaN(startedAt.getTime())) {
    return null;
  }
  const startedMs = startedAt.getTime();
  let selected: ResolvedVersion | null = null;
  for (const candidate of resolveVersions(prices)) {
    if (candidate.effectiveMs > startedMs) continue;
    if (
      selected === null ||
      candidate.effectiveMs > selected.effectiveMs ||
      (candidate.effectiveMs === selected.effectiveMs &&
        candidate.order > selected.order)
    ) {
      selected = candidate;
    }
  }
  return selected?.version ?? null;
};

export function estimateCost(
  attempt: UsagePricingEvent,
  prices: readonly PriceVersion[],
): number | null {
  if (
    !attempt ||
    typeof attempt.model !== "string" ||
    !isSafeNonNegativeInteger(attempt.inputTokens) ||
    !isSafeNonNegativeInteger(attempt.outputTokens)
  ) {
    return null;
  }
  const version = selectVersion(attempt.startedAt, prices);
  if (!version || !version.rates || typeof version.rates !== "object") {
    return null;
  }
  if (!Object.prototype.hasOwnProperty.call(version.rates, attempt.model)) {
    return null;
  }
  const rate = version.rates[attempt.model];
  if (
    !rate ||
    !isSafeNonNegativeInteger(rate.inputMicroUsdPerMillionTokens) ||
    !isSafeNonNegativeInteger(rate.outputMicroUsdPerMillionTokens)
  ) {
    return null;
  }

  const numerator =
    BigInt(attempt.inputTokens) * BigInt(rate.inputMicroUsdPerMillionTokens) +
    BigInt(attempt.outputTokens) * BigInt(rate.outputMicroUsdPerMillionTokens);
  // Nonnegative values: (numerator + 0.5 * 1e6) / 1e6 floor is half-up.
  const microUsd = (numerator + HALF) / MEGA_TOKENS;
  if (microUsd > MAX_SAFE_BIGINT) return null;
  const result = Number(microUsd);
  return Number.isSafeInteger(result) ? result : null;
}
