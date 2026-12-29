import { beforeAll, describe, expect, it } from "vitest";

interface ModelRate {
  inputMicroUsdPerMillionTokens: number;
  outputMicroUsdPerMillionTokens: number;
}

interface PriceVersion {
  version: string;
  effectiveFrom: string;
  rates: Record<string, ModelRate>;
}

interface UsageEvent {
  startedAt: Date;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
}

type EstimateCost = (
  attempt: UsageEvent,
  prices: PriceVersion[],
) => number | null;

const V1: PriceVersion = {
  version: "2026-01-01.1",
  effectiveFrom: "2026-01-01T00:00:00.000Z",
  rates: {
    "model-a": {
      inputMicroUsdPerMillionTokens: 1_000_000,
      outputMicroUsdPerMillionTokens: 2_000_000,
    },
  },
};

const V2: PriceVersion = {
  version: "2026-02-01.1",
  effectiveFrom: "2026-02-01T00:00:00.000Z",
  rates: {
    "model-a": {
      inputMicroUsdPerMillionTokens: 4_000_000,
      outputMicroUsdPerMillionTokens: 8_000_000,
    },
    "model-b": {
      inputMicroUsdPerMillionTokens: 3_000_000,
      outputMicroUsdPerMillionTokens: 5_000_000,
    },
  },
};

const V3: PriceVersion = {
  version: "2026-03-01.1",
  effectiveFrom: "2026-03-01T00:00:00.000Z",
  rates: {
    "model-a": {
      inputMicroUsdPerMillionTokens: 99_000_000,
      outputMicroUsdPerMillionTokens: 99_000_000,
    },
  },
};

function event(
  startedAt: string,
  overrides: Partial<UsageEvent> = {},
): UsageEvent {
  return {
    startedAt: new Date(startedAt),
    model: "model-a",
    inputTokens: 10,
    outputTokens: 5,
    ...overrides,
  };
}

let estimateCost: EstimateCost | undefined;

async function loadEstimateCost(): Promise<EstimateCost | undefined> {
  // Dynamic lookup: the usage barrel gains estimateCost in Task 17; a missing
  // export must fail the assertion below rather than break test collection.
  const barrel = (await import("../src/modules/usage/index.js")) as Record<
    string,
    unknown
  >;
  return typeof barrel.estimateCost === "function"
    ? (barrel.estimateCost as EstimateCost)
    : undefined;
}

beforeAll(async () => {
  estimateCost = await loadEstimateCost();
});

describe("usage estimateCost", () => {
  it("computes whole micro-USD with integer half-up rounding once per attempt", () => {
    expect(estimateCost).toBeTypeOf("function");
    if (!estimateCost) return;

    const rates: PriceVersion[] = [
      {
        version: "rounding.1",
        effectiveFrom: "2026-01-01T00:00:00.000Z",
        rates: {
          "model-a": {
            inputMicroUsdPerMillionTokens: 500_000,
            outputMicroUsdPerMillionTokens: 500_000,
          },
        },
      },
    ];

    // 0.5 + 0.5 micro-USD rounds once after summing, not per token.
    expect(
      estimateCost(
        event("2026-01-02T00:00:00.000Z", {
          inputTokens: 1,
          outputTokens: 1,
        }),
        rates,
      ),
    ).toBe(1);

    // 1.5 micro-USD rounds half up to 2.
    expect(
      estimateCost(
        event("2026-01-02T00:00:00.000Z", {
          inputTokens: 1,
          outputTokens: 2,
        }),
        rates,
      ),
    ).toBe(2);

    // The intermediate product exceeds Number.MAX_SAFE_INTEGER, so float
    // arithmetic would drift: (90e9 * 1e8 + 1 * 5e5) / 1e6 rounds up to
    // 9,000,000,000,001.
    expect(
      estimateCost(
        event("2026-01-02T00:00:00.000Z", {
          inputTokens: 90_000_000_000,
          outputTokens: 1,
        }),
        [
          {
            version: "large.1",
            effectiveFrom: "2026-01-01T00:00:00.000Z",
            rates: {
              "model-a": {
                inputMicroUsdPerMillionTokens: 100_000_000,
                outputMicroUsdPerMillionTokens: 500_000,
              },
            },
          },
        ],
      ),
    ).toBe(9_000_000_000_001);
  });

  it("selects the latest immutable version effective at attempt startedAt", () => {
    expect(estimateCost).toBeTypeOf("function");
    if (!estimateCost) return;

    const prices = [V3, V1, V2];
    const january = event("2026-01-15T12:00:00.000Z");
    const boundary = event("2026-02-01T00:00:00.000Z");
    const justBefore = event("2026-01-31T23:59:59.999Z");
    const afterMarch = event("2026-03-01T00:00:00.000Z");

    expect(estimateCost(january, prices)).toBe(20);
    expect(estimateCost(boundary, prices)).toBe(80);
    expect(estimateCost(justBefore, prices)).toBe(20);
    expect(estimateCost(afterMarch, prices)).toBe(990 + 495);

    // Appending a future version never reprices historical attempts.
    expect(estimateCost(january, [V1, V2])).toBe(20);
    expect(estimateCost(january, [...prices, V3])).toBe(20);
    expect(estimateCost(boundary, prices)).toBe(
      estimateCost(boundary, [V1, V2]),
    );
    expect(estimateCost(event("2025-12-31T23:59:59.999Z"), prices)).toBeNull();
    expect(estimateCost(january, [])).toBeNull();
  });

  it("keeps unknown separate from zero token counts and absent rates", () => {
    expect(estimateCost).toBeTypeOf("function");
    if (!estimateCost) return;

    const version = V1;
    expect(
      estimateCost(
        event("2026-01-15T00:00:00.000Z", {
          inputTokens: 0,
          outputTokens: 0,
        }),
        [version],
      ),
    ).toBe(0);
    expect(
      estimateCost(
        event("2026-01-15T00:00:00.000Z", {
          inputTokens: 0,
          outputTokens: 1,
        }),
        [version],
      ),
    ).toBe(2);
    expect(
      estimateCost(
        event("2026-01-15T00:00:00.000Z", {
          inputTokens: 1,
          outputTokens: 0,
        }),
        [version],
      ),
    ).toBe(1);
    expect(
      estimateCost(
        event("2026-01-15T00:00:00.000Z", {
          inputTokens: null,
          outputTokens: 5,
        }),
        [version],
      ),
    ).toBeNull();
    expect(
      estimateCost(
        event("2026-01-15T00:00:00.000Z", {
          inputTokens: 10,
          outputTokens: null,
        }),
        [version],
      ),
    ).toBeNull();
    expect(
      estimateCost(
        event("2026-01-15T00:00:00.000Z", { model: "absent-model" }),
        [version],
      ),
    ).toBeNull();
    expect(estimateCost(event("2026-01-15T00:00:00.000Z"), [])).toBeNull();
  });
});
