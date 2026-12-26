import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Menu,
  Sparkles,
  X,
} from "lucide-react";
import LanguageSelect from "@/shared/components/LanguageSelect";
import OrbitMark from "@/shared/components/OrbitMark";
import ThemeToggle from "@/shared/components/ThemeToggle";
import { useTheme } from "@/shared/theme/theme";
import Brand from "./components/Brand";
import Reveal from "./components/Reveal";
import OceanShowcaseStage from "./components/OceanShowcaseStage";
import A2uiSkillsBento from "./components/A2uiSkillsBento";
import OceanInteractiveSandbox from "./components/OceanInteractiveSandbox";
import MobileContinuityShowcase from "./components/MobileContinuityShowcase";
import { usePointerTilt } from "./hooks/usePointerTilt";

export default function LandingPage() {
  const { t } = useTranslation(["account", "common"]);
  const navigate = useNavigate();
  const { theme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(() =>
    typeof window !== "undefined" ? window.scrollY > 32 : false,
  );
  const [isHidden, setIsHidden] = useState(false);
  const lastScrollY = useRef(0);

  useEffect(() => {
    lastScrollY.current = window.scrollY;
    const syncScroll = () => {
      const y = window.scrollY;
      const delta = y - lastScrollY.current;
      setIsScrolled(y > 32);
      if (y <= 120) {
        setIsHidden(false);
      } else if (delta > 4) {
        setIsHidden(true);
      } else if (delta < -4) {
        setIsHidden(false);
      }
      if (Math.abs(delta) > 4 || y <= 120) {
        lastScrollY.current = y;
      }
    };
    syncScroll();
    window.addEventListener("scroll", syncScroll, { passive: true });
    return () => window.removeEventListener("scroll", syncScroll);
  }, []);

  const headerHidden = isHidden && !menuOpen;

  const heroTilt = usePointerTilt({
    maxTilt: 4.8,
    maxShift: 12,
  });

  const mode = theme === "dark" ? "dark" : "light";

  const navLinks = [
    { href: "#showcase", label: t("landingV2.nav.showcase") },
    { href: "#a2ui-skills", label: t("landingV2.nav.a2uiSkills") },
    { href: "#try-it", label: t("landingV2.nav.sandbox") },
    { href: "#mobile", label: t("landingV2.nav.mobile") },
  ];

  const backToV1Label = t("version.backToV1", { ns: "common" });

  const renderBackToV1Button = (
    displayAndLayoutClass = "inline-flex",
    onAfterClick?: () => void,
  ) => (
    <button
      type="button"
      onClick={() => {
        onAfterClick?.();
        navigate("/v1");
      }}
      aria-label={backToV1Label}
      className={`ui-version-switcher ${displayAndLayoutClass} items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer [transition:background-color_160ms_ease,border-color_160ms_ease,color_160ms_ease,transform_160ms_ease]`}
    >
      <Sparkles size={14} aria-hidden="true" />
      <span>{backToV1Label}</span>
    </button>
  );

  return (
    <div
      data-testid="landing-v2-page"
      className="landing-page landing-v2 relative min-h-dvh overflow-x-clip"
    >
      {/* Ambient Ocean Caustic Orbs (GPU-only, paused via data-motion or reduced-motion) */}
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        aria-hidden="true"
      >
        <div className="landing-v2-orb landing-v2-orb-1" />
        <div className="landing-v2-orb landing-v2-orb-2" />
        <div className="landing-v2-orb landing-v2-orb-3" />
      </div>

      {/* Skip Link */}
      <a
        className="landing-skip fixed left-5 top-[-100px] z-[100] rounded-[12px] border border-[var(--lv2-glass-border)] bg-[var(--lv2-surface-solid)] px-5 py-3 text-[0.88rem] font-semibold text-[var(--lv2-ink)] shadow-md focus:top-4"
        href="#landing-main"
      >
        {t("skipToMainContent")}
      </a>

      {/* Reserve the expanded height so compacting the bar cannot reverse the scroll direction. */}
      <header
        data-scrolled={isScrolled ? "true" : "false"}
        data-hidden={headerHidden ? "true" : "false"}
        onFocusCapture={() => setIsHidden(false)}
        className="landing-v2-header sticky top-0 z-40 min-h-[76px] sm:min-h-20"
      >
        <div className="landing-v2-container">
          <div className="landing-v2-navbar relative flex items-center justify-between gap-3 px-3.5 sm:px-5">
            <div className="flex shrink-0 items-center gap-2.5">
              <Link
                to="/"
                aria-label={t("orbitHome")}
                className="inline-flex shrink-0 items-center text-[var(--lv2-ink)]"
              >
                <Brand />
              </Link>
            </div>

            {/* Desktop Navigation */}
            <nav
              aria-label={t("mainNavigation")}
              className="hidden items-center gap-1 xl:flex"
            >
              {navLinks.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="landing-v2-nav-link whitespace-nowrap rounded-full px-3 py-2 text-[0.84rem] font-medium transition-colors hover:bg-[var(--lv2-pill-hover)]"
                >
                  {item.label}
                </a>
              ))}
            </nav>

            {/* Header Controls */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <LanguageSelect />
              <ThemeToggle />

              {renderBackToV1Button("hidden md:inline-flex")}

              <Link
                to="/login"
                className="landing-v2-btn-ghost hidden whitespace-nowrap rounded-full px-3 py-2 text-[0.84rem] font-semibold transition-colors hover:bg-[var(--lv2-pill-hover)] md:inline-flex"
              >
                {t("signInCasedSignin")}
              </Link>

              <Link
                to="/register"
                className="landing-v2-btn-primary hidden min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[0.83rem] font-semibold transition-all hover:-translate-y-0.5 md:inline-flex"
              >
                <span>{t("getStarted")}</span>
                <ArrowUpRight size={15} aria-hidden="true" />
              </Link>

              {/* Mobile / Tablet Menu Toggle */}
              <button
                id="landing-menu-toggle"
                type="button"
                aria-controls="landing-mobile-nav"
                aria-expanded={menuOpen}
                aria-label={
                  menuOpen ? t("closeNavigation") : t("openNavigation")
                }
                onClick={() => setMenuOpen((prev) => !prev)}
                className="landing-v2-btn-ghost grid h-9 w-9 place-items-center rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-input-fill)] xl:hidden"
              >
                {menuOpen ? (
                  <X size={18} aria-hidden="true" />
                ) : (
                  <Menu size={18} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Mobile Ocean Glass Drawer */}
          {menuOpen && (
            <nav
              id="landing-mobile-nav"
              aria-label={t("mainNavigation")}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setMenuOpen(false);
                  document.getElementById("landing-menu-toggle")?.focus();
                }
              }}
              className="landing-v2-glass mt-2 flex flex-col gap-1 rounded-[22px] p-3 xl:hidden"
            >
              {navLinks.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="landing-v2-btn-ghost flex min-h-[44px] items-center justify-between rounded-[14px] px-3.5 text-[0.92rem] font-medium transition-colors hover:bg-[var(--lv2-pill-hover)]"
                >
                  <span>{item.label}</span>
                  <ArrowUpRight
                    size={15}
                    className="text-[var(--lv2-muted)]"
                    aria-hidden="true"
                  />
                </a>
              ))}
              <div className="my-1.5 border-t border-[var(--lv2-border)] md:hidden" />
              <div className="flex flex-col gap-2 pt-1 md:hidden">
                {renderBackToV1Button("inline-flex w-full min-h-[42px]", () =>
                  setMenuOpen(false),
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    to="/login"
                    onClick={() => setMenuOpen(false)}
                    className="landing-v2-btn-ghost flex min-h-[44px] items-center justify-center rounded-[14px] border border-[var(--lv2-border)] bg-[var(--lv2-surface-solid)] px-3 text-[0.88rem] font-semibold"
                  >
                    {t("signInCasedSignin")}
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMenuOpen(false)}
                    className="landing-v2-btn-primary flex min-h-[44px] items-center justify-center gap-1 rounded-[14px] px-3 text-[0.88rem] font-semibold"
                  >
                    <span>{t("getStarted")}</span>
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </nav>
          )}
        </div>
      </header>

      <main id="landing-main" className="relative z-10">
        {/* HERO: Ocean V2 Editorial Copy + 3D Spatial Liquid Glass Stage */}
        <section className="landing-v2-container pb-12 pt-10 sm:pt-14 md:pb-20 md:pt-18">
          <div className="mx-auto max-w-4xl text-center">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[var(--lv2-glass-border)] bg-[var(--lv2-glass-fill)] px-4 py-1.5 text-[0.78rem] font-semibold text-[var(--lv2-accent)] shadow-[var(--lv2-shadow-sm)] backdrop-blur-md">
              <span className="landing-v2-dot" aria-hidden="true" />
              <span>{t("landingV2.hero.eyebrow")}</span>
            </div>

            <h1 className="text-balance text-[clamp(2.2rem,5.2vw,4.35rem)] font-bold leading-[1.07] tracking-[-0.036em] text-[var(--lv2-ink)]">
              {t("landingV2.hero.titleLine1")}
              <span className="block bg-[linear-gradient(110deg,var(--lv2-accent),var(--lv2-progress-end))] bg-clip-text text-transparent">
                {t("landingV2.hero.titleLine2")}
              </span>
            </h1>

            <p className="mx-auto mt-5 max-w-2xl text-[clamp(0.96rem,1.45vw,1.12rem)] leading-[1.7] text-[var(--lv2-muted)]">
              {t("landingV2.hero.subtitle")}
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/register"
                className="landing-v2-btn-primary inline-flex min-h-[48px] items-center gap-2.5 rounded-full px-7 text-[0.94rem] font-semibold transition-all hover:-translate-y-0.5"
              >
                <span>{t("landingV2.hero.primaryCta")}</span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
              <a
                href="#showcase"
                className="landing-v2-glass-subtle landing-v2-btn-ghost inline-flex min-h-[48px] items-center gap-2 rounded-full px-6 text-[0.92rem] font-semibold transition-all hover:-translate-y-0.5 hover:border-[var(--lv2-accent)]"
              >
                <Sparkles
                  size={15}
                  className="text-[var(--lv2-accent)]"
                  aria-hidden="true"
                />
                <span>{t("landingV2.hero.secondaryCta")}</span>
              </a>
            </div>

            <p className="mt-5 inline-flex items-center justify-center gap-1.5 text-[0.8rem] text-[var(--lv2-muted)]">
              <Check
                size={14}
                className="shrink-0 text-[var(--lv2-success)]"
                aria-hidden="true"
              />
              <span>{t("landingV2.hero.footnote")}</span>
            </p>
          </div>

          {/* SIGNATURE 3D SPATIAL OCEAN GLASS HERO STAGE */}
          <div
            className="landing-v2-3d-shell relative mx-auto mt-12 max-w-[1120px] [perspective:1600px] sm:mt-14"
            {...heroTilt}
          >
            <div className="landing-v2-hero-prism landing-v2-glass relative rounded-[28px] p-2.5 sm:rounded-[32px] sm:p-4 before:pointer-events-none before:absolute before:inset-0 before:rounded-[inherit] before:bg-linear-to-br before:from-white/25 before:via-transparent before:to-[var(--lv2-accent-soft)]">
              <div
                className="landing-v2-glare pointer-events-none absolute inset-0 z-20 rounded-[inherit]"
                aria-hidden="true"
              />

              {/* Real Orbit V2 Ocean Dashboard Capture */}
              <div className="relative overflow-hidden rounded-[20px] border border-[var(--lv2-border)] bg-[var(--lv2-surface-solid)] shadow-[0_32px_80px_-28px_rgba(7,34,68,0.48)] sm:rounded-[22px]">
                <img
                  data-testid="hero-stage-image"
                  src={`/landing-v2/dashboard-${mode}.webp`}
                  alt={t("landingV2.hero.stageAlt")}
                  fetchPriority="high"
                  decoding="async"
                  className="block aspect-[16/10] w-full object-cover object-top"
                />
              </div>

              {/* 3D Floating Glass Satellite 1: A2UI Proposal Chip */}
              <div
                className="landing-v2-satellite landing-v2-satellite-tr landing-v2-glass pointer-events-none hidden items-center gap-3 rounded-[18px] px-4 py-3 lg:flex"
                aria-hidden="true"
              >
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px] bg-[var(--lv2-accent)] text-[var(--lv2-accent-ink)] shadow-sm">
                  <Sparkles size={16} />
                </div>
                <div className="text-left">
                  <p className="text-[0.8rem] font-semibold text-[var(--lv2-ink)]">
                    {t("landingV2.hero.satelliteA2uiTitle")}
                  </p>
                  <p className="text-[0.72rem] text-[var(--lv2-muted)]">
                    {t("landingV2.hero.satelliteA2uiDesc")}
                  </p>
                </div>
              </div>

              {/* 3D Floating Glass Satellite 2: Deep Work Calendar Chip */}
              <div
                className="landing-v2-satellite landing-v2-satellite-bl landing-v2-glass pointer-events-none hidden items-center gap-3 rounded-[18px] px-4 py-3 lg:flex"
                aria-hidden="true"
              >
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px] bg-[var(--lv2-accent-soft)] text-[var(--lv2-accent)]">
                  <CalendarClock size={16} />
                </div>
                <div className="text-left">
                  <p className="text-[0.8rem] font-semibold text-[var(--lv2-ink)]">
                    {t("landingV2.hero.satelliteFocusTitle")}
                  </p>
                  <p className="text-[0.72rem] text-[var(--lv2-muted)]">
                    {t("landingV2.hero.satelliteFocusDesc")}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: Interactive 6-Surface V2 Ocean Showcase */}
        <Reveal>
          <OceanShowcaseStage />
        </Reveal>

        {/* SECTION 3: A2UI & Personal Skills Asymmetric 3D Bento */}
        <Reveal>
          <A2uiSkillsBento />
        </Reveal>

        {/* SECTION 4: Interactive Ocean Liquid Glass Mini Sandbox */}
        <Reveal>
          <OceanInteractiveSandbox />
        </Reveal>

        {/* SECTION 5: Mobile Continuity & 4 V2 Palettes */}
        <Reveal>
          <MobileContinuityShowcase />
        </Reveal>

        {/* SECTION 6: Closing Ocean Portal CTA */}
        <Reveal>
          <section className="landing-v2-container py-16 md:py-24">
            <div
              className="landing-v2-glass relative overflow-hidden rounded-[34px] px-6 py-14 text-center sm:px-12 sm:py-20"
              data-reveal="left"
            >
              <div
                className="landing-v2-portal-glow pointer-events-none absolute inset-0"
                aria-hidden="true"
              />
              <div className="relative z-10 mx-auto max-w-2xl">
                <div
                  className="mx-auto mb-6 grid h-16 w-16 place-items-center rounded-[22px] border border-[var(--lv2-glass-border)] bg-[var(--lv2-glass-fill)] shadow-[var(--lv2-shadow-md)]"
                  aria-hidden="true"
                >
                  <OrbitMark />
                </div>
                <p className="landing-v2-eyebrow justify-center">
                  <span className="landing-v2-dot" aria-hidden="true" />
                  {t("landingV2.closing.eyebrow")}
                </p>
                <h2 className="mt-3 text-[clamp(2rem,4.2vw,3.35rem)] font-bold leading-[1.08] tracking-[-0.035em] text-[var(--lv2-ink)]">
                  {t("landingV2.closing.title")}{" "}
                  <span className="bg-[linear-gradient(110deg,var(--lv2-accent),var(--lv2-progress-end))] bg-clip-text text-transparent">
                    {t("landingV2.closing.titleAccent")}
                  </span>
                </h2>
                <p className="mx-auto mt-4 max-w-xl text-[0.98rem] leading-[1.7] text-[var(--lv2-muted)]">
                  {t("landingV2.closing.subtitle")}
                </p>
                <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                  <Link
                    to="/register"
                    className="landing-v2-btn-primary inline-flex min-h-[48px] items-center gap-2.5 rounded-full px-7 text-[0.94rem] font-semibold transition-all hover:-translate-y-0.5"
                  >
                    <span>{t("landingV2.closing.primaryCta")}</span>
                    <ArrowUpRight size={17} aria-hidden="true" />
                  </Link>
                  <Link
                    to="/login"
                    className="landing-v2-glass-subtle landing-v2-btn-ghost inline-flex min-h-[48px] items-center justify-center rounded-full px-6 text-[0.92rem] font-semibold transition-all hover:-translate-y-0.5 hover:border-[var(--lv2-accent)]"
                  >
                    {t("landingV2.closing.secondaryCta")}
                  </Link>
                </div>
                <p
                  className="mt-5 text-[0.8rem] text-[var(--lv2-muted)]"
                  style={{ "--reveal-delay": "120ms" } as CSSProperties}
                >
                  {t("landingV2.closing.note")}
                </p>
              </div>
            </div>
          </section>
        </Reveal>
      </main>

      {/* Clean Ocean Glass Footer */}
      <footer className="landing-v2-container relative z-10 pb-10 pt-4">
        <div className="flex flex-col gap-5 border-t border-[var(--lv2-border)] pt-7 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/"
              aria-label={t("orbitHome")}
              className="text-[var(--lv2-ink)]"
            >
              <Brand />
            </Link>
            <span className="text-[0.84rem] text-[var(--lv2-muted)]">
              {t("landingV2.footer.tagline")}
            </span>
          </div>
          <a
            href="#landing-main"
            className="inline-flex items-center gap-1.5 text-[0.84rem] font-semibold text-[var(--lv2-muted)] transition-colors hover:text-[var(--lv2-accent)]"
          >
            <span>{t("landingV2.footer.backToTop")}</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
        <div className="mt-5 flex flex-col justify-between gap-3 text-[0.78rem] text-[var(--lv2-muted)] sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span>
              © {new Date().getFullYear()} {t("landingV2.footer.copyright")}
            </span>
            <Link
              to="/privacy"
              className="font-semibold text-[var(--lv2-muted)] transition-colors hover:text-[var(--lv2-accent)]"
            >
              {t("legal.privacyPolicy", { ns: "common" })}
            </Link>
            <Link
              to="/terms"
              className="font-semibold text-[var(--lv2-muted)] transition-colors hover:text-[var(--lv2-accent)]"
            >
              {t("legal.termsOfService", { ns: "common" })}
            </Link>
          </div>
          {renderBackToV1Button("inline-flex self-start sm:self-auto")}
        </div>
      </footer>
    </div>
  );
}
