import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Download,
  File,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  X,
} from "lucide-react";
import { attachmentService } from "@/shared/services/attachmentService";
import type { ChatAttachment } from "@/shared/types/domain";

const IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

function isImageAttachment(file: ChatAttachment): boolean {
  return IMAGE_MIME_TYPES.has(file.mimeType);
}

function formatAttachmentSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    const rounded = Number(mb.toFixed(1));
    return `${rounded} MB`;
  }
  return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}

function getFileTypeMeta(file: ChatAttachment): {
  label: string;
  kind: "pdf" | "csv" | "doc" | "image" | "other";
} {
  const ext = file.name.includes(".")
    ? file.name.split(".").pop()?.toUpperCase() || ""
    : "";

  if (file.mimeType === "application/pdf" || ext === "PDF") {
    return { label: "PDF", kind: "pdf" };
  }
  if (file.mimeType === "text/csv" || ext === "CSV") {
    return { label: "CSV", kind: "csv" };
  }
  if (
    file.mimeType === "text/markdown" ||
    file.mimeType === "text/plain" ||
    ext === "MD" ||
    ext === "TXT"
  ) {
    return { label: ext || "TXT", kind: "doc" };
  }
  if (isImageAttachment(file)) {
    const mimeExt = file.mimeType.split("/")[1]?.toUpperCase();
    return {
      label: ext || (mimeExt === "JPEG" ? "JPG" : mimeExt) || "IMG",
      kind: "image",
    };
  }
  return { label: ext || "FILE", kind: "other" };
}

function useAttachmentDownload(conversationId: string, file: ChatAttachment) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const downloads = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const active = downloads.current;
    return () => {
      for (const [link, timer] of active) {
        clearTimeout(timer);
        URL.revokeObjectURL(link);
      }
      active.clear();
    };
  }, []);

  const download = useCallback(async () => {
    setDownloading(true);
    setDownloadError(false);
    try {
      const blob = await attachmentService.get(conversationId, file.id);
      const link = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = link;
      anchor.download = file.name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      downloads.current.set(
        link,
        setTimeout(() => {
          URL.revokeObjectURL(link);
          downloads.current.delete(link);
        }, 1000),
      );
    } catch {
      setDownloadError(true);
    } finally {
      setDownloading(false);
    }
  }, [conversationId, file.id, file.name]);

  return { downloading, downloadError, download };
}

type LightboxState = {
  file: ChatAttachment;
  url: string;
  metaLabel: string;
  trigger: HTMLElement | null;
  portalTarget: Element;
};

function ImageLightbox({
  active,
  downloading,
  onDownload,
  onClose,
}: {
  active: LightboxState;
  downloading: boolean;
  onDownload: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("agent");
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown, true);
      if (active.trigger?.isConnected) {
        active.trigger.focus();
      }
    };
  }, [active.trigger]);

  return createPortal(
    <div
      className="fixed inset-0 z-[2100] flex items-center justify-center bg-[var(--color-overlay,rgba(12,17,29,0.72))] p-3 backdrop-blur-sm sm:p-6 [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("imagePreview")}
        aria-describedby={titleId}
        className="flex max-h-[92dvh] w-full max-w-[min(860px,96vw)] flex-col overflow-hidden rounded-2xl border border-[var(--v2-glass-border,var(--color-line))] bg-[var(--v2-surface-solid,var(--color-surface))] text-[var(--v2-ink,var(--color-text))] shadow-[var(--v2-shadow-lg,var(--shadow-lg))]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--v2-border,var(--color-line))] px-4 py-3">
          <div id={titleId} className="min-w-0 flex-1">
            <div
              className="truncate text-sm font-semibold"
              title={active.file.name}
            >
              {active.file.name}
            </div>
            <div className="text-xs text-[var(--v2-muted,var(--color-text-muted))]">
              {active.metaLabel}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onDownload}
              disabled={downloading}
              className="ui-focus-ring inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--v2-accent,var(--color-accent))] px-3 py-1.5 text-xs font-semibold text-[var(--v2-accent-ink,#ffffff)]! transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {downloading ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="size-3.5" aria-hidden="true" />
              )}
              <span>{t("download")}</span>
            </button>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label={t("closeImagePreview")}
              className="ui-focus-ring grid size-[38px] cursor-pointer place-items-center rounded-xl border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-input-fill,var(--color-surface-muted))] text-[var(--v2-ink,var(--color-text))]! transition-colors hover:bg-[var(--v2-shell-fill,var(--color-surface))]"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="flex min-h-[200px] flex-1 items-center justify-center overflow-auto bg-[var(--v2-canvas,var(--color-canvas))] p-4">
          <img
            src={active.url}
            alt={active.file.name}
            className="max-h-[74dvh] max-w-full rounded-xl object-contain shadow-[var(--v2-shadow-md,var(--shadow-sm))]"
          />
        </div>
      </div>
    </div>,
    active.portalTarget,
  );
}

function ImageAttachmentTile({
  conversationId,
  file,
  isGrid,
  onOpenLightbox,
}: {
  conversationId: string;
  file: ChatAttachment;
  isGrid: boolean;
  onOpenLightbox: (
    state: LightboxState,
    downloadFn: () => Promise<void>,
  ) => void;
}) {
  const { t } = useTranslation("agent");
  const [url, setUrl] = useState<string>();
  const [loadError, setLoadError] = useState(false);
  const [revision, setRevision] = useState(0);
  const { downloading, downloadError, download } = useAttachmentDownload(
    conversationId,
    file,
  );

  const typeMeta = getFileTypeMeta(file);
  const sizeLabel = formatAttachmentSize(file.size);
  const metaLabel = `${typeMeta.label} · ${sizeLabel}`;

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void attachmentService
      .get(conversationId, file.id, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
        setLoadError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [conversationId, file.id, revision]);

  return (
    <li className={isGrid ? "min-w-0" : "w-full max-w-[280px] min-w-0"}>
      <div
        className={`group relative overflow-hidden rounded-2xl border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-surface-solid,var(--color-surface))] shadow-[var(--v2-shadow-sm,var(--shadow-xs))] ${
          isGrid ? "aspect-[4/3]" : "min-h-[88px] min-w-[140px]"
        }`}
      >
        {loadError ? (
          <div
            role="alert"
            className="flex min-h-[96px] flex-col items-center justify-center gap-1.5 p-3 text-center text-xs text-[var(--v2-ink,var(--color-text))]"
          >
            <ImageIcon
              className="size-4 text-[var(--v2-muted,var(--color-text-muted))]"
              aria-hidden="true"
            />
            <span className="max-w-full truncate font-medium" title={file.name}>
              {file.name}
            </span>
            <span className="text-[var(--v2-muted,var(--color-text-muted))]">
              {t("unableToLoadTheFile")}
            </span>
            <button
              type="button"
              className="ui-focus-ring cursor-pointer rounded-lg border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-input-fill,var(--color-surface-muted))] px-2.5 py-1 text-xs font-medium hover:border-[var(--v2-accent,var(--color-accent))]"
              onClick={() => setRevision((value) => value + 1)}
            >
              {t("tryAgain")}
            </button>
          </div>
        ) : !url ? (
          <div
            aria-label={t("loadingImage")}
            className={`flex items-center justify-center bg-[var(--v2-input-fill,var(--color-surface-muted))] text-[var(--v2-muted,var(--color-text-muted))] ${
              isGrid ? "h-full w-full" : "h-[140px] w-[220px] max-w-full"
            }`}
          >
            <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={(event) => {
                const trigger = event.currentTarget;
                onOpenLightbox(
                  {
                    file,
                    url,
                    metaLabel,
                    trigger,
                    portalTarget: trigger.closest(".v2-app") ?? document.body,
                  },
                  download,
                );
              }}
              aria-label={t("previewImage", { name: file.name })}
              className={`ui-focus-ring block w-full cursor-zoom-in overflow-hidden border-0 bg-transparent p-0 text-left ${
                isGrid
                  ? "h-full"
                  : "flex min-h-[88px] min-w-[140px] items-center justify-center"
              }`}
            >
              <img
                src={url}
                alt={file.name}
                className={`block transition-transform duration-200 group-hover:scale-[1.02] [@media(prefers-reduced-motion:reduce)]:transform-none ${
                  isGrid
                    ? "h-full w-full object-cover"
                    : "max-h-[210px] w-full object-cover"
                }`}
              />
            </button>
            <div className="pointer-events-none absolute top-2 right-2 z-10 flex items-center gap-1.5 opacity-100 transition-opacity duration-150 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
              <span
                aria-hidden="true"
                className="grid size-7 place-items-center rounded-lg border border-white/25 bg-slate-900/65 text-white backdrop-blur-sm"
              >
                <Maximize2 className="size-3.5" />
              </span>
              <button
                type="button"
                disabled={downloading}
                onClick={(event) => {
                  event.stopPropagation();
                  void download();
                }}
                aria-label={t("downloadFile", { name: file.name })}
                title={t("downloadFile", { name: file.name })}
                className="ui-focus-ring pointer-events-auto grid size-7 cursor-pointer place-items-center rounded-lg border border-white/25 bg-slate-900/65 text-white! backdrop-blur-sm transition-colors hover:bg-slate-900/85 disabled:opacity-60"
              >
                {downloading ? (
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Download className="size-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
            {!isGrid && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-slate-900/65 px-2 py-0.5 text-[10.5px] font-semibold text-white opacity-0 backdrop-blur-sm transition-opacity duration-150 group-hover:opacity-100"
              >
                {metaLabel}
              </span>
            )}
          </>
        )}
      </div>
      {downloadError && (
        <div
          role="alert"
          className="mt-1 text-xs text-[var(--color-danger,#b25547)]"
        >
          {t("unableToLoadTheFile")}{" "}
          <button
            type="button"
            className="ui-focus-ring cursor-pointer font-medium underline"
            onClick={() => void download()}
          >
            {t("tryAgain")}
          </button>
        </div>
      )}
    </li>
  );
}

function DocumentAttachmentCard({
  conversationId,
  file,
  spanFull,
}: {
  conversationId: string;
  file: ChatAttachment;
  spanFull: boolean;
}) {
  const { t } = useTranslation("agent");
  const { downloading, downloadError, download } = useAttachmentDownload(
    conversationId,
    file,
  );
  const typeMeta = getFileTypeMeta(file);
  const sizeLabel = formatAttachmentSize(file.size);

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
      className={`min-w-0 max-w-full ${spanFull ? "col-span-2" : "w-full max-w-[290px]"}`}
    >
      <button
        type="button"
        disabled={downloading}
        onClick={() => void download()}
        aria-label={t("downloadFile", { name: file.name })}
        title={file.name}
        className="ui-focus-ring group flex min-h-[48px] w-full max-w-[290px] cursor-pointer items-center gap-2.5 rounded-[14px] border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-input-fill,var(--color-surface))] px-2.5 py-2 text-left text-[var(--v2-ink,var(--color-text))]! shadow-[var(--v2-shadow-sm,var(--shadow-xs))] backdrop-blur-md transition-[background-color,border-color,transform] duration-150 hover:border-[var(--v2-accent,var(--color-accent))] hover:bg-[var(--v2-surface-solid,var(--color-surface))] active:scale-[0.99] disabled:cursor-wait disabled:opacity-80 [@media(prefers-reduced-motion:reduce)]:transform-none [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none"
      >
        <span
          aria-hidden="true"
          className={`grid size-[34px] shrink-0 place-items-center rounded-[10px] ${iconToneClass}`}
        >
          <Icon className="size-[17px]" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[12.5px] leading-tight font-semibold">
            {file.name}
          </span>
          <span className="shrink-0 text-[11px] leading-tight whitespace-nowrap text-[var(--v2-muted,var(--color-text-muted))]">
            {typeMeta.label} · {sizeLabel}
          </span>
        </span>
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-lg text-[var(--v2-muted,var(--color-text-muted))] transition-colors group-hover:bg-[var(--color-accent-soft)] group-hover:text-[var(--v2-accent,var(--color-accent))]"
        >
          {downloading ? (
            <Loader2 className="size-[15px] animate-spin" />
          ) : (
            <Download className="size-[15px]" />
          )}
        </span>
      </button>
      {downloadError && (
        <div
          role="alert"
          className="mt-1 text-xs text-[var(--color-danger,#b25547)]"
        >
          {t("unableToLoadTheFile")}{" "}
          <button
            type="button"
            className="ui-focus-ring cursor-pointer font-medium underline"
            onClick={() => void download()}
          >
            {t("tryAgain")}
          </button>
        </div>
      )}
    </li>
  );
}

export default function AttachmentList({
  conversationId,
  files,
  align = "start",
}: {
  conversationId?: string;
  files?: ChatAttachment[];
  align?: "start" | "end";
}) {
  const { t } = useTranslation("agent");
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [lightboxDownloading, setLightboxDownloading] = useState(false);
  const lightboxDownloadRef = useRef<(() => Promise<void>) | null>(null);

  if (!conversationId || !files?.length) return null;

  const images = files.filter(isImageAttachment);
  const documents = files.filter((file) => !isImageAttachment(file));
  const useImageGrid = images.length > 1;

  const handleOpenLightbox = (
    state: LightboxState,
    downloadFn: () => Promise<void>,
  ) => {
    lightboxDownloadRef.current = downloadFn;
    setLightbox(state);
  };

  const handleLightboxDownload = () => {
    if (!lightboxDownloadRef.current) return;
    setLightboxDownloading(true);
    Promise.resolve(lightboxDownloadRef.current()).finally(() => {
      setLightboxDownloading(false);
    });
  };

  return (
    <div
      className={`max-w-full ${align === "end" ? "flex justify-end" : "mt-2 flex justify-start"}`}
    >
      <ul
        aria-label={t("messageAttachments")}
        className={
          useImageGrid
            ? "m-0 grid w-full max-w-[288px] list-none grid-cols-2 gap-1.5 p-0"
            : `m-0 flex max-w-full list-none flex-col gap-1.5 p-0 ${
                align === "end" ? "items-end" : "items-start"
              }`
        }
      >
        {images.map((file) => (
          <ImageAttachmentTile
            key={`${conversationId}-${file.id}`}
            conversationId={conversationId}
            file={file}
            isGrid={useImageGrid}
            onOpenLightbox={handleOpenLightbox}
          />
        ))}
        {documents.map((file) => (
          <DocumentAttachmentCard
            key={`${conversationId}-${file.id}`}
            conversationId={conversationId}
            file={file}
            spanFull={useImageGrid}
          />
        ))}
      </ul>
      {lightbox && (
        <ImageLightbox
          active={lightbox}
          downloading={lightboxDownloading}
          onDownload={handleLightboxDownload}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}
