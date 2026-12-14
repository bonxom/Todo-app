import {
  openDraftConversation,
  type EditorDraft,
} from "@/shared/services/agentDraftService";
import { useContext, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { usePageBinding, usePageContext } from "../pageContext";

import { AgentSessionContext } from "../agentSessionContext";
import { draftSchema } from "./skillAuthoring";
import type { SkillDraft } from "@/shared/types/domain";

type Form = Omit<SkillDraft, "revision"> & { enabled: boolean };
export default function SkillAuthoringControls({
  form,
  editor,
  onChange,
  busy,
}: {
  editor: EditorDraft;
  form: Form;
  onChange: (form: Form) => void;
  busy: boolean;
}) {
  const inFlight = useRef(false);
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState(false);
  const { t, i18n } = useTranslation("v2");
  const agent = useContext(AgentSessionContext);
  const { context, sentRevision, applied } = usePageContext();
  const [change, setChange] = useState<{ before: Form; after: Form }>();
  const draft = agent?.chat.messages?.at(-1)?.skillDraft;
  const { available, attach } = usePageBinding({
    key: "skill",
    draft: editor,
    enabled: form.enabled,
    label: form.name.trim() || t("newSkillDraft"),
    offer: t("attachSkill"),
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
      if (
        !parsed.draftId ||
        parsed.draftId !== editor.ref?.draftId ||
        !parsed.draftRevision
      )
        return;
      const { name, description, instructions, revision } = parsed;
      return {
        revision,
        apply: () => {
          const after = { ...form, name, description, instructions };
          if (parsed.draftId && parsed.draftRevision)
            editor.adopt(
              { draftId: parsed.draftId, draftRevision: parsed.draftRevision },
              after,
            );
          setChange({ before: form, after });
          onChange(after);
        },
      };
    },
  });
  if (!available) return null;
  const startDraft = async () => {
    if (!agent || busy || agent.chat.locked || inFlight.current) return;
    inFlight.current = true;
    setStarting(true);
    setFailed(false);
    attach();
    const key = usePageContext.getState().source?.key;
    const current = () => {
      const { source, context } = usePageContext.getState();
      return (
        source?.key === key &&
        source?.draft === editor &&
        !source.busy &&
        context?.kind === "skill"
      );
    };
    try {
      await agent.chat.openConversation(async () => {
        if (!current()) return;
        const ref = await editor.flush(form);
        if (!current()) return;
        const id = await openDraftConversation(
          ref,
          i18n.language.startsWith("vi") ? "vi" : "en",
        );
        return current() ? id : undefined;
      });
    } catch {
      if (current()) setFailed(true);
    } finally {
      inFlight.current = false;
      setStarting(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 text-sm">
      <button
        type="button"
        disabled={busy || starting || agent?.chat.locked}
        onClick={startDraft}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--v2-border)] bg-[var(--v2-input-fill)] font-semibold text-[var(--v2-accent)] hover:underline"
      >
        <Sparkles size={16} />
        {t("draftWithAI")}
      </button>
      {failed && <span role="alert">{t("openDraftError")}</span>}
      <span className="text-xs text-[var(--v2-muted)]">
        {t("attachSkillHint")}
      </span>
      {context &&
        draft?.revision &&
        draft.revision === sentRevision &&
        draft.revision !== context.revision &&
        draft.revision !== applied && (
          <div className="text-xs">
            <span>{t("staleSkillDraft")}</span>
            {draft.draftId === editor.ref?.draftId && draft.draftRevision && (
              <details className="my-2">
                <summary>{t("reviewSkillChanges")}</summary>
                <div className="whitespace-pre-wrap break-words">
                  <del>
                    {form.name} · {form.description} · {form.instructions}
                  </del>
                  <br />
                  <ins>
                    {draft.name} · {draft.description} · {draft.instructions}
                  </ins>
                </div>
                {["keepLocal", "replaceLocal"].map((choice) => (
                  <button
                    type="button"
                    className="v2-btn"
                    key={choice}
                    disabled={busy}
                    onClick={() => {
                      const after = {
                        name: draft.name,
                        description: draft.description,
                        instructions: draft.instructions,
                        enabled: draft.enabled ?? form.enabled,
                      };
                      editor.adopt(
                        {
                          draftId: draft.draftId!,
                          draftRevision: draft.draftRevision!,
                        },
                        after,
                      );
                      usePageContext.setState({ sentRevision: undefined });
                      if (choice === "replaceLocal") {
                        setChange({ before: form, after });
                        onChange(after);
                      }
                    }}
                  >
                    {t(choice)}
                  </button>
                ))}
              </details>
            )}
          </div>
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
