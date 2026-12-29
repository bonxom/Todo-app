export interface UsageGroup {
  readonly ownerId: string;
  readonly groupId: string;
  readonly groupStartedAt: Date;
}

export interface UsageStart extends UsageGroup {
  attemptId: string;
  startedAt: Date;
  feature: "agent" | "vision" | "generate_tasks" | "chat";
  model: string;
}

export interface UsageFinish {
  attemptId: string;
  outcome: "success" | "error" | "cancelled";
  finishedAt: Date;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface UsageWriter {
  start(event: UsageStart): Promise<void>;
  finish(event: UsageFinish): Promise<void>;
}

export interface QuotaPort {
  reserveOperation(group: UsageGroup): Promise<{ allowed: boolean }>;
  settleOperation(group: UsageGroup): Promise<void>;
  releaseOperation(group: UsageGroup): Promise<void>;
}

let writer: UsageWriter | undefined;
let quotaPort: QuotaPort | undefined;

export function configureUsageWriter(port: UsageWriter): void {
  writer = port;
}

export function getUsageWriter(): UsageWriter | undefined {
  return writer;
}

export function configureQuotaPort(port: QuotaPort | undefined): void {
  quotaPort = port;
}

export function getQuotaPort(): QuotaPort | undefined {
  return quotaPort;
}
