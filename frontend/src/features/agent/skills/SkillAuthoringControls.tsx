import { useContext, useState } from "react";
import { Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { usePageBinding, usePageContext } from "../pageContext";

import { AgentSessionContext } from "../agentSessionContext";
import { draftSchema } from "./skillAuthoring";
import type { SkillDraft } from "@/shared/types/domain";

type Form = Omit<SkillDraft, "revision"> & { enabled: boolean };
export default function SkillAuthoringControls({
  form,
  onChange,
  busy,
}: {
  form: Form;
  onChange: (form: Form) => void;
  busy: boolean;
}) {
  const { t } = useTranslation("v2");
  const agent = useContext(AgentSessionContext);
  const { context, sentRevision, applied } = usePageContext();
  const [change, setChange] = useState<{ before: Form; after: Form }>();
  const draft = agent?.chat.messages?.at(-1)?.skillDraft;
  const { available, attach } = usePageBinding({
    key: "skill",
    label: form.name.trim() || t("newSkillDraft"),
    removeLabel: t("detachSkill"),
    returnLabel: t("backToDraft"),
    busy,
    data: {
      kind: "skill",
      name: form.name,
      description: form.description,
      instructions: form.instructions,
    },
    proposal(message) {
      const parsed = draftSchema.safeParse(message.skillDraft).data;
      if (!parsed?.revision) return;
      const { name, description, instructions, revision } = parsed;
      return {
        revision,
        apply: () => {
          const after = { ...form, name, description, instructions };
          setChange({ before: form, after });
          onChange(after);
        },
      };
    },
  });
  if (!available) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <button
        type="button"
        disabled={busy}
        onClick={attach}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--v2-border)] bg-[var(--v2-input-fill)] font-semibold text-[var(--v2-accent)] hover:underline"
      >
        <Sparkles size={16} />
        {t("draftWithAI")}
      </button>
      <span className="text-xs text-[var(--v2-muted)]">
        {t("attachSkillHint")}
      </span>
      {context &&
        draft?.revision &&
        draft.revision === sentRevision &&
        draft.revision !== context.revision &&
        draft.revision !== applied && (
          <span className="text-xs">{t("staleSkillDraft")}</span>
        )}
      {change?.after === form && (
        <div className="rounded-xl border border-[var(--v2-border)] p-3">
          <details>
            <summary className="cursor-pointer font-semibold">
              {t("reviewSkillChanges")}
            </summary>
            {(["name", "description", "instructions"] as const).map(
              (key) =>
                change.before[key] !== form[key] && (
                  <div
                    className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap break-words"
                    key={key}
                  >
                    <strong>
                      {t(
                        (
                          {
                            name: "skillName",
                            description: "skillDescription",
                            instructions: "skillInstructions",
                          } as const
                        )[key],
                      )}
                    </strong>
                    <div className="mt-1 text-[var(--v2-muted)]">
                      {t("beforeSkill")} · <del>{change.before[key]}</del>
                    </div>
                    <div className="mt-1">
                      {t("afterSkill")} · <ins>{form[key]}</ins>
                    </div>
                  </div>
                ),
            )}
          </details>
          <button
            type="button"
            className="min-h-11 underline"
            disabled={busy}
            onClick={() => {
              setChange(undefined);
              usePageContext.setState({
                applied: undefined,
                sentRevision: undefined,
              });
              onChange(change.before);
            }}
          >
            {t("undoSkillAI")}
          </button>
        </div>
      )}
    </div>
  );
}
