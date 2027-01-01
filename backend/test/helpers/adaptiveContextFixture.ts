import { randomUUID } from "node:crypto";
import type { Types } from "mongoose";
import Conversation, {
  type ConversationContextSummary,
} from "../../src/modules/chat/conversations/models/conversation.model.js";
import ChatTurn from "../../src/modules/chat/streaming/models/ChatTurn.js";

export type AdaptiveContextScenario =
  "low-pressure" | "high-pressure" | "paged-500";

export const ADAPTIVE_CONTEXT_ENV = {
  windowTokens: "140000",
  outputReserve: "14000",
  summaryModel: "fixture-summary",
  summaryWindow: "128000",
  summaryOutput: "4000",
} as const;

export const FIXTURE_SUMMARY_REUSE_MARKER = "FIXTURE_SUMMARY_REUSE_MARKER";
export const STALE_SUMMARY_MARKER = "STALE_SUMMARY_MARKER";
const LOW_PRESSURE_MIDDLE_SENTINEL = "LOW-PRESSURE-MIDDLE-SENTINEL";
const LOW_PRESSURE_TAIL_SENTINEL = "LOW-PRESSURE-TAIL-SENTINEL";
const OLD_MIDDLE_SENTINEL = "OLD-HIGH-PRESSURE-MIDDLE-SENTINEL";
const RECENT_MIDDLE_SENTINEL = "RECENT-HIGH-PRESSURE-MIDDLE-SENTINEL";
const DELETED_DOWNSTREAM_SENTINEL = "DELETED-DOWNSTREAM-SENTINEL";
const PRIVATE_HISTORY_MARKER = "HISTORY_PRIVATE";

const LOW_PRESSURE_ANSWER =
  `${"low-pressure-head ".repeat(380)}` +
  `${LOW_PRESSURE_MIDDLE_SENTINEL} ` +
  `${"low-pressure-body ".repeat(380)}` +
  `${LOW_PRESSURE_TAIL_SENTINEL}`;

const OLD_LONG_USER_CONTENT = (index: number) =>
  `Old seeded background ${index}: ${(index === 1 ? "o" : "p").repeat(145_000)}`;

export function buildFixtureSummaryContent(): string {
  return JSON.stringify({
    goals: ["Continue the seeded adaptive context conversation"],
    constraints: ["Keep replies concise"],
    decisions: ["Use the folded summary for older turns"],
    pendingQuestions: [],
    narrative: `${FIXTURE_SUMMARY_REUSE_MARKER}: Earlier seeded turns were folded and remain available through this summary.`,
  });
}

function completionTurn(input: {
  conversationId: string;
  userId: Types.ObjectId;
  sequence: number;
  userInput: string;
  response: string;
  messages: Array<Record<string, unknown>>;
  expiresAt: Date;
}) {
  return {
    _id: randomUUID(),
    conversationId: input.conversationId,
    userId: input.userId,
    requestId: randomUUID(),
    sequence: input.sequence,
    userInput: input.userInput,
    status: "completed",
    mode: "auto",
    response: input.response,
    partialResponse: "",
    toolProgress: [],
    activities: [],
    executionToken: "",
    expiresAt: input.expiresAt,
    messages: input.messages,
  };
}

async function seedLowPressure(userId: Types.ObjectId): Promise<string> {
  const conversationId = randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60_000);
  await Conversation.create({
    _id: conversationId,
    userId,
    title: "Adaptive low pressure",
    sequence: 1,
    mode: "auto",
  });
  await ChatTurn.insertMany([
    completionTurn({
      conversationId,
      userId,
      sequence: 1,
      userInput: "Low pressure seeded question",
      response: LOW_PRESSURE_ANSWER,
      expiresAt,
      messages: [
        { role: "user", content: "Low pressure seeded question" },
        {
          role: "assistant",
          content: LOW_PRESSURE_ANSWER,
          reasoning_content: PRIVATE_HISTORY_MARKER,
        },
      ],
    }),
  ]);
  return conversationId;
}

async function seedHighPressure(userId: Types.ObjectId): Promise<string> {
  const conversationId = randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60_000);
  await Conversation.create({
    _id: conversationId,
    userId,
    title: "Adaptive high pressure",
    sequence: 6,
    mode: "auto",
  });

  const turns = [
    completionTurn({
      conversationId,
      userId,
      sequence: 1,
      userInput: "Old seeded background 1",
      response: `Old folded answer containing ${OLD_MIDDLE_SENTINEL}.`,
      expiresAt,
      messages: [
        { role: "user", content: OLD_LONG_USER_CONTENT(1) },
        {
          role: "assistant",
          content: `Old folded answer containing ${OLD_MIDDLE_SENTINEL}.`,
          reasoning_content: PRIVATE_HISTORY_MARKER,
        },
      ],
    }),
    completionTurn({
      conversationId,
      userId,
      sequence: 2,
      userInput: "Old seeded background 2",
      response: "Old folded reply 2.",
      expiresAt,
      messages: [
        { role: "user", content: OLD_LONG_USER_CONTENT(2) },
        { role: "assistant", content: "Old folded reply 2." },
      ],
    }),
    ...[3, 4, 5].map((sequence) =>
      completionTurn({
        conversationId,
        userId,
        sequence,
        userInput: `Seeded recent request ${sequence}`,
        response: `Seeded recent reply ${sequence}`,
        expiresAt,
        messages: [
          { role: "user", content: `Seeded recent request ${sequence}` },
          { role: "assistant", content: `Seeded recent reply ${sequence}` },
        ],
      }),
    ),
    completionTurn({
      conversationId,
      userId,
      sequence: 6,
      userInput: "Seeded recent request 6",
      response: `Recent retained answer containing ${RECENT_MIDDLE_SENTINEL}.`,
      expiresAt,
      messages: [
        { role: "user", content: "Seeded recent request 6" },
        {
          role: "assistant",
          content: `Recent retained answer containing ${RECENT_MIDDLE_SENTINEL}.`,
        },
      ],
    }),
  ];
  await ChatTurn.insertMany(turns);
  return conversationId;
}

async function seedPaged500(userId: Types.ObjectId): Promise<string> {
  const conversationId = randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60_000);
  await Conversation.create({
    _id: conversationId,
    userId,
    title: "Adaptive paged 500",
    sequence: 500,
    mode: "auto",
  });

  const staleSummary: ConversationContextSummary = {
    goals: ["Preserve a stale summary until the edited turn invalidates it"],
    constraints: [],
    decisions: [],
    pendingQuestions: [],
    narrative: `${STALE_SUMMARY_MARKER}: This old summary must be cleared before the edited turn is sent.`,
    confirmedActions: [],
    uncertainActions: [],
    references: [],
    upToSequence: 250,
    sourceTurnCount: 250,
    estimatedTokens: 96,
    updatedAt: new Date("2027-01-01T00:00:00.000Z"),
  };
  await Conversation.updateOne(
    { _id: conversationId },
    { $set: { contextSummary: staleSummary } },
  );

  const turns = Array.from({ length: 500 }, (_, index) => {
    const sequence = index + 1;
    const userInput =
      sequence === 5 ? "Edit target request 5" : `Seeded request ${sequence}`;
    const response =
      sequence === 5
        ? "Edit target reply 5"
        : sequence === 6
          ? `Downstream reply containing ${DELETED_DOWNSTREAM_SENTINEL}.`
          : `Seeded reply ${sequence}`;
    return completionTurn({
      conversationId,
      userId,
      sequence,
      userInput,
      response,
      expiresAt,
      messages: [
        { role: "user", content: userInput },
        { role: "assistant", content: response },
      ],
    });
  });
  await ChatTurn.insertMany(turns);
  return conversationId;
}

export async function seedAdaptiveContextConversation(
  userId: Types.ObjectId,
  scenario: AdaptiveContextScenario,
): Promise<string> {
  if (scenario === "low-pressure") return seedLowPressure(userId);
  if (scenario === "high-pressure") return seedHighPressure(userId);
  return seedPaged500(userId);
}
