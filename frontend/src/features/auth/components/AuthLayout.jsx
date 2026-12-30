import { useTheme } from "@/shared/theme/theme";
import LanguageSelect from "@/shared/components/LanguageSelect";
import { useTranslation } from "react-i18next";
import ThemeToggle from "@/shared/components/ThemeToggle";
import { Link } from "react-router-dom";
import OrbitMark from "@/shared/components/OrbitMark";

const AuthLayout = ({ children, mode = "login" }) => {
  const { t } = useTranslation("account");
  const { theme } = useTheme();
  const isRegister = mode === "register";

  return (
    <main className="auth-page-shell ui-depth-canvas min-h-dvh text-[var(--color-text)] p-[clamp(1rem,3vw,2rem)] max-sm:p-4">
      <a
        className="skip-link fixed top-[0.75rem] left-[0.75rem] z-1000 [border:1px_solid_var(--color-line)]
        rounded-[var(--radius-md)] [background:var(--color-surface)] [box-shadow:var(--shadow-sm)]
        p-[0.625rem_0.875rem] [text-decoration:none] [transform:translateY(calc(-100%_-_1rem))]
        [transition:transform_160ms_ease] [&:focus-visible]:[outline:2px_solid_var(--ring-focus-outline)]
        [&:focus-visible]:outline-offset-[2px] [&:focus-visible]:[transform:translateY(0)]"
        href="#auth-form"
      >
        {t("skipToAccountForm")}
      </a>
      <div className="auth-page-container flex w-[min(100%,76rem)] min-h-[calc(100dvh_-_clamp(2rem,6vw,4rem))] flex-col gap-[1rem] mx-auto [@media(max-width:640px)]:min-h-[calc(100dvh_-_2rem)]">
        <div className="auth-page-header flex items-center justify-between gap-[1rem]">
          <Link
            to="/"
            className="auth-home-link inline-flex w-[fit-content] items-center gap-[0.75rem] [text-decoration:none]"
          >
            <span
              className="ui-shell-brand-mark grid w-[2.5rem] h-[2.5rem] place-items-center shrink-0"
              aria-hidden="true"
            >
              <OrbitMark />
            </span>
            <span>Orbit</span>
          </Link>
          <div className="flex items-center gap-2">
            <LanguageSelect />
            <ThemeToggle />
          </div>
        </div>

        <section className="auth-shell grid flex-1 overflow-hidden grid-cols-[minmax(18rem,0.88fr)_minmax(22rem,1.12fr)] [@media(max-width:900px)]:grid-cols-[1fr] ui-section-card">
          <aside
            className="hidden min-[901px]:flex flex-col justify-center gap-9 p-10 bg-linear-to-br from-sky-400/20 to-blue-500/5"
            aria-label={t("orbitWorkspaceSummary")}
          >
            <p className="text-balance text-[clamp(2rem,3.5vw,3rem)] font-bold leading-tight tracking-tight">
              {isRegister
                ? t("buildYourTaskWorkspace")
                : t("landingV2.hero.titleLine1")}{" "}
              <span className="text-[var(--color-accent)]">
                {!isRegister && t("landingV2.hero.titleLine2")}
              </span>
            </p>
            <picture>
              <source
                media="(min-width:901px)"
                srcSet={`/landing-v2/calendar-${theme === "dark" ? "dark" : "light"}.webp`}
              />
              <img className="w-full rounded-2xl shadow-xl" alt="" />
            </picture>
          </aside>
          <div
            className="auth-form-panel max-[901px]:items-start! flex min-w-[0] items-center justify-center [background:var(--color-surface)] p-[clamp(1.25rem,4vw,2.5rem)] [@media(max-width:640px)]:p-[1rem]"
            id="auth-form"
            tabIndex={-1}
          >
            {children}
          </div>
        </section>
      </div>
    </main>
  );
};

export default AuthLayout;
