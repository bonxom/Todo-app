import express from "express";
import {
  createCategory,
  getAllCategories,
  getCategoryById,
  updateCategory,
  deleteCategory,
} from "./category.controller.js";
import { protect } from "../auth/index.js";
import { validate } from "../../shared/middlewares/validate.js";
import {
  createCategorySchema,
  updateCategorySchema,
} from "./category.validation.js";
import { idParamSchema } from "../../shared/validations/commonValidation.js";

const router = express.Router();

router.post(
  "/",
  protect,
  validate({ body: createCategorySchema }),
  createCategory,
);
router.get("/", protect, getAllCategories);
router.get(
  "/:id",
  protect,
  validate({ params: idParamSchema }),
  getCategoryById,
);
router.put(
  "/:id",
  protect,
  validate({ params: idParamSchema, body: updateCategorySchema }),
  updateCategory,
);
router.delete(
  "/:id",
  protect,
  validate({ params: idParamSchema }),
  deleteCategory,
);

export default router;
