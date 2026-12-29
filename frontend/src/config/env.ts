export interface AppEnv {
  serverUrl: string | undefined;
  apiDebug: boolean;
  adminConsoleEnabled: boolean;
}

type EnvSource = Partial<
  Pick<
    ImportMetaEnv,
    "VITE_SERVER_URL" | "VITE_API_DEBUG" | "VITE_ADMIN_CONSOLE_ENABLED"
  >
>;

export const parseEnv = (source: EnvSource): AppEnv => ({
  serverUrl: source.VITE_SERVER_URL?.trim() || undefined,
  apiDebug: source.VITE_API_DEBUG === "true",
  adminConsoleEnabled: source.VITE_ADMIN_CONSOLE_ENABLED === "true",
});

export const env = parseEnv(import.meta.env);
