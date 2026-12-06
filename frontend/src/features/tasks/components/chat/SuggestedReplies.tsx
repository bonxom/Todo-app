import { ArrowUpRight } from "lucide-react";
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

const SUGGESTED_REPLY_GLASS_CLASS =
  "task-proposal-glass-btn ui-focus-ring group relative inline-flex min-h-[44px] min-w-[44px] max-w-full cursor-pointer items-center gap-2 overflow-hidden rounded-[22px] border border-[color-mix(in_srgb,var(--v2-glass-border,color-mix(in_srgb,var(--color-text,#1f2328)_12%,transparent))_55%,var(--v2-border,var(--color-line,#d9dee5)))] bg-[linear-gradient(145deg,color-mix(in_srgb,var(--v2-glass-fill,var(--color-surface,#ffffff))_86%,transparent),color-mix(in_srgb,var(--v2-shell-fill,var(--color-surface-muted,#f1f3f5))_70%,transparent))] px-4 py-2 text-left text-[0.8125rem] font-medium leading-[1.4] text-[var(--v2-ink,var(--color-text,#1f2328))] shadow-[inset_0_1px_0_var(--v2-glass-border,color-mix(in_srgb,var(--color-surface,#ffffff)_78%,var(--color-line,#d9dee5))),inset_0_-1px_0_color-mix(in_srgb,var(--v2-border,var(--color-line,#d9dee5))_65%,transparent),0_4px_14px_-6px_rgb(16_45_55_/_18%),0_1px_2px_rgb(16_45_55_/_6%)] backdrop-blur-[14px] backdrop-saturate-150 transition-[background,border-color,box-shadow,transform,opacity] duration-150 hover:border-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_44%,var(--v2-border,var(--color-line,#d9dee5)))] hover:bg-[linear-gradient(145deg,color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_10%,var(--v2-glass-fill,var(--color-surface,#ffffff))),color-mix(in_srgb,var(--v2-shell-fill,var(--color-surface-muted,#f1f3f5))_80%,transparent))] hover:shadow-[inset_0_1px_0_var(--v2-glass-border,var(--color-surface,#ffffff)),0_8px_20px_-8px_color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_42%,transparent)] active:translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:translate-y-0 motion-reduce:transition-none motion-reduce:active:translate-y-0 [@media(prefers-reduced-transparency:reduce)]:[background:var(--v2-surface-solid,var(--color-surface,#ffffff))]";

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
      className="mt-2.5 flex flex-wrap items-start gap-2"
    >
      {replies.map((reply, index) => (
        <button
          key={`${index}:${reply.text}`}
          type="button"
          disabled={disabled}
          aria-describedby={hasReason ? reasonId : undefined}
          onClick={() => void onSelect(reply.text)}
          className={SUGGESTED_REPLY_GLASS_CLASS}
        >
          <span className="min-w-0 whitespace-normal break-words">
            {reply.text}
          </span>
          <ArrowUpRight
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-[var(--v2-accent,var(--color-accent,#456b8c))] opacity-75 transition-transform duration-150 group-hover:translate-x-[1px] group-hover:-translate-y-[1px] group-hover:opacity-100 group-disabled:translate-x-0 group-disabled:translate-y-0 group-disabled:opacity-50 motion-reduce:transition-none"
          />
        </button>
      ))}
      {hasReason ? (
        <p
          id={reasonId}
          className="basis-full text-[12px] leading-[1.4] text-[var(--v2-muted,var(--color-text-muted,#667085))]"
        >
          {disabledReason}
        </p>
      ) : null}
    </div>
  );
}
