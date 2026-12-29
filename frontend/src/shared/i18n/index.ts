import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import enCommon from "./locales/en/common.json";
import viCommon from "./locales/vi/common.json";
import enAccount from "./locales/en/account.json";
import viAccount from "./locales/vi/account.json";
import enWorkspace from "./locales/en/workspace.json";
import viWorkspace from "./locales/vi/workspace.json";
import enAgent from "./locales/en/agent.json";
import viAgent from "./locales/vi/agent.json";
import enV2 from "./locales/en/v2.json";
import viV2 from "./locales/vi/v2.json";
import enSettings from "./locales/en/settings.json";
import viSettings from "./locales/vi/settings.json";
import enLegal from "./locales/en/legal.json";
import viLegal from "./locales/vi/legal.json";
import enAdmin from "./locales/en/admin.json";
import viAdmin from "./locales/vi/admin.json";
import enAdminReports from "./locales/en/adminReports.json";
import viAdminReports from "./locales/vi/adminReports.json";
import enAdminUsers from "./locales/en/adminUsers.json";
import viAdminUsers from "./locales/vi/adminUsers.json";
import enAdminActions from "./locales/en/adminActions.json";
import viAdminActions from "./locales/vi/adminActions.json";
import enAdminUsage from "./locales/en/adminUsage.json";
import viAdminUsage from "./locales/vi/adminUsage.json";
import enAdminHealth from "./locales/en/adminHealth.json";
import viAdminHealth from "./locales/vi/adminHealth.json";
import enAdminAnnouncements from "./locales/en/adminAnnouncements.json";
import viAdminAnnouncements from "./locales/vi/adminAnnouncements.json";
import enAdminControls from "./locales/en/adminControls.json";
import viAdminControls from "./locales/vi/adminControls.json";
import enAdminSystemSkills from "./locales/en/adminSystemSkills.json";
import viAdminSystemSkills from "./locales/vi/adminSystemSkills.json";
import enAdminStaff from "./locales/en/adminStaff.json";
import viAdminStaff from "./locales/vi/adminStaff.json";
import enSupport from "./locales/en/support.json";
import viSupport from "./locales/vi/support.json";
import enEntitlements from "./locales/en/entitlements.json";
import viEntitlements from "./locales/vi/entitlements.json";
import enAdminEntitlements from "./locales/en/adminEntitlements.json";
import viAdminEntitlements from "./locales/vi/adminEntitlements.json";

export type Language = "en" | "vi";
const storageKey = "orbit.language";

export function getSavedLanguage(): Language {
  try {
    return localStorage.getItem(storageKey) === "vi" ? "vi" : "en";
  } catch {
    return "en";
  }
}

function synchronizeLanguage(language: string) {
  const supportedLanguage = language === "vi" ? "vi" : "en";
  if (typeof document !== "undefined") {
    document.documentElement.lang = supportedLanguage;
  }
  try {
    localStorage.setItem(storageKey, supportedLanguage);
  } catch {
    // Storage can be disabled; the in-memory preference still works.
  }
}

i18n.on("languageChanged", synchronizeLanguage);
void i18n.use(initReactI18next).init({
  resources: {
    en: {
      common: enCommon,
      account: enAccount,
      workspace: enWorkspace,
      agent: enAgent,
      v2: enV2,
      settings: enSettings,
      legal: enLegal,
      support: enSupport,
      entitlements: {
        owner: enEntitlements,
        admin: enAdminEntitlements,
      },
      admin: {
        ...enAdmin,
        reports: enAdminReports,
        users: enAdminUsers,
        actions: enAdminActions,
        usage: enAdminUsage,
        health: enAdminHealth,
        announcements: enAdminAnnouncements,
        controls: enAdminControls,
        systemSkills: enAdminSystemSkills,
        staff: enAdminStaff,
      },
    },
    vi: {
      common: viCommon,
      account: viAccount,
      workspace: viWorkspace,
      agent: viAgent,
      v2: viV2,
      settings: viSettings,
      legal: viLegal,
      support: viSupport,
      entitlements: {
        owner: viEntitlements,
        admin: viAdminEntitlements,
      },
      admin: {
        ...viAdmin,
        reports: viAdminReports,
        users: viAdminUsers,
        actions: viAdminActions,
        usage: viAdminUsage,
        health: viAdminHealth,
        announcements: viAdminAnnouncements,
        controls: viAdminControls,
        systemSkills: viAdminSystemSkills,
        staff: viAdminStaff,
      },
    },
  },
  lng: getSavedLanguage(),
  fallbackLng: "en",
  supportedLngs: ["en", "vi"],
  defaultNS: "common",
  interpolation: { escapeValue: false },
  initAsync: false,
  react: { useSuspense: false },
});

export async function setLanguage(language: string): Promise<void> {
  if (language !== "en" && language !== "vi") return;
  await i18n.changeLanguage(language);
}

export function getLocale(): string {
  return i18n.resolvedLanguage === "vi" ? "vi-VN" : "en-US";
}

export default i18n;
