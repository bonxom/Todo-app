import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { useCreateCategoryMutation } from "@/features/categories/api/categoryMutations";
import { getApiErrorMessage } from "@/shared/services/apiError";

/** @param {{onClose: () => void, onCategoryCreated?: (entity: import("@/shared/types/domain").Category) => void, version?: "v1" | "v2", onStateChange?: (state: {dirty: boolean, pending: boolean}) => void}} props */
const AddCategoryForm = ({
  onClose,
  onCategoryCreated,
  onStateChange,
  version = "v1",
}) => {
  const { t } = useTranslation("workspace");
  const isV2 = version === "v2";

  const [name, setName] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [description, setDescription] = useState("");
  const createCategoryMutation = useCreateCategoryMutation();
  const isSubmitting = createCategoryMutation.isPending;
  const saving = useRef(false);
  const dirty = Boolean(name || description);
  useEffect(() => {
    onStateChange?.({ dirty, pending: isSubmitting });
  }, [dirty, isSubmitting, onStateChange]);

  const handleReset = () => {
    setName("");
    setDescription("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving.current) return;
    if (!name.trim()) {
      setSubmitError(t("nameRequired"));
      return;
    }
    saving.current = true;
    onStateChange?.({ dirty: true, pending: true });
    setSubmitError("");

    try {
      const newCategory = {
        name: name.trim(),
        description,
      };

      const response = await createCategoryMutation.mutateAsync(newCategory);

      if (onCategoryCreated) {
        onCategoryCreated(response);
      }

      handleReset();
      onClose();
    } catch (error) {
      console.error("Failed to create category:", error);
      setSubmitError(
        getApiErrorMessage(error, t("failedToCreateCategoryPleaseTryAgain")),
      );
    } finally {
      saving.current = false;
      onStateChange?.({ dirty, pending: false });
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={
        isV2
          ? "grid gap-[18px] [&_label]:text-[12px] [&_label]:font-semibold [&_label]:text-[var(--v2-muted)] [&_legend]:text-[12px] [&_legend]:font-semibold [&_legend]:text-[var(--v2-muted)]"
          : "workspace-form flex flex-col gap-[20px] [&_label]:[font-weight:600] [&_label]:mb-[8px] [&_legend]:[font-weight:600] [&_legend]:mb-[8px] [&_.ui-input::placeholder]:opacity-[0.7] [@media(max-width:600px)]:gap-[17px]"
      }
    >
      <fieldset disabled={isSubmitting} className="contents">
        <div>
          <label
            htmlFor="category-name"
            className="mb-2 block text-sm font-medium text-[color:var(--color-text)]"
          >
            {t("categoryName")}{" "}
            <span className="text-[color:var(--color-danger)]">*</span>
          </label>
          <input
            id="category-name"
            name="category_name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("eGWorkPersonalLearning")}
            className={isV2 ? "v2-input" : "ui-input"}
            required
            maxLength={100}
            autoFocus
            autoComplete="off"
            spellCheck={false}
          />
        </div>

        <div>
          <label
            htmlFor="category-description"
            className="mb-2 block text-sm font-medium text-[color:var(--color-text)]"
          >
            {t("description")}
          </label>
          <textarea
            id="category-description"
            name="category_description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t("describeWhatBelongsInThisCategory")}
            rows={3}
            maxLength={500}
            className={isV2 ? "v2-input" : "ui-input"}
            autoComplete="off"
          />
        </div>

        {submitError && (
          <p
            className="workspace-form-error text-[var(--color-danger)] [background:var(--color-danger-soft)] rounded-[9px] p-[11px_13px] text-[12px] [line-height:1.6]"
            role="alert"
          >
            {submitError}
          </p>
        )}
        <div
          className={
            isV2
              ? "flex flex-wrap items-center justify-end gap-[10px] border-t border-[var(--v2-border)] pt-[18px]"
              : "workspace-form-actions flex justify-end items-center gap-[10px] m-[4px_-28px_0] [background:var(--color-surface)] [border-top:1px_solid_var(--color-line)] sticky bottom-[0] z-1 [&_button]:flex-[initial] [&_button]:rounded-[9px] [&_button]:min-h-[40px] [&_button[type=submit]]:min-w-[120px] [@media(max-width:600px)]:mx-[-20px]"
          }
        >
          <button
            type="button"
            onClick={onClose}
            className={isV2 ? "v2-btn" : "ui-btn-secondary"}
          >
            {t("cancel")}
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className={
              isV2
                ? "v2-btn v2-btn-primary"
                : "ui-btn-primary disabled:cursor-not-allowed disabled:opacity-60"
            }
          >
            {isSubmitting ? t("adding") : t("addCategory")}
          </button>
        </div>
      </fieldset>
    </form>
  );
};

export default AddCategoryForm;
