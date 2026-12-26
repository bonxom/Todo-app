# Public Privacy Policy (`/privacy`) and Terms of Service (`/terms`)

Date: 2026-12-26  
Status: Approved (user-requested OAuth consent screen legal links for `https://orbit-todo.click/privacy` and `https://orbit-todo.click/terms`).

## 1. Purpose

Provide publicly accessible, localized (EN/VI) **Privacy Policy** (`https://orbit-todo.click/privacy`) and **Terms of Service** (`https://orbit-todo.click/terms`) pages linked from the Orbit homepage, authentication page, and Settings → Integrations section, meeting Google OAuth Consent Screen and Microsoft Entra ID verification requirements.

## 2. Requirements & Acceptance Criteria

1. **Unguarded Public Routes**: `/privacy` and `/terms` are mounted directly in `frontend/src/app/router.tsx` outside `RootGuard`, `PublicOnlyGuard`, and `ProtectedGuard` so unauthenticated guests, automated OAuth reviewers, and signed-in Orbit users can load both routes without redirects.
2. **Homepage & App Links**:
   - `LandingPage` (`/`) footer displays visible links to `/privacy` and `/terms`.
   - `LandingV1Page` (`/v1`) footer displays links to `/privacy` and `/terms`.
   - `AuthPage` (`/login`, `/register`) displays links to `/privacy` and `/terms`.
   - `IntegrationsSettingsSection` Security & Privacy card links directly to `/privacy` and `/terms`.
3. **Accurate Legal Content (EN & VI)**:
   - `/privacy` documents Orbit (`https://orbit-todo.click`), workspace/account/AI data handling, read-only OAuth scopes for Gmail (`gmail.readonly`), Outlook Mail (`Mail.Read`), and Microsoft Teams (`Chat.Read`, `Team.ReadBasic.All`, `Channel.ReadBasic.All`, `ChannelMessage.Read.All`), per-user AES-256-GCM token encryption, history compaction, explicit Google API Services User Data Policy (Limited Use) disclosure, disconnection/revocation, and account deletion.
   - `/terms` documents service description, user accounts, acceptable use, AI assistant confirmation disclaimer, third-party Google/Microsoft integration terms, availability/liability, termination, and contact details.
4. **Localization & Theme**: Full EN/VI translation parity (`legal` + `common` namespaces tested by `resources.test.ts`), light/dark theme support via `ThemeToggle`, and responsive Ocean Glass styling matching Orbit's design system.
5. **Non-Goals**: No backend API changes, no cookie-consent popup, no user-acceptance tracking database table.
