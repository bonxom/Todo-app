import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, FileText, ShieldCheck } from "lucide-react";
import LanguageSelect from "@/shared/components/LanguageSelect";
import OrbitMark from "@/shared/components/OrbitMark";
import ThemeToggle from "@/shared/components/ThemeToggle";
import { useAuthStore } from "@/stores/useAuthStore";

export interface LegalSectionItem {
  id: string;
  title: string;
  body?: string;
  intro?: string;
  bullets?: string[];
}

interface LegalDocumentLayoutProps {
  activeDoc: "privacy" | "terms";
  title: string;
  subtitle: string;
  sections: LegalSectionItem[];
  footerExtra?: ReactNode;
}

export default function LegalDocumentLayout({
  activeDoc,
  title,
  subtitle,
  sections,
  footerExtra,
}: LegalDocumentLayoutProps) {
  const { t } = useTranslation(["legal", "common"]);
  const isAuthenticated = useAuthStore((state) => Boolean(state.token));
  const homeTarget = isAuthenticated ? "/v2" : "/";
  const homeLabel = isAuthenticated
    ? t("openWorkspace", { ns: "legal" })
    : t("backHome", { ns: "legal" });

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${title} — Orbit`;
    return () => {
      document.title = previousTitle;
    };
  }, [title]);

  return (
    <div
      data-testid={`legal-${activeDoc}-page`}
      className="landing-page landing-v2 relative min-h-dvh overflow-x-clip"
    >
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        aria-hidden="true"
      >
        <div className="landing-v2-orb landing-v2-orb-1" />
        <div className="landing-v2-orb landing-v2-orb-2" />
      </div>

      <header
        className="landing-v2-header sticky top-0 z-40"
        data-scrolled="true"
      >
        <div className="landing-v2-container">
          <div className="landing-v2-navbar flex items-center justify-between gap-3 px-3.5 sm:px-5">
            <Link
              to={homeTarget}
              className="inline-flex min-h-[44px] items-center gap-2.5 text-[var(--lv2-ink)] no-underline"
            >
              <OrbitMark className="h-7 w-7 shrink-0" />
              <span className="text-[1.05rem] font-bold tracking-[-0.025em]">
                Orbit
              </span>
            </Link>

            <nav
              aria-label={t("eyebrow", { ns: "legal" })}
              className="hidden items-center gap-1 sm:flex"
            >
              <Link
                to="/privacy"
                aria-current={activeDoc === "privacy" ? "page" : undefined}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-[0.84rem] font-semibold transition-colors ${
                  activeDoc === "privacy"
                    ? "bg-[color-mix(in_srgb,var(--lv2-accent)_14%,transparent)] text-[var(--lv2-accent)]"
                    : "text-[var(--lv2-muted)] hover:bg-[var(--lv2-pill-hover)] hover:text-[var(--lv2-ink)]"
                }`}
              >
                <ShieldCheck size={15} aria-hidden="true" />
                <span>{t("switchToPrivacy", { ns: "legal" })}</span>
              </Link>
              <Link
                to="/terms"
                aria-current={activeDoc === "terms" ? "page" : undefined}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-[0.84rem] font-semibold transition-colors ${
                  activeDoc === "terms"
                    ? "bg-[color-mix(in_srgb,var(--lv2-accent)_14%,transparent)] text-[var(--lv2-accent)]"
                    : "text-[var(--lv2-muted)] hover:bg-[var(--lv2-pill-hover)] hover:text-[var(--lv2-ink)]"
                }`}
              >
                <FileText size={15} aria-hidden="true" />
                <span>{t("switchToTerms", { ns: "legal" })}</span>
              </Link>
            </nav>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <LanguageSelect />
              <ThemeToggle />
              <Link
                to={homeTarget}
                className="landing-v2-glass-subtle landing-v2-btn-ghost inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-[0.82rem] font-semibold transition-colors hover:border-[var(--lv2-accent)]"
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span className="hidden sm:inline">{homeLabel}</span>
              </Link>
            </div>
          </div>
        </div>
      </header>

      <main className="landing-v2-container relative z-10 py-10 sm:py-14">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <header className="landing-v2-glass col-span-full rounded-[28px] p-6 sm:p-10">
            <p className="landing-v2-eyebrow">
              <span className="landing-v2-dot" aria-hidden="true" />
              {t("eyebrow", { ns: "legal" })}
            </p>
            <h1 className="mt-3 text-[clamp(2rem,4vw,3rem)] font-bold leading-[1.1] tracking-[-0.03em] text-[var(--lv2-ink)]">
              {title}
            </h1>
            <p className="mt-4 max-w-[68ch] text-[0.98rem] leading-[1.7] text-[var(--lv2-muted)]">
              {subtitle}
            </p>

            <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-3 border-t border-[var(--lv2-border)] pt-5 text-[0.84rem]">
              <div>
                <dt className="font-medium text-[var(--lv2-muted)]">
                  {t("effectiveLabel", { ns: "legal" })}
                </dt>
                <dd className="m-0 mt-0.5 font-semibold text-[var(--lv2-ink)]">
                  {t("effectiveDate", { ns: "legal" })}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[var(--lv2-muted)]">
                  {t("serviceUrlLabel", { ns: "legal" })}
                </dt>
                <dd className="m-0 mt-0.5 font-semibold text-[var(--lv2-ink)]">
                  <a
                    href="https://orbit-todo.click"
                    className="text-[var(--lv2-accent)] hover:underline"
                  >
                    {t("serviceUrl", { ns: "legal" })}
                  </a>
                </dd>
              </div>
            </dl>

            <div className="mt-5 flex flex-wrap gap-2 sm:hidden">
              <Link
                to="/privacy"
                className={`inline-flex min-h-[44px] items-center rounded-full border px-4 text-xs font-semibold ${
                  activeDoc === "privacy"
                    ? "border-[var(--lv2-accent)] bg-[color-mix(in_srgb,var(--lv2-accent)_14%,transparent)] text-[var(--lv2-accent)]"
                    : "border-[var(--lv2-border)] text-[var(--lv2-muted)]"
                }`}
              >
                {t("switchToPrivacy", { ns: "legal" })}
              </Link>
              <Link
                to="/terms"
                className={`inline-flex min-h-[44px] items-center rounded-full border px-4 text-xs font-semibold ${
                  activeDoc === "terms"
                    ? "border-[var(--lv2-accent)] bg-[color-mix(in_srgb,var(--lv2-accent)_14%,transparent)] text-[var(--lv2-accent)]"
                    : "border-[var(--lv2-border)] text-[var(--lv2-muted)]"
                }`}
              >
                {t("switchToTerms", { ns: "legal" })}
              </Link>
            </div>
          </header>

          <nav
            aria-label={t("tableOfContents", { ns: "legal" })}
            className="landing-v2-glass-subtle rounded-[22px] p-5 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto"
          >
            <p className="m-0 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--lv2-muted)]">
              {t("tableOfContents", { ns: "legal" })}
            </p>
            <ul className="mt-3 grid list-none gap-x-3 pl-0 sm:grid-cols-2 lg:grid-cols-1">
              {sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="flex min-h-11 items-center rounded-xl px-2 text-sm font-medium text-[var(--lv2-ink)] hover:bg-[var(--lv2-pill-hover)] hover:text-[var(--lv2-accent)]"
                  >
                    {section.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <article className="landing-v2-glass min-w-0 wrap-anywhere rounded-[28px] p-6 sm:p-10">
            <div className="space-y-9">
              {sections.map((section) => (
                <section
                  key={section.id}
                  id={section.id}
                  className="scroll-mt-24 space-y-3 border-b border-[var(--lv2-border)] pb-8 last:border-b-0 last:pb-0"
                >
                  <h2 className="m-0 text-lg sm:text-xl font-bold tracking-[-0.02em] text-[var(--lv2-ink)]">
                    {section.title}
                  </h2>
                  {section.body && (
                    <p className="m-0 text-[0.95rem] leading-[1.75] text-[var(--lv2-muted)]">
                      {section.body}
                    </p>
                  )}
                  {section.intro && (
                    <p className="m-0 text-[0.95rem] leading-[1.75] text-[var(--lv2-muted)]">
                      {section.intro}
                    </p>
                  )}
                  {section.bullets && section.bullets.length > 0 && (
                    <ul className="m-0 space-y-2.5 pl-5 text-[0.93rem] leading-[1.7] text-[var(--lv2-muted)]">
                      {section.bullets.map((bullet, idx) => (
                        <li key={idx}>{bullet}</li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
            {footerExtra}
          </article>
        </div>
      </main>

      <footer className="landing-v2-container relative z-10 pb-10 pt-2">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-3 border-t border-[var(--lv2-border)] pt-6 text-[0.82rem] text-[var(--lv2-muted)] sm:flex-row sm:items-center">
          <span>© {new Date().getFullYear()} Orbit</span>
          <div className="flex flex-wrap items-center gap-4">
            <Link
              to="/privacy"
              className="font-semibold text-[var(--lv2-muted)] hover:text-[var(--lv2-accent)]"
            >
              {t("legal.privacyPolicy", { ns: "common" })}
            </Link>
            <Link
              to="/terms"
              className="font-semibold text-[var(--lv2-muted)] hover:text-[var(--lv2-accent)]"
            >
              {t("legal.termsOfService", { ns: "common" })}
            </Link>
            <Link
              to={homeTarget}
              className="font-semibold text-[var(--lv2-muted)] hover:text-[var(--lv2-accent)]"
            >
              {homeLabel}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
