export type HealthPushOutcome = "delivered" | "failed" | "gone" | "suppressed";

export interface HealthSink {
  connector(source: string, outcome: string): void;
  push(outcome: HealthPushOutcome): void;
  scan(success: boolean, scanned: number, inserted: number): void;
}

const noopSink: HealthSink = {
  connector() {},
  push() {},
  scan() {},
};

let sink: HealthSink = noopSink;

export function configureHealthSink(next: HealthSink): void {
  sink = next;
}

export function recordConnector(source: string, outcome: string): void {
  try {
    sink.connector(source, outcome);
  } catch {
    // Health signalling must never fail a personal connector call.
  }
}

export function recordPush(outcome: HealthPushOutcome): void {
  try {
    sink.push(outcome);
  } catch {
    // Health signalling must never fail push delivery.
  }
}

export function recordScan(
  success: boolean,
  scanned: number,
  inserted: number,
): void {
  try {
    sink.scan(success, scanned, inserted);
  } catch {
    // Health signalling must never fail notification scans.
  }
}
