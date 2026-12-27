import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronDown, Loader2, Sparkles } from "lucide-react";
import { readDraft, type DraftRef } from "@/shared/services/agentDraftService";
import { currentSessionKey, useSessionKey } from "./useSkillQueries";
import { stageCopy } from "./draftCopy";
import { usePageContext } from "../pageContext";
import { draftSchema } from "./skillAuthoring";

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
  const [expanded, setExpanded] = useState(false);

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
      <p
        role="status"
        className="my-2 text-xs text-[var(--v2-muted,var(--color-text-muted))]"
      >
        {t("draftUnavailable")}{" "}
        <button
          type="button"
          className="ui-focus-ring cursor-pointer font-medium text-[var(--v2-accent,var(--color-accent-strong))]! underline"
          disabled={query.isFetching}
          onClick={() => query.refetch()}
        >
          {t("retry")}
        </button>
      </p>
    ) : null;
  if (skill.revision && applied === skill.revision)
    return (
      <p className="my-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--color-success)]/30 bg-[var(--color-success-soft)] px-3 py-1 text-xs font-semibold text-[var(--color-success)]">
        {t("appliedSkillDraft")}
      </p>
    );

  const hasPreviewContent = Boolean(
    skill.instructions?.trim() || skill.description?.trim(),
  );

  return (
    <div className="my-2.5 w-full max-w-[640px] min-w-0 overflow-hidden rounded-2xl border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-input-fill,var(--color-surface))] text-[var(--v2-ink,var(--color-text))] shadow-[var(--v2-shadow-sm,var(--shadow-xs))] backdrop-blur-md [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none">
      <div className="flex flex-col gap-2.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-[34px] shrink-0 place-items-center rounded-[11px] bg-[var(--color-accent-soft)] text-[var(--v2-accent,var(--color-accent))]"
          >
            <Sparkles className="size-4" />
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="truncate text-sm font-semibold">
                {skill.name}
              </span>
              {skill.expiresAt && (
                <span className="shrink-0 text-[11px] text-[var(--v2-muted,var(--color-text-muted))]">
                  · {t("draftExpires")}{" "}
                  {new Date(skill.expiresAt).toLocaleDateString()}
                </span>
              )}
            </div>
            {skill.description && (
              <p className="m-0 mt-0.5 truncate text-xs text-[var(--v2-muted,var(--color-text-muted))]">
                {skill.description}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-1.5 sm:ml-auto">
          {hasPreviewContent && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
              className="ui-focus-ring inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-[10px] border border-[var(--v2-border,var(--color-line))] bg-transparent px-2.5 py-1.5 text-xs font-semibold text-[var(--v2-ink,var(--color-text))]! transition-colors hover:bg-[var(--v2-shell-fill,var(--color-surface-muted))]"
            >
              <ChevronDown
                className={`size-3.5 transition-transform duration-150 ${expanded ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
              <span>
                {t(expanded ? "hideSkillDraft" : "previewSkillDraft")}
              </span>
            </button>
          )}
          <button
            type="button"
            disabled={query.isFetching}
            onClick={open}
            className="ui-focus-ring inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-[11px] bg-[var(--v2-accent,var(--color-accent))] px-3.5 py-1.5 text-xs font-semibold text-[var(--v2-accent-ink,#ffffff)]! shadow-[var(--v2-shadow-sm,var(--shadow-xs))] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-65"
          >
            {query.isFetching && (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            )}
            <span>
              {t(query.isFetching ? "draftLoading" : "openSkillDraft")}
            </span>
          </button>
        </div>
      </div>

      {expanded && hasPreviewContent && (
        <div className="border-t border-[var(--v2-border,var(--color-line))] bg-[var(--v2-canvas,var(--color-canvas))]/55 px-3.5 py-3">
          {skill.description && (
            <p className="m-0 mb-2 text-xs font-medium text-[var(--v2-muted,var(--color-text-muted))]">
              {skill.description}
            </p>
          )}
          {skill.instructions && (
            <div className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-surface-solid,var(--color-surface))] p-3 text-xs leading-relaxed">
              {skill.instructions}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
