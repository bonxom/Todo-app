import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { protect } from "../auth/index.js";
import { validate } from "../../shared/middlewares/validate.js";
import { attachmentService } from "./attachmentService.js";
import {
  uploadAttachment,
  downloadAttachment,
  deleteAttachment,
} from "./attachment.controller.js";
import { MAX_ATTACHMENT_BYTES } from "./attachmentFile.utils.js";
import { AppError } from "../../shared/errors/AppError.js";
import { ATTACHMENT_ERROR } from "./attachment.errors.js";
const router = Router();
const base = "/conversations/:conversationId/attachments";
const params = z.object({ conversationId: z.uuid() });
const fileParams = params.extend({ attachmentId: z.uuid() });
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 0, parts: 2 },
}).single("file");
router.post(
  base,
  protect,
  validate({ params }),
  async (req, _res, next) => {
    await attachmentService.authorizeConversation(
      String(req.user!._id),
      req.validatedParams!.conversationId,
    );
    next();
  },
  (req, res, next) => {
    upload(req, res, (error: unknown) =>
      next(
        error instanceof multer.MulterError
          ? new AppError(
              error.code === "LIMIT_FILE_SIZE"
                ? ATTACHMENT_ERROR.TOO_LARGE
                : ATTACHMENT_ERROR.INVALID,
            )
          : error
            ? new AppError(ATTACHMENT_ERROR.INVALID)
            : undefined,
      ),
    );
  },
  uploadAttachment,
);
router.get(
  `${base}/:attachmentId`,
  protect,
  validate({ params: fileParams }),
  downloadAttachment,
);
router.delete(
  `${base}/:attachmentId`,
  protect,
  validate({ params: fileParams }),
  deleteAttachment,
);
export default router;
