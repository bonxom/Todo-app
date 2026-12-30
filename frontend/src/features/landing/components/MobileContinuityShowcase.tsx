import { useTranslation } from "react-i18next";
import { Palette, Smartphone, Sparkles } from "lucide-react";
import { V2_PALETTES } from "@/shared/theme/v2Palettes";
import { useTheme } from "@/shared/theme/theme";
import { usePointerTilt } from "../hooks/usePointerTilt";

interface MobileContinuityShowcaseProps {
  paused?: boolean;
}

export default function MobileContinuityShowcase({
  paused = false,
}: MobileContinuityShowcaseProps) {
  const { t } = useTranslation("account");
  const { t: tV2 } = useTranslation("v2");
  const { theme } = useTheme();
  const stageTilt = usePointerTilt({
    maxTilt: 6,
    maxShift: 12,
    disabled: paused,
  });

  const points = [
    {
      icon: Smartphone,
      title: t("landingV2.mobile.points.navTitle"),
      desc: t("landingV2.mobile.points.navDesc"),
    },
    {
      icon: Sparkles,
      title: t("landingV2.mobile.points.chatTitle"),
      desc: t("landingV2.mobile.points.chatDesc"),
    },
    {
      icon: Palette,
      title: t("landingV2.mobile.points.paletteTitle"),
      desc: t("landingV2.mobile.points.paletteDesc"),
    },
  ];

  return (
    <section
      id="mobile"
      className="landing-v2-container scroll-mt-24 py-8 md:py-20"
      aria-labelledby="mobile-heading"
    >
      <div className="landing-v2-glass relative overflow-hidden rounded-[32px] p-6 sm:p-10 lg:p-12">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
          {/* Copy & V2 Palette Swatches */}
          <div className="lg:col-span-6" data-reveal="left">
            <p className="landing-v2-eyebrow mb-3">
              <span className="landing-v2-dot" aria-hidden="true" />
              {t("landingV2.mobile.eyebrow")}
            </p>
            <h2
              id="mobile-heading"
              className="text-[clamp(1.85rem,3.2vw,2.65rem)] font-semibold leading-[1.13] tracking-[-0.03em] text-[var(--lv2-ink)]"
            >
              {t("landingV2.mobile.title")}{" "}
              <span className="font-normal text-[var(--lv2-muted)]">
                {t("landingV2.mobile.titleMuted")}
              </span>
            </h2>
            <p className="mt-4 max-w-lg text-[0.95rem] leading-[1.68] text-[var(--lv2-muted)]">
              {t("landingV2.mobile.subtitle")}
            </p>

            <div className="mt-7 space-y-4">
              {points.map((point) => {
                const Icon = point.icon;
                return (
                  <div key={point.title} className="flex items-start gap-3.5">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] border border-[var(--lv2-glass-border)] bg-[var(--lv2-accent-soft)] text-[var(--lv2-accent)]">
                      <Icon size={18} aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-[0.96rem] font-semibold text-[var(--lv2-ink)]">
                        {point.title}
                      </h3>
                      <p className="mt-0.5 text-[0.87rem] leading-[1.6] text-[var(--lv2-muted)]">
                        {point.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 4 Curated V2 Palettes Preview Strip */}
            <div className="mt-8 border-t border-[var(--lv2-border)] pt-5">
              <p className="mb-3 text-[0.76rem] font-semibold uppercase tracking-[0.12em] text-[var(--lv2-muted)]">
                {t("landingV2.mobile.palettesLabel")}
              </p>
              <div className="flex flex-wrap gap-2">
                {V2_PALETTES.map((pal) => {
                  const swatch =
                    theme === "dark" ? pal.preview.dark : pal.preview.light;
                  const isOcean = pal.id === "ocean";
                  return (
                    <span
                      key={pal.id}
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[0.78rem] font-semibold ${
                        isOcean
                          ? "border-[var(--lv2-accent)] bg-[var(--lv2-accent-soft)] text-[var(--lv2-accent)]"
                          : "border-[var(--lv2-border)] bg-[var(--lv2-surface-solid)] text-[var(--lv2-ink)]"
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-white/60 shadow-xs"
                        style={{
                          background: `linear-gradient(135deg, ${swatch.accent}, ${swatch.accentSoft})`,
                        }}
                        aria-hidden="true"
                      />
                      {tV2(pal.labelKey)}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3D Sculptural Dual-Device Real Mobile Stage */}
          <div
            className="landing-v2-3d-shell relative flex min-h-[380px] items-center justify-center py-4 [perspective:1400px] sm:min-h-[460px] lg:col-span-6"
            data-reveal="right"
            {...stageTilt}
          >
            <div className="landing-v2-phone-stage relative flex items-center justify-center [transform-style:preserve-3d]">
              {/* Left Phone: Mobile Ocean Light Dashboard */}
              <div className="landing-v2-phone-left relative z-10 w-[160px] rounded-[30px] border-2 border-[var(--lv2-glass-border)] bg-[var(--lv2-surface-solid)] p-1.5 shadow-[0_28px_60px_-20px_rgba(8,36,70,0.46)] sm:w-[215px]">
                <img
                  src="/landing-v2/mobile-dashboard-light.webp"
                  alt={t("landingV2.mobile.altDashboard")}
                  loading="lazy"
                  decoding="async"
                  className="block w-full rounded-[24px] object-cover"
                />
              </div>

              {/* Right Phone: Mobile Ocean Dark Agents Chat */}
              <div className="landing-v2-phone-right relative z-20 -ml-7 mt-10 w-[160px] rounded-[30px] border-2 border-[var(--lv2-glass-border)] bg-[#0b1929] p-1.5 shadow-[0_32px_68px_-18px_rgba(4,18,38,0.62)] sm:-ml-9 sm:w-[215px]">
                <img
                  src="/landing-v2/mobile-agents-dark.webp"
                  alt={t("landingV2.mobile.altAgents")}
                  loading="lazy"
                  decoding="async"
                  className="block w-full rounded-[24px] object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
