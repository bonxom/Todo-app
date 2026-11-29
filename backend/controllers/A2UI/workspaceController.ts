import type { Request, Response } from "express";
import type { UiActionLocation } from "../../types/A2UI/IUiAction.js";
import { workspaceActionService } from "../../services/A2UI/workspaceActionService.js";
export async function handleWorkspaceAction(
  req: Request,
  res: Response,
): Promise<void> {
  res.json(
    await workspaceActionService.execute(
      req.validatedParams as UiActionLocation,
      req.body,
      req.user!,
    ),
  );
}
