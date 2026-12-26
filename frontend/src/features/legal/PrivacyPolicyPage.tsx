import { useTranslation } from "react-i18next";
import LegalDocumentLayout, {
  type LegalSectionItem,
} from "./LegalDocumentLayout";

export default function PrivacyPolicyPage() {
  const { t } = useTranslation("legal");

  const sections: LegalSectionItem[] = [
    {
      id: "overview",
      title: t("privacy.sections.overview.title"),
      body: t("privacy.sections.overview.body"),
    },
    {
      id: "data-collected",
      title: t("privacy.sections.dataCollected.title"),
      intro: t("privacy.sections.dataCollected.intro"),
      bullets: [
        t("privacy.sections.dataCollected.itemAccount"),
        t("privacy.sections.dataCollected.itemWorkspace"),
        t("privacy.sections.dataCollected.itemNotifications"),
        t("privacy.sections.dataCollected.itemExternal"),
      ],
    },
    {
      id: "external-integrations",
      title: t("privacy.sections.externalIntegrations.title"),
      intro: t("privacy.sections.externalIntegrations.intro"),
      bullets: [
        t("privacy.sections.externalIntegrations.itemGoogleScopes"),
        t("privacy.sections.externalIntegrations.itemMicrosoftScopes"),
        t("privacy.sections.externalIntegrations.itemOnDemand"),
        t("privacy.sections.externalIntegrations.itemCompaction"),
      ],
    },
    {
      id: "google-limited-use",
      title: t("privacy.sections.googleLimitedUse.title"),
      body: t("privacy.sections.googleLimitedUse.body"),
      bullets: [
        t("privacy.sections.googleLimitedUse.itemNoSale"),
        t("privacy.sections.googleLimitedUse.itemNoTraining"),
        t("privacy.sections.googleLimitedUse.itemAiProcessing"),
      ],
    },
    {
      id: "security",
      title: t("privacy.sections.security.title"),
      bullets: [
        t("privacy.sections.security.itemEncryption"),
        t("privacy.sections.security.itemIsolation"),
        t("privacy.sections.security.itemPromptInjection"),
      ],
    },
    {
      id: "controls",
      title: t("privacy.sections.controls.title"),
      bullets: [
        t("privacy.sections.controls.itemToggle"),
        t("privacy.sections.controls.itemDisconnect"),
        t("privacy.sections.controls.itemDeletion"),
      ],
    },
    {
      id: "contact",
      title: t("privacy.sections.contact.title"),
      body: t("privacy.sections.contact.body"),
    },
  ];

  return (
    <LegalDocumentLayout
      activeDoc="privacy"
      title={t("privacyTitle")}
      subtitle={t("privacy.subtitle")}
      sections={sections}
    />
  );
}
