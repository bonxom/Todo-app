import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  Sparkles,
  TableProperties,
} from "lucide-react";
import { useTheme } from "@/shared/theme/theme";
import Glass3DCard from "./Glass3DCard";

const AUTO_SLIDE_MS = 4500;

type ShowcaseTabId =
  | "dashboard"
  | "a2uiProposal"
  | "a2uiInteractive"
  | "skills"
  | "calendar"
  | "statistics";

interface ShowcaseItem {
  id: ShowcaseTabId;
  icon: typeof LayoutDashboard;
  routeLabel: string;
  imageBase: string;
}

const SHOWCASE_ITEMS: readonly ShowcaseItem[] = [
  {
    id: "dashboard",
    icon: LayoutDashboard,
    routeLabel: "orbit.app/dashboard",
    imageBase: "dashboard",
  },
  {
    id: "a2uiProposal",
    icon: Sparkles,
    routeLabel: "orbit.app/agents · A2UI Proposal",
    imageBase: "a2ui-proposal",
  },
  {
    id: "a2uiInteractive",
    icon: TableProperties,
    routeLabel: "orbit.app/agents · A2UI Live Form",
    imageBase: "a2ui-interactive",
  },
  {
    id: "skills",
    icon: BookOpen,
    routeLabel: "orbit.app/agents/skills",
    imageBase: "skills",
  },
  {
    id: "calendar",
    icon: CalendarDays,
    routeLabel: "orbit.app/calendar",
    imageBase: "calendar",
  },
  {
    id: "statistics",
    icon: BarChart3,
    routeLabel: "orbit.app/statistics",
    imageBase: "statistics",
  },
];

interface OceanShowcaseStageProps {
  paused?: boolean;
}

export default function OceanShowcaseStage({
  paused = false,
}: OceanShowcaseStageProps) {
  const { t } = useTranslation("account");
  const { theme } = useTheme();
  const [activeId, setActiveId] = useState<ShowcaseTabId>("dashboard");
  const [isHovering, setIsHovering] = useState(false);
  const [isFocusedInside, setIsFocusedInside] = useState(false);

  const activeIndex = Math.max(
    0,
    SHOWCASE_ITEMS.findIndex((item) => item.id === activeId),
  );
  const activeItem = SHOWCASE_ITEMS[activeIndex] ?? SHOWCASE_ITEMS[0];
  const modeSuffix = theme === "dark" ? "dark" : "light";

  useEffect(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (paused || isHovering || isFocusedInside || reducedMotion) {
      return undefined;
    }

    const timer = window.setInterval(() => {
      setActiveId((prev) => {
        const currentIdx = SHOWCASE_ITEMS.findIndex((item) => item.id === prev);
        const nextIdx = (currentIdx + 1) % SHOWCASE_ITEMS.length;
        return SHOWCASE_ITEMS[nextIdx].id;
      });
    }, AUTO_SLIDE_MS);

    return () => window.clearInterval(timer);
  }, [paused, isHovering, isFocusedInside, activeId]);

  const stepSlide = (delta: number) => {
    const nextIdx =
      (activeIndex + delta + SHOWCASE_ITEMS.length) % SHOWCASE_ITEMS.length;
    setActiveId(SHOWCASE_ITEMS[nextIdx].id);
  };

  const chips = t(`landingV2.showcase.tabs.${activeItem.id}.chips`, {
    returnObjects: true,
  }) as string[];

  return (
    <section
      id="showcase"
      className="landing-v2-container scroll-mt-24 py-8 md:py-20"
      aria-labelledby="showcase-heading"
    >
      <div
        className="mb-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between"
        data-reveal="left"
      >
        <div className="max-w-2xl">
          <p className="landing-v2-eyebrow mb-3">
            <span className="landing-v2-dot" aria-hidden="true" />
            {t("landingV2.showcase.eyebrow")}
          </p>
          <h2
            id="showcase-heading"
            className="text-[clamp(1.85rem,3.4vw,2.85rem)] font-semibold leading-[1.12] tracking-[-0.03em] text-[var(--lv2-ink)]"
          >
            {t("landingV2.showcase.title")}{" "}
            <span className="font-normal text-[var(--lv2-muted)]">
              {t("landingV2.showcase.titleMuted")}
            </span>
          </h2>
        </div>
        <p className="max-w-md text-[0.95rem] leading-[1.68] text-[var(--lv2-muted)]">
          {t("landingV2.showcase.subtitle")}
        </p>
      </div>

      <div
        data-testid="showcase-stage-region"
        data-autoplay-paused={
          paused || isHovering || isFocusedInside ? "true" : "false"
        }
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        onFocusCapture={(event) => {
          const target = event.target as HTMLElement;
          let keyboardFocus = true;
          try {
            keyboardFocus = target.matches(":focus-visible");
          } catch {
            keyboardFocus = true;
          }
          if (keyboardFocus) setIsFocusedInside(true);
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setIsFocusedInside(false);
          }
        }}
      >
        {/* Tab Rail */}
        <div
          role="tablist"
          aria-label={t("landingV2.showcase.eyebrow")}
          className="landing-v2-glass-subtle mb-7 flex flex-wrap items-center gap-1.5 rounded-[20px] p-1.5"
        >
          {SHOWCASE_ITEMS.map((item) => {
            const Icon = item.icon;
            const isSelected = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`showcase-tab-${item.id}`}
                aria-selected={isSelected}
                aria-controls="showcase-panel"
                onClick={() => setActiveId(item.id)}
                className={`relative inline-flex min-h-[42px] flex-1 basis-[140px] items-center justify-center gap-2 overflow-hidden rounded-[14px] px-3.5 py-2 text-[0.84rem] font-semibold transition-all duration-200 ${
                  isSelected
                    ? "landing-v2-tab-active"
                    : "landing-v2-tab-idle hover:bg-[var(--lv2-pill-hover)]"
                }`}
              >
                <Icon size={15} className="shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {t(`landingV2.showcase.tabs.${item.id}.label`)}
                </span>
                {isSelected && (
                  <span
                    key={`${activeItem.id}-bar`}
                    className="landing-v2-slide-timer pointer-events-none absolute inset-x-3 bottom-0.5 h-[2px] origin-left rounded-full bg-white/75"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* 3D Framed Sliding Real Screenshot Carousel */}
        <div
          id="showcase-panel"
          role="tabpanel"
          aria-labelledby={`showcase-tab-${activeItem.id}`}
        >
          <Glass3DCard
            maxTilt={4.2}
            maxShift={8}
            paused={paused}
            innerClassName="p-2.5 sm:p-4"
          >
            {/* Window Chrome Header + Prev/Next Controls */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-2 pt-0.5">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-[color-mix(in_srgb,var(--lv2-ink)_22%,transparent)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[color-mix(in_srgb,var(--lv2-ink)_16%,transparent)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[color-mix(in_srgb,var(--lv2-accent)_48%,transparent)]" />
              </div>
              <div className="rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-input-fill)] px-3.5 py-1 font-mono text-[0.72rem] text-[var(--lv2-muted)]">
                {activeItem.routeLabel}
              </div>
              <div className="flex items-center gap-1.5">
                <div className="hidden items-center gap-1.5 lg:flex">
                  {Array.isArray(chips) &&
                    chips.slice(0, 2).map((chip) => (
                      <span
                        key={chip}
                        className="rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-accent-soft)] px-2.5 py-0.5 text-[0.72rem] font-medium text-[var(--lv2-accent)]"
                      >
                        {chip}
                      </span>
                    ))}
                </div>
                <div className="flex items-center gap-1 pl-1">
                  <button
                    type="button"
                    onClick={() => stepSlide(-1)}
                    aria-label={t("landingV2.showcase.prevSlide")}
                    className="landing-v2-btn-ghost grid h-8 w-8 place-items-center rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-input-fill)] transition-colors hover:border-[var(--lv2-accent)]"
                  >
                    <ChevronLeft size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepSlide(1)}
                    aria-label={t("landingV2.showcase.nextSlide")}
                    className="landing-v2-btn-ghost grid h-8 w-8 place-items-center rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-input-fill)] transition-colors hover:border-[var(--lv2-accent)]"
                  >
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            {/* Horizontal GPU-Accelerated Slide Track */}
            <div className="relative overflow-hidden rounded-[18px] border border-[var(--lv2-border)] bg-[var(--lv2-surface-solid)] shadow-[0_20px_50px_-24px_rgba(8,36,70,0.38)]">
              <div
                className="flex transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                style={{
                  transform: `translate3d(-${activeIndex * 100}%, 0, 0)`,
                }}
              >
                {SHOWCASE_ITEMS.map((item) => (
                  <div key={item.id} className="w-full shrink-0">
                    <img
                      data-testid={
                        item.id === activeId
                          ? "ocean-showcase-image"
                          : undefined
                      }
                      src={`/landing-v2/${item.imageBase}-${modeSuffix}.webp`}
                      alt={t(`landingV2.showcase.tabs.${item.id}.alt`)}
                      loading="eager"
                      decoding="async"
                      className="block aspect-[16/10] w-full object-cover object-top"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Caption Strip Below Frame */}
            <div className="mt-4 flex flex-col gap-3 px-2 pb-1 md:flex-row md:items-center md:justify-between">
              <div key={activeItem.id} className="max-w-2xl">
                <h3 className="text-[1.06rem] font-semibold tracking-[-0.015em] text-[var(--lv2-ink)]">
                  {t(`landingV2.showcase.tabs.${activeItem.id}.heading`)}
                </h3>
                <p className="mt-1 text-[0.89rem] leading-[1.6] text-[var(--lv2-muted)]">
                  {t(`landingV2.showcase.tabs.${activeItem.id}.description`)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {Array.isArray(chips) &&
                  chips.map((chip) => (
                    <span
                      key={chip}
                      className="rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-chip-fill)] px-3 py-1 text-[0.76rem] font-medium text-[var(--lv2-ink)]"
                    >
                      {chip}
                    </span>
                  ))}
              </div>
            </div>
          </Glass3DCard>
        </div>
      </div>
    </section>
  );
}
