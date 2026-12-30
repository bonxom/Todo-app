import { useTranslation } from "react-i18next";
import { useState, useEffect } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import AuthLayout from "./components/AuthLayout";
import LoginForm from "./components/LoginForm";
import RegisterForm from "./components/RegisterForm";
import { useLoginMutation, useRegisterMutation } from "./api/authMutations";
import { resolveEntryTarget } from "@/shared/navigation/entryTarget";

const AuthPage = () => {
  const { t } = useTranslation("account");
  const navigate = useNavigate();
  const location = useLocation();
  const loginMutation = useLoginMutation();
  const registerMutation = useRegisterMutation();

  const initialMode = location.pathname === "/register" ? "register" : "login";
  const [mode, setMode] = useState(initialMode);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const newMode = location.pathname === "/register" ? "register" : "login";
    setMode(newMode);
  }, [location.pathname]);

  // Submit Handlers
  const handleLoginSubmit = async (credentials, setErrors) => {
    try {
      setIsLoading(true);
      await loginMutation.mutateAsync(credentials);
      const target = resolveEntryTarget(location.state?.returnTo);
      navigate(target, { replace: true });
    } catch (error) {
      console.error("Login error:", error);
      const errorMessage = error?.message || {
        key: "loginFailedPleaseTryAgain",
      };
      setErrors({ password: errorMessage });
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegisterSubmit = async (credentials, setErrors) => {
    try {
      setIsLoading(true);
      await registerMutation.mutateAsync({
        email: credentials.email,
        password: credentials.password,
        name: credentials.name,
        dob: credentials.dob,
      });
      const target = resolveEntryTarget(location.state?.returnTo);
      navigate(target, { replace: true });
    } catch (error) {
      const errorMessage = error?.message || {
        key: "registrationFailedPleaseTryAgain",
      };
      setErrors({ email: errorMessage });
    } finally {
      setIsLoading(false);
    }
  };

  const switchMode = (newMode) => {
    setMode(newMode);
    navigate(newMode === "login" ? "/login" : "/register", {
      replace: true,
      state: location.state,
    });
  };

  return (
    <AuthLayout mode={mode}>
      <div className="auth-card flex w-[min(100%,28rem)] flex-col gap-4">
        <h1 className="text-3xl font-bold tracking-tight text-balance">
          {mode === "login" ? t("welcomeBackShort") : t("createAnAccount")}
        </h1>
        {mode === "login" ? (
          <LoginForm onSubmit={handleLoginSubmit} isLoading={isLoading} />
        ) : (
          <RegisterForm onSubmit={handleRegisterSubmit} isLoading={isLoading} />
        )}

        <div className="text-sm text-center text-[var(--color-text-muted)]">
          {mode === "login" ? t("newHere") : t("alreadyRegistered")}{" "}
          <button
            type="button"
            disabled={isLoading}
            className="min-h-11 font-semibold text-[var(--color-accent)] hover:underline"
            onClick={() => switchMode(mode === "login" ? "register" : "login")}
          >
            {mode === "login" ? t("signUp") : t("signIn")}
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[var(--color-text-muted)]">
          <Link
            to="/privacy"
            className="text-[var(--color-text-muted)] hover:text-[var(--color-accent)]"
          >
            {t("legal.privacyPolicy", { ns: "common" })}
          </Link>
          <span aria-hidden="true">·</span>
          <Link
            to="/terms"
            className="text-[var(--color-text-muted)] hover:text-[var(--color-accent)]"
          >
            {t("legal.termsOfService", { ns: "common" })}
          </Link>
        </div>
      </div>
    </AuthLayout>
  );
};

export default AuthPage;
