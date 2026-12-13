import { useLocation, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { usePageContext } from "../pageContext";
import { draftSchema } from "./skillAuthoring";
import { useSessionKey } from "./useSkillQueries";

export default function SkillDraftCard({ draft }: { draft: unknown }) {
  const { t } = useTranslation("v2");
  const session = useSessionKey();
  const { pathname } = useLocation();
  const applied = usePageContext((state) => state.applied);
  const skill = draftSchema.safeParse(draft).data;
  if (!skill) return null;
  if (skill.revision && applied === skill.revision)
    return (
      <p className="my-2 text-sm font-semibold">{t("appliedSkillDraft")}</p>
    );
  return (
    <div className="my-2 min-w-0 rounded-2xl border border-current/15 p-3 text-sm">
      <details>
        <summary className="cursor-pointer font-semibold">{skill.name}</summary>
        <p>{skill.description}</p>
        <div className="max-h-60 overflow-auto whitespace-pre-wrap break-words">
          {skill.instructions}
        </div>
      </details>
      {!/^\/v2\/agents\/skills\/new\/?$/.test(pathname) && (
        <Link
          className="mt-2 inline-flex min-h-11 items-center underline"
          to="/v2/agents/skills/new"
          state={{ skillDraft: skill, session }}
        >
          {t("openSkillDraft")}
        </Link>
      )}
    </div>
  );
}
