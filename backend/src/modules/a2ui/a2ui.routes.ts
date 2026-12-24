import express from "express";
import { protect } from "../auth/index.js";
import { validate } from "../../shared/middlewares/validate.js";
import { handleProposalAction } from "./controllers/taskProposalController.js";
import { handleUiAction } from "./controllers/uiActionController.js";
import { handleWorkspaceAction } from "./controllers/workspaceController.js";
import {
  proposalActionSchema,
  proposalParamsSchema,
} from "./validations/taskProposalValidation.js";
import {
  uiActionBodySchema,
  uiActionParamsSchema,
} from "./validations/uiActionValidation.js";

const router = express.Router();

router.post(
  "/conversations/:conversationId/proposals/:proposalId/actions",
  protect,
  express.json({ limit: "128kb" }),
  validate({
    params: proposalParamsSchema,
    body: proposalActionSchema,
  }),
  handleProposalAction,
);

router.post(
  "/conversations/:conversationId/turns/:turnId/surfaces/:surfaceId/actions",
  protect,
  express.json({ limit: "16kb" }),
  validate({
    params: uiActionParamsSchema,
    body: uiActionBodySchema,
  }),
  handleUiAction,
);

router.post(
  "/conversations/:conversationId/turns/:turnId/surfaces/:surfaceId/workspace-actions",
  protect,
  express.json({ limit: "64kb" }),
  validate({ params: uiActionParamsSchema }),
  handleWorkspaceAction,
);

export { router as a2uiRouter };
