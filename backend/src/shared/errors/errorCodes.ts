import type { ErrorDefinition } from "./ErrorDefinition.js";
import { COMMON_ERROR } from "./commonErrors.js";
import { AUTH_ERROR } from "../../../error/definitions/authErrors.js";
import { USER_ERROR } from "../../../error/definitions/userErrors.js";
import { CATEGORY_ERROR } from "../../../error/definitions/categoryErrors.js";
import { PROJECT_ERROR } from "../../../error/definitions/projectErrors.js";
import { TASK_ERROR } from "../../../error/definitions/taskErrors.js";
import { AI_ERROR } from "../../../error/definitions/aiErrors.js";
import { MCP_ERROR } from "../../../error/definitions/mcpErrors.js";
import { TASK_PROPOSAL_ERROR } from "../../../error/definitions/A2UI/taskProposalErrors.js";
import { NOTIFICATION_ERROR } from "../../../error/definitions/notificationErrors.js";
import { SKILL_ERROR } from "../../../error/definitions/skillErrors.js";

export const ERROR_DEFINITION_GROUPS = {
  COMMON_ERROR,
  AUTH_ERROR,
  USER_ERROR,
  CATEGORY_ERROR,
  PROJECT_ERROR,
  TASK_ERROR,
  AI_ERROR,
  MCP_ERROR,
  TASK_PROPOSAL_ERROR,
  SKILL_ERROR,
  NOTIFICATION_ERROR,
} as const satisfies Record<string, Record<string, ErrorDefinition>>;

export {
  COMMON_ERROR,
  AUTH_ERROR,
  USER_ERROR,
  CATEGORY_ERROR,
  PROJECT_ERROR,
  TASK_ERROR,
  AI_ERROR,
  MCP_ERROR,
  TASK_PROPOSAL_ERROR,
  SKILL_ERROR,
  NOTIFICATION_ERROR,
};
