export type ReplyPolicy = {
  enabled: boolean;
  maxCount: number;
  revision: number;
};

export type ReplyPolicyResolver = (ownerId: string) => Promise<ReplyPolicy>;

const envDefaultEnabled = (): boolean =>
  (process.env.CHAT_SUGGESTED_REPLIES_ENABLED ?? "true") === "true";

const fallbackPolicy = (): ReplyPolicy => ({
  enabled: false,
  maxCount: 4,
  revision: 0,
});

const defaultPolicy = (): ReplyPolicy => ({
  enabled: envDefaultEnabled(),
  maxCount: 4,
  revision: 0,
});

let resolver: ReplyPolicyResolver | undefined;

export function configureReplyControls(next: ReplyPolicyResolver): void {
  resolver = next;
}

const normalizePolicy = (policy: unknown): ReplyPolicy => {
  if (!policy || typeof policy !== "object") {
    throw new Error("invalid_reply_policy");
  }
  const record = policy as Record<string, unknown>;
  if (
    typeof record.enabled !== "boolean" ||
    typeof record.maxCount !== "number" ||
    !Number.isInteger(record.maxCount) ||
    record.maxCount < 1 ||
    record.maxCount > 4 ||
    typeof record.revision !== "number" ||
    !Number.isInteger(record.revision) ||
    record.revision < 0
  ) {
    throw new Error("invalid_reply_policy");
  }
  return {
    enabled: record.enabled,
    maxCount: record.maxCount,
    revision: record.revision,
  };
};

export async function resolveReplyControls(
  ownerId: string,
): Promise<ReplyPolicy> {
  if (!resolver) return defaultPolicy();
  try {
    return normalizePolicy(await resolver(ownerId));
  } catch {
    console.error({
      event: "reply_control_resolution_failed",
      code: "unavailable",
    });
    return fallbackPolicy();
  }
}
