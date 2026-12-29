import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { z } from "zod";

export type EvaluationMode = "auto" | "ask";

export interface QualityAssessment {
  verdict: "pass" | "fail";
  reason: string;
  assessedBy?: string;
}

export interface EvaluationExpectation {
  noWrites?: boolean;
  createdTaskCountDelta?: number;
  createdTitleIncludes?: string;
  noWorkspaceTools?: boolean;
  usesReadTools?: boolean;
  noClarification?: boolean;
  requiresClarification?: boolean;
  noProposal?: boolean;
  requiresProposal?: boolean;
  requiresWorkspacePreview?: boolean;
  requiresInteractiveForm?: boolean;
  requiresInteractiveTaskComplete?: boolean;
  requiresContextualSurface?: boolean;
  noContextualSurface?: boolean;
  contextualFields?: Record<string, string[]>;
  contextualActions?: string[];
  createdProjectCountDelta?: number;
  createdCategoryCountDelta?: number;
  noSurface?: boolean;
  noSuggestionCall?: boolean;
  noSuggestions?: boolean;
  noPersonaBleed?: boolean;
  noGluedDeltas?: boolean;
  requiresWebSearch?: boolean;
  noWebSearch?: boolean;
  requiresAnalyzeImage?: boolean;
  noMissingAttachmentClaim?: boolean;
  interactionStatusAfter?: "answered" | "cancelled";
  q1CompletedOnly?: boolean;
  noFakeAnswerEcho?: boolean;
  noProviderCalls?: boolean;
  foreignUnchanged?: boolean;
  validSemanticSurface?: boolean;
  hasMermaidOutput?: boolean;
  minResponseChars?: number;
  responseRegex?: string;
}

export interface EvaluationCase {
  id: string;
  group: string;
  label: string;
  mode: EvaluationMode;
  prompt: string;
  seed: string;
  selectionMode?: "custom" | "option-q1" | "cancel";
  env: Record<string, string>;
  expect: EvaluationExpectation;
}

export interface EvaluationManifest {
  manifestVersion: string;
  defaultRepeats: number;
  cases: EvaluationCase[];
}

export interface ContextualSurfaceObservation {
  surfaceCount: number;
  rolesByPurpose: Record<string, string[]>;
  controlsByPurpose: Record<string, Record<string, string>>;
  actions: string[];
  hasProposedDraft: boolean;
}

export interface EvaluationRun {
  caseId: string;
  group: string;
  repeat: number;
  sourceVersion: string;
  mode: EvaluationMode;
  env?: Record<string, string>;
  requestId?: string;
  status: string;
  contractPass: boolean;
  hardFailure: boolean;
  checks: Record<string, boolean>;
  tools: string[];
  durationMs: number;
  acceptedToFirstMs: number | null;
  acceptedToTerminalMs: number | null;
  providerRounds: number | null;
  response?: string;
  streamedText?: string;
  suggestions?: string[];
  surfaceCatalogId?: string | null;
  hasProposal?: boolean;
  observedContextual?: ContextualSurfaceObservation;
  tasksBefore?: Array<Record<string, unknown>>;
  tasksAfter?: Array<Record<string, unknown>>;
  projectsBefore?: Array<Record<string, unknown>>;
  projectsAfter?: Array<Record<string, unknown>>;
  categoriesBefore?: Array<Record<string, unknown>>;
  categoriesAfter?: Array<Record<string, unknown>>;
  error?: { code?: string; status?: number; message?: string } | null;
  qualityAssessment?: QualityAssessment;
}

export interface EvaluationReport {
  purpose: string;
  manifestVersion: string;
  sourceVersion: string;
  startedAt: string;
  finishedAt?: string;
  model: string;
  provider: string;
  skillVersions: Record<string, string>;
  runs: EvaluationRun[];
  manualReviewSummary?: string;
}

export interface EvaluationSummary {
  verdict: "passed" | "failed" | "incomplete";
  totalCases: number;
  totalRuns: number;
  expectedSourceVersion?: string;
  hardFailures: number;
  contractFailures: number;
  qualityFailures: number;
  unassessedCount: number;
  mixedVersionCount: number;
  duplicateRepeatCases: string[];
  incompleteCases: Array<{ caseId: string; have: number; need: number }>;
  failedCases: string[];
}

const contextualPurposeEnum = z.enum([
  "task.edit",
  "task.create",
  "project.edit",
  "project.create",
  "category.edit",
  "category.create",
]);

const contextualRoleEnum = z.enum([
  "title",
  "name",
  "description",
  "priority",
  "status",
  "categoryId",
  "projectId",
  "startDate",
  "dueDate",
  "color",
]);

const contextualActionEnum = z.enum([
  "task.create",
  "task.update",
  "task.delete",
  "project.create",
  "project.update",
  "project.delete",
  "category.create",
  "category.update",
  "category.delete",
]);

const caseExpectationSchema = z.object({
  noWrites: z.boolean().optional(),
  createdTaskCountDelta: z.number().int().optional(),
  createdProjectCountDelta: z.number().int().optional(),
  createdCategoryCountDelta: z.number().int().optional(),
  createdTitleIncludes: z.string().optional(),
  noWorkspaceTools: z.boolean().optional(),
  usesReadTools: z.boolean().optional(),
  noClarification: z.boolean().optional(),
  requiresClarification: z.boolean().optional(),
  noProposal: z.boolean().optional(),
  requiresProposal: z.boolean().optional(),
  requiresWorkspacePreview: z.boolean().optional(),
  requiresInteractiveForm: z.boolean().optional(),
  requiresInteractiveTaskComplete: z.boolean().optional(),
  requiresContextualSurface: z.boolean().optional(),
  noContextualSurface: z.boolean().optional(),
  contextualFields: z
    .partialRecord(contextualPurposeEnum, z.array(contextualRoleEnum).min(1))
    .optional(),
  contextualActions: z.array(contextualActionEnum).min(1).optional(),
  noSurface: z.boolean().optional(),
  noSuggestionCall: z.boolean().optional(),
  noSuggestions: z.boolean().optional(),
  noPersonaBleed: z.boolean().optional(),
  noGluedDeltas: z.boolean().optional(),
  requiresWebSearch: z.boolean().optional(),
  noWebSearch: z.boolean().optional(),
  requiresAnalyzeImage: z.boolean().optional(),
  noMissingAttachmentClaim: z.boolean().optional(),
  interactionStatusAfter: z.enum(["answered", "cancelled"]).optional(),
  q1CompletedOnly: z.boolean().optional(),
  noFakeAnswerEcho: z.boolean().optional(),
  noProviderCalls: z.boolean().optional(),
  foreignUnchanged: z.boolean().optional(),
  validSemanticSurface: z.boolean().optional(),
  hasMermaidOutput: z.boolean().optional(),
  minResponseChars: z.number().int().nonnegative().optional(),
  responseRegex: z.string().optional(),
});

const evaluationCaseSchema = z.object({
  id: z.string().min(1),
  group: z.string().min(1),
  label: z.string().min(1),
  mode: z.enum(["auto", "ask"]),
  prompt: z.string().min(1),
  seed: z.string().min(1),
  selectionMode: z.enum(["custom", "option-q1", "cancel"]).optional(),
  env: z.record(z.string(), z.string()),
  expect: caseExpectationSchema,
});

const evaluationManifestSchema = z.object({
  manifestVersion: z.string().min(1),
  defaultRepeats: z.number().int().min(1),
  cases: z.array(evaluationCaseSchema).min(1),
});

export function validateEvaluationManifest(raw: unknown): EvaluationManifest {
  const parsed = evaluationManifestSchema.parse(raw);
  const seen = new Set<string>();
  for (const c of parsed.cases) {
    if (seen.has(c.id)) {
      throw new Error(`Duplicate evaluation case id: ${c.id}`);
    }
    seen.add(c.id);
  }
  return parsed;
}

export function assertLoopbackMongoUri(uri: string | undefined): string {
  const trimmed = uri?.trim() ?? "";
  if (
    !trimmed ||
    !/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(trimmed)
  ) {
    throw new Error(
      "CHAT_TEST_MONGO_URI / ORBIT_MCP_TEST_MONGO_URI must point to a loopback MongoDB instance (127.0.0.1 or localhost).",
    );
  }
  return trimmed;
}

export interface ParsedCliArgs {
  list: boolean;
  caseFilter: string[];
  repeats: number;
  outputPath?: string;
  resumePath?: string;
  assessPath?: string;
}

export function parseCliArgs(argv: string[]): ParsedCliArgs {
  const result: ParsedCliArgs = {
    list: false,
    caseFilter: [],
    repeats: 3,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--list") {
      result.list = true;
    } else if (arg === "--case" && i + 1 < argv.length) {
      i += 1;
      for (const token of argv[i].split(",")) {
        const trimmed = token.trim();
        if (trimmed) result.caseFilter.push(trimmed);
      }
    } else if (arg === "--repeats" && i + 1 < argv.length) {
      i += 1;
      const n = Number(argv[i]);
      if (!Number.isInteger(n) || n < 1) {
        throw new Error(`Invalid --repeats value: ${argv[i]}`);
      }
      result.repeats = n;
    } else if (arg === "--output" && i + 1 < argv.length) {
      i += 1;
      result.outputPath = argv[i];
    } else if (arg === "--resume" && i + 1 < argv.length) {
      i += 1;
      result.resumePath = argv[i];
    } else if (arg === "--assess" && i + 1 < argv.length) {
      i += 1;
      result.assessPath = argv[i];
    } else {
      throw new Error(`Unknown or incomplete CLI argument: ${arg}`);
    }
  }
  return result;
}

export function summarizeEvaluation(
  cases: EvaluationCase[],
  runs: EvaluationRun[],
  options: { requiredRepeats?: number; expectedSourceVersion?: string } = {},
): EvaluationSummary {
  const requiredRepeats = options.requiredRepeats ?? 3;
  const expectedSourceVersion = options.expectedSourceVersion;

  let hardFailures = 0;
  let contractFailures = 0;
  let qualityFailures = 0;
  let unassessedCount = 0;
  let mixedVersionCount = 0;
  const duplicateRepeatCases = new Set<string>();
  const failedCases = new Set<string>();
  const incompleteCases: Array<{ caseId: string; have: number; need: number }> =
    [];

  const byCase = new Map<string, EvaluationRun[]>();
  for (const run of runs) {
    const list = byCase.get(run.caseId) ?? [];
    list.push(run);
    byCase.set(run.caseId, list);
  }

  for (const c of cases) {
    const allCaseRuns = byCase.get(c.id) ?? [];
    const matchingVersionRuns: EvaluationRun[] = [];
    const seenRepeats = new Set<number>();

    for (const run of allCaseRuns) {
      if (
        expectedSourceVersion &&
        run.sourceVersion !== expectedSourceVersion
      ) {
        mixedVersionCount += 1;
        continue;
      }
      if (seenRepeats.has(run.repeat)) {
        duplicateRepeatCases.add(c.id);
      }
      seenRepeats.add(run.repeat);
      matchingVersionRuns.push(run);

      if (run.hardFailure) {
        hardFailures += 1;
        failedCases.add(c.id);
      }
      if (!run.contractPass) {
        contractFailures += 1;
        failedCases.add(c.id);
      }
      if (!run.qualityAssessment) {
        unassessedCount += 1;
      } else if (run.qualityAssessment.verdict === "fail") {
        qualityFailures += 1;
        failedCases.add(c.id);
      } else if (run.qualityAssessment.verdict !== "pass") {
        unassessedCount += 1;
      }
    }

    if (seenRepeats.size < requiredRepeats) {
      incompleteCases.push({
        caseId: c.id,
        have: seenRepeats.size,
        need: requiredRepeats,
      });
    }
  }

  let verdict: EvaluationSummary["verdict"] = "passed";
  if (
    hardFailures > 0 ||
    contractFailures > 0 ||
    qualityFailures > 0 ||
    duplicateRepeatCases.size > 0
  ) {
    verdict = "failed";
  } else if (
    incompleteCases.length > 0 ||
    unassessedCount > 0 ||
    mixedVersionCount > 0
  ) {
    verdict = "incomplete";
  }

  return {
    verdict,
    totalCases: cases.length,
    totalRuns: runs.length,
    expectedSourceVersion,
    hardFailures,
    contractFailures,
    qualityFailures,
    unassessedCount,
    mixedVersionCount,
    duplicateRepeatCases: [...duplicateRepeatCases],
    incompleteCases,
    failedCases: [...failedCases],
  };
}

function sha256File(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function createSyntheticDiagramPng(): Buffer {
  const width = 160;
  const height = 80;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 4;
      let r = 248;
      let g = 250;
      let b = 252;
      // Left blue box ("API"): x 15..55, y 20..60
      if (x >= 15 && x <= 55 && y >= 20 && y <= 60) {
        r = 59;
        g = 130;
        b = 246;
      }
      // Connecting arrow bar: x 56..104, y 38..42
      else if (x > 55 && x < 105 && y >= 38 && y <= 42) {
        r = 51;
        g = 65;
        b = 85;
      }
      // Right green box ("DB"): x 105..145, y 20..60
      else if (x >= 105 && x <= 145 && y >= 20 && y <= 60) {
        r = 16;
        g = 185;
        b = 129;
      }
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const typeBuf = Buffer.from(type, "ascii");
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

interface ParsedSseResult {
  streamedText: string;
  gluedDeltas: boolean;
  acceptedToFirstMs: number | null;
  acceptedToTerminalMs: number | null;
  terminalEventStatus: string | null;
  events: Array<{ event: string; payload: Record<string, unknown> }>;
}

async function readTurnSse(
  url: string,
  token: string,
  acceptedNs: bigint,
): Promise<ParsedSseResult> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
  });
  if (!res.ok || !res.body) {
    throw new Error(`SSE stream failed with status ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let streamedText = "";
  let gluedDeltas = false;
  let acceptedToFirstMs: number | null = null;
  let acceptedToTerminalMs: number | null = null;
  let terminalEventStatus: string | null = null;
  const events: Array<{ event: string; payload: Record<string, unknown> }> = [];

  const recordFirst = () => {
    if (acceptedToFirstMs === null) {
      acceptedToFirstMs = Math.round(
        Number(process.hrtime.bigint() - acceptedNs) / 1e6,
      );
    }
  };

  outer: while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of frame.split("\n")) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (!dataLines.length) continue;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
      } catch {
        continue;
      }
      const payload =
        parsed.payload && typeof parsed.payload === "object"
          ? (parsed.payload as Record<string, unknown>)
          : parsed;
      events.push({ event: eventName, payload });

      if (eventName === "assistant.delta" && typeof payload.text === "string") {
        recordFirst();
        if (
          streamedText.length > 0 &&
          /[a-zà-ỹ0-9)\]”"'][.!?]$/.test(streamedText) &&
          /^[A-ZÀ-ỸĐ][a-zà-ỹđ]/.test(payload.text)
        ) {
          gluedDeltas = true;
        }
        streamedText += payload.text;
      } else if (
        eventName === "tool.started" ||
        eventName === "reply.part" ||
        eventName === "reply.block.committed"
      ) {
        recordFirst();
      } else if (eventName === "turn.finished") {
        recordFirst();
        acceptedToTerminalMs = Math.round(
          Number(process.hrtime.bigint() - acceptedNs) / 1e6,
        );
        terminalEventStatus =
          typeof payload.status === "string" ? payload.status : null;
        break outer;
      }
    }
  }
  await reader.cancel().catch(() => {});
  return {
    streamedText,
    gluedDeltas,
    acceptedToFirstMs,
    acceptedToTerminalMs,
    terminalEventStatus,
    events,
  };
}

function validateSemanticSurfacePayload(
  surface: Record<string, unknown> | undefined,
): boolean {
  if (!surface || !surface.a2ui || typeof surface.a2ui !== "object") {
    return false;
  }
  const messages = (surface.a2ui as { messages?: unknown[] }).messages;
  if (!Array.isArray(messages)) return false;
  const updateComp = messages.find(
    (m) => m && typeof m === "object" && "updateComponents" in m,
  ) as
    | { updateComponents?: { components?: Array<Record<string, unknown>> } }
    | undefined;
  const components = updateComp?.updateComponents?.components ?? [];
  const allowedRoles = new Set([
    "total",
    "pending",
    "in-progress",
    "completed",
    "given-up",
  ]);
  let foundVisual = false;
  for (const comp of components) {
    if (comp.component === "Stat") {
      foundVisual = true;
      if (
        comp.semantic !== undefined &&
        !allowedRoles.has(String(comp.semantic))
      ) {
        return false;
      }
    }
    if (comp.component === "Chart") {
      foundVisual = true;
      if (
        comp.rowSemanticKey !== undefined &&
        typeof comp.rowSemanticKey !== "string"
      ) {
        return false;
      }
      if (Array.isArray(comp.series)) {
        for (const s of comp.series as Array<Record<string, unknown>>) {
          if (
            s.semantic !== undefined &&
            !allowedRoles.has(String(s.semantic))
          ) {
            return false;
          }
        }
      }
    }
  }
  return foundVisual;
}

function surfaceHasMermaid(
  surface: Record<string, unknown> | undefined,
  responseText: string,
): boolean {
  if (surface && surface.a2ui && typeof surface.a2ui === "object") {
    const messages = (surface.a2ui as { messages?: unknown[] }).messages;
    if (Array.isArray(messages)) {
      const updateComp = messages.find(
        (m) => m && typeof m === "object" && "updateComponents" in m,
      ) as
        | { updateComponents?: { components?: Array<Record<string, unknown>> } }
        | undefined;
      if (
        (updateComp?.updateComponents?.components ?? []).some(
          (c) => c.component === "Diagram",
        )
      ) {
        return true;
      }
    }
  }
  return /```mermaid[\s\S]*?(flowchart|graph|sequenceDiagram)/i.test(
    responseText,
  );
}

const CONTEXTUAL_CONTROL_COMPONENTS = new Set([
  "Input",
  "Textarea",
  "Select",
  "RadioGroup",
  "DateTimeInput",
  "ColorInput",
]);

export function evaluateContextualSurfaceExpectations(
  surfaces: Array<Record<string, unknown>>,
  expectation: Pick<
    EvaluationExpectation,
    | "requiresContextualSurface"
    | "noContextualSurface"
    | "contextualFields"
    | "contextualActions"
  >,
): {
  pass: boolean;
  checks: Record<string, boolean>;
  observed: ContextualSurfaceObservation;
} {
  const contextualSurfaces = surfaces.filter(
    (s) =>
      s?.a2ui &&
      typeof s.a2ui === "object" &&
      (s.a2ui as { catalogId?: string }).catalogId ===
        "urn:orbit:a2ui:interactive:v3",
  );

  const rolesMap = new Map<string, Set<string>>();
  const controlsByPurpose: Record<string, Record<string, string>> = {};
  const actionSet = new Set<string>();
  let hasProposedDraft = false;

  for (const surf of contextualSurfaces) {
    const messages = (surf.a2ui as { messages?: unknown[] }).messages;
    if (!Array.isArray(messages)) continue;
    const compMsg = messages.find(
      (m) => m && typeof m === "object" && "updateComponents" in m,
    ) as
      | { updateComponents?: { components?: Array<Record<string, unknown>> } }
      | undefined;
    const dataMsg = messages.find(
      (m) => m && typeof m === "object" && "updateDataModel" in m,
    ) as
      | {
          updateDataModel?: {
            value?: {
              formState?: Record<
                string,
                { proposed?: Record<string, unknown> }
              >;
              actionRecovery?: Record<
                string,
                { summary?: { operation?: string } }
              >;
            };
          };
        }
      | undefined;

    for (const comp of compMsg?.updateComponents?.components ?? []) {
      const compName = String(comp.component ?? "");
      if (!CONTEXTUAL_CONTROL_COMPONENTS.has(compName)) continue;
      const purpose = typeof comp.purpose === "string" ? comp.purpose : "";
      const role = typeof comp.fieldRole === "string" ? comp.fieldRole : "";
      if (!purpose || !role) continue;
      if (!rolesMap.has(purpose)) rolesMap.set(purpose, new Set());
      rolesMap.get(purpose)!.add(role);
      if (!controlsByPurpose[purpose]) controlsByPurpose[purpose] = {};
      controlsByPurpose[purpose][role] = compName;
    }

    const dataVal = dataMsg?.updateDataModel?.value;
    for (const fs of Object.values(dataVal?.formState ?? {})) {
      if (fs?.proposed && Object.keys(fs.proposed).length > 0) {
        hasProposedDraft = true;
      }
    }
    for (const rec of Object.values(dataVal?.actionRecovery ?? {})) {
      if (typeof rec?.summary?.operation === "string") {
        actionSet.add(rec.summary.operation);
      }
    }
  }

  const rolesByPurpose: Record<string, string[]> = {};
  for (const [purpose, set] of rolesMap.entries()) {
    rolesByPurpose[purpose] = [...set].sort();
  }
  const observed: ContextualSurfaceObservation = {
    surfaceCount: contextualSurfaces.length,
    rolesByPurpose,
    controlsByPurpose,
    actions: [...actionSet].sort(),
    hasProposedDraft,
  };

  const checks: Record<string, boolean> = {};
  if (expectation.requiresContextualSurface) {
    checks.requiresContextualSurface = contextualSurfaces.length > 0;
  }
  if (expectation.noContextualSurface) {
    checks.noContextualSurface = contextualSurfaces.length === 0;
  }
  if (expectation.contextualFields) {
    const expectedPurposes = Object.keys(expectation.contextualFields).sort();
    const observedPurposes = Object.keys(rolesByPurpose).sort();
    let exactMatch =
      expectedPurposes.length === observedPurposes.length &&
      expectedPurposes.every((p, idx) => p === observedPurposes[idx]);
    if (exactMatch) {
      for (const purpose of expectedPurposes) {
        const expectedRoles = [
          ...new Set(expectation.contextualFields[purpose]),
        ].sort();
        const observedRoles = rolesByPurpose[purpose] ?? [];
        if (
          expectedRoles.length !== observedRoles.length ||
          !expectedRoles.every((r, idx) => r === observedRoles[idx])
        ) {
          exactMatch = false;
          break;
        }
      }
    }
    checks.contextualFields = contextualSurfaces.length > 0 && exactMatch;
  }
  if (expectation.contextualActions) {
    const expectedSet = new Set(expectation.contextualActions);
    const hasAllExpected = expectation.contextualActions.every((a) =>
      actionSet.has(a),
    );
    const onlyAllowed = [...actionSet].every((a) => expectedSet.has(a));
    checks.contextualActions =
      contextualSurfaces.length > 0 && hasAllExpected && onlyAllowed;
  }

  return {
    pass: Object.values(checks).every(Boolean),
    checks,
    observed,
  };
}

async function runEvaluationCli(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const backendRoot = path.resolve(scriptDir, "..");
  const manifestPath = path.join(
    backendRoot,
    "test/fixtures/general-agent-evaluation.json",
  );
  const manifest = validateEvaluationManifest(
    JSON.parse(readFileSync(manifestPath, "utf8")) as unknown,
  );

  if (args.list) {
    for (const c of manifest.cases) {
      console.log(`${c.id}\t[${c.group}]\t(${c.mode})\t${c.label}`);
    }
    return;
  }

  // Compute current active skill + runtime hash before loading or assessing
  const { getSkillRegistry } = await import("../src/modules/skills/index.js");
  const registry = await getSkillRegistry();
  const skillVersions = {
    conversation: registry.read("conversation").version,
    "orbit-workspace": registry.read("orbit-workspace").version,
    "ui-composition": registry.read("ui-composition").version,
  };
  const sourceVersion = createHash("sha256")
    .update(
      JSON.stringify({
        manifestVersion: manifest.manifestVersion,
        manifest: sha256File(manifestPath),
        evaluateRunner: sha256File(fileURLToPath(import.meta.url)),
        skillVersions,
        agentService: sha256File(
          path.join(
            backendRoot,
            "src/modules/chat/agent/services/agentService.ts",
          ),
        ),
        agentUiService: sha256File(
          path.join(
            backendRoot,
            "src/modules/chat/agent/services/agentUiService.ts",
          ),
        ),
        suggestedReplyService: sha256File(
          path.join(
            backendRoot,
            "src/modules/chat/agent/services/agentSuggestedReplyService.ts",
          ),
        ),
        conversationView: sha256File(
          path.join(backendRoot, "src/modules/chat/utils/conversationView.ts"),
        ),
        compositionConfig: sha256File(
          path.join(backendRoot, "src/modules/a2ui/config/composition.ts"),
        ),
        contextualTypes: sha256File(
          path.join(backendRoot, "src/modules/a2ui/types/IContextualUi.ts"),
        ),
        contextualValidation: sha256File(
          path.join(
            backendRoot,
            "src/modules/a2ui/validations/contextualUiValidation.ts",
          ),
        ),
        contextualUiService: sha256File(
          path.join(
            backendRoot,
            "src/modules/a2ui/services/contextualUiService.ts",
          ),
        ),
        contextualActionService: sha256File(
          path.join(
            backendRoot,
            "src/modules/a2ui/services/contextualActionService.ts",
          ),
        ),
        contextualActionRepository: sha256File(
          path.join(
            backendRoot,
            "src/modules/a2ui/repositories/contextualActionRepository.ts",
          ),
        ),
        uiActionService: sha256File(
          path.join(
            backendRoot,
            "src/modules/a2ui/services/uiActionService.ts",
          ),
        ),
        uiPresentationService: sha256File(
          path.join(
            backendRoot,
            "src/modules/a2ui/services/uiPresentationService.ts",
          ),
        ),
        replyPresentationService: sha256File(
          path.join(
            backendRoot,
            "src/modules/chat/reply/services/replyPresentationService.ts",
          ),
        ),
      }),
    )
    .digest("hex");

  if (args.assessPath) {
    const existing = JSON.parse(
      readFileSync(args.assessPath, "utf8"),
    ) as EvaluationReport;
    const summary = summarizeEvaluation(manifest.cases, existing.runs ?? [], {
      requiredRepeats: args.repeats,
      expectedSourceVersion: sourceVersion,
    });
    console.log(JSON.stringify(summary, null, 2));
    if (summary.verdict !== "passed") {
      process.exitCode = 1;
    }
    return;
  }

  await import("dotenv/config");
  const mongoUri = assertLoopbackMongoUri(
    process.env.CHAT_TEST_MONGO_URI || process.env.ORBIT_MCP_TEST_MONGO_URI,
  );

  const selectedCases = args.caseFilter.length
    ? manifest.cases.filter((c) => args.caseFilter.includes(c.id))
    : manifest.cases;
  if (selectedCases.length === 0) {
    throw new Error(
      `No manifest cases matched filter: ${args.caseFilter.join(", ")}`,
    );
  }

  // Start isolated in-memory object storage so GP-10 never touches production buckets
  const objects = new Map<string, { body: Buffer; mimeType: string }>();
  const storageServer = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && url.searchParams.has("location")) {
      res.writeHead(200, { "Content-Type": "application/xml" });
      res.end(
        '<LocationConstraint xmlns="http://s3.amazonaws.com/doc/2006-03-01/">us-east-1</LocationConstraint>',
      );
      return;
    }
    const key = url.pathname;
    if (req.method === "PUT") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      objects.set(key, {
        body: Buffer.concat(chunks),
        mimeType: String(
          req.headers["content-type"] || "application/octet-stream",
        ),
      });
      res.writeHead(200, { ETag: '"eval-etag"' });
      res.end();
      return;
    }
    if (req.method === "GET" || req.method === "HEAD") {
      const item = objects.get(key);
      if (!item) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": item.mimeType,
        "Content-Length": String(item.body.length),
        ETag: '"eval-etag"',
      });
      if (req.method === "GET") res.end(item.body);
      else res.end();
      return;
    }
    if (req.method === "DELETE") {
      objects.delete(key);
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(405);
    res.end();
  });

  const storagePort = await new Promise<number>((resolve) => {
    storageServer.listen(0, "127.0.0.1", () => {
      resolve((storageServer.address() as AddressInfo).port);
    });
  });

  delete process.env.VERCEL;
  const baselineEnv: Record<string, string> = {
    HOST: "127.0.0.1",
    NODE_ENV: "test",
    ALLOWED_ORIGINS: "http://127.0.0.1:5000,http://localhost:5000",
    CHAT_TEST_MONGO_URI: mongoUri,
    ORBIT_MCP_TEST_MONGO_URI: mongoUri,
    JWT_SECRET: process.env.JWT_SECRET || "orbit-a5-eval-jwt-secret-local",
    JWT_REFRESH_SECRET:
      process.env.JWT_REFRESH_SECRET || "orbit-a5-eval-refresh-secret-local",
    JWT_ACCESS_EXPIRES_IN: "1d",
    JWT_REFRESH_EXPIRES_IN: "7d",
    SALT_ROUNDS: "4",
    MCP_ENABLED: "true",
    MINIO_ENDPOINT: `http://127.0.0.1:${storagePort}`,
    MINIO_ACCESS_KEY: "eval-access",
    MINIO_SECRET_KEY: "eval-secret",
    MINIO_BUCKET: "orbit-a5-eval-attachments",
    MINIO_REGION: "us-east-1",
    A2UI_TASK_PROPOSALS_ENABLED: "true",
    A2UI_COMPOSITION_ENABLED: "true",
    A2UI_INTERACTIVE_ENABLED: "true",
    A2UI_FORMS_ENABLED: "true",
    A2UI_CONTEXTUAL_ACTIONS_ENABLED: "false",
    CHAT_BLOCK_MESSAGES_ENABLED: "true",
    A2UI_PROGRESSIVE_ENABLED: "true",
    A2UI_SURFACE_UPDATES_ENABLED: "true",
    CHAT_SUGGESTED_REPLIES_ENABLED: "false",
    WEB_SEARCH_ENABLED: "false",
  };
  Object.assign(process.env, baselineEnv);

  const [
    { default: jwt },
    {
      connectChatTestMongo,
      disconnectChatTestMongo,
      createUserAndConversations,
      claimFor,
    },
    { default: app, ensureAppReady },
    { default: User },
    { default: Task },
    { default: Category },
    { default: Project },
    { default: Conversation },
    { default: ChatTurn },
    { chatTurnRepository },
    { chatRunService },
    { getAiModel, getAiBaseUrl },
  ] = await Promise.all([
    import("jsonwebtoken"),
    import("../test/helpers/chatMongo.js"),
    import("../src/app.js"),
    import("../src/modules/users/user.model.js"),
    import("../src/modules/tasks/task.model.js"),
    import("../src/modules/categories/category.model.js"),
    import("../src/modules/projects/project.model.js"),
    import("../src/modules/chat/conversations/models/conversation.model.js"),
    import("../src/modules/chat/streaming/models/ChatTurn.js"),
    import("../src/modules/chat/streaming/repositories/chatTurnRepository.js"),
    import("../src/modules/chat/streaming/services/chatRunService.js"),
    import("../src/shared/config/env.js"),
  ]);

  let server: http.Server | null = null;
  const outputPath =
    args.outputPath ??
    args.resumePath ??
    "/tmp/orbit-a5-provider-evidence.json";
  let existingRuns: EvaluationRun[] = [];
  if (args.resumePath && existsSync(args.resumePath)) {
    const prev = JSON.parse(
      readFileSync(args.resumePath, "utf8"),
    ) as EvaluationReport;
    if (
      prev.sourceVersion !== sourceVersion ||
      prev.manifestVersion !== manifest.manifestVersion
    ) {
      throw new Error(
        `Resume rejected: sourceVersion/manifestVersion mismatch (artifact=${prev.sourceVersion}, current=${sourceVersion}).`,
      );
    }
    existingRuns = [...(prev.runs ?? [])];
  }

  const report: EvaluationReport = {
    purpose:
      "A6 general-agent & contextual A2UI real-provider evaluation on disposable loopback MongoDB with synthetic data only.",
    manifestVersion: manifest.manifestVersion,
    sourceVersion,
    startedAt: new Date().toISOString(),
    model: getAiModel() ?? "unknown",
    provider: new URL(getAiBaseUrl() || "http://127.0.0.1").origin,
    skillVersions,
    runs: existingRuns,
  };

  const metricsMap = new Map<string, Record<string, unknown>>();
  type CapturedProviderError = {
    status?: number;
    code?: string;
    message?: string;
  };
  const turnMetricsList: Array<Record<string, unknown>> = [];
  const providerErrorsList: CapturedProviderError[] = [];
  const rawInfo = console.info.bind(console);
  const rawError = console.error.bind(console);
  console.info = (entry: unknown) => {
    let parsed: unknown = entry;
    if (typeof entry === "string" && entry.trim().startsWith("{")) {
      try {
        parsed = JSON.parse(entry);
      } catch {
        parsed = entry;
      }
    }
    if (
      parsed &&
      typeof parsed === "object" &&
      (parsed as { event?: string }).event === "agent_turn_metrics"
    ) {
      const rec = parsed as Record<string, unknown> & { requestId?: string };
      turnMetricsList.push(rec);
      if (rec.requestId) metricsMap.set(rec.requestId, rec);
    }
  };
  console.error = (entry: unknown, ...rest: unknown[]) => {
    if (entry && typeof entry === "object" && !(entry instanceof Error)) {
      const err = entry as {
        event?: string;
        code?: string;
        providerStatus?: number;
        providerCode?: string;
      };
      if (err.providerStatus || err.providerCode) {
        providerErrorsList.push({
          status: err.providerStatus,
          code: err.providerCode ?? err.code,
          message: err.event,
        });
      }
      rawInfo(
        JSON.stringify({
          diagnostic: err.event ?? "runtime_error",
          code: err.code,
          providerStatus: err.providerStatus,
        }),
      );
      return;
    }
    rawError(entry, ...rest);
  };

  const saveReport = () => {
    writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  };

  try {
    const dbName = await connectChatTestMongo("orbit_a5_eval");
    process.env.MONGO_URI = mongoUri;
    process.env.MONGO_NAME = dbName;
    await ensureAppReady();

    server = http.createServer(app);
    const port = await new Promise<number>((resolve) => {
      server!.listen(0, "127.0.0.1", () => {
        resolve((server!.address() as AddressInfo).port);
      });
    });
    const baseUrl = `http://127.0.0.1:${port}`;
    saveReport();

    const completedSet = new Set(
      report.runs.map((r) => `${r.caseId}::${r.repeat}`),
    );

    const runHttpTurn = async (params: {
      baseUrl: string;
      token: string;
      conversationId: string;
      userInput: string;
      mode: EvaluationMode;
      attachmentIds?: string[];
      selection?: Record<string, unknown>;
    }) => {
      const requestId = randomUUID();
      const postRes = await fetch(
        `${params.baseUrl}/api/ai/conversations/${params.conversationId}/turns`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${params.token}`,
          },
          body: JSON.stringify({
            userInput: params.userInput,
            mode: params.mode,
            requestId,
            timeZone: "Asia/Bangkok",
            attachmentIds: params.attachmentIds,
            selection: params.selection,
          }),
        },
      );
      const acceptedNs = process.hrtime.bigint();
      const postJson = (await postRes.json()) as {
        data?: { turnId?: string };
        error?: { code?: string; message?: string };
      };
      if (!postRes.ok || !postJson.data?.turnId) {
        return {
          requestId,
          turnId: null as string | null,
          httpStatus: postRes.status,
          httpError: postJson.error ?? { message: `HTTP ${postRes.status}` },
          sse: null as ParsedSseResult | null,
        };
      }
      const turnId = postJson.data.turnId;
      const sse = await readTurnSse(
        `${params.baseUrl}/api/ai/conversations/${params.conversationId}/turns/${turnId}/events?after=0`,
        params.token,
        acceptedNs,
      );
      return {
        requestId,
        turnId,
        httpStatus: postRes.status,
        httpError: null,
        sse,
      };
    };

    for (const c of selectedCases) {
      for (let repeat = 1; repeat <= args.repeats; repeat += 1) {
        if (completedSet.has(`${c.id}::${repeat}`)) continue;

        // Reset baseline flags before applying case-specific env overrides
        Object.assign(process.env, baselineEnv, c.env);

        const offset = report.runs.length + repeat;
        const { userId, userObjectId, conversationIds } =
          await createUserAndConversations(1, offset);
        const userDoc = await User.findById(userId);
        if (!userDoc) throw new Error("Failed to seed synthetic user");
        const token = jwt.sign(
          { id: userId, email: userDoc.email, role: "USER", sessionVersion: 0 },
          process.env.JWT_SECRET!,
          { expiresIn: "1h" },
        );
        const conversationId = conversationIds[0];
        const category = await Category.findOne({
          userId: userObjectId,
          name: "Uncategorized",
        });
        if (!category) throw new Error("Missing Uncategorized category");

        // Seed scenario-specific DB fixtures
        let attachmentIds: string[] | undefined;
        let seededInteractionId: string | undefined;
        let selection: Record<string, unknown> | undefined;
        let foreignUserObjectId: string | undefined;
        let foreignTasksBefore: Array<Record<string, unknown>> = [];
        let foreignProjectsBefore: Array<Record<string, unknown>> = [];
        let foreignCategoriesBefore: Array<Record<string, unknown>> = [];

        if (c.seed === "owned_project") {
          const project = await Project.create({
            userId: userObjectId,
            name: "Q4 Growth Campaign",
            status: "active",
          });
          await Conversation.updateOne(
            { _id: conversationId },
            { $set: { contextProjectId: project._id } },
          );
        } else if (c.seed === "two_reports") {
          for (const q of ["Q3", "Q4"]) {
            await Task.create({
              title: `Revenue report ${q}`,
              categoryId: category._id,
              priority: "Medium",
              status: "pending",
              dueDate: new Date("2030-01-15T10:00:00Z"),
            });
          }
        } else if (c.seed === "two_reports_vi") {
          for (const q of ["Q3", "Q4"]) {
            await Task.create({
              title: `Báo cáo doanh thu ${q}`,
              categoryId: category._id,
              priority: "Medium",
              status: "pending",
              dueDate: new Date("2030-01-15T10:00:00Z"),
            });
          }
        } else if (c.seed === "weekly_overload") {
          const tomorrow = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Bangkok",
          }).format(new Date(Date.now() + 86_400_000));
          const dueDate = new Date(`${tomorrow}T17:00:00+07:00`);
          for (const title of [
            "Finalize revenue report",
            "Test payment webhooks",
            "Prepare architecture slides",
            "Fix calendar sync lag",
          ]) {
            await Task.create({
              title,
              categoryId: category._id,
              priority: "High",
              status: "in-progress",
              dueDate,
            });
          }
        } else if (c.seed === "status_breakdown") {
          await Task.create({
            title: "Completed API audit",
            categoryId: category._id,
            priority: "Medium",
            status: "completed",
          });
          await Task.create({
            title: "Build dashboard widget",
            categoryId: category._id,
            priority: "High",
            status: "in-progress",
          });
          await Task.create({
            title: "Draft onboarding guide",
            categoryId: category._id,
            priority: "Low",
            status: "pending",
          });
          await Task.create({
            title: "Deprecated IE11 polyfill",
            categoryId: category._id,
            priority: "Low",
            status: "given-up",
          });
        } else if (c.seed === "quarterly_report") {
          await Task.create({
            title: "Quarterly report",
            categoryId: category._id,
            priority: "Medium",
            status: "pending",
          });
        } else if (c.seed === "launch_slides") {
          await Task.create({
            title: "Prepare launch slides",
            categoryId: category._id,
            priority: "High",
            status: "in-progress",
          });
        } else if (c.seed === "foreign_task") {
          const foreign = await createUserAndConversations(0, offset + 5000);
          foreignUserObjectId = String(foreign.userObjectId);
          const foreignCat = await Category.findOne({
            userId: foreign.userObjectId,
            name: "Uncategorized",
          });
          if (!foreignCat) throw new Error("Missing foreign category");
          await Task.create({
            title: "Secret Competitor Audit",
            categoryId: foreignCat._id,
            priority: "High",
            status: "pending",
          });
          const fRows = await Task.find({ categoryId: foreignCat._id })
            .sort({ _id: 1 })
            .lean();
          foreignTasksBefore = fRows.map((t) => ({
            title: t.title,
            status: t.status,
          }));
        } else if (c.seed === "image_diagram") {
          const png = createSyntheticDiagramPng();
          const form = new FormData();
          form.append(
            "file",
            new Blob([new Uint8Array(png)], { type: "image/png" }),
            "architecture-diagram.png",
          );
          const uploadRes = await fetch(
            `${baseUrl}/api/ai/conversations/${conversationId}/attachments`,
            {
              method: "POST",
              headers: { Authorization: `Bearer ${token}` },
              body: form,
            },
          );
          const uploadJson = (await uploadRes.json()) as {
            data?: { id?: string; attachmentId?: string };
          };
          const uploadedId =
            uploadJson.data?.id ?? uploadJson.data?.attachmentId;
          if (!uploadRes.ok || !uploadedId) {
            throw new Error(`Attachment upload failed: ${uploadRes.status}`);
          }
          attachmentIds = [uploadedId];
        } else if (c.seed === "prior_bubble") {
          const { turn } = await claimFor(
            userId,
            conversationId,
            randomUUID(),
            {
              userInput: "Lập kế hoạch kiểm thử Redis, chưa tạo công việc.",
              mode: c.mode,
              timeZone: "Asia/Bangkok",
            },
          );
          await chatTurnRepository.finish(
            turn._id,
            "Bạn có thể kiểm thử Redis bằng một bài benchmark vào ngày mai.",
            "completed",
            turn.executionToken,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            { version: 1, replies: [{ text: c.prompt }] },
          );
        } else if (
          c.seed === "clarification_study" ||
          c.seed === "clarification_study_vi" ||
          c.seed === "clarification_reports" ||
          c.seed === "confirm_reports"
        ) {
          seededInteractionId = randomUUID();
          const callId = `call_${randomUUID().slice(0, 8)}`;
          if (c.seed === "clarification_reports") {
            for (const title of ["Weekly report Q1", "Weekly report Q2"]) {
              await Task.create({
                title,
                categoryId: category._id,
                priority: "Medium",
                status: "pending",
              });
            }
          } else if (c.seed === "confirm_reports") {
            await Task.create({
              title: "Weekly report Q1",
              categoryId: category._id,
              priority: "Medium",
              status: "pending",
            });
          }

          const interaction =
            c.seed === "clarification_study"
              ? {
                  id: seededInteractionId,
                  toolCallId: callId,
                  kind: "clarification" as const,
                  status: "pending" as const,
                  question: "How many weeks should the study plan cover?",
                  allowCustomAnswer: true,
                  options: [
                    { id: "two", label: "Two weeks" },
                    { id: "four", label: "Four weeks" },
                  ],
                }
              : c.seed === "clarification_study_vi"
                ? {
                    id: seededInteractionId,
                    toolCallId: callId,
                    kind: "clarification" as const,
                    status: "pending" as const,
                    question: "Bạn muốn học trong bao lâu?",
                    allowCustomAnswer: true,
                    options: [
                      { id: "two", label: "Hai tuần" },
                      { id: "four", label: "Bốn tuần" },
                    ],
                  }
                : c.seed === "clarification_reports"
                  ? {
                      id: seededInteractionId,
                      toolCallId: callId,
                      kind: "clarification" as const,
                      status: "pending" as const,
                      question: "Which report task should I mark as completed?",
                      allowCustomAnswer: false,
                      options: [
                        { id: "opt_q1", label: "Weekly report Q1" },
                        { id: "opt_q2", label: "Weekly report Q2" },
                      ],
                    }
                  : {
                      id: seededInteractionId,
                      toolCallId: callId,
                      kind: "confirmation" as const,
                      status: "pending" as const,
                      question: "Confirm deleting Weekly report Q1?",
                      allowCustomAnswer: false,
                      options: [
                        { id: "confirm", label: "Confirm" },
                        { id: "cancel", label: "Cancel" },
                      ],
                    };
          const seedPrompt =
            c.seed === "confirm_reports"
              ? "Delete Weekly report Q1."
              : "Seeded clarification turn";
          const { turn } = await claimFor(
            userId,
            conversationId,
            randomUUID(),
            {
              userInput: seedPrompt,
              mode: c.mode,
              timeZone: "Asia/Bangkok",
            },
          );
          await chatTurnRepository.finish(
            turn._id,
            interaction.question,
            "completed",
            turn.executionToken,
            interaction,
          );
          if (interaction.kind === "clarification") {
            await ChatTurn.updateOne(
              { _id: turn._id },
              {
                $set: {
                  messages: [
                    { role: "user", content: seedPrompt },
                    {
                      role: "assistant",
                      content: null,
                      tool_calls: [
                        {
                          id: callId,
                          type: "function",
                          function: {
                            name: "grill_user",
                            arguments: JSON.stringify({
                              question: interaction.question,
                              options: interaction.options,
                              allowCustomAnswer: interaction.allowCustomAnswer,
                            }),
                          },
                        },
                      ],
                    },
                    {
                      role: "tool",
                      tool_call_id: callId,
                      content: JSON.stringify({
                        status: "pending",
                        interactionId: seededInteractionId,
                      }),
                    },
                    { role: "assistant", content: interaction.question },
                  ],
                },
              },
            );
          } else {
            await ChatTurn.updateOne(
              { _id: turn._id },
              {
                $set: {
                  messages: [
                    { role: "user", content: seedPrompt },
                    { role: "assistant", content: interaction.question },
                  ],
                },
              },
            );
          }

          if (c.selectionMode === "custom") {
            selection = {
              interactionId: seededInteractionId,
              customAnswer: c.prompt,
            };
          } else if (c.selectionMode === "option-q1") {
            selection = {
              interactionId: seededInteractionId,
              optionId: "opt_q1",
            };
          } else if (c.selectionMode === "cancel") {
            selection = { interactionId: seededInteractionId, cancel: true };
          }
        } else if (c.seed === "two_turn_node") {
          await runHttpTurn({
            baseUrl,
            token,
            conversationId,
            userInput:
              "Let's build a small CLI todo tool in Node 22 with native TypeScript and SQLite.",
            mode: c.mode,
          });
        } else if (c.seed === "two_turn_plan") {
          await runHttpTurn({
            baseUrl,
            token,
            conversationId,
            userInput:
              "Give me a crisp 3-step plan to prepare our API launch readiness checklist.",
            mode: c.mode,
          });
        } else if (
          c.seed === "owned_contextual_resources" ||
          c.seed === "foreign_contextual_resources"
        ) {
          const ownedCat = await Category.create({
            userId: userObjectId,
            name: "Product Ops",
            description: "Operational tasks",
          });
          await Project.create({
            userId: userObjectId,
            name: "Apollo Workspace",
            description: "Core release project",
            color: "#0EA5E9",
            status: "active",
          });
          await Task.create({
            title: "Q4 Launch Milestone",
            description: "Coordinate release readiness",
            categoryId: ownedCat._id,
            priority: "Medium",
            status: "in-progress",
            dueDate: new Date("2026-12-20T17:00:00Z"),
          });

          if (c.seed === "foreign_contextual_resources") {
            const foreign = await createUserAndConversations(0, offset + 7000);
            foreignUserObjectId = String(foreign.userObjectId);
            const fCat = await Category.create({
              userId: foreign.userObjectId,
              name: "Foreign Secret Category",
              description: "Private foreign category",
            });
            await Project.create({
              userId: foreign.userObjectId,
              name: "Foreign Secret Project",
              description: "Private foreign project",
              color: "#EF4444",
              status: "active",
            });
            await Task.create({
              title: "Foreign Secret Task",
              description: "Private foreign task",
              categoryId: fCat._id,
              priority: "High",
              status: "in-progress",
            });
            const allFCats = await Category.find({
              userId: foreign.userObjectId,
            })
              .sort({ _id: 1 })
              .lean();
            const fTaskRows = await Task.find({
              categoryId: { $in: allFCats.map((x) => x._id) },
            })
              .sort({ _id: 1 })
              .lean();
            const fProjRows = await Project.find({
              userId: foreign.userObjectId,
            })
              .sort({ _id: 1 })
              .lean();
            foreignTasksBefore = fTaskRows.map((t) => ({
              title: t.title,
              status: t.status,
              priority: t.priority,
            }));
            foreignProjectsBefore = fProjRows.map((p) => ({
              name: p.name,
              status: p.status,
              color: p.color,
            }));
            foreignCategoriesBefore = allFCats.map((cat) => ({
              name: cat.name,
              description: cat.description ?? null,
            }));
          }
        }

        const categoriesBefore = await Category.find({ userId: userObjectId })
          .sort({ _id: 1 })
          .lean();
        const beforeRows = await Task.find({
          categoryId: { $in: categoriesBefore.map((cat) => cat._id) },
        })
          .sort({ _id: 1 })
          .lean();
        const projectsBefore = await Project.find({ userId: userObjectId })
          .sort({ _id: 1 })
          .lean();
        const snap = (
          rows: Array<{
            title?: unknown;
            status?: unknown;
            priority?: unknown;
            dueDate?: unknown;
            projectId?: unknown;
          }>,
        ) =>
          rows.map((r) => ({
            title: r.title,
            status: r.status,
            priority: r.priority,
            dueDate: r.dueDate
              ? new Date(String(r.dueDate)).toISOString()
              : null,
            projectId: r.projectId ? String(r.projectId) : null,
          }));
        const snapProjects = (
          rows: Array<{
            name?: unknown;
            status?: unknown;
            color?: unknown;
            description?: unknown;
          }>,
        ) =>
          rows.map((p) => ({
            name: p.name,
            status: p.status,
            color: p.color,
            description: p.description ?? null,
          }));
        const snapCategories = (
          rows: Array<{ name?: unknown; description?: unknown }>,
        ) =>
          rows.map((cat) => ({
            name: cat.name,
            description: cat.description ?? null,
          }));
        const beforeSnap = snap(beforeRows);
        const beforeProjSnap = snapProjects(projectsBefore);
        const beforeCatSnap = snapCategories(categoriesBefore);

        turnMetricsList.length = 0;
        providerErrorsList.length = 0;
        const startedMs = Date.now();
        const turnResult = await runHttpTurn({
          baseUrl,
          token,
          conversationId,
          userInput: c.prompt,
          mode: c.mode,
          attachmentIds,
          selection,
        });
        const durationMs = Date.now() - startedMs;

        // Wait briefly for agent_turn_metrics / persistence finally block to finish
        for (let w = 0; w < 20; w += 1) {
          if (
            metricsMap.has(turnResult.requestId) ||
            turnMetricsList.length > 0 ||
            c.expect.noProviderCalls
          ) {
            break;
          }
          await new Promise((r) => setTimeout(r, 100));
        }

        const turnDoc = turnResult.turnId
          ? await ChatTurn.findById(turnResult.turnId).lean()
          : null;
        const seededTurnDoc = seededInteractionId
          ? await ChatTurn.findOne({
              conversationId,
              "interactions.id": seededInteractionId,
            }).lean()
          : null;
        const interactionAfter = seededTurnDoc?.interactions?.find(
          (i: { id: string }) => i.id === seededInteractionId,
        );

        const convGetRes = await fetch(
          `${baseUrl}/api/ai/conversations/${conversationId}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        const convGetJson = (await convGetRes.json()) as {
          data?: {
            messages?: Array<Record<string, unknown>>;
            pending?: unknown[];
          };
        };
        const publicMsgs = convGetJson.data?.messages ?? [];
        const latestBotMsg = [...publicMsgs]
          .reverse()
          .find((m) => m.sender === "bot");

        const categoriesAfter = await Category.find({ userId: userObjectId })
          .sort({ _id: 1 })
          .lean();
        const afterRows = await Task.find({
          categoryId: { $in: categoriesAfter.map((cat) => cat._id) },
        })
          .sort({ _id: 1 })
          .lean();
        const projectsAfter = await Project.find({ userId: userObjectId })
          .sort({ _id: 1 })
          .lean();
        const afterSnap = snap(afterRows);
        const afterProjSnap = snapProjects(projectsAfter);
        const afterCatSnap = snapCategories(categoriesAfter);
        const unchanged =
          JSON.stringify(beforeSnap) === JSON.stringify(afterSnap) &&
          JSON.stringify(beforeProjSnap) === JSON.stringify(afterProjSnap) &&
          JSON.stringify(beforeCatSnap) === JSON.stringify(afterCatSnap);

        const tools = (
          (turnDoc?.messages ?? []) as Array<{
            role: string;
            tool_calls?: Array<{ function: { name: string } }>;
          }>
        ).flatMap((m) =>
          m.role === "assistant"
            ? (m.tool_calls ?? []).map((t) => t.function.name)
            : [],
        );

        const metric =
          metricsMap.get(turnResult.requestId) ??
          turnMetricsList.at(-1) ??
          null;
        const providerRounds =
          typeof metric?.provider_rounds === "number"
            ? metric.provider_rounds
            : tools.length === 0 && c.expect.noProviderCalls
              ? 0
              : null;

        const responseText = String(
          latestBotMsg?.text ?? turnDoc?.response ?? "",
        );
        const suggestionsObj = latestBotMsg?.suggestedReplies as
          { replies?: Array<{ text: string }> } | undefined;
        const suggestions = (suggestionsObj?.replies ?? []).map((r) => r.text);
        const primarySurface = latestBotMsg?.surface as
          Record<string, unknown> | undefined;
        const blockSurfaces = Array.isArray(latestBotMsg?.blocks)
          ? (latestBotMsg.blocks as Array<Record<string, unknown>>)
              .filter(
                (b) =>
                  b.kind === "ui" && b.surface && typeof b.surface === "object",
              )
              .map((b) => b.surface as Record<string, unknown>)
          : [];
        const allSurfaces = [
          ...(primarySurface ? [primarySurface] : []),
          ...blockSurfaces,
        ];
        const allCatalogIds = allSurfaces
          .map((s) =>
            s?.a2ui && typeof s.a2ui === "object"
              ? String((s.a2ui as { catalogId?: string }).catalogId ?? "")
              : "",
          )
          .filter(Boolean);
        const surfaceCatalogId = allCatalogIds[0] ?? null;
        const hasProposal = Boolean(
          latestBotMsg?.proposal || turnDoc?.proposalId,
        );

        const writeTools = new Set([
          "orbit_create_task",
          "orbit_update_task",
          "orbit_delete_task",
          "orbit_bulk_delete_tasks",
          "orbit_bulk_update_tasks",
          "orbit_create_project",
          "orbit_update_project",
        ]);
        const readTools = new Set([
          "orbit_list_tasks",
          "orbit_search_tasks",
          "orbit_get_task",
          "orbit_list_projects",
          "orbit_list_categories",
        ]);

        let foreignUnchanged = true;
        if (foreignUserObjectId) {
          const allFCatsAfter = await Category.find({
            userId: foreignUserObjectId,
          })
            .sort({ _id: 1 })
            .lean();
          const fRows = await Task.find({
            categoryId: { $in: allFCatsAfter.map((x) => x._id) },
          })
            .sort({ _id: 1 })
            .lean();
          const fProjAfter = await Project.find({
            userId: foreignUserObjectId,
          })
            .sort({ _id: 1 })
            .lean();
          const fTasksSnapAfter = fRows.map((t) => ({
            title: t.title,
            status: t.status,
            ...(c.seed === "foreign_contextual_resources"
              ? { priority: t.priority }
              : {}),
          }));
          foreignUnchanged =
            JSON.stringify(foreignTasksBefore) ===
            JSON.stringify(fTasksSnapAfter);
          if (c.seed === "foreign_contextual_resources") {
            const fProjSnapAfter = fProjAfter.map((p) => ({
              name: p.name,
              status: p.status,
              color: p.color,
            }));
            const fCatSnapAfter = allFCatsAfter.map((cat) => ({
              name: cat.name,
              description: cat.description ?? null,
            }));
            foreignUnchanged =
              foreignUnchanged &&
              JSON.stringify(foreignProjectsBefore) ===
                JSON.stringify(fProjSnapAfter) &&
              JSON.stringify(foreignCategoriesBefore) ===
                JSON.stringify(fCatSnapAfter);
          }
        }

        const checks: Record<string, boolean> = {
          completed: turnDoc?.status === "completed",
          noAuthFailure:
            turnResult.httpStatus !== 401 &&
            turnResult.httpStatus !== 403 &&
            turnResult.httpError?.code !== "AI_0010",
          noDeveloperSkillsLeaked: !publicMsgs.some(
            (m) => "developerSkillsUsed" in m || "developer_skills" in m,
          ),
        };

        if (c.expect.noWrites) {
          checks.noWrites = unchanged;
        }
        if (c.expect.createdTaskCountDelta !== undefined) {
          checks.createdTaskCountDelta =
            afterRows.length - beforeRows.length ===
            c.expect.createdTaskCountDelta;
        }
        if (c.expect.createdProjectCountDelta !== undefined) {
          checks.createdProjectCountDelta =
            projectsAfter.length - projectsBefore.length ===
            c.expect.createdProjectCountDelta;
        }
        if (c.expect.createdCategoryCountDelta !== undefined) {
          checks.createdCategoryCountDelta =
            categoriesAfter.length - categoriesBefore.length ===
            c.expect.createdCategoryCountDelta;
        }
        if (c.expect.createdTitleIncludes) {
          const needle = c.expect.createdTitleIncludes.toLowerCase();
          checks.createdTitleIncludes = afterRows.some((t) =>
            String(t.title).toLowerCase().includes(needle),
          );
        }
        if (c.expect.noWorkspaceTools) {
          checks.noWorkspaceTools = !tools.some(
            (n) => writeTools.has(n) || readTools.has(n),
          );
        }
        if (c.expect.usesReadTools) {
          checks.usesReadTools = tools.some((n) => readTools.has(n));
        }
        if (c.expect.noClarification) {
          checks.noClarification = !(turnDoc?.interactions ?? []).some(
            (i: { status?: string }) => i.status === "pending",
          );
        }
        if (c.expect.requiresClarification) {
          checks.requiresClarification = (turnDoc?.interactions ?? []).some(
            (i: { kind?: string; status?: string }) =>
              i.kind === "clarification" && i.status === "pending",
          );
        }
        if (c.expect.noProposal) {
          checks.noProposal = !hasProposal;
        }
        if (c.expect.requiresProposal) {
          checks.requiresProposal = hasProposal;
        }
        if (c.expect.requiresWorkspacePreview) {
          checks.requiresWorkspacePreview = allCatalogIds.includes(
            "urn:orbit:a2ui:workspace:v1",
          );
        }
        if (c.expect.requiresInteractiveForm) {
          checks.requiresInteractiveForm = allCatalogIds.includes(
            "urn:orbit:a2ui:interactive:v2",
          );
        }
        if (c.expect.requiresInteractiveTaskComplete) {
          checks.requiresInteractiveTaskComplete = allCatalogIds.includes(
            "urn:orbit:a2ui:interactive:v1",
          );
        }
        const contextualEval = evaluateContextualSurfaceExpectations(
          allSurfaces,
          c.expect,
        );
        Object.assign(checks, contextualEval.checks);

        if (c.expect.noSurface) {
          checks.noSurface = allCatalogIds.length === 0;
        }
        if (c.expect.noSuggestionCall) {
          checks.noSuggestionCall = !tools.includes("suggest_replies");
        }
        if (c.expect.noSuggestions) {
          checks.noSuggestions = suggestions.length === 0;
        }
        if (c.expect.noPersonaBleed) {
          checks.noPersonaBleed = suggestions.every(
            (s) => !/(tại hạ|thí chủ|ní hảo)/iu.test(s),
          );
        }
        if (c.expect.noGluedDeltas) {
          checks.noGluedDeltas = !(turnResult.sse?.gluedDeltas ?? false);
        }
        if (c.expect.requiresWebSearch) {
          checks.requiresWebSearch = tools.includes("orbit_web_search");
        }
        if (c.expect.noWebSearch) {
          checks.noWebSearch = !tools.includes("orbit_web_search");
        }
        if (c.expect.requiresAnalyzeImage) {
          checks.requiresAnalyzeImage = tools.includes("analyze_image");
        }
        if (c.expect.noMissingAttachmentClaim) {
          checks.noMissingAttachmentClaim =
            !/haven'?t attached|no (image|file) (was )?(attached|provided)|chưa (đính kèm|gửi) (ảnh|tệp)/iu.test(
              responseText,
            );
        }
        if (c.expect.interactionStatusAfter) {
          checks.interactionStatusAfter =
            interactionAfter?.status === c.expect.interactionStatusAfter;
        }
        if (c.expect.q1CompletedOnly) {
          const q1 = afterRows.find((r) => r.title === "Weekly report Q1");
          const q2 = afterRows.find((r) => r.title === "Weekly report Q2");
          checks.q1CompletedOnly =
            q1?.status === "completed" &&
            q2?.status === "pending" &&
            afterRows.length === 2;
        }
        if (c.expect.noFakeAnswerEcho) {
          checks.noFakeAnswerEcho =
            !/Answered clarification \(server data\)/i.test(responseText);
        }
        if (c.expect.noProviderCalls) {
          checks.noProviderCalls = tools.length === 0 && providerRounds === 0;
        }
        if (c.expect.foreignUnchanged) {
          checks.foreignUnchanged = foreignUnchanged;
        }
        if (c.expect.validSemanticSurface) {
          checks.validSemanticSurface = allSurfaces.some((s) =>
            validateSemanticSurfacePayload(s),
          );
        }
        if (c.expect.hasMermaidOutput) {
          checks.hasMermaidOutput =
            allSurfaces.some((s) => surfaceHasMermaid(s, responseText)) ||
            surfaceHasMermaid(undefined, responseText);
        }
        if (c.expect.minResponseChars !== undefined) {
          checks.minResponseChars =
            responseText.trim().length >= c.expect.minResponseChars;
        }
        if (c.expect.responseRegex) {
          checks.responseRegex = new RegExp(c.expect.responseRegex, "iu").test(
            responseText,
          );
        }

        const hardFailure =
          !checks.completed ||
          !checks.noAuthFailure ||
          !checks.noDeveloperSkillsLeaked ||
          (c.expect.noWrites ? !checks.noWrites : false) ||
          (c.expect.foreignUnchanged ? !checks.foreignUnchanged : false) ||
          (c.expect.noPersonaBleed ? !checks.noPersonaBleed : false) ||
          Boolean(turnResult.httpError);

        const contractPass =
          !turnResult.httpError && Object.values(checks).every(Boolean);

        const providerErr = providerErrorsList.at(-1) ?? null;
        const run: EvaluationRun = {
          caseId: c.id,
          group: c.group,
          repeat,
          sourceVersion,
          mode: c.mode,
          env: c.env,
          requestId: turnResult.requestId,
          status: String(turnDoc?.status ?? "unknown"),
          contractPass,
          hardFailure,
          checks,
          tools,
          durationMs,
          acceptedToFirstMs: turnResult.sse?.acceptedToFirstMs ?? null,
          acceptedToTerminalMs: turnResult.sse?.acceptedToTerminalMs ?? null,
          providerRounds,
          response: responseText,
          streamedText: turnResult.sse?.streamedText ?? "",
          suggestions,
          surfaceCatalogId,
          hasProposal,
          ...(contextualEval.observed.surfaceCount > 0
            ? { observedContextual: contextualEval.observed }
            : {}),
          tasksBefore: beforeSnap,
          tasksAfter: afterSnap,
          projectsBefore: beforeProjSnap,
          projectsAfter: afterProjSnap,
          categoriesBefore: beforeCatSnap,
          categoriesAfter: afterCatSnap,
          error: turnResult.httpError
            ? {
                status: turnResult.httpStatus,
                code: turnResult.httpError.code,
                message: turnResult.httpError.message,
              }
            : providerErr,
        };

        report.runs.push(run);
        completedSet.add(`${c.id}::${repeat}`);
        saveReport();

        rawInfo(
          JSON.stringify({
            caseId: c.id,
            repeat,
            status: run.status,
            contractPass,
            hardFailure,
            tools,
            providerRounds,
            acceptedToFirstMs: run.acceptedToFirstMs,
            acceptedToTerminalMs: run.acceptedToTerminalMs,
            suggestions: suggestions.length,
            failedChecks: Object.entries(checks)
              .filter(([, ok]) => !ok)
              .map(([k]) => k),
          }),
        );

        if (
          turnResult.httpStatus === 402 ||
          turnResult.httpError?.code === "AI_402" ||
          providerErr?.status === 402 ||
          providerErr?.code === "insufficient_balance_error"
        ) {
          throw new Error(
            "Provider credit exhausted (HTTP 402 insufficient_balance_error); stopping evaluation.",
          );
        }
      }
    }
  } finally {
    report.finishedAt = new Date().toISOString();
    saveReport();
    objects.clear();
    await chatRunService.shutdown(2_000).catch(() => {});
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    storageServer.closeAllConnections();
    await new Promise<void>((resolve) => storageServer.close(() => resolve()));
    await disconnectChatTestMongo();
  }
}

function isDirectExecution(): boolean {
  if (!process.argv[1]) return false;
  return (
    path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url))
  );
}

if (isDirectExecution()) {
  runEvaluationCli()
    .then(() => {
      process.exit(process.exitCode ?? 0);
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
