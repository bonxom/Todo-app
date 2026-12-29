import mongoose from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "../../shared/errors/definitions/adminErrors.js";
import { decodeCursor, encodeCursor } from "../users/index.js";
import type { PriceVersion } from "./pricing.js";
import { PRICE_VERSIONS } from "./pricing.js";
import { Usage } from "./usage.model.js";

export type UsageFeature = "agent" | "vision" | "chat" | "generate_tasks";
export type UsageGroupBy = "owner" | "model" | "feature";
export type UsageFilterGroupBy = UsageGroupBy;

export type UsageFilters = {
  from?: string;
  before?: string;
  ownerId?: string;
  feature?: UsageFeature;
  model?: string;
  groupBy?: UsageGroupBy;
  cursor?: string;
  limit?: number;
};

export type UsageOutcomeCounts = {
  success: number;
  error: number;
  cancelled: number;
  pending: number;
  unknown: number;
};

export type UsageMetrics = {
  operations: number;
  attempts: number;
  outcomes: UsageOutcomeCounts;
  latency: {
    known: number;
    totalMs: number;
    averageMs: number | null;
    maxMs: number | null;
  };
  inputTokens: { known: number; unknown: number };
  outputTokens: { known: number; unknown: number };
  estimatedCost: {
    currency: "USD";
    microUsd: number | null;
    unknownAttempts: number;
  };
};

export type UsageDayMetrics = UsageMetrics & { date: string };
export type UsageRowMetrics = UsageMetrics & { key: string };

export type UsageReport = {
  asOf: string;
  from: string;
  before: string;
  currency: "USD";
  precision: 6;
  groupBy: UsageGroupBy;
  totals: UsageMetrics;
  days: UsageDayMetrics[];
  rows: UsageRowMetrics[];
  nextCursor: string | null;
};

interface RawMetricsGroup {
  _id: string | null;
  attempts?: number;
  success?: number;
  error?: number;
  cancelled?: number;
  pending?: number;
  unknown?: number;
  latencyKnown?: number;
  latencyTotalMs?: number;
  latencyMaxMs?: number | null;
  inputKnown?: number;
  inputUnknown?: number;
  outputKnown?: number;
  outputUnknown?: number;
  costMicroUsd?: number;
  pricedAttempts?: number;
}

interface UsageFacetRow {
  totals: RawMetricsGroup[];
  days: RawMetricsGroup[];
  rows: RawMetricsGroup[];
  totalOperations: { operations: number }[];
  dayOperations: { _id: string; operations: number }[];
}

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const FEATURES: readonly UsageFeature[] = [
  "agent",
  "vision",
  "chat",
  "generate_tasks",
];
const GROUP_BY: readonly UsageGroupBy[] = ["owner", "model", "feature"];
const DAY_MS = 86_400_000;
const MAX_SPAN_MS = 90 * DAY_MS;
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const USAGE_CURSOR_RESOURCE = "usage";

const invalid = (): AppError => new AppError(ADMIN_ERROR.INVALID);

const isSafeNonNegativeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const finiteNumber = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const parseBounds = (
  filters: UsageFilters,
  now: Date,
): { from: Date; before: Date } => {
  const hasFrom = filters.from !== undefined;
  const hasBefore = filters.before !== undefined;
  if (hasFrom !== hasBefore) throw invalid();
  if (!hasFrom || !hasBefore) {
    const start = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() - 6,
    );
    return { from: new Date(start), before: new Date(now.getTime()) };
  }
  const fromMs = Date.parse(filters.from as string);
  const beforeMs = Date.parse(filters.before as string);
  if (
    !Number.isFinite(fromMs) ||
    !Number.isFinite(beforeMs) ||
    fromMs >= beforeMs ||
    beforeMs - fromMs > MAX_SPAN_MS
  ) {
    throw invalid();
  }
  return { from: new Date(fromMs), before: new Date(beforeMs) };
};

const validateFilters = (
  filters: UsageFilters,
): {
  feature?: UsageFeature;
  model?: string;
  groupBy: UsageGroupBy;
  limit: number;
  ownerId: string | null;
  cursor?: string;
} => {
  let ownerId: string | null = null;
  if (filters.ownerId !== undefined) {
    if (
      typeof filters.ownerId !== "string" ||
      !OBJECT_ID_PATTERN.test(filters.ownerId)
    ) {
      throw invalid();
    }
    ownerId = filters.ownerId.toLowerCase();
  }
  let feature: UsageFeature | undefined;
  if (filters.feature !== undefined) {
    if (!FEATURES.includes(filters.feature)) throw invalid();
    feature = filters.feature;
  }
  let model: string | undefined;
  if (filters.model !== undefined) {
    if (
      typeof filters.model !== "string" ||
      filters.model.length < 1 ||
      filters.model.length > 64
    ) {
      throw invalid();
    }
    model = filters.model;
  }
  const groupBy = filters.groupBy ?? "owner";
  if (!GROUP_BY.includes(groupBy)) throw invalid();
  const limit = filters.limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw invalid();
  }
  if (
    filters.cursor !== undefined &&
    (typeof filters.cursor !== "string" ||
      filters.cursor.length < 1 ||
      filters.cursor.length > 2048)
  ) {
    throw invalid();
  }
  return {
    ...(feature !== undefined && { feature }),
    ...(model !== undefined && { model }),
    groupBy,
    limit,
    ownerId,
    ...(filters.cursor !== undefined && { cursor: filters.cursor }),
  };
};

interface ResolvedPriceVersion {
  effectiveMs: number;
  order: number;
  version: PriceVersion;
}

const buildCostExpression = (
  prices: readonly PriceVersion[],
): Record<string, unknown> | null => {
  const resolved: ResolvedPriceVersion[] = [];
  prices.forEach((version, order) => {
    if (!version || typeof version !== "object") return;
    if (typeof version.effectiveFrom !== "string") return;
    const effectiveMs = Date.parse(version.effectiveFrom);
    if (!Number.isFinite(effectiveMs)) return;
    resolved.push({ effectiveMs, order, version });
  });
  if (resolved.length === 0) return null;
  resolved.sort(
    (left, right) =>
      right.effectiveMs - left.effectiveMs || right.order - left.order,
  );

  const versionCases = resolved.map(({ effectiveMs, version }) => {
    const modelBranches: Record<string, unknown>[] = [];
    const rates =
      version.rates && typeof version.rates === "object" ? version.rates : {};
    for (const [model, rate] of Object.entries(rates)) {
      if (
        !rate ||
        !isSafeNonNegativeInteger(rate.inputMicroUsdPerMillionTokens) ||
        !isSafeNonNegativeInteger(rate.outputMicroUsdPerMillionTokens)
      ) {
        continue;
      }
      modelBranches.push({
        case: { $eq: ["$model", model] },
        then: {
          input: {
            $toDecimal: String(rate.inputMicroUsdPerMillionTokens),
          },
          output: {
            $toDecimal: String(rate.outputMicroUsdPerMillionTokens),
          },
        },
      });
    }
    return {
      case: { $gte: ["$startedAt", new Date(effectiveMs)] },
      then:
        modelBranches.length > 0
          ? { $switch: { branches: modelBranches, default: null } }
          : null,
    };
  });

  const rateExpression: Record<string, unknown> = {
    $switch: { branches: versionCases, default: null },
  };

  return {
    $let: {
      vars: { rate: rateExpression },
      in: {
        $cond: [
          {
            $and: [
              { $ne: ["$$rate", null] },
              { $ne: ["$inputTokens", null] },
              { $ne: ["$outputTokens", null] },
            ],
          },
          {
            $toDouble: {
              $floor: {
                $divide: [
                  {
                    $add: [
                      {
                        $add: [
                          {
                            $multiply: [
                              { $toDecimal: "$inputTokens" },
                              "$$rate.input",
                            ],
                          },
                          {
                            $multiply: [
                              { $toDecimal: "$outputTokens" },
                              "$$rate.output",
                            ],
                          },
                        ],
                      },
                      { $toDecimal: "500000" },
                    ],
                  },
                  { $toDecimal: "1000000" },
                ],
              },
            },
          },
          null,
        ],
      },
    },
  };
};

const metricsGroupStage = (
  idExpression: unknown,
  includeCost: boolean,
): Record<string, unknown> => ({
  $group: {
    _id: idExpression,
    attempts: { $sum: 1 },
    success: {
      $sum: { $cond: [{ $eq: ["$outcome", "success"] }, 1, 0] },
    },
    error: { $sum: { $cond: [{ $eq: ["$outcome", "error"] }, 1, 0] } },
    cancelled: {
      $sum: { $cond: [{ $eq: ["$outcome", "cancelled"] }, 1, 0] },
    },
    pending: {
      $sum: { $cond: [{ $eq: ["$outcome", "pending"] }, 1, 0] },
    },
    unknown: {
      $sum: {
        $cond: [
          {
            $in: ["$outcome", ["success", "error", "cancelled", "pending"]],
          },
          0,
          1,
        ],
      },
    },
    latencyKnown: {
      $sum: { $cond: [{ $ne: ["$latencyMs", null] }, 1, 0] },
    },
    latencyTotalMs: {
      $sum: {
        $cond: [{ $ne: ["$latencyMs", null] }, "$latencyMs", 0],
      },
    },
    latencyMaxMs: {
      $max: {
        $cond: [{ $ne: ["$latencyMs", null] }, "$latencyMs", null],
      },
    },
    inputKnown: {
      $sum: { $cond: [{ $ne: ["$inputTokens", null] }, 1, 0] },
    },
    inputUnknown: {
      $sum: { $cond: [{ $eq: ["$inputTokens", null] }, 1, 0] },
    },
    outputKnown: {
      $sum: { $cond: [{ $ne: ["$outputTokens", null] }, 1, 0] },
    },
    outputUnknown: {
      $sum: { $cond: [{ $eq: ["$outputTokens", null] }, 1, 0] },
    },
    ...(includeCost
      ? {
          costMicroUsd: {
            $sum: { $ifNull: ["$costMicroUsd", 0] },
          },
          pricedAttempts: {
            $sum: { $cond: [{ $ne: ["$costMicroUsd", null] }, 1, 0] },
          },
        }
      : {}),
  },
});

const toMetrics = (
  raw: RawMetricsGroup | undefined,
  operations: number,
): UsageMetrics => {
  const attempts = finiteNumber(raw?.attempts);
  const pricedAttempts = finiteNumber(raw?.pricedAttempts);
  const known = finiteNumber(raw?.latencyKnown);
  const totalMs = finiteNumber(raw?.latencyTotalMs);
  const maxValue = raw?.latencyMaxMs;
  const maxMs =
    known > 0 && typeof maxValue === "number" && Number.isFinite(maxValue)
      ? maxValue
      : null;
  const averageMs = known > 0 ? Math.round(totalMs / known) : null;
  const microUsd =
    attempts === 0
      ? 0
      : pricedAttempts > 0
        ? finiteNumber(raw?.costMicroUsd)
        : null;
  return {
    operations: finiteNumber(operations),
    attempts,
    outcomes: {
      success: finiteNumber(raw?.success),
      error: finiteNumber(raw?.error),
      cancelled: finiteNumber(raw?.cancelled),
      pending: finiteNumber(raw?.pending),
      unknown: finiteNumber(raw?.unknown),
    },
    latency: {
      known,
      totalMs,
      averageMs,
      maxMs,
    },
    inputTokens: {
      known: finiteNumber(raw?.inputKnown),
      unknown: finiteNumber(raw?.inputUnknown),
    },
    outputTokens: {
      known: finiteNumber(raw?.outputKnown),
      unknown: finiteNumber(raw?.outputUnknown),
    },
    estimatedCost: {
      currency: "USD",
      microUsd,
      unknownAttempts:
        attempts === 0 ? 0 : Math.max(0, attempts - pricedAttempts),
    },
  };
};

const utcDate = (date: Date): string => date.toISOString().slice(0, 10);

const dateRange = (from: Date, before: Date): string[] => {
  const first = Date.UTC(
    from.getUTCFullYear(),
    from.getUTCMonth(),
    from.getUTCDate(),
  );
  const lastDate = new Date(before.getTime() - 1);
  const last = Date.UTC(
    lastDate.getUTCFullYear(),
    lastDate.getUTCMonth(),
    lastDate.getUTCDate(),
  );
  const dates: string[] = [];
  for (let time = first; time <= last; time += DAY_MS) {
    dates.push(utcDate(new Date(time)));
  }
  return dates;
};

export async function queryUsage(
  filters: UsageFilters = {},
  now: Date = new Date(),
): Promise<UsageReport> {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw invalid();
  const { from, before } = parseBounds(filters, now);
  const validated = validateFilters(filters);

  const ownerObjectId =
    validated.ownerId !== null
      ? new mongoose.Types.ObjectId(validated.ownerId)
      : undefined;

  const fingerprint = {
    from: from.toISOString(),
    before: before.toISOString(),
    ownerId: validated.ownerId,
    feature: validated.feature ?? null,
    model: validated.model ?? null,
    groupBy: validated.groupBy,
  };

  let decodedCursor: { at: Date; id: string } | null = null;
  if (validated.cursor !== undefined) {
    try {
      decodedCursor = decodeCursor(
        USAGE_CURSOR_RESOURCE,
        fingerprint,
        validated.cursor,
      );
    } catch {
      throw invalid();
    }
    if (!decodedCursor) throw invalid();
  }

  let cursorMatch: Record<string, unknown> | null = null;
  if (decodedCursor) {
    const cursorAttempts = -decodedCursor.at.getTime();
    const cursorKey = decodedCursor.id;
    if (
      !Number.isSafeInteger(cursorAttempts) ||
      cursorAttempts < 1 ||
      typeof cursorKey !== "string" ||
      cursorKey.length < 1 ||
      cursorKey.length > 128
    ) {
      throw invalid();
    }
    cursorMatch = {
      $match: {
        $expr: {
          $or: [
            { $lt: ["$attempts", cursorAttempts] },
            {
              $and: [
                { $eq: ["$attempts", cursorAttempts] },
                { $gt: ["$_id", cursorKey] },
              ],
            },
          ],
        },
      },
    };
  }

  const baseMatch: Record<string, unknown> = {
    startedAt: { $gte: from, $lt: before },
  };
  if (ownerObjectId) baseMatch.ownerId = ownerObjectId;
  if (validated.feature !== undefined) baseMatch.feature = validated.feature;
  if (validated.model !== undefined) baseMatch.model = validated.model;

  const groupStartedRange = {
    groupStartedAt: { $gte: from, $lt: before },
  };

  const rowKeyExpression: Record<string, unknown> | string =
    validated.groupBy === "owner"
      ? { $toString: "$ownerId" }
      : validated.groupBy === "model"
        ? "$model"
        : "$feature";

  const costExpression = buildCostExpression(PRICE_VERSIONS);
  const includeCost = costExpression !== null;

  const pipeline: Record<string, unknown>[] = [{ $match: baseMatch }];
  if (costExpression) {
    pipeline.push({ $addFields: { costMicroUsd: costExpression } });
  }
  pipeline.push({
    $facet: {
      totals: [metricsGroupStage(null, includeCost)],
      days: [
        metricsGroupStage(
          {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$startedAt",
              timezone: "UTC",
            },
          },
          includeCost,
        ),
        { $sort: { _id: 1 } },
      ],
      rows: [
        metricsGroupStage(rowKeyExpression, includeCost),
        ...(cursorMatch ? [cursorMatch] : []),
        { $sort: { attempts: -1, _id: 1 } },
        { $limit: validated.limit + 1 },
      ],
      totalOperations: [
        { $match: groupStartedRange },
        {
          $group: {
            _id: { ownerId: "$ownerId", groupId: "$groupId" },
          },
        },
        { $count: "operations" },
      ],
      dayOperations: [
        { $match: groupStartedRange },
        {
          $group: {
            _id: {
              day: {
                $dateToString: {
                  format: "%Y-%m-%d",
                  date: "$groupStartedAt",
                  timezone: "UTC",
                },
              },
              ownerId: "$ownerId",
              groupId: "$groupId",
            },
          },
        },
        {
          $group: {
            _id: "$_id.day",
            operations: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ],
    },
  });

  const facetRows = await Usage.collection
    .aggregate<UsageFacetRow>(pipeline)
    .toArray();
  const facet: UsageFacetRow = facetRows[0] ?? {
    totals: [],
    days: [],
    rows: [],
    totalOperations: [],
    dayOperations: [],
  };

  const rawRows = facet.rows ?? [];
  const hasMore = rawRows.length > validated.limit;
  const pageRows = hasMore ? rawRows.slice(0, validated.limit) : rawRows;
  const last = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore &&
    last &&
    typeof last._id === "string" &&
    typeof last.attempts === "number"
      ? encodeCursor(
          USAGE_CURSOR_RESOURCE,
          fingerprint,
          new Date(-last.attempts),
          last._id,
        )
      : null;

  const rowOperations = new Map<string, number>();
  const pageKeys = pageRows
    .map((row) => row._id)
    .filter((key): key is string => typeof key === "string");
  if (pageKeys.length > 0) {
    const operationPipeline: Record<string, unknown>[] = [
      { $match: baseMatch },
      { $match: groupStartedRange },
      { $addFields: { key: rowKeyExpression } },
      { $match: { key: { $in: pageKeys } } },
      {
        $group: {
          _id: {
            key: "$key",
            ownerId: "$ownerId",
            groupId: "$groupId",
          },
        },
      },
      {
        $group: {
          _id: "$_id.key",
          operations: { $sum: 1 },
        },
      },
    ];
    const rows = await Usage.collection
      .aggregate<{ _id: string; operations: number }>(operationPipeline)
      .toArray();
    for (const row of rows) {
      rowOperations.set(String(row._id), finiteNumber(row.operations));
    }
  }

  const totalOperations = finiteNumber(facet.totalOperations?.[0]?.operations);
  const dayOperations = new Map<string, number>();
  for (const row of facet.dayOperations ?? []) {
    if (typeof row._id === "string") {
      dayOperations.set(row._id, finiteNumber(row.operations));
    }
  }
  const rawDays = new Map<string, RawMetricsGroup>();
  for (const day of facet.days ?? []) {
    if (typeof day._id === "string") rawDays.set(day._id, day);
  }

  const days: UsageDayMetrics[] = dateRange(from, before).map((date) => ({
    date,
    ...toMetrics(rawDays.get(date), dayOperations.get(date) ?? 0),
  }));
  const rows: UsageRowMetrics[] = pageRows.map((raw) => {
    const key = typeof raw._id === "string" ? raw._id : String(raw._id);
    return {
      key,
      ...toMetrics(raw, rowOperations.get(key) ?? 0),
    };
  });

  return {
    asOf: now.toISOString(),
    from: from.toISOString(),
    before: before.toISOString(),
    currency: "USD",
    precision: 6,
    groupBy: validated.groupBy,
    totals: toMetrics(facet.totals?.[0], totalOperations),
    days,
    rows,
    nextCursor,
  };
}
