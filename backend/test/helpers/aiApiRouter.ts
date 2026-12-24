import express from "express";
import {
  attachmentRouter,
  configureAttachmentConversationPort,
} from "../../src/modules/attachments/index.js";
import {
  configureSkillChatPort,
  skillRouter,
} from "../../src/modules/skills/index.js";
import {
  a2uiChatAdapter,
  attachmentConversationAdapter,
  chatRouter,
  skillChatAdapter,
} from "../../src/modules/chat/index.js";
import {
  a2uiRouter,
  configureA2uiChatPort,
} from "../../src/modules/a2ui/index.js";

export function createAiApiRouter() {
  configureAttachmentConversationPort(attachmentConversationAdapter);
  configureA2uiChatPort(a2uiChatAdapter);
  configureSkillChatPort(skillChatAdapter);
  const router = express.Router();
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  router.use(attachmentRouter);
  router.use(skillRouter);
  router.use(chatRouter);
  router.use(a2uiRouter);
  return router;
}
