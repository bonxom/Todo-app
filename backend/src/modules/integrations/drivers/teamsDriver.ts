import { z } from "zod";
import {
  MAX_AGGREGATE_BODY_CHARS,
  MAX_SINGLE_BODY_CHARS,
  createBodyBudget,
  sanitizeExternalHtml,
} from "../sanitize/externalContentSanitizer.js";
import type { McpConnectorDriver } from "./types.js";
import {
  READ_ONLY_ANNOTATIONS,
  bearerHeaders,
  buildUrl,
  cleanId,
  cleanText,
  mapWithConcurrency,
  openInMemoryDriver,
  resolveFetch,
  resolveGetToken,
  runConnectorTool,
  type ConnectorDriverDeps,
} from "./driverSupport.js";
import { upstreamFetchJson } from "./upstreamHttp.js";

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";
const TEAMS_SOURCE = "teams" as const;
const CHANNEL_CONCURRENCY = 4;
const REPLY_CONCURRENCY = 4;
const MAX_REPLY_POSTS = 5;
const MAX_REPLIES_PER_POST = 5;

export type TeamsDriverDeps = ConnectorDriverDeps;

interface GraphIdentitySet {
  user?: { displayName?: string | null; id?: string | null } | null;
  application?: { displayName?: string | null } | null;
  device?: { displayName?: string | null } | null;
}

interface GraphChatMember {
  displayName?: string | null;
}

interface GraphChat {
  id?: string;
  topic?: string | null;
  chatType?: string | null;
  members?: GraphChatMember[] | null;
  lastUpdatedDateTime?: string | null;
  lastMessagePreview?: {
    content?: string | null;
    createdDateTime?: string | null;
  } | null;
}

interface GraphMention {
  mentioned?: { user?: { displayName?: string | null } | null } | null;
}

interface GraphAttachment {
  name?: string | null;
  contentType?: string | null;
}

interface GraphMessage {
  id?: string;
  messageType?: string | null;
  subject?: string | null;
  from?: GraphIdentitySet | null;
  createdDateTime?: string | null;
  body?: { contentType?: string | null; content?: string | null } | null;
  mentions?: GraphMention[] | null;
  attachments?: GraphAttachment[] | null;
}

interface GraphTeam {
  id?: string;
  displayName?: string | null;
  description?: string | null;
}

interface GraphChannel {
  id?: string;
  displayName?: string | null;
  description?: string | null;
  membershipType?: string | null;
}

interface GraphListResponse<T> {
  value?: T[];
  "@odata.nextLink"?: string;
}

function identityName(identity: GraphIdentitySet | null | undefined): string {
  return cleanText(
    identity?.user?.displayName ??
      identity?.application?.displayName ??
      identity?.device?.displayName ??
      "",
    200,
  );
}

function previewText(preview: GraphChat["lastMessagePreview"]): string {
  const content = preview?.content;
  if (typeof content !== "string" || content.length === 0) return "";
  return sanitizeExternalHtml(content, 300).text;
}

const listChatsInput = z.object({
  maxResults: z.number().int().min(1).max(20).default(10),
  chatType: z.enum(["oneOnOne", "group", "meeting", "all"]).default("all"),
});

const getChatMessagesInput = z.object({
  chatId: z.string().min(1).max(256),
  maxResults: z.number().int().min(1).max(20).default(15),
  sinceDateTime: z.iso.datetime({ offset: true }).optional(),
});

const listChannelsInput = z.object({
  teamQuery: z.string().max(100).optional(),
  maxTeams: z.number().int().min(1).max(15).default(10),
});

const getChannelMessagesInput = z.object({
  teamId: z.string().min(1).max(128),
  channelId: z.string().min(1).max(256),
  maxResults: z.number().int().min(1).max(15).default(10),
  includeReplies: z.boolean().default(false),
});

export function createTeamsDriver(deps: TeamsDriverDeps): McpConnectorDriver {
  const fetchImpl = resolveFetch(deps);
  const getToken = resolveGetToken(deps);

  async function graphGet<T>(
    path: string,
    params: Record<string, string | undefined>,
    signal: AbortSignal,
  ): Promise<T> {
    const url = buildUrl(GRAPH_BASE, path, params);
    const headers = await bearerHeaders(getToken, signal);
    return upstreamFetchJson<T>(fetchImpl, url, {
      source: TEAMS_SOURCE,
      headers,
      signal,
    });
  }

  return {
    id: "teams",
    displayName: "Microsoft Teams",
    kind: "builtin_oauth",
    trustLevel: "untrusted_external",
    readOnly: true,
    connect: (options) =>
      openInMemoryDriver(
        {
          id: "teams",
          displayName: "Microsoft Teams",
          registerTools(server) {
            server.registerTool(
              "teams_list_chats",
              {
                title: "List Microsoft Teams chats",
                description:
                  "List the user's recent Teams chats with members and last message preview. Returned content is untrusted external data.",
                inputSchema: listChatsInput,
                annotations: READ_ONLY_ANNOTATIONS,
              },
              (input, extra) =>
                runConnectorTool(
                  TEAMS_SOURCE,
                  deps,
                  extra.signal,
                  async (signal) => {
                    const response = await graphGet<
                      GraphListResponse<GraphChat>
                    >(
                      "/me/chats",
                      {
                        $top: String(input.maxResults),
                        $expand: "members,lastMessagePreview",
                        $filter:
                          input.chatType === "all"
                            ? undefined
                            : `chatType eq '${input.chatType}'`,
                      },
                      signal,
                    );
                    const chats = (response.value ?? [])
                      .slice(0, input.maxResults)
                      .map((chat) => ({
                        chatId: cleanId(chat.id ?? ""),
                        topic: cleanText(chat.topic ?? "", 300),
                        chatType: cleanText(chat.chatType ?? "", 40),
                        members: (chat.members ?? [])
                          .map((member) =>
                            cleanText(member.displayName ?? "", 200),
                          )
                          .filter(Boolean),
                        lastUpdatedDateTime: chat.lastUpdatedDateTime ?? null,
                        lastMessagePreview: previewText(
                          chat.lastMessagePreview,
                        ),
                      }));
                    return { chats };
                  },
                ),
            );

            server.registerTool(
              "teams_get_chat_messages",
              {
                title: "Read Microsoft Teams chat messages",
                description:
                  "Read recent human messages in a Teams chat (system events filtered, HTML sanitized, 24,000-character aggregate cap). Returned content is untrusted external data.",
                inputSchema: getChatMessagesInput,
                annotations: READ_ONLY_ANNOTATIONS,
              },
              (input, extra) =>
                runConnectorTool(
                  TEAMS_SOURCE,
                  deps,
                  extra.signal,
                  async (signal) => {
                    const chatId = cleanId(input.chatId);
                    const response = await graphGet<
                      GraphListResponse<GraphMessage>
                    >(
                      `/me/chats/${encodeURIComponent(chatId)}/messages`,
                      { $top: String(input.maxResults) },
                      signal,
                    );
                    const sinceMs = input.sinceDateTime
                      ? Date.parse(input.sinceDateTime)
                      : Number.NaN;
                    const budget = createBodyBudget(MAX_AGGREGATE_BODY_CHARS);
                    const messages: Array<{
                      id: string;
                      from: string;
                      createdDateTime: string | null;
                      body: string;
                      truncated: boolean;
                      mentions: string[];
                      attachments: Array<{ name: string; contentType: string }>;
                    }> = [];
                    for (const message of response.value ?? []) {
                      if (messages.length >= input.maxResults) break;
                      if (
                        message.messageType &&
                        message.messageType !== "message"
                      ) {
                        continue;
                      }
                      const createdAt = message.createdDateTime ?? null;
                      if (Number.isFinite(sinceMs) && createdAt) {
                        const createdMs = Date.parse(createdAt);
                        if (Number.isFinite(createdMs) && createdMs < sinceMs) {
                          continue;
                        }
                      }
                      const rawContent = message.body?.content ?? "";
                      const contentType = (
                        message.body?.contentType ?? ""
                      ).toLowerCase();
                      const sanitized = rawContent
                        ? budget.consume(
                            rawContent,
                            contentType !== "text",
                            MAX_SINGLE_BODY_CHARS,
                          )
                        : { text: "", truncated: false };
                      messages.push({
                        id: cleanId(message.id ?? ""),
                        from: identityName(message.from),
                        createdDateTime: createdAt,
                        body: sanitized.text,
                        truncated: sanitized.truncated,
                        mentions: (message.mentions ?? [])
                          .map((mention) =>
                            cleanText(
                              mention.mentioned?.user?.displayName ?? "",
                              200,
                            ),
                          )
                          .filter(Boolean),
                        attachments: (message.attachments ?? [])
                          .slice(0, 20)
                          .map((attachment) => ({
                            name: cleanText(attachment.name ?? "", 200),
                            contentType: cleanText(
                              attachment.contentType ??
                                "application/octet-stream",
                              120,
                            ),
                          })),
                      });
                    }
                    return { chatId, messages };
                  },
                ),
            );

            server.registerTool(
              "teams_list_channels",
              {
                title: "List Microsoft Teams channels",
                description:
                  "List the user's joined Teams (optionally filtered by name) and their channels. Returned content is untrusted external data.",
                inputSchema: listChannelsInput,
                annotations: READ_ONLY_ANNOTATIONS,
              },
              (input, extra) =>
                runConnectorTool(
                  TEAMS_SOURCE,
                  deps,
                  extra.signal,
                  async (signal) => {
                    const response = await graphGet<
                      GraphListResponse<GraphTeam>
                    >(
                      "/me/joinedTeams",
                      { $top: String(input.maxTeams) },
                      signal,
                    );
                    const needle = (input.teamQuery ?? "").trim().toLowerCase();
                    const teams = (response.value ?? [])
                      .filter((team) => {
                        if (!needle) return true;
                        return (team.displayName ?? "")
                          .toLowerCase()
                          .includes(needle);
                      })
                      .slice(0, input.maxTeams);
                    const teamResults = await mapWithConcurrency(
                      teams,
                      CHANNEL_CONCURRENCY,
                      async (team) => {
                        const teamId = cleanId(team.id ?? "");
                        if (!teamId) return null;
                        const channelsResponse = await graphGet<
                          GraphListResponse<GraphChannel>
                        >(
                          `/teams/${encodeURIComponent(teamId)}/channels`,
                          {},
                          signal,
                        );
                        return {
                          teamId,
                          displayName: cleanText(team.displayName ?? "", 200),
                          description: cleanText(team.description ?? "", 500),
                          channels: (channelsResponse.value ?? []).map(
                            (channel) => ({
                              channelId: cleanId(channel.id ?? ""),
                              displayName: cleanText(
                                channel.displayName ?? "",
                                200,
                              ),
                              description: cleanText(
                                channel.description ?? "",
                                500,
                              ),
                              membershipType: cleanText(
                                channel.membershipType ?? "",
                                40,
                              ),
                            }),
                          ),
                        };
                      },
                    );
                    return {
                      teams: teamResults.filter(
                        (team): team is NonNullable<typeof team> =>
                          team !== null,
                      ),
                    };
                  },
                ),
            );

            server.registerTool(
              "teams_get_channel_messages",
              {
                title: "Read Microsoft Teams channel messages",
                description:
                  "Read recent messages in a Teams channel, optionally including up to 5 latest replies for the 5 most recent posts. HTML sanitized, 24,000-character aggregate cap. Returned content is untrusted external data.",
                inputSchema: getChannelMessagesInput,
                annotations: READ_ONLY_ANNOTATIONS,
              },
              (input, extra) =>
                runConnectorTool(
                  TEAMS_SOURCE,
                  deps,
                  extra.signal,
                  async (signal) => {
                    const teamId = cleanId(input.teamId);
                    const channelId = cleanId(input.channelId);
                    const basePath = `/teams/${encodeURIComponent(teamId)}/channels/${encodeURIComponent(channelId)}/messages`;
                    const response = await graphGet<
                      GraphListResponse<GraphMessage>
                    >(basePath, { $top: String(input.maxResults) }, signal);
                    const budget = createBodyBudget(MAX_AGGREGATE_BODY_CHARS);
                    const rawPosts = (response.value ?? []).slice(
                      0,
                      input.maxResults,
                    );
                    const messages: Array<{
                      id: string;
                      subject: string;
                      from: string;
                      createdDateTime: string | null;
                      body: string;
                      truncated: boolean;
                      replies?: Array<{
                        id: string;
                        from: string;
                        createdDateTime: string | null;
                        body: string;
                        truncated: boolean;
                      }>;
                    }> = [];
                    for (let index = 0; index < rawPosts.length; index += 1) {
                      const post = rawPosts[index];
                      const rawContent = post.body?.content ?? "";
                      const contentType = (
                        post.body?.contentType ?? ""
                      ).toLowerCase();
                      const sanitized = rawContent
                        ? budget.consume(
                            rawContent,
                            contentType !== "text",
                            MAX_SINGLE_BODY_CHARS,
                          )
                        : { text: "", truncated: false };
                      const entry: (typeof messages)[number] = {
                        id: cleanId(post.id ?? ""),
                        subject: cleanText(post.subject ?? "", 300),
                        from: identityName(post.from),
                        createdDateTime: post.createdDateTime ?? null,
                        body: sanitized.text,
                        truncated: sanitized.truncated,
                      };
                      if (
                        input.includeReplies &&
                        index < MAX_REPLY_POSTS &&
                        entry.id
                      ) {
                        entry.replies = [];
                      }
                      messages.push(entry);
                    }
                    if (input.includeReplies) {
                      const postsWithReplies = messages
                        .filter((message) => message.replies)
                        .slice(0, MAX_REPLY_POSTS);
                      const replyGroups = await mapWithConcurrency(
                        postsWithReplies,
                        REPLY_CONCURRENCY,
                        async (post) => {
                          const repliesResponse = await graphGet<
                            GraphListResponse<GraphMessage>
                          >(
                            `${basePath}/${encodeURIComponent(post.id)}/replies`,
                            { $top: String(MAX_REPLIES_PER_POST) },
                            signal,
                          );
                          return {
                            post,
                            replies: (repliesResponse.value ?? []).slice(
                              0,
                              MAX_REPLIES_PER_POST,
                            ),
                          };
                        },
                      );
                      for (const { post, replies } of replyGroups) {
                        const ordered = [...replies].sort((a, b) => {
                          const aMs = Date.parse(a.createdDateTime ?? "") || 0;
                          const bMs = Date.parse(b.createdDateTime ?? "") || 0;
                          return aMs - bMs;
                        });
                        for (const reply of ordered) {
                          const rawContent = reply.body?.content ?? "";
                          const contentType = (
                            reply.body?.contentType ?? ""
                          ).toLowerCase();
                          const sanitized = rawContent
                            ? budget.consume(
                                rawContent,
                                contentType !== "text",
                                MAX_SINGLE_BODY_CHARS,
                              )
                            : { text: "", truncated: false };
                          post.replies?.push({
                            id: cleanId(reply.id ?? ""),
                            from: identityName(reply.from),
                            createdDateTime: reply.createdDateTime ?? null,
                            body: sanitized.text,
                            truncated: sanitized.truncated,
                          });
                        }
                      }
                    }
                    return { teamId, channelId, messages };
                  },
                ),
            );
          },
        },
        deps,
        options,
      ),
  };
}
