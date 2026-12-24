import { randomUUID } from "node:crypto";
import type { ChatCompletionTool } from "openai/resources/chat/completions.js";
import type { AgentInteraction } from "../../types/IAgent.js";
import { grillUserSchema } from "../../validations/agentValidation.js";

export const grillUserTool: ChatCompletionTool = {
  type: "function",
  function: {
    name: "grill_user",
    description:
      "Ask one focused clarification question in the user's language with 2 to 4 concrete options (and optional allowCustomAnswer) when a material decision or target is ambiguous. Displays an interactive question, skips remaining unexecuted writes in this batch, and ends the turn waiting for the user's reply.",
    parameters: grillUserSchema.toJSONSchema(),
  },
};

export function clarification(
  raw: unknown,
  toolCallId: string,
): AgentInteraction {
  return {
    ...grillUserSchema.parse(raw),
    id: randomUUID(),
    kind: "clarification",
    status: "pending",
    toolCallId,
  };
}
