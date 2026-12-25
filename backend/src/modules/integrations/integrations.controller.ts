import type { Request, Response } from "express";
import { oauthService } from "./oauth/oauthService.js";
import type {
  ConnectBody,
  ConnectionIdParam,
  ProviderParam,
  ServicesBody,
} from "./integrations.validation.js";

export async function listConnections(
  req: Request,
  res: Response,
): Promise<void> {
  res.json(await oauthService.listConnections(String(req.user!._id)));
}

export async function startConnect(
  req: Request,
  res: Response,
): Promise<void> {
  const { provider } = req.validatedParams as unknown as ProviderParam;
  const body = req.validatedBody as unknown as ConnectBody;
  res.json(
    await oauthService.startConnect({
      userId: String(req.user!._id),
      provider,
      requestedServices: body.requestedServices,
      returnPath: body.returnPath,
    }),
  );
}

export async function handleCallback(
  req: Request,
  res: Response,
): Promise<void> {
  const { provider } = req.validatedParams as unknown as ProviderParam;
  const { redirectUrl } = await oauthService.handleCallback({
    provider,
    code:
      typeof req.query.code === "string" && req.query.code.length > 0
        ? req.query.code
        : undefined,
    state:
      typeof req.query.state === "string" && req.query.state.length > 0
        ? req.query.state
        : undefined,
    error:
      typeof req.query.error === "string" && req.query.error.length > 0
        ? req.query.error
        : undefined,
  });
  res.redirect(302, redirectUrl);
}

export async function updateServices(
  req: Request,
  res: Response,
): Promise<void> {
  const { connectionId } = req.validatedParams as unknown as ConnectionIdParam;
  const { services } = req.validatedBody as unknown as ServicesBody;
  const connection = await oauthService.updateServices({
    userId: String(req.user!._id),
    connectionId,
    services,
  });
  res.json({ connection });
}

export async function testConnection(
  req: Request,
  res: Response,
): Promise<void> {
  const { connectionId } =
    req.validatedParams as unknown as ConnectionIdParam;
  res.json(
    await oauthService.testConnection({
      userId: String(req.user!._id),
      connectionId,
    }),
  );
}

export async function disconnectConnection(
  req: Request,
  res: Response,
): Promise<void> {
  const { connectionId } =
    req.validatedParams as unknown as ConnectionIdParam;
  res.json(
    await oauthService.disconnect({
      userId: String(req.user!._id),
      connectionId,
    }),
  );
}
