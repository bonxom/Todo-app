import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LogOut } from "lucide-react";
import { useLogoutMutation } from "@/features/auth/api/authMutations";
import V2Dialog from "./V2Dialog";

const signOutClass =
  "v2-btn min-h-[44px] justify-center gap-2 border-[#ab3c35]! bg-[#ab3c35]! text-white! hover:bg-[#94332d]! disabled:opacity-60";

export default function V2ProfileSignOut() {
  const { t } = useTranslation("v2");
  const navigate = useNavigate();
  const logout = useLogoutMutation();
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  const closeConfirmation = () => {
    if (!logout.isPending) setIsConfirmOpen(false);
  };

  const signOut = async () => {
    if (logout.isPending) return;
    try {
      await logout.mutateAsync();
    } catch {
      // The shared mutation clears the session and cache even on API failure.
    } finally {
      navigate("/");
    }
  };

  return (
    <>
      <button
        type="button"
        className={`${signOutClass} w-full`}
        onClick={() => setIsConfirmOpen(true)}
        disabled={logout.isPending}
      >
        <LogOut size={18} aria-hidden="true" />
        {t("signOut")}
      </button>
      <V2Dialog
        open={isConfirmOpen}
        title={t("signOut")}
        onClose={closeConfirmation}
        className="max-w-md"
      >
        <p className="mb-5 text-sm text-[var(--v2-ink)]">
          {t("signOutConfirm")}
        </p>
        <div className="flex justify-end gap-3">
          <button
            type="button"
            className="v2-btn min-h-[44px] px-4"
            onClick={closeConfirmation}
            disabled={logout.isPending}
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            className={`${signOutClass} px-4`}
            onClick={() => void signOut()}
            disabled={logout.isPending}
            aria-busy={logout.isPending}
          >
            {t("signOut")}
          </button>
        </div>
      </V2Dialog>
    </>
  );
}
