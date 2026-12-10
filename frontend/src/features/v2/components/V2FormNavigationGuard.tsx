import { useContext, useEffect } from "react";
import { UNSAFE_DataRouterContext, useBlocker } from "react-router-dom";
import { useTranslation } from "react-i18next";

function NavigationGuard({
  dirty,
  pending,
}: {
  dirty: boolean;
  pending: boolean;
}) {
  const { t } = useTranslation("v2");
  const blocker = useBlocker(dirty || pending);
  useEffect(() => {
    if (pending && blocker.state === "blocked") blocker.reset();
  }, [pending, blocker]);
  if (blocker.state !== "blocked" || pending) return null;
  return (
    <div
      className="v2-discard-confirmation rounded-[14px] border border-[var(--v2-border)] bg-[var(--v2-input-fill)] p-4 [&_button]:mr-2 [&_p]:mb-3"
      role="alert"
    >
      <p>{t("discardPrompt")}</p>
      <button type="button" className="v2-btn" onClick={() => blocker.reset()}>
        {t("keepEditing")}
      </button>
      <button
        type="button"
        className="v2-btn"
        onClick={() => blocker.proceed()}
      >
        {t("discardChanges")}
      </button>
    </div>
  );
}
export default function V2FormNavigationGuard(props: {
  dirty: boolean;
  pending: boolean;
}) {
  const router = useContext(UNSAFE_DataRouterContext);
  return router ? <NavigationGuard {...props} /> : null;
}
