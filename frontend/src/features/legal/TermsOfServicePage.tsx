import { useTranslation } from "react-i18next";
import LegalDocumentLayout, {
  type LegalSectionItem,
} from "./LegalDocumentLayout";

export default function TermsOfServicePage() {
  const { t } = useTranslation("legal");

  const sections: LegalSectionItem[] = [
    {
      id: "acceptance",
      title: t("terms.sections.acceptance.title"),
      body: t("terms.sections.acceptance.body"),
    },
    {
      id: "service",
      title: t("terms.sections.service.title"),
      body: t("terms.sections.service.body"),
    },
    {
      id: "accounts",
      title: t("terms.sections.accounts.title"),
      bullets: [
        t("terms.sections.accounts.itemAccurate"),
        t("terms.sections.accounts.itemUnauthorized"),
      ],
    },
    {
      id: "ai-assistant",
      title: t("terms.sections.aiAssistant.title"),
      body: t("terms.sections.aiAssistant.body"),
    },
    {
      id: "third-party",
      title: t("terms.sections.thirdParty.title"),
      bullets: [
        t("terms.sections.thirdParty.itemReadOnly"),
        t("terms.sections.thirdParty.itemAvailability"),
        t("terms.sections.thirdParty.itemProviderTerms"),
      ],
    },
    {
      id: "acceptable-use",
      title: t("terms.sections.acceptableUse.title"),
      intro: t("terms.sections.acceptableUse.intro"),
      bullets: [
        t("terms.sections.acceptableUse.itemAbuse"),
        t("terms.sections.acceptableUse.itemIllegal"),
        t("terms.sections.acceptableUse.itemDisrupt"),
      ],
    },
    {
      id: "disclaimer",
      title: t("terms.sections.disclaimer.title"),
      body: t("terms.sections.disclaimer.body"),
    },
    {
      id: "termination",
      title: t("terms.sections.termination.title"),
      body: t("terms.sections.termination.body"),
    },
  ];

  return (
    <LegalDocumentLayout
      activeDoc="terms"
      title={t("termsTitle")}
      subtitle={t("terms.subtitle")}
      sections={sections}
    />
  );
}
