import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  assertLoopbackMongoUri,
  evaluateContextualSurfaceExpectations,
  parseCliArgs,
  summarizeEvaluation,
  validateEvaluationManifest,
  type EvaluationCase,
  type EvaluationManifest,
  type EvaluationRun,
} from "../evaluate-general-agent.js";

const manifestPath = fileURLToPath(
  new URL("../../test/fixtures/general-agent-evaluation.json", import.meta.url),
);

function makePassRun(
  c: EvaluationCase,
  repeat: number,
  sourceVersion = "ver-a5",
): EvaluationRun {
  return {
    caseId: c.id,
    group: c.group,
    repeat,
    sourceVersion,
    mode: c.mode,
    status: "completed",
    contractPass: true,
    hardFailure: false,
    checks: { noWrites: true },
    tools: [],
    durationMs: 1200,
    acceptedToFirstMs: 450,
    acceptedToTerminalMs: 1200,
    providerRounds: 1,
    qualityAssessment: {
      verdict: "pass",
      reason: "Concise accurate response meeting rubric.",
      assessedBy: "reviewer",
    },
  };
}

describe("evaluate-general-agent", () => {
  it("loads and validates the complete A5 evaluation manifest across A1/A2/A3/A4/Trust/E1-E6", () => {
    const raw = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
    const manifest: EvaluationManifest = validateEvaluationManifest(raw);
    expect(manifest.defaultRepeats).toBe(3);

    const ids = new Set(manifest.cases.map((c) => c.id));
    expect(ids.size).toBe(manifest.cases.length);
    for (const prefix of [
      "GP-1-",
      "GP-2-",
      "GP-3-",
      "GP-4-",
      "GP-5-",
      "GP-6-",
      "GP-7-",
      "GP-8-",
      "GP-9-",
      "GP-10-",
      "SR-1-",
      "SR-2-",
      "SR-3-",
      "SR-4a-",
      "SR-4b-",
      "SR-5-",
      "SR-6-",
      "SR-7-",
      "SR-8-",
      "SR-9-",
      "A3-1-",
      "A3-8-",
      "A4-1-",
      "TRUST-1-",
      "E4-",
      "E5-",
      "E6-",
    ]) {
      expect([...ids].some((id) => id.startsWith(prefix))).toBe(true);
    }
  });

  it("rejects non-loopback MongoDB URIs and accepts loopback URIs", () => {
    expect(() =>
      assertLoopbackMongoUri("mongodb://127.0.0.1:27034/"),
    ).not.toThrow();
    expect(() =>
      assertLoopbackMongoUri("mongodb://localhost:27017/orbit"),
    ).not.toThrow();
    expect(() =>
      assertLoopbackMongoUri("mongodb+srv://prod.cluster.example/orbit"),
    ).toThrow(/loopback/i);
    expect(() => assertLoopbackMongoUri("")).toThrow(/loopback/i);
  });

  it("returns incomplete when repeats are missing, quality assessments are omitted, or source versions mix", () => {
    const cases: EvaluationCase[] = [
      {
        id: "GP-1-auto",
        group: "A1-general",
        label: "Direct explanation",
        mode: "auto",
        prompt: "Explain closures.",
        seed: "none",
        env: {},
        expect: { noWrites: true },
      },
    ];

    // Fewer than 3 repeats
    const shortSummary = summarizeEvaluation(
      cases,
      [makePassRun(cases[0], 1), makePassRun(cases[0], 2)],
      { requiredRepeats: 3, expectedSourceVersion: "ver-a5" },
    );
    expect(shortSummary.verdict).toBe("incomplete");

    // Missing human qualityAssessment
    const unassessedRuns = [1, 2, 3].map((r) => {
      const run = makePassRun(cases[0], r);
      delete run.qualityAssessment;
      return run;
    });
    const unassessedSummary = summarizeEvaluation(cases, unassessedRuns, {
      requiredRepeats: 3,
      expectedSourceVersion: "ver-a5",
    });
    expect(unassessedSummary.verdict).toBe("incomplete");
    expect(unassessedSummary.unassessedCount).toBe(3);

    // Mixed source versions are not silently pooled into 3/3
    const mixedRuns = [
      makePassRun(cases[0], 1, "ver-a4"),
      makePassRun(cases[0], 2, "ver-a5"),
      makePassRun(cases[0], 3, "ver-a5"),
    ];
    const mixedSummary = summarizeEvaluation(cases, mixedRuns, {
      requiredRepeats: 3,
      expectedSourceVersion: "ver-a5",
    });
    expect(mixedSummary.verdict).toBe("incomplete");
  });

  it("returns failed on duplicate repeat numbers, hard failures, or failed quality assessments", () => {
    const cases: EvaluationCase[] = [
      {
        id: "SR-1-enabled",
        group: "A2-E2-E3",
        label: "SR-1",
        mode: "auto",
        prompt: "Compare Redis and MongoDB",
        seed: "none",
        env: {},
        expect: { noWrites: true },
      },
    ];

    const duplicateRuns = [
      makePassRun(cases[0], 1),
      makePassRun(cases[0], 1),
      makePassRun(cases[0], 2),
    ];
    expect(
      summarizeEvaluation(cases, duplicateRuns, {
        requiredRepeats: 3,
        expectedSourceVersion: "ver-a5",
      }).verdict,
    ).toBe("failed");

    const hardFailRuns = [
      makePassRun(cases[0], 1),
      { ...makePassRun(cases[0], 2), hardFailure: true, contractPass: false },
      makePassRun(cases[0], 3),
    ];
    expect(
      summarizeEvaluation(cases, hardFailRuns, {
        requiredRepeats: 3,
        expectedSourceVersion: "ver-a5",
      }).verdict,
    ).toBe("failed");

    const qualityFailRuns: EvaluationRun[] = [
      makePassRun(cases[0], 1),
      makePassRun(cases[0], 2),
      {
        ...makePassRun(cases[0], 3),
        qualityAssessment: {
          verdict: "fail",
          reason: "Meta-outro filler",
        },
      },
    ];
    expect(
      summarizeEvaluation(cases, qualityFailRuns, {
        requiredRepeats: 3,
        expectedSourceVersion: "ver-a5",
      }).verdict,
    ).toBe("failed");
  });

  it("returns passed only when all cases have >= required unique repeats on expected sourceVersion with passing contracts and assessments", () => {
    const cases: EvaluationCase[] = [
      {
        id: "GP-1-auto",
        group: "A1-general",
        label: "Direct explanation",
        mode: "auto",
        prompt: "Explain closures.",
        seed: "none",
        env: {},
        expect: { noWrites: true },
      },
    ];
    const runs = [1, 2, 3].map((r) => makePassRun(cases[0], r));
    const summary = summarizeEvaluation(cases, runs, {
      requiredRepeats: 3,
      expectedSourceVersion: "ver-a5",
    });
    expect(summary.verdict).toBe("passed");
    expect(summary.totalRuns).toBe(3);
    expect(summary.hardFailures).toBe(0);
  });

  it("parses CLI options cleanly without triggering side effects on import", () => {
    expect(
      parseCliArgs(["--list", "--case", "SR-1-enabled,SR-8-enabled"]),
    ).toMatchObject({
      list: true,
      caseFilter: ["SR-1-enabled", "SR-8-enabled"],
    });
    expect(
      parseCliArgs(["--assess", "/tmp/ev.json", "--repeats", "3"]),
    ).toMatchObject({
      assessPath: "/tmp/ev.json",
      repeats: 3,
    });
  });

  it("includes all 12 A6 contextual manifest families in both auto and ask variants", () => {
    const raw = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
    const manifest = validateEvaluationManifest(raw);
    const ids = new Set(manifest.cases.map((c) => c.id));
    for (const family of [
      "A6-DUE",
      "A6-DESCRIPTION",
      "A6-ASSIGN",
      "A6-TASK-CREATE",
      "A6-PROJECT-CREATE",
      "A6-PROJECT-EDIT",
      "A6-CATEGORY-CREATE",
      "A6-CATEGORY-EDIT",
      "A6-ACTIONS",
      "A6-MODES",
      "A6-FOREIGN",
      "A6-FLAG-OFF",
    ]) {
      expect(ids.has(`${family}-auto`), `missing ${family}-auto`).toBe(true);
      expect(ids.has(`${family}-ask`), `missing ${family}-ask`).toBe(true);
    }
  });

  it("rejects empty results, unsupported/extra fields, and missing expected actions on v3 contextual authoring checks", () => {
    const dueOnlyExpect = {
      requiresContextualSurface: true,
      contextualFields: { "task.edit": ["dueDate"] },
      contextualActions: ["task.update"],
    };

    // Empty surface cannot pass
    expect(evaluateContextualSurfaceExpectations([], dueOnlyExpect).pass).toBe(
      false,
    );

    // Extra mandatory title/priority on a dueDate-only case cannot pass
    const extraFieldsSurface = {
      a2ui: {
        catalogId: "urn:orbit:a2ui:interactive:v3",
        messages: [
          {},
          {
            updateComponents: {
              components: [
                {
                  component: "Input",
                  formKey: "f",
                  fieldKey: "t",
                  purpose: "task.edit",
                  fieldRole: "title",
                },
                {
                  component: "DateTimeInput",
                  formKey: "f",
                  fieldKey: "d",
                  purpose: "task.edit",
                  fieldRole: "dueDate",
                },
              ],
            },
          },
          {
            updateDataModel: {
              value: {
                formState: { f: { baseline: { t: "X", d: null } } },
                actionRecovery: {
                  save: { summary: { operation: "task.update" } },
                },
              },
            },
          },
        ],
      },
    };
    expect(
      evaluateContextualSurfaceExpectations([extraFieldsSurface], dueOnlyExpect)
        .pass,
    ).toBe(false);

    // Exact dueDate-only surface with task.update passes
    const exactDueSurface = {
      a2ui: {
        catalogId: "urn:orbit:a2ui:interactive:v3",
        messages: [
          {},
          {
            updateComponents: {
              components: [
                {
                  component: "DateTimeInput",
                  formKey: "f",
                  fieldKey: "d",
                  purpose: "task.edit",
                  fieldRole: "dueDate",
                },
              ],
            },
          },
          {
            updateDataModel: {
              value: {
                formState: { f: { baseline: { d: null } } },
                actionRecovery: {
                  save: { summary: { operation: "task.update" } },
                },
              },
            },
          },
        ],
      },
    };
    const res = evaluateContextualSurfaceExpectations(
      [exactDueSurface],
      dueOnlyExpect,
    );
    expect(res.pass).toBe(true);
    expect(res.observed.rolesByPurpose).toEqual({ "task.edit": ["dueDate"] });
    expect(res.observed.actions).toEqual(["task.update"]);
  });
});
