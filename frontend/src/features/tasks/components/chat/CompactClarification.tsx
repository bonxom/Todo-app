import { useId } from "react";
import { useTranslation } from "react-i18next";
import type {
  AgentInteraction,
  InteractionAnswer,
} from "@/shared/types/domain";

interface CompactClarificationProps {
  interaction: AgentInteraction;
  disabled?: boolean;
  onAnswer?: (value: InteractionAnswer) => void;
  onReplyToQuestion?: () => void;
}

export default function CompactClarification({
  interaction,
  disabled = false,
  onAnswer,
  onReplyToQuestion,
}: CompactClarificationProps) {
  const { t } = useTranslation("agent");
  const questionId = useId();
  const baseOptionId = useId();
  const options = interaction.options ?? [];
  const showCustomReply = Boolean(
    interaction.allowCustomAnswer &&
    interaction.kind === "clarification" &&
    onReplyToQuestion,
  );

  return (
    <div className="space-y-2.5">
      <p
        id={questionId}
        className="m-0 leading-relaxed wrap-anywhere text-[var(--color-text)]"
      >
        {interaction.question}
      </p>

      {interaction.details && interaction.details.length > 0 && (
        <dl className="space-y-1 rounded-lg bg-[var(--color-surface-muted)] p-2.5 text-xs">
          {interaction.details.map((detail, index) => (
            <div key={index} className="flex flex-wrap gap-x-2 gap-y-0.5">
              <dt className="font-medium text-[var(--color-text-muted)]">
                {detail.label}:
              </dt>
              <dd className="min-w-0 wrap-anywhere text-[var(--color-text)]">
                {detail.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <div
        role="group"
        aria-labelledby={questionId}
        className="flex flex-wrap gap-2"
      >
        {options.map((option, index) => {
          const labelId = `${baseOptionId}-label-${index}`;
          const descriptionId = `${baseOptionId}-desc-${index}`;
          return (
            <button
              key={option.id}
              type="button"
              disabled={disabled}
              aria-labelledby={labelId}
              aria-describedby={option.description ? descriptionId : undefined}
              onClick={() => onAnswer?.({ optionId: option.id })}
              className="min-h-[44px] min-w-[44px] rounded-xl border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-surface-solid,var(--color-surface))] px-3.5 py-2 text-left text-[13px] leading-[1.4] whitespace-normal break-words text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-hover,var(--color-accent-soft))] disabled:cursor-not-allowed disabled:opacity-55 ui-focus-ring cursor-pointer"
            >
              <span id={labelId} className="block font-medium">
                {option.label}
              </span>
              {option.description && (
                <span
                  id={descriptionId}
                  className="mt-0.5 block text-[12px] leading-[1.35] font-normal text-[var(--color-text-muted)]"
                >
                  {option.description}
                </span>
              )}
            </button>
          );
        })}

        {showCustomReply && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onReplyToQuestion?.()}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-dashed border-[var(--v2-border,var(--color-line))] bg-transparent px-3.5 py-2 text-left text-[13px] leading-[1.4] font-medium whitespace-normal break-words text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover,var(--color-surface-muted))] hover:text-[var(--color-text)] disabled:cursor-not-allowed disabled:opacity-55 ui-focus-ring cursor-pointer"
          >
            {t("replyToQuestion")}
          </button>
        )}
      </div>
    </div>
  );
}
