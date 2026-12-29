import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { useAdminActor } from "./api/adminQueries";
import { useCanAdmin } from "./api/capabilities";
import {
  announcementErrorCode,
  announcementErrorStatus,
  isActiveAdminActor,
  isAnnouncementSessionAbort,
  useAdminAnnouncements,
  useAnnouncementMutation,
  type Announcement,
  type AnnouncementActionName,
  type AnnouncementAudience,
} from "./api/announcements";

type FormState = {
  title: string;
  body: string;
  audience: AnnouncementAudience;
  startsAt: string;
  endsAt: string;
};

const EMPTY_FORM: FormState = {
  title: "",
  body: "",
  audience: "ALL",
  startsAt: "",
  endsAt: "",
};

type PageFeedback =
  | "conflict"
  | "readOnly"
  | "required"
  | "invalidDate"
  | "invalidPeriod"
  | "notFound"
  | "generic"
  | null;

type DialogFeedback =
  "conflict" | "readOnly" | "forbidden" | "notFound" | "generic" | null;

type ActionRequest = {
  kind: AnnouncementActionName;
  id: string;
  item: Announcement;
  trigger: HTMLElement | null;
};

const pad2 = (value: number): string => String(value).padStart(2, "0");

const formatUtc = (iso: string): string => {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  const date = new Date(parsed);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(
    date.getUTCDate(),
  )} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())} UTC`;
};

export function AnnouncementsPage() {
  const actor = useAdminActor();
  return <AnnouncementsPageContent key={`${actor.id}:${actor.revision}`} />;
}

function AnnouncementsPageContent() {
  const { t } = useTranslation("admin");
  const actor = useAdminActor();
  const canManage = useCanAdmin("announcements.manage");
  const query = useAdminAnnouncements();
  const mutation = useAnnouncementMutation();

  const items = query.data?.items ?? [];

  const formId = useId();
  const dialogTitleId = useId();
  const titleFieldId = `${formId}-title`;
  const bodyFieldId = `${formId}-body`;
  const audienceFieldId = `${formId}-audience`;
  const startsFieldId = `${formId}-starts`;
  const endsFieldId = `${formId}-ends`;

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [writesDisabled, setWritesDisabled] = useState(false);
  const [pageFeedback, setPageFeedback] = useState<PageFeedback>(null);
  const [actionRequest, setActionRequest] = useState<ActionRequest | null>(
    null,
  );
  const [dialogFeedback, setDialogFeedback] = useState<DialogFeedback>(null);

  const mountedRef = useRef(true);
  const pendingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const actionKey = actionRequest
    ? `${actionRequest.kind}:${actionRequest.id}`
    : null;

  useEffect(() => {
    if (actionKey === null) return;
    cancelRef.current?.focus();
  }, [actionKey]);

  const pageFeedbackText = (feedback: Exclude<PageFeedback, null>): string => {
    switch (feedback) {
      case "conflict":
        return t("announcements.conflict");
      case "readOnly":
        return t("announcements.readOnly");
      case "required":
        return t("announcements.validation.required");
      case "invalidDate":
        return t("announcements.validation.date");
      case "invalidPeriod":
        return t("announcements.validation.period");
      case "notFound":
        return t("announcements.validation.notFound");
      default:
        return t("announcements.validation.generic");
    }
  };

  const dialogFeedbackText = (
    feedback: Exclude<DialogFeedback, null>,
  ): string => {
    switch (feedback) {
      case "conflict":
        return t("announcements.conflict");
      case "readOnly":
        return t("announcements.readOnly");
      case "forbidden":
        return t("announcements.dialog.forbidden");
      case "notFound":
        return t("announcements.dialog.notFound");
      default:
        return t("announcements.dialog.generic");
    }
  };

  const resetEditor = () => {
    setEditorOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setPreviewOpen(false);
    setPageFeedback(null);
  };

  const startCreate = () => {
    if (!canManage || writesDisabled) return;
    abortRef.current?.abort();
    setEditingId(null);
    setForm(EMPTY_FORM);
    setPreviewOpen(false);
    setPageFeedback(null);
    setEditorOpen(true);
  };

  const startEdit = (item: Announcement) => {
    if (!canManage || writesDisabled) return;
    abortRef.current?.abort();
    setEditingId(item.id);
    setForm({
      title: item.title,
      body: item.body,
      audience: item.audience,
      startsAt: item.startsAt,
      endsAt: item.endsAt,
    });
    setPreviewOpen(false);
    setPageFeedback(null);
    setEditorOpen(true);
  };

  const updateForm = <K extends keyof FormState>(
    key: K,
    value: FormState[K],
  ) => {
    setForm((previous) => ({ ...previous, [key]: value }));
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || pendingRef.current || writesDisabled) return;
    if (!isActiveAdminActor(actor)) return;

    const title = form.title.trim();
    const body = form.body.trim();
    const audience = form.audience;
    const startsRaw = form.startsAt.trim();
    const endsRaw = form.endsAt.trim();

    if (
      title.length === 0 ||
      title.length > 120 ||
      body.length === 0 ||
      body.length > 2000 ||
      startsRaw.length === 0 ||
      endsRaw.length === 0
    ) {
      setPageFeedback("required");
      return;
    }

    const startsMs = Date.parse(startsRaw);
    const endsMs = Date.parse(endsRaw);
    if (!Number.isFinite(startsMs) || !Number.isFinite(endsMs)) {
      setPageFeedback("invalidDate");
      return;
    }
    if (!(startsMs < endsMs)) {
      setPageFeedback("invalidPeriod");
      return;
    }

    const startsAt = new Date(startsMs).toISOString();
    const endsAt = new Date(endsMs).toISOString();
    const target = editingId
      ? (items.find((item) => item.id === editingId) ?? null)
      : null;
    if (editingId && !target) {
      setPageFeedback("notFound");
      void query.refetch();
      return;
    }

    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    pendingRef.current = true;
    setPending(true);
    setPageFeedback(null);

    try {
      if (editingId && target) {
        await mutation.mutateAsync({
          kind: "update",
          actor,
          body: {
            id: target.id,
            expectedRevision: target.revision,
            title,
            body,
            audience,
            startsAt,
            endsAt,
          },
          signal: controller.signal,
        });
      } else {
        await mutation.mutateAsync({
          kind: "create",
          actor,
          body: { title, body, audience, startsAt, endsAt },
          signal: controller.signal,
        });
      }
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        !isActiveAdminActor(actor)
      ) {
        return;
      }
      pendingRef.current = false;
      setPending(false);
      resetEditor();
    } catch (error) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        !isActiveAdminActor(actor)
      ) {
        return;
      }
      if (isAnnouncementSessionAbort(error)) return;
      pendingRef.current = false;
      setPending(false);
      const status = announcementErrorStatus(error);
      const code = announcementErrorCode(error);
      if (status === 401) return;
      if (status === 403 || code === "ADMIN_WRITES_DISABLED") {
        setWritesDisabled(true);
        setPageFeedback("readOnly");
        return;
      }
      if (status === 409) {
        setPageFeedback("conflict");
        await query.refetch();
        return;
      }
      if (status === 404) {
        setPageFeedback("notFound");
        await query.refetch();
        return;
      }
      if (status === 400) {
        setPageFeedback("required");
        return;
      }
      setPageFeedback("generic");
    }
  };

  const openAction = (
    kind: AnnouncementActionName,
    item: Announcement,
    trigger: HTMLElement | null,
  ) => {
    if (!canManage || writesDisabled || pendingRef.current) return;
    setDialogFeedback(null);
    setActionRequest({ kind, id: item.id, item, trigger });
  };

  const closeAction = () => {
    if (pendingRef.current) return;
    const trigger = actionRequest?.trigger ?? null;
    setActionRequest(null);
    setDialogFeedback(null);
    if (trigger?.isConnected) trigger.focus();
  };

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAction();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const focusables = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const actionItem = actionRequest
    ? (items.find((item) => item.id === actionRequest.id) ?? actionRequest.item)
    : null;

  const confirmAction = async () => {
    if (!actionRequest || !actionItem) return;
    if (!canManage || pendingRef.current || writesDisabled) return;
    if (!isActiveAdminActor(actor)) return;

    const request = actionRequest;
    const target = actionItem;
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    pendingRef.current = true;
    setPending(true);
    setDialogFeedback(null);

    try {
      await mutation.mutateAsync({
        kind: "action",
        actor,
        id: target.id,
        body: { action: request.kind, expectedRevision: target.revision },
        signal: controller.signal,
      });
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        !isActiveAdminActor(actor)
      ) {
        return;
      }
      pendingRef.current = false;
      setPending(false);
      const trigger = request.trigger;
      setActionRequest(null);
      setDialogFeedback(null);
      if (trigger?.isConnected) trigger.focus();
    } catch (error) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        !isActiveAdminActor(actor)
      ) {
        return;
      }
      if (isAnnouncementSessionAbort(error)) return;
      pendingRef.current = false;
      setPending(false);
      const status = announcementErrorStatus(error);
      const code = announcementErrorCode(error);
      if (status === 401) return;
      if (status === 403 || code === "ADMIN_WRITES_DISABLED") {
        setWritesDisabled(true);
        setActionRequest(null);
        setDialogFeedback(null);
        setPageFeedback("readOnly");
        return;
      }
      if (status === 409) {
        setDialogFeedback("conflict");
        await query.refetch();
        return;
      }
      if (status === 404) {
        setDialogFeedback("notFound");
        await query.refetch();
        return;
      }
      if (status === 400) {
        setDialogFeedback("forbidden");
        return;
      }
      setDialogFeedback("generic");
    }
  };

  const showReadOnly = writesDisabled || !canManage;
  const visiblePageFeedback =
    pageFeedback && !(pageFeedback === "readOnly" && showReadOnly)
      ? pageFeedbackText(pageFeedback)
      : null;

  return (
    <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
      <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="m-0 text-xl font-semibold tracking-tight text-[var(--v2-ink)]">
            {t("announcements.heading")}
          </h1>
          <p className="m-0 mt-1 text-sm text-[var(--v2-muted)] [overflow-wrap:anywhere]">
            {t("announcements.subtitle")}
          </p>
        </div>
        <button
          type="button"
          className="v2-btn v2-btn-primary ui-focus-ring min-h-11 w-full shrink-0 sm:w-auto"
          hidden={!canManage}
          disabled={writesDisabled || !canManage}
          onClick={startCreate}
        >
          {t("announcements.create")}
        </button>
      </header>

      {showReadOnly && (
        <p
          role="status"
          aria-live="polite"
          className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3 text-sm text-[var(--v2-warning)] [overflow-wrap:anywhere]"
        >
          {t("announcements.readOnly")}
        </p>
      )}
      {visiblePageFeedback && (
        <p
          role="alert"
          className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3 text-sm text-[var(--color-danger)] [overflow-wrap:anywhere]"
        >
          {visiblePageFeedback}
        </p>
      )}

      {editorOpen && (
        <section
          aria-label={
            editingId
              ? t("announcements.form.editTitle")
              : t("announcements.form.createTitle")
          }
          className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
        >
          <h2 className="m-0 text-base font-semibold text-[var(--v2-ink)]">
            {editingId
              ? t("announcements.form.editTitle")
              : t("announcements.form.createTitle")}
          </h2>
          <form
            className="flex min-w-0 flex-col gap-3"
            noValidate
            onSubmit={(event) => {
              void handleSave(event);
            }}
          >
            <div className="flex min-w-0 flex-col gap-1">
              <label
                htmlFor={titleFieldId}
                className="text-xs font-semibold text-[var(--v2-muted)]"
              >
                {t("announcements.fields.title")}
              </label>
              <input
                id={titleFieldId}
                type="text"
                autoComplete="off"
                maxLength={120}
                className="v2-input min-h-11 min-w-0 max-w-full"
                value={form.title}
                onChange={(event) => updateForm("title", event.target.value)}
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label
                htmlFor={bodyFieldId}
                className="text-xs font-semibold text-[var(--v2-muted)]"
              >
                {t("announcements.fields.body")}
              </label>
              <textarea
                id={bodyFieldId}
                rows={4}
                maxLength={2000}
                className="v2-textarea v2-input min-h-[96px] min-w-0 max-w-full resize-y"
                value={form.body}
                onChange={(event) => updateForm("body", event.target.value)}
              />
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor={audienceFieldId}
                  className="text-xs font-semibold text-[var(--v2-muted)]"
                >
                  {t("announcements.fields.audience")}
                </label>
                <select
                  id={audienceFieldId}
                  className="v2-select v2-input min-h-11 min-w-0 max-w-full"
                  value={form.audience}
                  onChange={(event) =>
                    updateForm(
                      "audience",
                      event.target.value as AnnouncementAudience,
                    )
                  }
                >
                  <option value="ALL">
                    {t("announcements.audiences.ALL")}
                  </option>
                  <option value="FREE">
                    {t("announcements.audiences.FREE")}
                  </option>
                  <option value="PRO">
                    {t("announcements.audiences.PRO")}
                  </option>
                </select>
              </div>
              <div className="hidden sm:block" aria-hidden="true" />
              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor={startsFieldId}
                  className="text-xs font-semibold text-[var(--v2-muted)]"
                >
                  {t("announcements.fields.startsAt")}
                </label>
                <input
                  id={startsFieldId}
                  type="text"
                  autoComplete="off"
                  inputMode="text"
                  placeholder={t("announcements.placeholders.startsAt")}
                  className="v2-input min-h-11 min-w-0 max-w-full"
                  value={form.startsAt}
                  onChange={(event) =>
                    updateForm("startsAt", event.target.value)
                  }
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor={endsFieldId}
                  className="text-xs font-semibold text-[var(--v2-muted)]"
                >
                  {t("announcements.fields.endsAt")}
                </label>
                <input
                  id={endsFieldId}
                  type="text"
                  autoComplete="off"
                  inputMode="text"
                  placeholder={t("announcements.placeholders.endsAt")}
                  className="v2-input min-h-11 min-w-0 max-w-full"
                  value={form.endsAt}
                  onChange={(event) => updateForm("endsAt", event.target.value)}
                />
              </div>
            </div>

            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <button
                type="button"
                className="v2-btn ui-focus-ring min-h-11"
                onClick={() => setPreviewOpen(true)}
              >
                {t("announcements.preview")}
              </button>
              <button
                type="submit"
                className="v2-btn v2-btn-primary ui-focus-ring min-h-11"
                disabled={pending || writesDisabled || !canManage}
                aria-busy={pending}
              >
                {t("announcements.save")}
              </button>
              <button
                type="button"
                className="v2-btn ui-focus-ring min-h-11"
                disabled={pending}
                onClick={resetEditor}
              >
                {t("announcements.cancel")}
              </button>
              {pending && (
                <span
                  role="status"
                  aria-live="polite"
                  className="text-xs font-medium text-[var(--v2-muted)]"
                >
                  {t("announcements.saving")}
                </span>
              )}
            </div>

            {previewOpen && (
              <div
                aria-label={t("announcements.previewTitle")}
                className="flex min-w-0 flex-col gap-1 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
              >
                <p className="m-0 text-xs font-semibold text-[var(--v2-muted)]">
                  {t("announcements.previewTitle")}
                </p>
                {form.title.trim().length > 0 || form.body.trim().length > 0 ? (
                  <>
                    <p className="m-0 whitespace-pre-line text-sm font-semibold [overflow-wrap:anywhere] text-[var(--v2-ink)]">
                      {form.title.trim()}
                    </p>
                    <p className="m-0 whitespace-pre-line text-sm [overflow-wrap:anywhere] text-[var(--v2-ink)]">
                      {form.body.trim()}
                    </p>
                  </>
                ) : (
                  <p className="m-0 text-sm text-[var(--v2-muted)]">
                    {t("announcements.previewEmpty")}
                  </p>
                )}
              </div>
            )}
          </form>
        </section>
      )}

      <section
        aria-label={t("announcements.listTitle")}
        className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
      >
        {query.isError ? (
          <div
            role="alert"
            className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
          >
            <span className="min-w-0 text-sm text-[var(--v2-ink)] [overflow-wrap:anywhere]">
              {t("announcements.loadError")}
            </span>
            <button
              type="button"
              className="v2-btn ui-focus-ring min-h-11"
              onClick={() => {
                void query.refetch();
              }}
            >
              {t("announcements.retry")}
            </button>
          </div>
        ) : query.isPending ? (
          <p
            role="status"
            aria-live="polite"
            className="m-0 text-sm text-[var(--v2-muted)]"
          >
            {t("announcements.loading")}
          </p>
        ) : items.length === 0 ? (
          <p className="m-0 text-sm text-[var(--v2-muted)]">
            {t("announcements.empty")}
          </p>
        ) : (
          <ul className="m-0 flex min-w-0 list-none flex-col gap-3 p-0">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex min-w-0 flex-col gap-2 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="inline-flex min-h-6 items-center rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--v2-ink)]">
                    {t(`announcements.statuses.${item.status}`)}
                  </span>
                  <span className="text-xs font-medium text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                    {t("announcements.item.audience", {
                      audience: t(`announcements.audiences.${item.audience}`),
                    })}
                  </span>
                </div>
                <h2 className="m-0 break-words text-base font-semibold text-[var(--v2-ink)] [overflow-wrap:anywhere]">
                  {item.title}
                </h2>
                <p className="m-0 whitespace-pre-line break-words text-sm text-[var(--v2-ink)] [overflow-wrap:anywhere]">
                  {item.body}
                </p>
                <p className="m-0 break-words text-xs text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                  {t("announcements.item.period", {
                    starts: formatUtc(item.startsAt),
                    ends: formatUtc(item.endsAt),
                  })}
                </p>
                <p className="m-0 break-words text-xs text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                  {t("announcements.item.updated", {
                    updated: formatUtc(item.updatedAt),
                  })}
                </p>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {item.status === "DRAFT" && (
                    <>
                      <button
                        type="button"
                        className="v2-btn ui-focus-ring min-h-11"
                        hidden={!canManage}
                        disabled={!canManage}
                        onClick={() => startEdit(item)}
                      >
                        {t("announcements.edit")}
                      </button>
                      <button
                        type="button"
                        className="v2-btn v2-btn-primary ui-focus-ring min-h-11"
                        hidden={!canManage}
                        disabled={writesDisabled || pending || !canManage}
                        onClick={(event) =>
                          openAction("PUBLISH", item, event.currentTarget)
                        }
                      >
                        {t("announcements.publish")}
                      </button>
                    </>
                  )}
                  {item.status === "PUBLISHED" && (
                    <button
                      type="button"
                      className="v2-btn ui-focus-ring min-h-11 text-[var(--color-danger)]"
                      hidden={!canManage}
                      disabled={writesDisabled || pending || !canManage}
                      onClick={(event) =>
                        openAction("WITHDRAW", item, event.currentTarget)
                      }
                    >
                      {t("announcements.withdraw")}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {actionRequest && actionItem && (
        <div
          className="fixed inset-[0] z-2000 flex items-center justify-center p-4 [background:rgb(14_34_39_/_38%)] [backdrop-filter:blur(8px)] max-sm:items-end max-sm:p-0"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeAction();
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
            onKeyDown={handleDialogKeyDown}
            className="max-h-[min(92dvh,720px)] w-full max-w-[520px] min-w-0 overflow-y-auto rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-5 text-[var(--v2-ink)] shadow-[var(--v2-shadow-lg)] max-sm:rounded-b-none"
          >
            <h2
              id={dialogTitleId}
              className="m-0 mb-3 text-lg font-semibold tracking-tight"
            >
              {actionRequest.kind === "PUBLISH"
                ? t("announcements.dialog.publishTitle")
                : t("announcements.dialog.withdrawTitle")}
            </h2>
            <div className="mb-3 flex min-w-0 flex-col gap-1 text-sm">
              <p className="m-0 break-words font-medium [overflow-wrap:anywhere]">
                {actionItem.title}
              </p>
              <p className="m-0 break-words text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                {t("announcements.dialog.audience", {
                  audience: t(`announcements.audiences.${actionItem.audience}`),
                })}
              </p>
              <p className="m-0 break-words text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                {t("announcements.dialog.period", {
                  starts: formatUtc(actionItem.startsAt),
                  ends: formatUtc(actionItem.endsAt),
                })}
              </p>
            </div>
            <p className="mb-3 text-sm text-[var(--v2-ink)]">
              {actionRequest.kind === "PUBLISH"
                ? t("announcements.dialog.publishBody")
                : t("announcements.dialog.withdrawBody")}
            </p>
            {dialogFeedback && (
              <p
                role="alert"
                className="mb-3 text-sm text-[var(--color-danger)] [overflow-wrap:anywhere]"
              >
                {dialogFeedbackText(dialogFeedback)}
              </p>
            )}
            {pending && (
              <p
                role="status"
                aria-live="polite"
                className="mb-3 text-sm text-[var(--v2-muted)]"
              >
                {actionRequest.kind === "PUBLISH"
                  ? t("announcements.dialog.publishing")
                  : t("announcements.dialog.withdrawing")}
              </p>
            )}
            <div className="flex min-w-0 flex-wrap justify-end gap-2">
              <button
                ref={cancelRef}
                type="button"
                className="v2-btn ui-focus-ring min-h-11"
                disabled={pending}
                onClick={closeAction}
              >
                {t("announcements.cancel")}
              </button>
              <button
                type="button"
                className={[
                  "v2-btn ui-focus-ring min-h-11",
                  actionRequest.kind === "PUBLISH"
                    ? "v2-btn-primary"
                    : "text-[var(--color-danger)]",
                ].join(" ")}
                hidden={!canManage}
                disabled={pending || writesDisabled || !canManage}
                aria-busy={pending}
                onClick={() => {
                  void confirmAction();
                }}
              >
                {actionRequest.kind === "PUBLISH"
                  ? t("announcements.publish")
                  : t("announcements.withdraw")}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default AnnouncementsPage;
