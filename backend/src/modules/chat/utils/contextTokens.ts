export type ContextStage = "full" | "trim" | "fold" | "emergency";

const BYTES_PER_TOKEN = 3.5;

const assertFinite = (name: string, value: number): void => {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number`);
  }
};

export function estimateTextTokens(text: string): number {
  const bytes = Buffer.byteLength(text, "utf8");
  return bytes === 0 ? 0 : Math.ceil(bytes / BYTES_PER_TOKEN);
}

export function estimateRequestTokens(
  messages: unknown[],
  tools: unknown[],
): number {
  const bytes =
    Buffer.byteLength(JSON.stringify(messages), "utf8") +
    Buffer.byteLength(JSON.stringify(tools), "utf8");
  return Math.ceil(bytes / BYTES_PER_TOKEN);
}

export function stage(
  tokens: number,
  input: number,
  ratio: number,
): ContextStage {
  assertFinite("tokens", tokens);
  assertFinite("input", input);
  assertFinite("ratio", ratio);
  const foldStart = Math.floor(input * ratio);
  const trimStart = Math.floor(input * 0.6);
  const emergencyStart = Math.floor(input * 0.9);
  if (tokens >= emergencyStart) return "emergency";
  if (tokens >= foldStart) return "fold";
  if (tokens >= trimStart) return "trim";
  return "full";
}
