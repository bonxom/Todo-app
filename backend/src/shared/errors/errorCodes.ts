import type { ErrorDefinition } from "./ErrorDefinition.js";
import { COMMON_ERROR } from "./commonErrors.js";
import { AUTH_ERROR } from "./definitions/authErrors.js";
import { USER_ERROR } from "./definitions/userErrors.js";
import { CATEGORY_ERROR } from "./definitions/categoryErrors.js";
import { PROJECT_ERROR } from "./definitions/projectErrors.js";
import { TASK_ERROR } from "./definitions/taskErrors.js";
import { AI_ERROR } from "./definitions/aiErrors.js";
import { AI_QUOTA_ERROR } from "./definitions/quotaErrors.js";
import { MCP_ERROR } from "./definitions/mcpErrors.js";
import { TASK_PROPOSAL_ERROR } from "./definitions/A2UI/taskProposalErrors.js";
import { NOTIFICATION_ERROR } from "./definitions/notificationErrors.js";
import { SKILL_ERROR } from "./definitions/skillErrors.js";
import { INTEGRATION_ERROR } from "./definitions/integrationErrors.js";
import { ADMIN_ERROR } from "./definitions/adminErrors.js";

export const ERROR_DEFINITION_GROUPS = {
  COMMON_ERROR,
  AUTH_ERROR,
  USER_ERROR,
  CATEGORY_ERROR,
  PROJECT_ERROR,
  TASK_ERROR,
  AI_ERROR,
  AI_QUOTA_ERROR,
  MCP_ERROR,
  TASK_PROPOSAL_ERROR,
  SKILL_ERROR,
  NOTIFICATION_ERROR,
  INTEGRATION_ERROR,
  ADMIN_ERROR,
} as const satisfies Record<string, Record<string, ErrorDefinition>>;

export {
  COMMON_ERROR,
  AUTH_ERROR,
  USER_ERROR,
  CATEGORY_ERROR,
  PROJECT_ERROR,
  TASK_ERROR,
  AI_ERROR,
  AI_QUOTA_ERROR,
  MCP_ERROR,
  TASK_PROPOSAL_ERROR,
  SKILL_ERROR,
  NOTIFICATION_ERROR,
  INTEGRATION_ERROR,
  ADMIN_ERROR,
};
