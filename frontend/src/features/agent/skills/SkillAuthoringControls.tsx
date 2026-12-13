import { useContext, useLayoutEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { generateUUID } from "@/shared/utils/id";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { AgentSessionContext } from "../agentSessionContext";
import { draftSchema, useSkillAuthoring } from "./skillAuthoring";
import type { SkillDraft } from "@/shared/types/domain";
import { useSessionKey } from "./useSkillQueries";

type Form = Omit<SkillDraft, "revision"> & { enabled: boolean };
function snapshot({ name, description, instructions }: Form) {
  return { name, description, instructions, revision: generateUUID() };
}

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
  const session = useSessionKey();
  const agent = useContext(AgentSessionContext);
  const enabled = useSettingsStore((state) => state.agent.showFloatingBubble);
  const { attach, detach, context, sentRevision, applied } =
    useSkillAuthoring();
  const [change, setChange] = useState<{ before: Form; after: Form }>();
  const messages = agent?.chat.messages;
  const proposal = messages?.at(-1);
  const draft = proposal?.sender === "bot" ? proposal.skillDraft : undefined;
  useLayoutEffect(() => () => detach(), [session, enabled, detach]);
  useLayoutEffect(() => {
    if (useSkillAuthoring.getState().context)
      useSkillAuthoring.setState({ context: snapshot(form) });
  }, [form, busy]);
  useLayoutEffect(() => {
    useSkillAuthoring.setState({
      onProposal: (draft) => {
        if (
          busy ||
          !draft?.revision ||
          draft.revision !== useSkillAuthoring.getState().context?.revision
        )
          return;
        const parsed = draftSchema.safeParse(draft).data;
        if (!parsed) return;
        const { name, description, instructions } = parsed;
        const after = { ...form, name, description, instructions };
        useSkillAuthoring.setState({
          context: snapshot(after),
          applied: draft.revision,
        });
        setChange({ before: form, after });
        onChange(after);
      },
    });
    return () => useSkillAuthoring.setState({ onProposal: undefined });
  }, [form, onChange, busy]);
  if (!enabled || !agent) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <button
        type="button"
        disabled={busy}
        onClick={() => attach(snapshot(form))}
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
              useSkillAuthoring.setState({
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
