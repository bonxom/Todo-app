import { useId } from "react";
import { useTranslation } from "react-i18next";

export interface SuggestedReplyOption {
  text: string;
}

interface SuggestedRepliesProps {
  replies: SuggestedReplyOption[];
  disabled: boolean;
  disabledReason?: string;
  onSelect: (text: string) => void | Promise<void>;
}

export default function SuggestedReplies({
  replies,
  disabled,
  disabledReason,
  onSelect,
}: SuggestedRepliesProps) {
  const { t } = useTranslation("agent");
  const reasonId = useId();
  const hasReason = Boolean(disabled && disabledReason);

  if (!replies.length) return null;

  return (
    <div
      role="group"
      aria-label={t("suggestedRepliesGroupLabel")}
      className="mt-2 flex flex-wrap gap-2"
    >
      {replies.map((reply, index) => (
        <button
          key={`${index}:${reply.text}`}
          type="button"
          disabled={disabled}
          aria-describedby={hasReason ? reasonId : undefined}
          onClick={() => void onSelect(reply.text)}
          className="min-h-[44px] min-w-[44px] rounded-xl border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-surface-solid,var(--color-surface))] px-3.5 py-2 text-left text-[13px] leading-[1.4] whitespace-normal break-words text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-hover,var(--color-accent-soft))] disabled:cursor-not-allowed disabled:opacity-55 ui-focus-ring cursor-pointer"
        >
          {reply.text}
        </button>
      ))}
      {hasReason ? (
        <p
          id={reasonId}
          className="basis-full text-[12px] leading-[1.4] text-[var(--color-text-muted)]"
        >
          {disabledReason}
        </p>
      ) : null}
    </div>
  );
}
