import express from "express";
import { z } from "zod";
import { protect } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { draftActions } from "../validations/agentDraftValidation.js";
import {
  draftWriter,
  readDraft,
  writeDraft,
  listDrafts,
} from "../services/agentDraftService.js";

const router = express.Router();
const params = z.object({ id: z.uuid() });
router.use(protect);
router.get(
  "/:id/revisions/:revision",
  validate({
    params: params.extend({ revision: z.coerce.number().int().positive() }),
  }),
  async (req, res) => {
    res.json({
      data: await readDraft(
        String(req.user!._id),
        String(req.params.id),
        Number(req.params.revision),
      ),
    });
  },
);
router.use((_req, res, next) => {
  if (!draftWriter()) {
    res.sendStatus(503);
    return;
  }
  next();
});
for (const [action, path] of [
  ["create", "/"],
  ["append", "/:id/revisions"],
  ["save", "/:id/save"],
  ["discard", "/:id/discard"],
  ["restore", "/:id/restore"],
] as const) {
  router.post(
    path,
    validate({
      body: draftActions[action],
      ...(action === "create" ? {} : { params }),
    }),
    async (req, res) => {
      if (action === "restore" && process.env.AGENT_DRAFT_P2 !== "true") {
        res.sendStatus(404);
        return;
      }
      res.json({
        data: await writeDraft(
          String(req.user!._id),
          action,
          String(req.params.id ?? ""),
          req.validatedBody,
        ),
      });
    },
  );
}
router.get(["/", "/:id/revisions"], async (req, res) => {
  if (process.env.AGENT_DRAFT_P2 !== "true") {
    res.sendStatus(404);
    return;
  }
  res.json({
    data: await listDrafts(
      String(req.user!._id),
      req.params.id as string | undefined,
      req.query.cursor ? String(req.query.cursor) : undefined,
    ),
  });
});
export default router;
