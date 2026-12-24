import { attachmentRouter } from "../src/modules/attachments/index.js";
import { skillRouter } from "../src/modules/skills/index.js";
import express from "express";
import {
  openTaskConversation,
  generateTasksWithRequirement,
  responseToUser,
  chatWithMcp,
  createConversation,
  getConversation,
  listConversations,
  getConversationCapabilities,
  updateConversationContext,
} from "../controllers/aiController.js";
import {
  startChatTurn,
  getChatTurn,
  streamChatEvents,
  cancelChatTurn,
  retryChatTurn,
} from "../controllers/chatStreamController.js";
import { protect } from "../src/modules/auth/index.js";
import { a2uiRouter } from "../src/modules/a2ui/index.js";
import { validate } from "../src/shared/middlewares/validate.js";
import {
  taskOpeningSchema,
  generateTasksSchema,
  chatSchema,
  conversationChatSchema,
  conversationCreateSchema,
  conversationParamsSchema,
  conversationQuerySchema,
  conversationContextSchema,
  listConversationsQuerySchema,
} from "../validations/aiValidation.js";
import {
  startChatTurnParamsSchema,
  startChatTurnBodySchema,
  chatTurnParamsSchema,
  chatEventsParamsSchema,
  cancelChatTurnParamsSchema,
  retryChatTurnBodySchema,
} from "../validations/chatStreamValidation.js";

const router = express.Router();
router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.use(attachmentRouter);
router.use(skillRouter);
router.post(
  "/tasks/:id/conversation",
  protect,
  validate(taskOpeningSchema),
  openTaskConversation,
);

router.post(
  "/generate-tasks",
  protect,
  validate({ body: generateTasksSchema }),
  generateTasksWithRequirement,
);
router.post("/chat", protect, validate({ body: chatSchema }), responseToUser);
router.post(
  "/chat-mcp",
  protect,
  validate({ body: conversationChatSchema }),
  chatWithMcp,
);

router.post(
  "/conversations",
  protect,
  validate({ body: conversationCreateSchema }),
  createConversation,
);
router.patch(
  "/conversations/:conversationId/context",
  protect,
  validate({
    params: conversationParamsSchema,
    body: conversationContextSchema,
  }),
  updateConversationContext,
);
router.get("/conversations/capabilities", protect, getConversationCapabilities);
router.get("/conversations/latest", protect, getConversation);
router.get(
  "/conversations",
  protect,
  validate({ query: listConversationsQuerySchema }),
  listConversations,
);
router.get(
  "/conversations/:conversationId",
  protect,
  validate({
    params: conversationParamsSchema,
    query: conversationQuerySchema,
  }),
  getConversation,
);

router.post(
  "/conversations/:conversationId/turns",
  protect,
  validate({
    params: startChatTurnParamsSchema,
    body: startChatTurnBodySchema,
  }),
  startChatTurn,
);

router.get(
  "/conversations/:conversationId/turns/:turnId",
  protect,
  validate({
    params: chatTurnParamsSchema,
  }),
  getChatTurn,
);

router.get(
  "/conversations/:conversationId/turns/:turnId/events",
  protect,
  validate({
    params: chatEventsParamsSchema,
  }),
  streamChatEvents,
);

router.post(
  "/conversations/:conversationId/turns/:turnId/cancel",
  protect,
  validate({
    params: cancelChatTurnParamsSchema,
  }),
  cancelChatTurn,
);

router.post(
  "/conversations/:conversationId/turns/:turnId/retry",
  protect,
  validate({
    params: chatTurnParamsSchema,
    body: retryChatTurnBodySchema,
  }),
  retryChatTurn,
);

router.use(a2uiRouter);

export default router;
