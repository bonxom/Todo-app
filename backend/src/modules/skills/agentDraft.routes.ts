import express from "express";
import { z } from "zod";
import { protect } from "../auth/index.js";
import { validate } from "../../shared/middlewares/validate.js";
import { draftActions } from "./agentDraft.validation.js";
import { readDraft, writeDraft, listDrafts } from "./agentDraftService.js";
import { getSkillChatPort } from "./skill.ports.js";
const router = express.Router();
const params = z.object({ id: z.uuid() });
router.use(protect);
const openingSchema = z.strictObject({
  expectedHeadRevision: z.int().positive(),
  locale: z.enum(["vi", "en"]),
});
router.post(
  "/:id/conversation",
  validate({ params, body: openingSchema }),
  async (req, res) => {
    const { expectedHeadRevision, locale } = req.validatedBody as z.infer<
      typeof openingSchema
    >;
    res.json({
      data: await getSkillChatPort().openDraftConversation({
        draftId: String(req.params.id),
        expectedHeadRevision,
        locale,
        req,
      }),
    });
  },
);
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
  res.json({
    data: await listDrafts(
      String(req.user!._id),
      req.params.id as string | undefined,
      req.query.cursor ? String(req.query.cursor) : undefined,
    ),
  });
});
export default router;
