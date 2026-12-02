# V2 mobile navigation cleanup

Use the requested design: below 1024px, the five bottom tabs are the main navigation. Remove the hamburger and navigation drawer; keep the page title/date at the left and the assistant/notification actions accessible. Desktop sidebar and topbar behavior and V1 remain unchanged.

V2 Settings → Profile ends with a full-width red Sign out button. A V2 Liquid Glass dialog asks for confirmation; Cancel, Escape, and backdrop dismissal do not log out and return focus. Confirm uses the shared logout mutation, disables repeat submission while pending, clears the session/cache even on API failure, and returns to `/`. Reuse EN/VI sign-out and cancel labels; add localized confirmation copy. Keep this action available when profile data cannot load.

Settings → Appearance retains language, theme, palette, and version controls. No API, persistence, or authorization contracts change. Remove drawer-only props, styles, and unused translation keys. Verify narrow mobile, tablet, breakpoint transitions, desktop, both themes, Vietnamese, cancellation, pending/success/failure, and V1 regression coverage with fixtures.
