import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { validateServerEnv } from "../src/shared/config/env.js";
import {
  getDefaultDailyLimit,
  getQuotaMode,
  validateQuotaConfig,
} from "../src/modules/usage/index.js";

const CONFIG_KEYS = [
  "AI_QUOTA_ENFORCE",
  "ENTITLEMENTS_ENFORCEMENT",
  "PLAN_FREE_AI_OPERATIONS_PER_DAY",
  "PLAN_PRO_AI_OPERATIONS_PER_DAY",
  "PLAN_FREE_STORAGE_BYTES",
  "PLAN_PRO_STORAGE_BYTES",
] as const;

const BASE_ENV: Record<string, string> = {
  MONGO_URI: "mongodb://127.0.0.1:27017/orbit-config-test",
  JWT_SECRET: "entitlements-config-access-secret",
  JWT_REFRESH_SECRET: "entitlements-config-refresh-secret",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_REFRESH_EXPIRES_IN: "7d",
  SALT_ROUNDS: "4",
};

let saved: Record<string, string | undefined> = {};

const setEnv = (key: (typeof CONFIG_KEYS)[number], value?: string): void => {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
};

const invalidIntegerValues = [
  "0",
  "-1",
  "1.5",
  "abc",
  "1e3",
  " 5",
  "9007199254740992",
];

beforeEach(() => {
  saved = {};
  for (const key of CONFIG_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(BASE_ENV)) {
    if (saved[key] === undefined) saved[key] = process.env[key];
    process.env[key] = value;
  }
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("account entitlement configuration", () => {
  it("defaults to report_only with 50/500 AI operations per day", () => {
    expect(getQuotaMode()).toBe("report_only");
    expect(getDefaultDailyLimit("FREE")).toBe(50);
    expect(getDefaultDailyLimit("PRO")).toBe(500);
    expect(() => validateQuotaConfig()).not.toThrow();
    expect(() => validateServerEnv()).not.toThrow();
  });

  it("accepts only exact shared enforcement values and ignores AI_QUOTA_ENFORCE", () => {
    process.env.AI_QUOTA_ENFORCE = "enforce";
    expect(getQuotaMode()).toBe("report_only");

    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.AI_QUOTA_ENFORCE = "report_only";
    expect(getQuotaMode()).toBe("enforce");
    expect(() => validateServerEnv()).not.toThrow();

    process.env.ENTITLEMENTS_ENFORCEMENT = "report_only";
    expect(getQuotaMode()).toBe("report_only");

    for (const invalid of ["", "true", "ENFORCE", " enforce", "off"]) {
      process.env.ENTITLEMENTS_ENFORCEMENT = invalid;
      expect(getQuotaMode).toThrow();
      expect(validateQuotaConfig).toThrow();
      expect(validateServerEnv).toThrow();
    }
  });

  it("reads configured AI defaults and accepts boundary safe integers", () => {
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "1";
    process.env.PLAN_PRO_AI_OPERATIONS_PER_DAY = "1";
    expect(getDefaultDailyLimit("FREE")).toBe(1);
    expect(getDefaultDailyLimit("PRO")).toBe(1);
    expect(() => validateServerEnv()).not.toThrow();

    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "7";
    process.env.PLAN_PRO_AI_OPERATIONS_PER_DAY = "9";
    expect(getDefaultDailyLimit("FREE")).toBe(7);
    expect(getDefaultDailyLimit("PRO")).toBe(9);

    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = String(
      Number.MAX_SAFE_INTEGER,
    );
    process.env.PLAN_PRO_AI_OPERATIONS_PER_DAY = String(
      Number.MAX_SAFE_INTEGER,
    );
    expect(getDefaultDailyLimit("PRO")).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => validateServerEnv()).not.toThrow();
  });

  it("rejects invalid or inverted AI operation bounds at readiness", () => {
    for (const varName of [
      "PLAN_FREE_AI_OPERATIONS_PER_DAY",
      "PLAN_PRO_AI_OPERATIONS_PER_DAY",
    ] as const) {
      for (const invalid of invalidIntegerValues) {
        setEnv("PLAN_FREE_AI_OPERATIONS_PER_DAY", "1");
        setEnv("PLAN_PRO_AI_OPERATIONS_PER_DAY", "2");
        setEnv(varName, invalid);
        expect(() => getDefaultDailyLimit("FREE")).toThrow();
        expect(() => validateQuotaConfig()).toThrow();
        expect(() => validateServerEnv()).toThrow();
      }
    }

    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "6";
    process.env.PLAN_PRO_AI_OPERATIONS_PER_DAY = "5";
    expect(() => getDefaultDailyLimit("FREE")).toThrow();
    expect(() => validateServerEnv()).toThrow();
  });

  it("rejects invalid or inverted storage byte bounds at readiness", () => {
    process.env.PLAN_FREE_STORAGE_BYTES = "1";
    process.env.PLAN_PRO_STORAGE_BYTES = "1";
    expect(() => validateServerEnv()).not.toThrow();
    process.env.PLAN_FREE_STORAGE_BYTES = String(Number.MAX_SAFE_INTEGER);
    process.env.PLAN_PRO_STORAGE_BYTES = String(Number.MAX_SAFE_INTEGER);
    expect(() => validateServerEnv()).not.toThrow();

    for (const varName of [
      "PLAN_FREE_STORAGE_BYTES",
      "PLAN_PRO_STORAGE_BYTES",
    ] as const) {
      for (const invalid of invalidIntegerValues) {
        setEnv("PLAN_FREE_STORAGE_BYTES", "100000000");
        setEnv("PLAN_PRO_STORAGE_BYTES", "5000000000");
        setEnv(varName, invalid);
        expect(() => validateServerEnv()).toThrow();
      }
    }

    process.env.PLAN_FREE_STORAGE_BYTES = "5000000001";
    process.env.PLAN_PRO_STORAGE_BYTES = "5000000000";
    expect(() => validateServerEnv()).toThrow();
  });
});
