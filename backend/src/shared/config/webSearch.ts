export interface WebSearchConfig {
  enabled: boolean;
  apiKey?: string;
}

export function readWebSearchConfig(): WebSearchConfig {
  const apiKey = process.env.BRAVE_SEARCH_API_KEY?.trim() || undefined;
  const enabled =
    process.env.WEB_SEARCH_ENABLED === undefined
      ? Boolean(apiKey)
      : process.env.WEB_SEARCH_ENABLED === "true";

  if (enabled && !apiKey) {
    throw new Error(
      "Missing required environment variable for web search: BRAVE_SEARCH_API_KEY",
    );
  }

  return {
    enabled,
    apiKey,
  };
}

export function validateWebSearchConfig(): void {
  readWebSearchConfig();
}
