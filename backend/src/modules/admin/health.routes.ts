import express from "express";
import type { Request, Response } from "express";
import { getHealth } from "../monitoring/index.js";
import { emptyQuerySchema, validateAdmin } from "./admin.validation.js";

const readHealth = async (_req: Request, res: Response): Promise<void> => {
  res.json(await getHealth());
};

export const healthRouter = express.Router();

healthRouter.get("/", validateAdmin({ query: emptyQuerySchema }), readHealth);
