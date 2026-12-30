import { useTranslation } from "react-i18next";
import { BarChart3, BookOpen, CalendarDays, Layers3 } from "lucide-react";
import { useTheme } from "@/shared/theme/theme";
import Glass3DCard from "./Glass3DCard";

interface A2uiSkillsBentoProps {
  paused?: boolean;
}

export default function A2uiSkillsBento({
  paused = false,
}: A2uiSkillsBentoProps) {
  const { t } = useTranslation("account");
  const { theme } = useTheme();
  const mode = theme === "dark" ? "dark" : "light";

  return (
    <section
      id="a2ui-skills"
      className="landing-v2-container scroll-mt-24 py-8 md:py-20"
      aria-labelledby="bento-heading"
    >
      <div
        className="mb-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between"
        data-reveal="left"
      >
        <div className="max-w-2xl">
          <p className="landing-v2-eyebrow mb-3">
            <span className="landing-v2-dot" aria-hidden="true" />
            {t("landingV2.bento.eyebrow")}
          </p>
          <h2
            id="bento-heading"
            className="text-[clamp(1.85rem,3.4vw,2.85rem)] font-semibold leading-[1.12] tracking-[-0.03em] text-[var(--lv2-ink)]"
          >
            {t("landingV2.bento.title")}{" "}
            <span className="font-normal text-[var(--lv2-muted)]">
              {t("landingV2.bento.titleMuted")}
            </span>
          </h2>
        </div>
        <p className="max-w-md text-[0.95rem] leading-[1.68] text-[var(--lv2-muted)]">
          {t("landingV2.bento.subtitle")}
        </p>
      </div>

      {/* Asymmetric 12-Col Liquid Glass 3D Bento */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 max-sm:flex max-sm:snap-x max-sm:snap-mandatory max-sm:overflow-x-auto max-sm:pb-4 max-sm:[&>*]:w-[88%] max-sm:[&>*]:shrink-0 max-sm:[&>*]:snap-start">
        {/* Card 1 (7 cols): A2UI Task Proposals & Interactive Inline Forms — Dual Layered 3D Stack */}
        <Glass3DCard
          className="lg:col-span-7"
          innerClassName="flex h-full flex-col justify-between p-6 sm:p-7"
          maxTilt={5}
          paused={paused}
          data-reveal="left"
        >
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-accent-soft)] px-3 py-1 text-[0.75rem] font-semibold text-[var(--lv2-accent)]">
              <Layers3 size={13} aria-hidden="true" />
              {t("landingV2.bento.a2ui.badge")}
            </span>
            <h3 className="mt-3.5 text-[1.35rem] font-semibold leading-[1.22] tracking-[-0.02em] text-[var(--lv2-ink)]">
              {t("landingV2.bento.a2ui.title")}
            </h3>
            <p className="mt-2 max-w-xl text-[0.92rem] leading-[1.65] text-[var(--lv2-muted)]">
              {t("landingV2.bento.a2ui.description")}
            </p>
          </div>

          {/* 3D Layered Dual A2UI Real Captures */}
          <div className="relative mt-6 pt-2 [transform-style:preserve-3d]">
            <div className="w-[88%] overflow-hidden rounded-[16px] border border-[var(--lv2-glass-border)] bg-[var(--lv2-surface-solid)] shadow-[0_18px_40px_-20px_rgba(9,35,68,0.42)] transition-transform duration-500 group-hover:[transform:translateZ(18px)_translateY(-4px)]">
              <img
                src={`/landing-v2/a2ui-proposal-${mode}.webp`}
                alt={t("landingV2.bento.a2ui.altPrimary")}
                loading="lazy"
                decoding="async"
                className="block aspect-[16/10] w-full object-cover object-top"
              />
            </div>
            <div className="relative z-10 -mt-[24%] ml-auto w-[58%] overflow-hidden rounded-[14px] border border-[var(--lv2-glass-border)] bg-[var(--lv2-surface-solid)] shadow-[0_26px_56px_-18px_rgba(8,32,64,0.52)] transition-transform duration-500 group-hover:[transform:translateZ(36px)_translateX(-4px)]">
              <img
                src={`/landing-v2/a2ui-interactive-${mode}.webp`}
                alt={t("landingV2.bento.a2ui.altSecondary")}
                loading="lazy"
                decoding="async"
                className="block aspect-[16/10] w-full object-cover object-bottom"
              />
            </div>
          </div>
        </Glass3DCard>

        {/* Card 2 (5 cols): Personal Skills System & Markdown Editor */}
        <Glass3DCard
          className="lg:col-span-5"
          innerClassName="flex h-full flex-col justify-between p-6 sm:p-7"
          maxTilt={5.5}
          paused={paused}
          data-reveal="right"
        >
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-accent-soft)] px-3 py-1 text-[0.75rem] font-semibold text-[var(--lv2-accent)]">
              <BookOpen size={13} aria-hidden="true" />
              {t("landingV2.bento.skills.badge")}
            </span>
            <h3 className="mt-3.5 text-[1.35rem] font-semibold leading-[1.22] tracking-[-0.02em] text-[var(--lv2-ink)]">
              {t("landingV2.bento.skills.title")}
            </h3>
            <p className="mt-2 text-[0.92rem] leading-[1.65] text-[var(--lv2-muted)]">
              {t("landingV2.bento.skills.description")}
            </p>
          </div>

          <div className="relative mt-6 space-y-3 [transform-style:preserve-3d]">
            <div className="overflow-hidden rounded-[15px] border border-[var(--lv2-glass-border)] bg-[var(--lv2-surface-solid)] shadow-[0_18px_38px_-18px_rgba(8,34,66,0.4)] transition-transform duration-500 group-hover:[transform:translateZ(24px)]">
              <img
                src={`/landing-v2/skill-editor-${mode}.webp`}
                alt={t("landingV2.bento.skills.altPrimary")}
                loading="lazy"
                decoding="async"
                className="block aspect-[16/10] w-full object-cover object-top"
              />
            </div>
            <div className="overflow-hidden rounded-[14px] border border-[var(--lv2-border)] bg-[var(--lv2-surface-solid)] opacity-95 shadow-[0_12px_28px_-16px_rgba(8,34,66,0.3)]">
              <img
                src={`/landing-v2/skills-${mode}.webp`}
                alt={t("landingV2.bento.skills.altSecondary")}
                loading="lazy"
                decoding="async"
                className="block aspect-[16/7] w-full object-cover object-top"
              />
            </div>
          </div>
        </Glass3DCard>

        {/* Card 3 (6 cols): Calendar Week Detail Timeline */}
        <Glass3DCard
          className="lg:col-span-6"
          innerClassName="flex h-full flex-col justify-between p-6 sm:p-7"
          maxTilt={5}
          paused={paused}
          data-reveal="left"
        >
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-accent-soft)] px-3 py-1 text-[0.75rem] font-semibold text-[var(--lv2-accent)]">
              <CalendarDays size={13} aria-hidden="true" />
              {t("landingV2.bento.calendar.badge")}
            </span>
            <h3 className="mt-3.5 text-[1.28rem] font-semibold leading-[1.22] tracking-[-0.02em] text-[var(--lv2-ink)]">
              {t("landingV2.bento.calendar.title")}
            </h3>
            <p className="mt-2 text-[0.91rem] leading-[1.65] text-[var(--lv2-muted)]">
              {t("landingV2.bento.calendar.description")}
            </p>
          </div>
          <div className="mt-5 overflow-hidden rounded-[16px] border border-[var(--lv2-glass-border)] bg-[var(--lv2-surface-solid)] shadow-[0_18px_38px_-18px_rgba(8,34,66,0.38)] transition-transform duration-500 group-hover:[transform:translateZ(20px)]">
            <img
              src={`/landing-v2/calendar-${mode}.webp`}
              alt={t("landingV2.bento.calendar.alt")}
              loading="lazy"
              decoding="async"
              className="block aspect-[16/10] w-full object-cover object-top"
            />
          </div>
        </Glass3DCard>

        {/* Card 4 (6 cols): 365-Day Velocity & Consistency */}
        <Glass3DCard
          className="lg:col-span-6"
          innerClassName="flex h-full flex-col justify-between p-6 sm:p-7"
          maxTilt={5}
          paused={paused}
          data-reveal="right"
        >
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-accent-soft)] px-3 py-1 text-[0.75rem] font-semibold text-[var(--lv2-accent)]">
              <BarChart3 size={13} aria-hidden="true" />
              {t("landingV2.bento.analytics.badge")}
            </span>
            <h3 className="mt-3.5 text-[1.28rem] font-semibold leading-[1.22] tracking-[-0.02em] text-[var(--lv2-ink)]">
              {t("landingV2.bento.analytics.title")}
            </h3>
            <p className="mt-2 text-[0.91rem] leading-[1.65] text-[var(--lv2-muted)]">
              {t("landingV2.bento.analytics.description")}
            </p>
          </div>
          <div className="mt-5 overflow-hidden rounded-[16px] border border-[var(--lv2-glass-border)] bg-[var(--lv2-surface-solid)] shadow-[0_18px_38px_-18px_rgba(8,34,66,0.38)] transition-transform duration-500 group-hover:[transform:translateZ(20px)]">
            <img
              src={`/landing-v2/statistics-${mode}.webp`}
              alt={t("landingV2.bento.analytics.alt")}
              loading="lazy"
              decoding="async"
              className="block aspect-[16/10] w-full object-cover object-top"
            />
          </div>
        </Glass3DCard>
      </div>
    </section>
  );
}
