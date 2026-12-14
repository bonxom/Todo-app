import { useQuery } from "@tanstack/react-query";
import { readDraft, type DraftRef } from "@/shared/services/agentDraftService";
import { currentSessionKey } from "./useSkillQueries";
import { stageCopy } from "./draftCopy";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { usePageContext } from "../pageContext";
import { draftSchema } from "./skillAuthoring";
import { useSessionKey } from "./useSkillQueries";

export default function SkillDraftCard({
  draft,
  reference,
}: {
  draft: unknown;
  reference?: DraftRef;
}) {
  const { t } = useTranslation("v2");
  const navigate = useNavigate();
  const session = useSessionKey();

  const applied = usePageContext((state) => state.applied);
  const inline = draftSchema.safeParse(draft).data;
  const query = useQuery({
    queryKey: ["draft", session, reference?.draftId, reference?.draftRevision],
    enabled: false,
    retry: false,
    queryFn: ({ signal }) => readDraft(reference!, signal),
  });
  const skill = inline ?? draftSchema.safeParse(query.data?.form).data;
  const open = async () => {
    const result = reference ? await query.refetch() : undefined;
    if (result?.isError) return;
    const copy = reference ? result?.data?.form : skill;
    if (copy && currentSessionKey() === session)
      navigate("/v2/agents/skills/new", {
        state: { copyKey: stageCopy(copy), session },
      });
  };
  if (query.isError || !skill)
    return reference ? (
      <p role="status">
        {t("draftUnavailable")}{" "}
        <button
          className="underline"
          disabled={query.isFetching}
          onClick={() => query.refetch()}
        >
          {t("retry")}
        </button>
      </p>
    ) : null;
  if (skill.revision && applied === skill.revision)
    return (
      <p className="my-2 text-sm font-semibold">{t("appliedSkillDraft")}</p>
    );
  return (
    <div className="my-2 min-w-0 rounded-2xl border border-current/15 p-3 text-sm">
      {skill.expiresAt && (
        <p>
          {t("draftExpires")} {new Date(skill.expiresAt).toLocaleDateString()}
        </p>
      )}
      <details>
        <summary className="cursor-pointer font-semibold">{skill.name}</summary>
        <p>{skill.description}</p>
        <div className="max-h-60 overflow-auto whitespace-pre-wrap break-words">
          {skill.instructions}
        </div>
      </details>
      <button
        type="button"
        className="mt-2 inline-flex min-h-11 items-center underline"
        disabled={query.isFetching}
        onClick={open}
      >
        {t(query.isFetching ? "draftLoading" : "openSkillDraft")}
      </button>
    </div>
  );
}
