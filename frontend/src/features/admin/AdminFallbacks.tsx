import { useTranslation } from "react-i18next";

export function AdminRoutePending() {
  const { t } = useTranslation("admin");
  return (
    <div
      className="v2-app flex min-h-dvh items-center justify-center p-6"
      role="status"
      aria-live="polite"
    >
      <p className="text-sm font-medium text-[var(--v2-muted)]">
        {t("checkingSession")}
      </p>
    </div>
  );
}

export function AdminSectionPending() {
  const { t } = useTranslation("admin");
  return (
    <div
      className="flex min-w-0 items-center justify-center p-6"
      role="status"
      aria-live="polite"
    >
      <p className="text-sm font-medium text-[var(--v2-muted)]">
        {t("checkingSession")}
      </p>
    </div>
  );
}
