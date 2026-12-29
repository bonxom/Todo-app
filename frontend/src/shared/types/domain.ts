import type { SkillReadRecord } from "./skill";
import type { ReasoningBlock, ToolProgress, TurnSnapshot } from "./chatStream";
export type { TurnSnapshot } from "./chatStream";
export type EntityId = string;
export type TaskStatus = "pending" | "in-progress" | "completed" | "given-up";
export type TaskPriority = "Low" | "Medium" | "High";
export type ProjectStatus = "active" | "completed";

export interface User {
  _id?: EntityId;
  id?: EntityId;
  email: string;
  name: string;
  dob?: string;
  nationality?: string;
  role: "USER" | "ADMIN";
  avatarUrl?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Category {
  _id: EntityId;
  name: string;
  description?: string;
}

export interface ProjectSummary {
  totalTasks: number;
  finishedTasks: number;
  pendingTasks: number;
  inProgressTasks: number;
  completedTasks: number;
  givenUpTasks: number;
  scheduledTasks: number;
  canComplete: boolean;
  completionRate: number;
}

export interface Project {
  _id: EntityId;
  name: string;
  description: string;
  color: string;
  status: ProjectStatus;
  summary?: ProjectSummary;
}

export interface ProjectWithSummary extends Project {
  summary: ProjectSummary;
}

export interface Task {
  _id: EntityId;
  id?: EntityId;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  categoryId: EntityId | Category | null;
  projectId: EntityId | Project | null;
  startDate: string;
  dueDate?: string;
  completedAt?: string | null;
  isOverDue?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthSession {
  token?: string;
  accessToken?: string;
  refreshToken?: string;
  user?: User;
}

export interface AuthSnapshot {
  token: string | null;
  refreshToken: string | null;
  user: User | null;
}

export interface DailyCategoryStat {
  categoryId: EntityId;
  categoryName: string;
  count: number;
}

export interface DailyStat {
  date: string;
  completedTasks: number;
  completedOfEachCategory: DailyCategoryStat[];
  givenUpTasks: number;
  givenUpOfEachCategory: DailyCategoryStat[];
}

export interface Stat {
  overdueCount?: number;
  tomorrowCount?: number;
  noDeadlineCount?: number;
  staleCount?: number;
  highPriorityCount?: number;
  totalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  inProgressTasks: number;
  givenUpTasks: number;
  dailyStats: DailyStat[];
}

// Write models are separate from read models: mutation payloads use
// plain EntityId references, never populated response objects.
export type TaskMutationPayload = Partial<{
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  categoryId: EntityId | null;
  projectId: EntityId | null;
  startDate: string | null;
  dueDate: string | null;
}>;

export type ProjectMutationPayload = Partial<
  Pick<Project, "name" | "description" | "color" | "status">
>;
export type CategoryMutationPayload = Partial<
  Pick<Category, "name" | "description">
>;
export interface LoginPayload {
  email: string;
  password: string;
}
export interface RegisterPayload extends LoginPayload {
  name: string;
  dob: string;
  nationality?: string;
}
export type UpdateProfilePayload = Partial<
  Pick<User, "email" | "name" | "dob" | "nationality" | "avatarUrl">
>;
export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}
export interface GenerateTasksPayload {
  userRequirement: string;
}
export type AgentMode = "auto" | "ask";
export interface InteractionAnswer {
  optionId?: string;
  customAnswer?: string;
}
export interface AgentInteraction {
  id: string;
  kind: "clarification" | "confirmation";
  question: string;
  options: Array<{ id: string; label: string; description?: string }>;
  allowCustomAnswer: boolean;
  status: "pending" | "answered" | "cancelled";
  details?: Array<{ label: string; value: string }>;
  answer?: InteractionAnswer;
}
export interface InteractionSelection extends InteractionAnswer {
  interactionId: string;
  cancel?: boolean;
}
export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
}
import type { ProposalEnvelope, ProposalView } from "./A2UI/taskProposal";
import type { UiActionOutcome } from "./A2UI/uiAction";
import type { AnyActionBinding } from "./A2UI/uiForm";
import type { UiSurfaceEnvelope } from "./A2UI/uiSurface";
import type { PublicReply, TerminalResultRef } from "./replyBlocks";

export type SuggestedReplyItem = {
  text: string;
};

export type SuggestedReplies = {
  version: 1;
  replies: SuggestedReplyItem[];
};

export interface SkillDraft {
  draftId?: string;
  draftRevision?: number;
  enabled?: boolean;
  expiresAt?: string;
  name: string;
  description: string;
  instructions: string;
  revision?: string;
}
export type PageData =
  | { kind: "dashboard" }
  | ({ kind: "skill" } & Omit<SkillDraft, "revision">)
  | { kind: "task" | "project"; id: string }
  | { kind: "calendar"; start: string; end: string };
export type PageContext = PageData & { revision: string };
export interface ChatPayload {
  pageContext?:
    | PageContext
    | ({
        kind: "skill";
        revision: string;
      } & import("../services/agentDraftService").DraftRef);
  attachmentIds?: string[];
  selection?: InteractionSelection;
  mode?: AgentMode;
  intent?: "task_proposal";
  conversationId?: string;
  requestId?: string;
  userInput: string;
  timeZone?: string;
}

// --- Pagination Types ---
export interface PageInfo {
  pageNo: number;
  pageSize: number;
  totalCount: number;
  totalPage: number;
}

export interface PaginatedResponse<T> {
  pageInfo: PageInfo;
  data: T[];
}

export interface PagingParams {
  pageNo?: number;
  pageSize?: number;
  sort?: string;
}

export interface TaskListParams extends PagingParams {
  search?: string;
  status?: TaskStatus;
  projectId?: string;
  startDate?: string;
  endDate?: string;
}

// --- API Envelope Types ---
export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
}
export type AgentActivityKind =
  "task_created" | "task_updated" | "task_deleted" | "proposal_created";
export type AgentActivityStatus = "succeeded" | "failed" | "unknown";

export interface AgentActivity {
  id: string;
  requestId: string;
  toolCallId: string;
  kind: AgentActivityKind;
  status: AgentActivityStatus;
  title: string;
  resourceType?: "task" | "proposal";
  resourceId?: string;
  occurredAt: string;
}

export type GenerateTasksResponse = ApiEnvelope<Task[]>;
export interface ChatResponse extends ApiEnvelope<string> {
  turnId?: string;
  companionText?: string;
  skillsRead?: SkillReadRecord[];
  skillDraftRef?: import("../services/agentDraftService").DraftRef;
  skillDraft?: SkillDraft;
  status?: "processing" | "completed" | "failed" | "cancelled";
  conversationId?: string;
  requestId?: string;
  interaction?: AgentInteraction;
  proposal?: ProposalView;
  a2ui?: ProposalEnvelope["a2ui"];
  surface?: UiSurfaceEnvelope;
  actionBindings?: AnyActionBinding[];
  uiActionOutcomes?: UiActionOutcome[];
  reply?: PublicReply;
  resultRef?: TerminalResultRef;
  turnStatus?:
    "completed" | "failed" | "cancelled" | "timed_out" | "interrupted";
  terminalReason?: string;
  activities?: AgentActivity[];
  suggestedReplies?: SuggestedReplies;
}

export interface ConversationMessage {
  turnId?: string;
  turnStatus?:
    "completed" | "failed" | "cancelled" | "timed_out" | "interrupted";
  terminalReason?: string;
  activities?: AgentActivity[];
  toolProgress?: ToolProgress[];
  reasoningBlocks?: ReasoningBlock[];
  skillsRead?: SkillReadRecord[];
  skillDraftRef?: import("../services/agentDraftService").DraftRef;
  skillDraft?: SkillDraft;
  attachments?: ChatAttachment[];
  replyToInteractionId?: string;
  interaction?: AgentInteraction;
  proposal?: ProposalView;
  a2ui?: ProposalEnvelope["a2ui"];
  surface?: UiSurfaceEnvelope;
  actionBindings?: AnyActionBinding[];
  uiActionOutcomes?: UiActionOutcome[];
  reply?: PublicReply;
  resultRef?: TerminalResultRef;
  suggestedReplies?: SuggestedReplies;
  replyLoadFailed?: boolean;
  isHistorical?: boolean;
  id: string;
  sender: string;
  text: string;
  companionText?: string;
  timestamp: string;
}
export interface ConversationSnapshot {
  conversationId: string;
  title: string;
  before: number | null;
  messages: ConversationMessage[];
  mode: AgentMode;
  interaction?: AgentInteraction;
  context?: {
    projectId: string | null;
    available: boolean;
  };
  activities?: AgentActivity[];
  uiActionOutcomes?: UiActionOutcome[];
  capabilities?: {
    taskProposals?: boolean;
    uiComposition?: boolean;
    interactiveUi?: boolean;
    uiForms?: boolean;
    contextualActions?: boolean;
    blockMessages?: boolean;
    progressiveUi?: boolean;
    surfaceUpdates?: boolean;
    suggestedReplies?: boolean;
    suggestedRepliesMaxCount?: number;
    uiActions?: string[];
  };
  activeRun?: TurnSnapshot | null;
  pending: Array<{
    attachmentIds?: string[];
    requestId: string;
    userInput: string;
    mode: AgentMode;
    intent?: "task_proposal";
    selection?: InteractionSelection;
  }>;
}

export interface ConversationContextResponse {
  conversationId: string;
  contextProjectId: string | null;
}
