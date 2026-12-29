import { describe, expect, it } from "vitest";

interface ClassifiableSample {
  observedAt: Date;
  status: "ok" | "degraded" | "unavailable";
}

type Classify = (
  sample: ClassifiableSample | null,
  now: Date,
  maxAgeMs: number,
) => "unknown" | "stale" | "ok" | "degraded" | "unavailable";

async function loadClassify(): Promise<Classify | undefined> {
  // RED-phase contract lookup: the monitoring barrel is created by this phase.
  const module = (await import("../src/modules/monitoring/index.js").catch(
    () => null,
  )) as Record<string, unknown> | null;
  expect(module).not.toBeNull();
  expect(module?.classify).toBeTypeOf("function");
  return module?.classify as Classify | undefined;
}

describe("admin monitoring classification", () => {
  it("classifies missing, stale, future-skewed and fresh samples before status", async () => {
    const classify = await loadClassify();
    if (!classify) return;

    const now = new Date("2026-12-29T12:00:00.000Z");
    const at = (offsetMs: number) => new Date(now.getTime() + offsetMs);
    const sample = (
      observedAt: Date,
      status: ClassifiableSample["status"],
    ): ClassifiableSample => ({ observedAt, status });

    expect(classify(null, now, 60_000)).toBe("unknown");
    expect(classify(sample(at(-60_001), "ok"), now, 60_000)).toBe("stale");
    expect(classify(sample(at(-60_000), "ok"), now, 60_000)).toBe("ok");

    expect(classify(sample(at(-180_001), "ok"), now, 180_000)).toBe("stale");
    expect(classify(sample(at(-180_001), "degraded"), now, 180_000)).toBe(
      "stale",
    );
    expect(classify(sample(at(-180_001), "unavailable"), now, 180_000)).toBe(
      "stale",
    );
    expect(classify(sample(at(-180_000), "ok"), now, 180_000)).toBe("ok");

    expect(classify(sample(at(60_001), "ok"), now, 180_000)).toBe("unknown");
    expect(classify(sample(at(60_000), "ok"), now, 180_000)).toBe("ok");

    expect(classify(sample(at(-1_000), "ok"), now, 180_000)).toBe("ok");
    expect(classify(sample(at(-1_000), "degraded"), now, 180_000)).toBe(
      "degraded",
    );
    expect(classify(sample(at(-1_000), "unavailable"), now, 180_000)).toBe(
      "unavailable",
    );
  });
});
