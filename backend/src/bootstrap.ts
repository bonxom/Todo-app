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
import { usageWriter, cleanupUsageForUser } from "./modules/usage/index.js";
import { configureUsageWriter } from "./shared/libs/usagePort.js";
import {
  a2uiChatAdapter,
  attachmentConversationAdapter,
  skillChatAdapter,
} from "./modules/chat/index.js";

let wired = false;

export function wireModules(): void {
  if (wired) return;
  wired = true;
  registerUserCreatedHook(createDefaultCategories);
  registerUserDeletedHook(cleanupAgentDraftsForUser);
  registerUserDeletedHook(cleanupIntegrationsForUser);
  registerUserDeletedHook(cleanupUsageForUser);
  configureUsageWriter(usageWriter);
  configureProjectTaskReadPort(projectTaskReadAdapter);
  configureAttachmentConversationPort(attachmentConversationAdapter);
  configureA2uiChatPort(a2uiChatAdapter);
  configureSkillChatPort(skillChatAdapter);
}
