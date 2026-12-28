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

let writer: UsageWriter | undefined;
export function configureUsageWriter(port: UsageWriter): void {
  writer = port;
}
export function getUsageWriter(): UsageWriter | undefined {
  return writer;
}
