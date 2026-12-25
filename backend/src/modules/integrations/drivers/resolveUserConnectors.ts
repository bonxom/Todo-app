import type {
  ExternalConnectionDoc,
  ExternalServiceKey,
} from "../models/externalConnection.model.js";
import { externalConnectionRepository } from "../repositories/externalConnection.repository.js";
import { tokenRefreshService } from "../oauth/tokenRefreshService.js";
import { createGmailDriver } from "./gmailDriver.js";
import { createOutlookDriver } from "./outlookDriver.js";
import { createTeamsDriver } from "./teamsDriver.js";
import type {
  ExternalIntegrationSummary,
  McpConnectorDriver,
} from "./types.js";

interface ResolverConnectionRepository {
  findByUser(userId: string): Promise<ExternalConnectionDoc[]>;
}

export interface ResolveUserIntegrationContextDeps {
  repo?: ResolverConnectionRepository;
  fetchImpl?: typeof globalThis.fetch;
  getToken?: (
    connection: ExternalConnectionDoc,
    signal?: AbortSignal,
  ) => Promise<string>;
}

const SERVICE_PROVIDER: Record<
  ExternalServiceKey,
  {
    provider: "google" | "microsoft";
    connectionProvider: "google" | "microsoft";
  }
> = {
  gmail: { provider: "google", connectionProvider: "google" },
  outlook: { provider: "microsoft", connectionProvider: "microsoft" },
  teams: { provider: "microsoft", connectionProvider: "microsoft" },
};

const SERVICE_KEYS: ExternalServiceKey[] = ["gmail", "outlook", "teams"];

function createDriverForSource(
  source: ExternalServiceKey,
  deps: {
    userId: string;
    connectionId: string;
    fetchImpl?: typeof globalThis.fetch;
    getToken: (signal?: AbortSignal) => Promise<string>;
  },
): McpConnectorDriver {
  if (source === "gmail") return createGmailDriver(deps);
  if (source === "outlook") return createOutlookDriver(deps);
  return createTeamsDriver(deps);
}

export async function resolveUserIntegrationContext(
  userId: string,
  deps: ResolveUserIntegrationContextDeps = {},
): Promise<{
  drivers: McpConnectorDriver[];
  summary: ExternalIntegrationSummary[];
}> {
  const repo = deps.repo ?? externalConnectionRepository;
  const connections = await repo.findByUser(userId);
  const drivers: McpConnectorDriver[] = [];
  const summary: ExternalIntegrationSummary[] = [];

  for (const connection of connections) {
    if (
      connection.provider !== "google" &&
      connection.provider !== "microsoft"
    ) {
      continue;
    }
    const connectionId = String(connection._id);
    for (const source of SERVICE_KEYS) {
      const mapping = SERVICE_PROVIDER[source];
      if (mapping.connectionProvider !== connection.provider) continue;
      const service = connection.services?.[source];
      if (!service) continue;

      let summaryStatus: ExternalIntegrationSummary["status"];
      if (!service.enabled) {
        summaryStatus = "disabled";
      } else if (connection.status === "needs_reauth") {
        summaryStatus = "needs_reauth";
      } else if (
        service.status === "unsupported" ||
        service.status === "missing_scope"
      ) {
        summaryStatus = service.status;
      } else if (connection.status !== "connected") {
        summaryStatus = "needs_reauth";
      } else {
        summaryStatus = "active";
      }

      summary.push({
        source,
        provider: mapping.provider,
        status: summaryStatus,
      });

      if (summaryStatus !== "active") continue;

      const injectedGetToken = deps.getToken;
      const getToken = injectedGetToken
        ? (signal?: AbortSignal) => injectedGetToken(connection, signal)
        : async (signal?: AbortSignal) => {
            const result = await tokenRefreshService.getValidAccessToken(
              connectionId,
              userId,
              { signal },
            );
            return result.accessToken;
          };
      drivers.push(
        createDriverForSource(source, {
          userId,
          connectionId,
          fetchImpl: deps.fetchImpl,
          getToken,
        }),
      );
    }
  }

  return { drivers, summary };
}
