import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  File,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  X,
} from "lucide-react";

const IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

function isImageFile(file: File): boolean {
  return (
    IMAGE_MIME_TYPES.has(file.type) ||
    /\.(jpe?g|png|gif|webp)$/i.test(file.name)
  );
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`;
  }
  return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}

function getFileTypeMeta(file: File): {
  label: string;
  kind: "pdf" | "csv" | "doc" | "other";
} {
  const ext = file.name.includes(".")
    ? file.name.split(".").pop()?.toUpperCase() || ""
    : "";
  if (file.type === "application/pdf" || ext === "PDF") {
    return { label: "PDF", kind: "pdf" };
  }
  if (file.type === "text/csv" || ext === "CSV") {
    return { label: "CSV", kind: "csv" };
  }
  if (
    file.type === "text/markdown" ||
    file.type === "text/plain" ||
    ext === "MD" ||
    ext === "TXT"
  ) {
    return { label: ext || "TXT", kind: "doc" };
  }
  return { label: ext || "FILE", kind: "other" };
}

export default function AttachmentComposer({
  files,
  disabled,
  onRemove,
  embedded = false,
  showHint = true,
}: {
  files: File[];
  disabled: boolean;
  onRemove: (index: number) => void;
  embedded?: boolean;
  showHint?: boolean;
}) {
  const { t } = useTranslation("agent");

  const previewUrls = useMemo(
    () =>
      files.map((file) =>
        isImageFile(file) && typeof URL?.createObjectURL === "function"
          ? URL.createObjectURL(file)
          : null,
      ),
    [files],
  );

  useEffect(() => {
    return () => {
      for (const url of previewUrls) {
        if (url && typeof URL?.revokeObjectURL === "function") {
          URL.revokeObjectURL(url);
        }
      }
    };
  }, [previewUrls]);

  if (!files.length) return null;

  return (
    <div
      className={
        embedded
          ? "mb-2 border-b border-[var(--v2-border,var(--color-line))] px-1.5 pt-1.5 pb-3"
          : "mb-2 space-y-2 px-1 pt-1 pb-1"
      }
    >
      <ul
        aria-label={t("selectedAttachments")}
        className="m-0 flex list-none flex-wrap gap-2.5 p-0"
      >
        {files.map((file, index) => {
          const isImage = isImageFile(file);
          const previewUrl = previewUrls[index];
          const sizeLabel = formatFileSize(file.size);

          if (isImage) {
            return (
              <li
                key={`${index}-${file.name}`}
                title={`${file.name} · ${sizeLabel}`}
                className="relative size-[60px] shrink-0 rounded-[13px] border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-surface-solid,var(--color-surface))] shadow-[var(--v2-shadow-sm,var(--shadow-xs))]"
              >
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt=""
                    aria-hidden="true"
                    data-testid="attachment-composer-thumb"
                    className="block size-full rounded-[12px] object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="grid size-full place-items-center text-[var(--v2-muted,var(--color-text-muted))]"
                  >
                    <ImageIcon className="size-5" />
                  </span>
                )}
                <span className="sr-only">{file.name}</span>
                <button
                  type="button"
                  className="ui-focus-ring absolute -top-1.5 -right-1.5 grid size-[22px] cursor-pointer place-items-center rounded-full border border-[var(--v2-surface-solid,var(--color-surface))] bg-[var(--v2-ink,var(--color-text))] text-[var(--v2-canvas,#ffffff)]! shadow-xs transition-transform hover:scale-105 disabled:opacity-50"
                  aria-label={t("removeFile", { name: file.name })}
                  title={t("removeFile", { name: file.name })}
                  disabled={disabled}
                  onClick={() => onRemove(index)}
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              </li>
            );
          }

          const typeMeta = getFileTypeMeta(file);
          const iconToneClass =
            typeMeta.kind === "pdf"
              ? "bg-[var(--color-danger-soft)] text-[var(--color-danger)]"
              : typeMeta.kind === "csv"
                ? "bg-[var(--color-success-soft)] text-[var(--color-success)]"
                : typeMeta.kind === "doc"
                  ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                  : "bg-[var(--v2-shell-fill,var(--color-surface-muted))] text-[var(--v2-muted,var(--color-text-muted))]";
          const Icon =
            typeMeta.kind === "csv"
              ? FileSpreadsheet
              : typeMeta.kind === "pdf" || typeMeta.kind === "doc"
                ? FileText
                : File;

          return (
            <li
              key={`${index}-${file.name}`}
              className="relative flex h-[60px] max-w-[240px] min-w-0 items-center gap-2.5 rounded-[13px] border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-input-fill,var(--color-surface))] py-2 pr-3 pl-2 text-[var(--v2-ink,var(--color-text))] shadow-[var(--v2-shadow-sm,var(--shadow-xs))]"
            >
              <span
                aria-hidden="true"
                className={`grid size-9 shrink-0 place-items-center rounded-[10px] ${iconToneClass}`}
              >
                <Icon className="size-[17px]" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span
                  className="truncate text-[12.5px] leading-tight font-semibold"
                  title={file.name}
                >
                  {file.name}
                </span>
                <span className="shrink-0 text-[11px] leading-tight whitespace-nowrap text-[var(--v2-muted,var(--color-text-muted))]">
                  {typeMeta.label} · {sizeLabel}
                </span>
              </span>
              <button
                type="button"
                className="ui-focus-ring absolute -top-1.5 -right-1.5 grid size-[22px] cursor-pointer place-items-center rounded-full border border-[var(--v2-surface-solid,var(--color-surface))] bg-[var(--v2-ink,var(--color-text))] text-[var(--v2-canvas,#ffffff)]! shadow-xs transition-transform hover:scale-105 disabled:opacity-50"
                aria-label={t("removeFile", { name: file.name })}
                title={t("removeFile", { name: file.name })}
                disabled={disabled}
                onClick={() => onRemove(index)}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {showHint && (
        <p className="m-0 text-xs text-[var(--v2-muted,var(--color-text-muted))]">
          {t("attachmentMessageHint")}
        </p>
      )}
    </div>
  );
}
