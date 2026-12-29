/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SERVER_URL?: string;
  readonly VITE_API_DEBUG?: string;
  readonly VITE_ADMIN_CONSOLE_ENABLED?: string;
  readonly VITE_SUPPORT_DIAGNOSTICS_ENABLED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
