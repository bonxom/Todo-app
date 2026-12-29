import { createDefaultCategories } from "./modules/categories/index.js";
import { configureProjectTaskReadPort } from "./modules/projects/index.js";
import { projectTaskReadAdapter } from "./modules/tasks/index.js";
import {
  registerUserCreatedHook,
  registerUserDeletedHook,
} from "./modules/users/index.js";
import {
  configureSkillChatPort,
  cleanupAgentDraftsForUser,
} from "./modules/skills/index.js";
import { configureAttachmentConversationPort } from "./modules/attachments/index.js";
import { configureA2uiChatPort } from "./modules/a2ui/index.js";
import { cleanupIntegrationsForUser } from "./modules/integrations/index.js";
import {
  usageWriter,
  cleanupUsageForUser,
  cleanupQuotaForUser,
  reserveOperation,
  settleOperation,
  releaseOperation,
} from "./modules/usage/index.js";
import {
  configureQuotaPort,
  configureUsageWriter,
} from "./shared/libs/usagePort.js";
import { configureReplyControls } from "./shared/libs/replyControlPort.js";
import { configureStaffAccess } from "./shared/libs/staffPort.js";
import { resolveSuggestedReplies } from "./modules/platform/index.js";
import {
  a2uiChatAdapter,
  attachmentConversationAdapter,
  skillChatAdapter,
} from "./modules/chat/index.js";
import { assertStaffCapability } from "./modules/admin/index.js";

let wired = false;

export function wireModules(): void {
  if (wired) return;
  wired = true;
  registerUserCreatedHook(createDefaultCategories);
  registerUserDeletedHook(cleanupAgentDraftsForUser);
  registerUserDeletedHook(cleanupIntegrationsForUser);
  registerUserDeletedHook(cleanupUsageForUser);
  registerUserDeletedHook(cleanupQuotaForUser);
  configureUsageWriter(usageWriter);
  configureQuotaPort({ reserveOperation, settleOperation, releaseOperation });
  configureReplyControls(resolveSuggestedReplies);
  configureStaffAccess(assertStaffCapability);
  configureProjectTaskReadPort(projectTaskReadAdapter);
  configureAttachmentConversationPort(attachmentConversationAdapter);
  configureA2uiChatPort(a2uiChatAdapter);
  configureSkillChatPort(skillChatAdapter);
}
