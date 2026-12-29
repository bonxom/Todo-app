import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import MarkdownText from "@/features/tasks/components/chat/MarkdownText";
import { useAdminActor } from "./api/adminQueries";
import { useCanAdmin } from "./api/capabilities";
import {
  isSystemSkillSessionAbort,
  systemSkillErrorCode,
  systemSkillErrorStatus,
  useSkillVersion,
  useSystemSkill,
  useSystemSkillMutation,
  useSystemSkills,
  type SkillDetail,
  type SkillSummary,
  type SkillVersionMetadata,
} from "./api/systemSkills";
import { safeSkillPreviewMarkdown } from "./components/safeSkillPreviewMarkdown";
import {
  SystemSkillEditor,
  type SystemSkillActionKind,
  type SystemSkillEditorSaveInput,
} from "./components/SystemSkillEditor";

type SkillFilter = "active" | "archived";

type Feedback = { tone: "alert" | "status"; key: string };

type ConfirmRequest =
  | {
      id: number;
      kind: "action";
      action: Exclude<SystemSkillActionKind, "ROLLBACK">;
      trigger: HTMLElement | null;
    }
  | {
      id: number;
      kind: "rollback";
      version: SkillVersionMetadata;
      trigger: HTMLElement | null;
    }
  | {
      id: number;
      kind: "leave";
      nav: () => void;
      trigger: HTMLElement | null;
    };

type MutationFailure = { key: string; closeDialog: boolean };

const EMPTY_ITEMS: SkillSummary[] = [];
const A2UI_PREREQUISITES: Record<string, true> = {
  "orbit-workspace": true,
  "ui-composition": true,
};

const blocksConversationTransition = (
  id: string | null | undefined,
  action: SystemSkillActionKind,
): boolean =>
  id === "conversation" && (action === "DISABLE" || action === "ARCHIVE");

function RollbackVersionPreview({
  skillId,
  version,
}: {
  skillId: string;
  version: string;
}) {
  const { t } = useTranslation("admin");
  const query = useSkillVersion(skillId, version);
  if (query.isPending) {
    return (
      <p
        role="status"
        aria-live="polite"
        className="m-0 text-xs text-[var(--v2-muted)]"
      >
        {t("systemSkills.editor.versionLoading")}
      </p>
    );
  }
  if (query.isError || !query.data) {
    return (
      <p role="alert" className="m-0 text-xs text-[var(--color-danger)]">
        {t("systemSkills.editor.versionError")}
      </p>
    );
  }
  const snapshot = query.data.version;
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-2">
      <p className="m-0 break-words text-sm font-medium text-[var(--v2-ink)] [overflow-wrap:anywhere]">
        {snapshot.description}
      </p>
      <div className="min-w-0 break-words text-sm text-[var(--v2-ink)] [&_*]:max-w-full [&_pre]:overflow-x-auto">
        <MarkdownText text={safeSkillPreviewMarkdown(snapshot.instructions)} />
      </div>
    </div>
  );
}

function PublishPreview({ draft }: { draft: SkillDetail["draft"] }) {
  const { t } = useTranslation("admin");
  if (!draft) {
    return (
      <p className="m-0 text-xs text-[var(--v2-muted)]">
        {t("systemSkills.dialog.previewEmpty")}
      </p>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-2">
      <p className="m-0 break-words text-sm font-medium text-[var(--v2-ink)] [overflow-wrap:anywhere]">
        {draft.description}
      </p>
      <p className="m-0 text-xs text-[var(--v2-muted)]">
        {t(`systemSkills.activation.${draft.activation}`)}
      </p>
      <div className="min-w-0 break-words text-sm text-[var(--v2-ink)] [&_*]:max-w-full [&_pre]:overflow-x-auto">
        {draft.instructions.trim().length > 0 ? (
          <MarkdownText text={safeSkillPreviewMarkdown(draft.instructions)} />
        ) : (
          <p className="m-0 text-xs text-[var(--v2-muted)]">
            {t("systemSkills.dialog.previewEmpty")}
          </p>
        )}
      </div>
    </div>
  );
}

export function SystemSkillsPage() {
  const actor = useAdminActor();
  const canRead = useCanAdmin("skills.read");
  const canManage = useCanAdmin("skills.manage");
  if (!canRead) return null;
  return (
    <SystemSkillsSession
      key={`${actor.id}:${actor.revision}`}
      canManage={canManage}
    />
  );
}

function SystemSkillsSession({ canManage }: { canManage: boolean }) {
  const { t } = useTranslation("admin");
  const listQuery = useSystemSkills();
  const mutation = useSystemSkillMutation();

  const items = listQuery.data?.items ?? EMPTY_ITEMS;

  const [filter, setFilter] = useState<SkillFilter>("active");
  const [search, setSearch] = useState("");
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [override, setOverride] = useState<SkillDetail | null>(null);
  const [savedNonce, setSavedNonce] = useState(0);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [writesBlocked, setWritesBlocked] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const detailQuery = useSystemSkill(canManage ? detailId : null);

  const idFieldBase = useId();
  const searchFieldId = `${idFieldBase}-search`;
  const dialogTitleId = `${idFieldBase}-dialog-title`;

  const mountedRef = useRef(true);
  const pendingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const confirmSeqRef = useRef(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const editorHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const draftBaseRef = useRef<{ id: string; revision: number } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (confirm !== null) {
      cancelRef.current?.focus();
    }
  }, [confirm]);

  useEffect(() => {
    if (confirm !== null) return;
    const target = restoreFocusRef.current;
    if (!target) return;
    restoreFocusRef.current = null;
    if (target.isConnected) {
      target.focus();
    } else {
      editorHeadingRef.current?.focus();
    }
  }, [confirm]);

  const status = systemSkillErrorStatus(listQuery.error);
  const errorCode = systemSkillErrorCode(listQuery.error);
  const unavailable =
    listQuery.isError &&
    (status === 404 ||
      errorCode === "SYSTEM_SKILLS_DISABLED" ||
      errorCode === "ADMIN_0003");

  const writesDisabled =
    !canManage || writesBlocked || listQuery.data?.writesEnabled === false;

  const defaultSelectedId = listQuery.isSuccess
    ? ((items.find((item) => !item.archived) ?? items[0])?.id ?? null)
    : null;
  const selectedId = creating ? null : (chosenId ?? defaultSelectedId);

  const overrideDetail =
    override && override.id === selectedId ? override : null;
  const queryDetail = detailQuery.data?.skill ?? null;
  const displayedDetail =
    overrideDetail &&
    (!queryDetail ||
      queryDetail.id !== selectedId ||
      overrideDetail.revision >= queryDetail.revision)
      ? overrideDetail
      : queryDetail && queryDetail.id === selectedId
        ? queryDetail
        : null;

  const selectedSummary =
    selectedId === null
      ? null
      : (items.find((item) => item.id === selectedId) ?? null);

  const activeCount = items.filter((item) => !item.archived).length;
  const archivedCount = items.length - activeCount;
  const draftCount = items.filter((item) => item.hasDraft).length;

  const normalizedSearch = search.trim().toLowerCase();
  const filteredItems = items.filter((item) => {
    if (filter === "archived" ? !item.archived : item.archived) return false;
    if (
      normalizedSearch.length > 0 &&
      !item.id.toLowerCase().includes(normalizedSearch) &&
      !item.description.toLowerCase().includes(normalizedSearch)
    ) {
      return false;
    }
    return true;
  });

  const detailLoading =
    canManage && detailId !== null && detailQuery.isPending && !overrideDetail;
  const detailFailed =
    canManage && detailId !== null && detailQuery.isError && !overrideDetail;

  const handleDirtyChange = useCallback(
    (next: boolean) => {
      setDirty(next);
      if (!next) {
        draftBaseRef.current = null;
        return;
      }
      if (displayedDetail && draftBaseRef.current?.id !== displayedDetail.id) {
        draftBaseRef.current = {
          id: displayedDetail.id,
          revision: displayedDetail.revision,
        };
      }
    },
    [displayedDetail],
  );

  const runFailure = useCallback(
    async (
      error: unknown,
      surface: "editor" | "dialog",
    ): Promise<MutationFailure | null> => {
      if (!mountedRef.current || isSystemSkillSessionAbort(error)) {
        return null;
      }
      const errorStatus = systemSkillErrorStatus(error);
      const code = systemSkillErrorCode(error);
      if (errorStatus === 401) return null;

      if (code === "ADMIN_WRITES_DISABLED" || errorStatus === 503) {
        setWritesBlocked(true);
        const failure = {
          key: "systemSkills.feedback.readOnly",
          closeDialog: true,
        };
        setFeedback({ tone: "alert", key: failure.key });
        return failure;
      }
      if (errorStatus === 403) {
        const failure = {
          key: "systemSkills.feedback.forbidden",
          closeDialog: true,
        };
        setFeedback({ tone: "alert", key: failure.key });
        return failure;
      }
      if (errorStatus === 409) {
        setOverride(null);
        const key =
          surface === "dialog"
            ? "systemSkills.feedback.conflictAction"
            : "systemSkills.feedback.conflict";
        if (surface === "editor") setFeedback({ tone: "alert", key });
        await Promise.allSettled([
          listQuery.refetch(),
          detailId !== null ? detailQuery.refetch() : Promise.resolve(),
        ]);
        return { key, closeDialog: false };
      }
      if (errorStatus === 404) {
        setOverride(null);
        const key = "systemSkills.feedback.notFound";
        setFeedback({ tone: "alert", key });
        await listQuery.refetch().catch(() => undefined);
        return { key, closeDialog: true };
      }
      if (errorStatus === 400) {
        const key =
          code === "SYSTEM_SKILL_DUPLICATE"
            ? "systemSkills.feedback.duplicate"
            : "systemSkills.feedback.invalid";
        if (surface === "editor") {
          setFeedback({ tone: "alert", key });
        }
        return { key, closeDialog: false };
      }
      const key =
        surface === "dialog"
          ? "systemSkills.feedback.uncertain"
          : "systemSkills.feedback.generic";
      if (surface === "editor") setFeedback({ tone: "alert", key });
      await Promise.allSettled([
        listQuery.refetch(),
        detailId !== null ? detailQuery.refetch() : Promise.resolve(),
      ]);
      return { key, closeDialog: false };
    },
    [detailId, detailQuery, listQuery],
  );

  const applyNavigation = (nav: () => void) => {
    abortRef.current?.abort();
    pendingRef.current = false;
    setPending(false);
    setFeedback(null);
    setDialogError(null);
    setConfirm(null);
    setDirty(false);
    draftBaseRef.current = null;
    setEditorEpoch((epoch) => epoch + 1);
    nav();
  };

  const requestNavigation = (
    nav: () => void,
    trigger: HTMLElement | null = null,
  ) => {
    if (pendingRef.current) return;
    if (dirty) {
      confirmSeqRef.current += 1;
      setDialogError(null);
      setConfirm({
        id: confirmSeqRef.current,
        kind: "leave",
        nav: () => {
          restoreFocusRef.current = null;
          applyNavigation(nav);
        },
        trigger,
      });
      return;
    }
    applyNavigation(nav);
  };

  const openSkill = (item: SkillSummary, trigger: HTMLElement | null) => {
    if (!canManage) return;
    if (!creating && detailId === item.id) return;
    requestNavigation(() => {
      if (item.id !== selectedId) {
        setOverride(null);
        setSavedNonce(0);
      }
      setCreating(false);
      setChosenId(item.id);
      setDetailId(item.id);
    }, trigger);
  };

  const startCreate = (trigger: HTMLElement | null) => {
    if (!canManage) return;
    requestNavigation(() => {
      setOverride(null);
      setSavedNonce(0);
      setCreating(true);
      setChosenId(null);
      setDetailId(null);
    }, trigger);
  };

  const backToCatalog = (trigger: HTMLElement | null) => {
    requestNavigation(() => {
      setOverride(null);
      setSavedNonce(0);
      setCreating(false);
      setChosenId(null);
      setDetailId(null);
    }, trigger);
  };

  const openActionConfirm = (
    action: Exclude<SystemSkillActionKind, "ROLLBACK">,
    trigger: HTMLElement | null,
  ) => {
    if (pendingRef.current) return;
    if (
      blocksConversationTransition(displayedDetail?.id ?? selectedId, action)
    ) {
      return;
    }
    confirmSeqRef.current += 1;
    setDialogError(null);
    setConfirm({
      id: confirmSeqRef.current,
      kind: "action",
      action,
      trigger,
    });
  };

  const openRollbackConfirm = (
    version: SkillVersionMetadata,
    trigger: HTMLElement | null,
  ) => {
    if (pendingRef.current) return;
    confirmSeqRef.current += 1;
    setDialogError(null);
    setConfirm({
      id: confirmSeqRef.current,
      kind: "rollback",
      version,
      trigger,
    });
  };

  const handleEditorAction = (
    action: SystemSkillActionKind,
    version?: SkillVersionMetadata,
  ) => {
    if (
      blocksConversationTransition(displayedDetail?.id ?? selectedId, action)
    ) {
      return;
    }
    const active =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (action === "ROLLBACK") {
      if (!version) return;
      openRollbackConfirm(version, active);
      return;
    }
    if (
      action === "DISCARD_DRAFT" &&
      !displayedDetail?.draft &&
      !displayedDetail?.hasDraft
    ) {
      confirmSeqRef.current += 1;
      setDialogError(null);
      setConfirm({
        id: confirmSeqRef.current,
        kind: "leave",
        nav: () => {
          setFeedback({
            tone: "status",
            key: "systemSkills.feedback.leftCatalog",
          });
          setEditorEpoch((epoch) => epoch + 1);
        },
        trigger: active,
      });
      return;
    }
    openActionConfirm(action, active);
  };

  const handleSaveDraft = async (input: SystemSkillEditorSaveInput) => {
    if (!canManage || pendingRef.current || writesDisabled) return;
    if (!creating && !displayedDetail) return;
    setFeedback(null);
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    const draftBase =
      !creating && displayedDetail
        ? draftBaseRef.current?.id === displayedDetail.id
          ? draftBaseRef.current.revision
          : displayedDetail.revision
        : 0;
    pendingRef.current = true;
    setPending(true);

    try {
      const result = creating
        ? await mutation.mutateAsync({
            kind: "create",
            id: "",
            body: {
              id: input.id,
              description: input.description,
              instructions: input.instructions,
              activation: input.activation,
            },
            signal: controller.signal,
          })
        : await mutation.mutateAsync({
            kind: "draft",
            id: input.id,
            body: {
              expectedRevision: draftBase,
              description: input.description,
              instructions: input.instructions,
              activation: input.activation,
            },
            signal: controller.signal,
          });
      if (!mountedRef.current || controller.signal.aborted) return;
      pendingRef.current = false;
      setPending(false);
      setOverride(result.skill);
      draftBaseRef.current = {
        id: result.skill.id,
        revision: result.skill.revision,
      };
      setSavedNonce((nonce) => nonce + 1);
      if (creating) {
        setCreating(false);
        setChosenId(result.skill.id);
        setDetailId(result.skill.id);
        setEditorEpoch((epoch) => epoch + 1);
      }
      setFeedback({
        tone: "status",
        key: "systemSkills.feedback.draftSaved",
      });
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted) return;
      if (isSystemSkillSessionAbort(error)) return;
      pendingRef.current = false;
      setPending(false);
      if (systemSkillErrorStatus(error) === 409 && !creating) {
        draftBaseRef.current = { id: input.id, revision: draftBase };
      }
      await runFailure(error, "editor");
    }
  };

  const closeConfirm = (restoreFocus: boolean) => {
    if (pendingRef.current) return;
    const closing = confirm;
    if (restoreFocus && closing?.trigger) {
      restoreFocusRef.current = closing.trigger;
    }
    setConfirm(null);
    setDialogError(null);
  };

  const confirmDialog = async () => {
    const request = confirm;
    if (!request || pendingRef.current) return;
    if (request.kind !== "leave" && !canManage) {
      closeConfirm(true);
      return;
    }
    if (request.kind === "leave") {
      abortRef.current?.abort();
      pendingRef.current = false;
      setPending(false);
      restoreFocusRef.current = null;
      applyNavigation(request.nav);
      return;
    }
    if (writesDisabled) {
      closeConfirm(true);
      return;
    }
    const detail = displayedDetail;
    if (!detail) return;
    const action = request.kind === "rollback" ? "ROLLBACK" : request.action;
    if (blocksConversationTransition(detail.id, action)) {
      setConfirm(null);
      setDialogError(null);
      return;
    }

    setDialogError(null);
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    pendingRef.current = true;
    setPending(true);
    const body: Record<string, unknown> =
      request.kind === "rollback"
        ? {
            action: "ROLLBACK",
            expectedRevision: detail.revision,
            version: request.version.version,
          }
        : { action: request.action, expectedRevision: detail.revision };

    try {
      const result = await mutation.mutateAsync({
        kind: "action",
        id: detail.id,
        body,
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      pendingRef.current = false;
      setPending(false);
      setOverride(result.skill);
      draftBaseRef.current = {
        id: result.skill.id,
        revision: result.skill.revision,
      };
      if (
        action === "PUBLISH" ||
        action === "DISCARD_DRAFT" ||
        action === "ROLLBACK"
      ) {
        setSavedNonce((nonce) => nonce + 1);
      }
      setFeedback({
        tone: "status",
        key:
          action === "PUBLISH"
            ? "systemSkills.feedback.published"
            : action === "DISCARD_DRAFT"
              ? "systemSkills.feedback.discarded"
              : "systemSkills.feedback.actionDone",
      });
      restoreFocusRef.current = request.trigger;
      setConfirm(null);
      setDialogError(null);
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted) return;
      if (isSystemSkillSessionAbort(error)) return;
      pendingRef.current = false;
      setPending(false);
      const failure = await runFailure(error, "dialog");
      if (!failure) return;
      if (failure.closeDialog) {
        if (request.trigger) restoreFocusRef.current = request.trigger;
        setConfirm(null);
        setDialogError(null);
      } else {
        setDialogError(failure.key);
      }
    }
  };

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (pendingRef.current) return;
      closeConfirm(true);
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const focusables = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (!active || active === first || !focusables.includes(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !focusables.includes(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  const actionLabel = (
    action: Exclude<SystemSkillActionKind, "ROLLBACK">,
  ): string => {
    if (action === "DISCARD_DRAFT") {
      return t("systemSkills.editor.discardDraft");
    }
    if (action === "PUBLISH") return t("systemSkills.actions.publish");
    if (action === "ENABLE") return t("systemSkills.actions.enable");
    if (action === "DISABLE") return t("systemSkills.actions.disable");
    if (action === "ARCHIVE") return t("systemSkills.actions.archive");
    return t("systemSkills.actions.restore");
  };

  const dialogTitle = (request: ConfirmRequest): string => {
    if (request.kind === "leave") return t("systemSkills.dialog.leaveTitle");
    if (request.kind === "rollback") {
      return t("systemSkills.dialog.rollbackTitle", {
        sequence: request.version.sequence,
      });
    }
    if (request.action === "PUBLISH") {
      return t("systemSkills.dialog.publishTitle");
    }
    if (request.action === "ENABLE")
      return t("systemSkills.dialog.enableTitle");
    if (request.action === "DISABLE") {
      return t("systemSkills.dialog.disableTitle");
    }
    if (request.action === "ARCHIVE") {
      return t("systemSkills.dialog.archiveTitle");
    }
    if (request.action === "RESTORE") {
      return t("systemSkills.dialog.restoreTitle");
    }
    return t("systemSkills.dialog.discardTitle");
  };

  const dialogBody = (request: ConfirmRequest): string => {
    if (request.kind === "leave") return t("systemSkills.dialog.leaveBody");
    if (request.kind === "rollback") {
      return t("systemSkills.dialog.rollbackBody");
    }
    if (request.action === "PUBLISH") {
      return t("systemSkills.dialog.publishBody");
    }
    if (request.action === "ENABLE") {
      return t("systemSkills.dialog.enableBody");
    }
    if (request.action === "DISABLE") {
      return t("systemSkills.dialog.disableBody");
    }
    if (request.action === "ARCHIVE") {
      return t("systemSkills.dialog.archiveBody");
    }
    if (request.action === "RESTORE") {
      return t("systemSkills.dialog.restoreBody");
    }
    return t("systemSkills.dialog.discardBody");
  };

  const dialogConfirmLabel = (request: ConfirmRequest): string => {
    if (request.kind === "leave") {
      return t("systemSkills.actions.confirmLeave");
    }
    if (request.kind === "rollback") {
      return t("systemSkills.editor.rollback");
    }
    return actionLabel(request.action);
  };

  const activeDetailId = displayedDetail?.id ?? null;
  const dialogNeedsLiveNotice =
    confirm !== null &&
    (confirm.kind === "rollback" ||
      (confirm.kind === "action" && confirm.action !== "DISCARD_DRAFT"));
  const showA2uiImpact =
    confirm !== null &&
    confirm.kind === "action" &&
    (confirm.action === "DISABLE" || confirm.action === "ARCHIVE") &&
    activeDetailId !== null &&
    A2UI_PREREQUISITES[activeDetailId] === true;

  const summaryStatus = (summary: SkillSummary): string => {
    if (summary.archived) return t("systemSkills.status.archived");
    if (!summary.publishedVersion) return t("systemSkills.status.draftOnly");
    return summary.enabled
      ? t("systemSkills.status.enabled")
      : t("systemSkills.status.disabled");
  };

  const handleListRetry = () => {
    void listQuery.refetch();
  };

  const pageHeader = (
    <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="m-0 text-xl font-semibold tracking-tight text-[var(--v2-ink)]">
          {t("systemSkills.title")}
        </h1>
        <p className="m-0 mt-1 break-words text-sm text-[var(--v2-muted)] [overflow-wrap:anywhere]">
          {t("systemSkills.subtitle")}
        </p>
      </div>
      {!unavailable && listQuery.isSuccess && (
        <button
          type="button"
          className="v2-btn v2-btn-primary ui-focus-ring min-h-11 w-full shrink-0 sm:w-auto"
          hidden={!canManage}
          disabled={writesDisabled || creating || pending || !canManage}
          onClick={(event) => startCreate(event.currentTarget)}
        >
          {t("systemSkills.createSkill")}
        </button>
      )}
    </header>
  );

  if (unavailable) {
    return (
      <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
        {pageHeader}
        <p
          role="status"
          className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3 text-sm text-[var(--v2-muted)] [overflow-wrap:anywhere]"
        >
          {t("systemSkills.unavailable")}
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
      {pageHeader}

      {writesDisabled && (
        <p
          role="status"
          aria-live="polite"
          className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3 text-sm text-[var(--v2-warning)] [overflow-wrap:anywhere]"
        >
          {t("systemSkills.readOnly")}
        </p>
      )}

      {feedback && (
        <p
          role={feedback.tone === "alert" ? "alert" : "status"}
          aria-live={feedback.tone === "alert" ? undefined : "polite"}
          className={[
            "m-0 break-words rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3 text-sm [overflow-wrap:anywhere]",
            feedback.tone === "alert"
              ? "text-[var(--color-danger)]"
              : "text-[var(--v2-ink)]",
          ].join(" ")}
        >
          {t(feedback.key)}
        </p>
      )}

      {listQuery.isError ? (
        <div
          role="alert"
          className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
        >
          <span className="min-w-0 text-sm text-[var(--v2-ink)] [overflow-wrap:anywhere]">
            {t("systemSkills.loadError")}
          </span>
          <button
            type="button"
            className="v2-btn ui-focus-ring min-h-11"
            onClick={handleListRetry}
          >
            {t("systemSkills.retry")}
          </button>
        </div>
      ) : listQuery.isPending ? (
        <p
          role="status"
          aria-live="polite"
          className="m-0 text-sm text-[var(--v2-muted)]"
        >
          {t("systemSkills.loading")}
        </p>
      ) : (
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start">
          <section
            aria-label={t("systemSkills.listTitle")}
            className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3 sm:p-4"
          >
            <div className="flex min-w-0 flex-wrap gap-2">
              <div
                role="tablist"
                aria-label={t("systemSkills.filterLabel")}
                className="inline-flex min-w-0 gap-1 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === "active"}
                  className="v2-btn ui-focus-ring min-h-11 px-3 text-xs"
                  onClick={() => setFilter("active")}
                >
                  {t("systemSkills.filters.active")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === "archived"}
                  className="v2-btn ui-focus-ring min-h-11 px-3 text-xs"
                  onClick={() => setFilter("archived")}
                >
                  {t("systemSkills.filters.archived")}
                </button>
              </div>
            </div>

            <dl className="m-0 flex min-w-0 flex-wrap gap-2 text-xs">
              <div className="inline-flex min-h-6 items-center rounded-full border border-[var(--v2-border)] px-2 py-0.5">
                <dt className="sr-only">{t("systemSkills.counters.total")}</dt>
                <dd className="m-0 text-[var(--v2-muted)]">
                  {t("systemSkills.counters.total", { value: items.length })}
                </dd>
              </div>
              <div className="inline-flex min-h-6 items-center rounded-full border border-[var(--v2-border)] px-2 py-0.5">
                <dt className="sr-only">{t("systemSkills.counters.active")}</dt>
                <dd className="m-0 text-[var(--v2-muted)]">
                  {t("systemSkills.counters.active", { value: activeCount })}
                </dd>
              </div>
              <div className="inline-flex min-h-6 items-center rounded-full border border-[var(--v2-border)] px-2 py-0.5">
                <dt className="sr-only">
                  {t("systemSkills.counters.archived")}
                </dt>
                <dd className="m-0 text-[var(--v2-muted)]">
                  {t("systemSkills.counters.archived", {
                    value: archivedCount,
                  })}
                </dd>
              </div>
              <div className="inline-flex min-h-6 items-center rounded-full border border-[var(--v2-border)] px-2 py-0.5">
                <dt className="sr-only">{t("systemSkills.counters.drafts")}</dt>
                <dd className="m-0 text-[var(--v2-muted)]">
                  {t("systemSkills.counters.drafts", { value: draftCount })}
                </dd>
              </div>
            </dl>

            <div className="flex min-w-0 flex-col gap-1">
              <label
                htmlFor={searchFieldId}
                className="text-xs font-semibold text-[var(--v2-muted)]"
              >
                {t("systemSkills.listSearchLabel")}
              </label>
              <input
                id={searchFieldId}
                type="search"
                autoComplete="off"
                className="v2-input min-h-11 min-w-0 max-w-full"
                placeholder={t("systemSkills.listSearchPlaceholder")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>

            {filteredItems.length === 0 ? (
              <p className="m-0 break-words text-sm text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                {normalizedSearch.length > 0
                  ? t("systemSkills.emptyFiltered")
                  : filter === "archived"
                    ? t("systemSkills.emptyArchived")
                    : t("systemSkills.empty")}
              </p>
            ) : (
              <ul className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
                {filteredItems.map((item) => {
                  const selected = selectedId === item.id;
                  const itemStatus = summaryStatus(item);
                  return (
                    <li key={item.id} className="min-w-0">
                      <button
                        type="button"
                        aria-pressed={selected}
                        className={[
                          "flex w-full min-h-11 min-w-0 flex-col gap-1 rounded-[var(--v2-radius-control)] border p-2 text-left ui-focus-ring transition-colors",
                          selected
                            ? "border-[var(--v2-glass-border)] bg-[var(--v2-shell-fill)]"
                            : "border-[var(--v2-border)] hover:bg-[var(--v2-shell-fill)]",
                        ].join(" ")}
                        onClick={(event) => {
                          if (!canManage) return;
                          openSkill(item, event.currentTarget);
                        }}
                      >
                        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="min-w-0 break-all font-mono text-sm font-semibold text-[var(--v2-ink)]">
                            {item.id}
                          </span>
                          <span className="inline-flex min-h-5 items-center rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-[10px] font-semibold text-[var(--v2-muted)]">
                            {itemStatus}
                          </span>
                          {item.hasDraft && (
                            <span className="inline-flex min-h-5 items-center rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-[10px] font-semibold text-[var(--v2-warning)]">
                              {t("systemSkills.status.draft")}
                            </span>
                          )}
                        </span>
                        <span className="min-w-0 break-words text-xs text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                          {item.description}
                        </span>
                        <span className="min-w-0 break-words text-[11px] text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                          {t("systemSkills.item.activation", {
                            activation: t(
                              `systemSkills.activation.${item.activation}`,
                            ),
                          })}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section
            aria-label={t("systemSkills.selectedTitle")}
            className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3 sm:p-4"
          >
            <h2
              ref={editorHeadingRef}
              tabIndex={-1}
              className="m-0 min-w-0 break-words text-base font-semibold text-[var(--v2-ink)] [overflow-wrap:anywhere]"
            >
              {creating
                ? t("systemSkills.createSkill")
                : t("systemSkills.selectedTitle")}
            </h2>

            {!canManage ? (
              <p className="m-0 text-sm text-[var(--v2-muted)]">
                {t("systemSkills.readOnly")}
              </p>
            ) : creating ? (
              <>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="v2-btn ui-focus-ring min-h-11"
                    disabled={pending}
                    onClick={(event) => backToCatalog(event.currentTarget)}
                  >
                    {t("systemSkills.back")}
                  </button>
                </div>
                <SystemSkillEditor
                  key={`create:${editorEpoch}`}
                  mode="create"
                  detail={null}
                  detailReady
                  writesEnabled={!writesDisabled}
                  pending={pending}
                  savedNonce={savedNonce}
                  onSaveDraft={(input) => {
                    void handleSaveDraft(input);
                  }}
                  onAction={handleEditorAction}
                  onDirtyChange={handleDirtyChange}
                />
              </>
            ) : displayedDetail ? (
              <>
                <SystemSkillEditor
                  key={`${displayedDetail.id}:${editorEpoch}`}
                  mode="existing"
                  detail={displayedDetail}
                  detailReady
                  writesEnabled={!writesDisabled}
                  pending={pending}
                  savedNonce={savedNonce}
                  onSaveDraft={(input) => {
                    void handleSaveDraft(input);
                  }}
                  onAction={handleEditorAction}
                  onDirtyChange={handleDirtyChange}
                />
              </>
            ) : detailLoading ? (
              <p
                role="status"
                aria-live="polite"
                className="m-0 text-sm text-[var(--v2-muted)]"
              >
                {t("systemSkills.loadingDetail")}
              </p>
            ) : detailFailed ? (
              <div
                role="alert"
                className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
              >
                <span className="min-w-0 text-sm text-[var(--v2-ink)] [overflow-wrap:anywhere]">
                  {t("systemSkills.detailError")}
                </span>
                <button
                  type="button"
                  className="v2-btn ui-focus-ring min-h-11"
                  onClick={() => {
                    void detailQuery.refetch();
                  }}
                >
                  {t("systemSkills.retry")}
                </button>
              </div>
            ) : selectedSummary ? (
              <div className="flex min-w-0 flex-col gap-3">
                <button
                  type="button"
                  className="v2-btn v2-btn-primary ui-focus-ring min-h-11 w-fit"
                  hidden={!canManage}
                  disabled={!canManage}
                  onClick={(event) =>
                    openSkill(selectedSummary, event.currentTarget)
                  }
                >
                  {t("systemSkills.open")}
                </button>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="inline-flex min-h-6 items-center rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-xs font-semibold text-[var(--v2-ink)]">
                    {summaryStatus(selectedSummary)}
                  </span>
                  <span className="min-w-0 break-words text-xs text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                    {t("systemSkills.item.activation", {
                      activation: t(
                        `systemSkills.activation.${selectedSummary.activation}`,
                      ),
                    })}
                  </span>
                  {selectedSummary.hasDraft && (
                    <span className="inline-flex min-h-6 items-center rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-xs font-semibold text-[var(--v2-warning)]">
                      {t("systemSkills.status.draft")}
                    </span>
                  )}
                </div>
                <p className="m-0 break-words text-sm text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                  {t("systemSkills.selectedHint")}
                </p>
                <p className="m-0 break-words text-xs text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                  {t("systemSkills.item.updated", {
                    updated: selectedSummary.updatedAt,
                  })}
                </p>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {selectedSummary.publishedVersion &&
                    selectedSummary.enabled && (
                      <button
                        type="button"
                        className="v2-btn ui-focus-ring min-h-11"
                        disabled
                      >
                        {t("systemSkills.actions.disable")}
                      </button>
                    )}
                  {selectedSummary.publishedVersion &&
                    !selectedSummary.enabled &&
                    !selectedSummary.archived && (
                      <button
                        type="button"
                        className="v2-btn ui-focus-ring min-h-11"
                        disabled
                      >
                        {t("systemSkills.actions.enable")}
                      </button>
                    )}
                </div>
              </div>
            ) : (
              <p className="m-0 text-sm text-[var(--v2-muted)]">
                {t("systemSkills.empty")}
              </p>
            )}
          </section>
        </div>
      )}

      {confirm !== null && (
        <div
          className="fixed inset-[0] z-2000 flex items-center justify-center p-4 [background:rgb(14_34_39_/_38%)] [backdrop-filter:blur(8px)] max-sm:items-end max-sm:p-0"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeConfirm(true);
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
            onKeyDown={handleDialogKeyDown}
            className="max-h-[min(92dvh,720px)] w-full max-w-[560px] min-w-0 overflow-y-auto rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-5 text-[var(--v2-ink)] shadow-[var(--v2-shadow-lg)] max-sm:rounded-b-none"
          >
            <h2
              id={dialogTitleId}
              className="m-0 mb-3 break-words text-lg font-semibold tracking-tight [overflow-wrap:anywhere]"
            >
              {dialogTitle(confirm)}
            </h2>
            <p className="mb-3 break-words text-sm text-[var(--v2-ink)] [overflow-wrap:anywhere]">
              {dialogBody(confirm)}
            </p>

            {confirm.kind === "rollback" && displayedDetail && (
              <div className="mb-3 flex min-w-0 flex-col gap-2">
                <p className="m-0 break-words text-xs font-semibold text-[var(--v2-muted)]">
                  {t("systemSkills.dialog.versionLabel", {
                    sequence: confirm.version.sequence,
                    publicationId: confirm.version.publicationId,
                  })}
                </p>
                <p className="m-0 break-words text-sm text-[var(--v2-ink)] [overflow-wrap:anywhere]">
                  {confirm.version.description}
                </p>
                <RollbackVersionPreview
                  skillId={displayedDetail.id}
                  version={confirm.version.version}
                />
              </div>
            )}

            {confirm.kind === "action" && confirm.action === "PUBLISH" && (
              <div className="mb-3 flex min-w-0 flex-col gap-2">
                <h3 className="m-0 text-xs font-semibold text-[var(--v2-muted)]">
                  {t("systemSkills.dialog.publishPreview")}
                </h3>
                <PublishPreview draft={displayedDetail?.draft ?? null} />
              </div>
            )}

            {confirm.kind === "action" &&
              (confirm.action === "DISABLE" || confirm.action === "ARCHIVE") &&
              displayedDetail?.id === "conversation" && (
                <p className="mb-3 break-words text-sm text-[var(--v2-warning)] [overflow-wrap:anywhere]">
                  {t("systemSkills.dialog.requiredConversation")}
                </p>
              )}

            {dialogNeedsLiveNotice && (
              <div className="mb-3 flex min-w-0 flex-col gap-1 text-sm text-[var(--v2-muted)]">
                <p className="m-0 break-words [overflow-wrap:anywhere]">
                  {t("systemSkills.dialog.audience")}
                </p>
                <p className="m-0 break-words [overflow-wrap:anywhere]">
                  {t("systemSkills.dialog.nextTurn")}
                </p>
              </div>
            )}

            {showA2uiImpact && (
              <p className="mb-3 break-words text-sm text-[var(--v2-warning)] [overflow-wrap:anywhere]">
                {t("systemSkills.dialog.a2uiImpact")}
              </p>
            )}

            {dialogError && (
              <p
                role="alert"
                className="mb-3 break-words text-sm text-[var(--color-danger)] [overflow-wrap:anywhere]"
              >
                {t(dialogError)}
              </p>
            )}

            {pending && (
              <p
                role="status"
                aria-live="polite"
                className="mb-3 text-sm text-[var(--v2-muted)]"
              >
                {t("systemSkills.dialog.submitting")}
              </p>
            )}

            <div className="flex min-w-0 flex-wrap justify-end gap-2">
              <button
                ref={cancelRef}
                type="button"
                className="v2-btn ui-focus-ring min-h-11"
                disabled={pending}
                onClick={() => closeConfirm(true)}
              >
                {t("systemSkills.actions.cancel")}
              </button>
              <button
                type="button"
                className={[
                  "v2-btn ui-focus-ring min-h-11",
                  confirm.kind === "action" &&
                  (confirm.action === "ARCHIVE" ||
                    confirm.action === "DISABLE" ||
                    confirm.action === "DISCARD_DRAFT")
                    ? "text-[var(--color-danger)]"
                    : "v2-btn-primary",
                ].join(" ")}
                disabled={pending || writesDisabled}
                aria-busy={pending}
                onClick={() => {
                  void confirmDialog();
                }}
              >
                {dialogConfirmLabel(confirm)}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default SystemSkillsPage;
