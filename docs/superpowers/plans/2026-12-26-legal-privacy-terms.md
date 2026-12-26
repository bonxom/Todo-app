# Legal Pages (`/privacy` and `/terms`) Implementation Plan

**Spec:** [`docs/superpowers/specs/2026-12-26-legal-privacy-terms.md`](../specs/2026-12-26-legal-privacy-terms.md)

## Tasks

1. **Failing tests first**:
   - Create `frontend/src/features/legal/test/LegalPages.test.tsx` testing `/privacy` and `/terms` rendering, cross-navigation, EN/VI switching, Google Limited Use & Microsoft read-only disclosures, and `/privacy` + `/terms` links on `LandingPage` and `IntegrationsSettingsSection`.
   - Add `"legal"` to `frontend/src/shared/i18n/test/resources.test.ts`.
   - Run Vitest and confirm tests fail before implementation.
2. **Translations**:
   - Add `legal` keys to `frontend/src/shared/i18n/locales/en/common.json` and `vi/common.json`.
   - Create `frontend/src/shared/i18n/locales/en/legal.json` and `vi/legal.json`, and register `legal` namespace in `frontend/src/shared/i18n/index.ts`.
3. **Legal feature & routes**:
   - Create `frontend/src/features/legal/LegalDocumentLayout.tsx`, `PrivacyPolicyPage.tsx`, `TermsOfServicePage.tsx`, `routes.tsx`, and `index.ts`.
   - Mount `...legalRoutes` as unguarded public routes in `frontend/src/app/router.tsx`.
4. **Surface links**:
   - Link `/privacy` and `/terms` from `LandingPage.tsx`, `LandingV1Page.jsx`, `AuthPage.jsx`, and `IntegrationsSettingsSection.tsx`.
5. **Verification & Delivery**:
   - Run `frontend` Vitest suite, write & run `frontend/e2e/legal.spec.ts` in Playwright, run `pnpm run lint`, `pnpm run format:check`, and `pnpm run build`.
   - Push branch, open PR, and merge into `main`.
