import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookOpen, MessageSquare } from "lucide-react";

export default function V2AgentTabs() {
  const { t } = useTranslation("v2");
  const { pathname } = useLocation();
  const onSkills = pathname.startsWith("/v2/agents/skills");

  return (
    <nav
      className="v2-agent-tabs inline-flex gap-1 p-1 border border-[var(--v2-glass-border)] rounded-[var(--v2-radius-pill)] shadow-[var(--v2-shadow-sm)] max-sm:w-full"
      aria-label={t("agents")}
    >
      <Link
        to="/v2/agents"
        className="v2-agent-tab inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-3.5 transition-colors data-[active=true]:bg-[var(--v2-input-fill)] max-[900px]:flex-1"
        data-active={!onSkills}
        aria-current={onSkills ? undefined : "page"}
      >
        <MessageSquare size={15} aria-hidden="true" />
        <span>{t("chatTab")}</span>
      </Link>
      <Link
        to="/v2/agents/skills"
        className="v2-agent-tab inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-3.5 transition-colors data-[active=true]:bg-[var(--v2-input-fill)] max-[900px]:flex-1"
        data-active={onSkills}
        aria-current={onSkills ? "page" : undefined}
      >
        <BookOpen size={15} aria-hidden="true" />
        <span>{t("skillsTab")}</span>
      </Link>
    </nav>
  );
}
