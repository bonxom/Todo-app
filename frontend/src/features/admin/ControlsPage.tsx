import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { AdminActor } from "@/shared/types/admin";
import { useAdminActor } from "./api/adminQueries";
import { useCanAdmin } from "./api/capabilities";
import {
  controlErrorCode,
  controlErrorStatus,
  controlsKey,
  isControlSessionAbort,
  useControls,
  useControlWrite,
  type ControlEntry,
  type ControlKey,
  type ControlRevision,
  type ControlWrite,
  type Rollout,
} from "./api/controls";

type Draft = {
  value: boolean | number;
  maxInput: string;
  mode: "ALL" | "GROUP";
  groupCountInput: string;
  activeGroups: number[];
};

type ConfirmState =
  | {
      kind: "SET";
      key: ControlKey;
      actor: AdminActor;
      value: boolean | number;
      rollout: Rollout;
      expectedRevision: number;
    }
  | {
      kind: "ROLLBACK";
      key: ControlKey;
      actor: AdminActor;
      targetRevision: number;
      expectedRevision: number;
    };

type ErrorKind = "conflict" | "readOnly" | "forbidden" | "notFound" | "generic";

const MAX_COUNT_MIN = 1;
const MAX_COUNT_MAX = 4;
const GROUP_MIN = 2;
const GROUP_MAX = 20;

function draftFromEntry(entry: ControlEntry): Draft {
  const groupCount =
    entry.rollout.mode === "GROUP" ? entry.rollout.groupCount : GROUP_MIN;
  return {
    value: entry.value,
    maxInput: String(entry.value),
    mode: entry.rollout.mode,
    groupCountInput: String(groupCount),
    activeGroups:
      entry.rollout.mode === "GROUP" ? [...entry.rollout.activeGroups] : [],
  };
}

function parseInteger(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function normalizeRollout(
  mode: "ALL" | "GROUP",
  groupCountInput: string,
  activeGroups: number[],
): Rollout | null {
  if (mode === "ALL") return { mode: "ALL" };
  const groupCount = parseInteger(groupCountInput);
  if (groupCount === null || groupCount < GROUP_MIN || groupCount > GROUP_MAX) {
    return null;
  }
  const cleaned = [...new Set(activeGroups)]
    .filter((group) => group >= 0 && group < groupCount)
    .sort((a, b) => a - b);
  return { mode: "GROUP", groupCount, activeGroups: cleaned };
}

function formatRollout(rollout: Rollout, t: TFunction<"admin">): string {
  if (rollout.mode === "ALL") return t("controls.allAccounts");
  const groups =
    rollout.activeGroups.length === 0
      ? t("controls.noActiveGroups")
      : rollout.activeGroups.join(", ");
  return t("controls.rolloutGroupSummary", {
    groupCount: rollout.groupCount,
    groups,
  });
}

function errorKindFrom(error: unknown): ErrorKind {
  const status = controlErrorStatus(error);
  const code = controlErrorCode(error);
  if (status === 409 || code === "PLATFORM_CONFLICT") return "conflict";
  if (code === "ADMIN_WRITES_DISABLED") return "readOnly";
  if (status === 403) return "forbidden";
  if (status === 404) return "notFound";
  return "generic";
}

function focusableIn(dialog: HTMLElement | null): HTMLElement[] {
  if (!dialog) return [];
  return Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter(
    (node) => node.offsetParent !== null || node === document.activeElement,
  );
}

export function ControlsPage() {
  const actor = useAdminActor();
  return (
    <ControlsSession key={`${actor.id}:${actor.revision}`} actor={actor} />
  );
}

function ControlsSession({ actor }: { actor: AdminActor }) {
  const { t } = useTranslation("admin");
  const queryClient = useQueryClient();
  const canManage = useCanAdmin("controls.manage");
  const controlsQuery = useControls();
  const writeMutation = useControlWrite();

  const [editingKey, setEditingKey] = useState<ControlKey | null>(null);
  const [draftKey, setDraftKey] = useState<ControlKey | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [pending, setPending] = useState(false);
  const [writeBlocked, setWriteBlocked] = useState(false);
  const [feedback, setFeedback] = useState<ErrorKind | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<ErrorKind | null>(null);

  const restoreFocusRef = useRef<{
    key: ControlKey;
    mode: "edit" | "rollback";
    targetRevision?: number;
  } | null>(null);
  const editButtonRefs = useRef(new Map<ControlKey, HTMLButtonElement>());
  const rollbackButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pendingRef = useRef(false);
  const mountedRef = useRef(true);
  const confirmRef = useRef<ConfirmState | null>(null);

  useEffect(() => {
    confirmRef.current = confirm;
  }, [confirm]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const closeConfirm = useCallback(
    (
      restoreFocus: boolean,
      collapseEdit = false,
      restoreMode: "edit" | "rollback" = "edit",
    ) => {
      const closing = confirmRef.current;
      abortRef.current?.abort();
      abortRef.current = null;
      pendingRef.current = false;
      setPending(false);
      setConfirmError(null);
      setConfirm(null);
      if (collapseEdit) {
        setEditingKey(null);
      }
      if (restoreFocus && closing) {
        restoreFocusRef.current = {
          key: closing.key,
          mode: restoreMode,
          targetRevision:
            closing.kind === "ROLLBACK" ? closing.targetRevision : undefined,
        };
      } else {
        restoreFocusRef.current = null;
      }
    },
    [],
  );

  useEffect(() => {
    if (confirm !== null) return;
    const request = restoreFocusRef.current;
    if (!request) return;
    restoreFocusRef.current = null;
    const button =
      request.mode === "edit"
        ? editButtonRefs.current.get(request.key)
        : rollbackButtonRefs.current.get(
            `${request.key}:${request.targetRevision ?? ""}`,
          );
    button?.focus();
  }, [confirm, editingKey]);

  useEffect(() => {
    if (confirm !== null) {
      cancelRef.current?.focus();
    }
  }, [confirm]);

  const startEdit = (entry: ControlEntry) => {
    if (!canManage) return;
    setWriteBlocked(false);
    setEditError(null);
    setFeedback(null);
    setEditingKey(entry.key);
    if (draftKey !== entry.key || draft === null) {
      setDraftKey(entry.key);
      setDraft(draftFromEntry(entry));
    }
  };

  const cancelEdit = () => {
    setEditingKey(null);
    setDraftKey(null);
    setDraft(null);
    setEditError(null);
  };

  const buildSetWrite = (
    entry: ControlEntry,
    current: Draft,
  ): ControlWrite | null => {
    const rollout = normalizeRollout(
      current.mode,
      current.groupCountInput,
      current.activeGroups,
    );
    if (rollout === null) {
      setEditError(t("controls.invalidGroupCount"));
      return null;
    }
    if (entry.valueType === "BOOLEAN") {
      return {
        action: "SET",
        key: entry.key,
        expectedRevision: entry.revision,
        value: Boolean(current.value),
        rollout,
      };
    }
    const maxValue = parseInteger(current.maxInput);
    if (
      maxValue === null ||
      maxValue < MAX_COUNT_MIN ||
      maxValue > MAX_COUNT_MAX
    ) {
      setEditError(t("controls.invalidMaxCount"));
      return null;
    }
    return {
      action: "SET",
      key: entry.key,
      expectedRevision: entry.revision,
      value: maxValue,
      rollout,
    };
  };

  const openSetConfirm = (entry: ControlEntry) => {
    if (!canManage || !draft || editingKey !== entry.key) return;
    setEditError(null);
    setConfirmError(null);
    const write = buildSetWrite(entry, draft);
    if (!write || write.action !== "SET") return;
    setSavedNotice(null);
    setConfirm({
      kind: "SET",
      key: entry.key,
      actor,
      value: write.value,
      rollout: write.rollout,
      expectedRevision: write.expectedRevision,
    });
  };

  const openRollbackConfirm = (
    entry: ControlEntry,
    revision: ControlRevision,
  ) => {
    if (!canManage) return;
    setEditError(null);
    setFeedback(null);
    setSavedNotice(null);
    setConfirmError(null);
    setConfirm({
      kind: "ROLLBACK",
      key: entry.key,
      actor,
      targetRevision: revision.revision,
      expectedRevision: entry.revision,
    });
  };

  const submitConfirm = async () => {
    if (!canManage || !confirm || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setConfirmError(null);
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    const body: ControlWrite =
      confirm.kind === "SET"
        ? {
            action: "SET",
            key: confirm.key,
            expectedRevision: confirm.expectedRevision,
            value: confirm.value,
            rollout: confirm.rollout,
          }
        : {
            action: "ROLLBACK",
            key: confirm.key,
            expectedRevision: confirm.expectedRevision,
            targetRevision: confirm.targetRevision,
          };
    try {
      const result = await writeMutation.mutateAsync({
        actor: confirm.actor,
        body,
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      pendingRef.current = false;
      setPending(false);
      setWriteBlocked(false);
      setFeedback(null);
      setSavedNotice(
        t("controls.savedNotice", { revision: result.control.revision }),
      );
      if (confirm.kind === "SET") {
        setEditingKey(null);
        setDraftKey(null);
        setDraft(null);
      }
      closeConfirm(
        true,
        confirm.kind === "SET",
        confirm.kind === "SET" ? "edit" : "rollback",
      );
    } catch (error) {
      if (!mountedRef.current || isControlSessionAbort(error)) return;
      pendingRef.current = false;
      setPending(false);
      const kind = errorKindFrom(error);
      if (kind === "conflict") {
        restoreFocusRef.current = null;
        setConfirmError(null);
        setConfirm(null);
        setSavedNotice(null);
        setFeedback("conflict");
        await queryClient
          .invalidateQueries({ queryKey: controlsKey(confirm.actor) })
          .catch(() => undefined);
        return;
      }
      if (kind === "readOnly") {
        setWriteBlocked(true);
        setConfirmError("readOnly");
        setFeedback("readOnly");
        return;
      }
      if (
        confirm.kind === "ROLLBACK" &&
        (kind === "notFound" || kind === "forbidden")
      ) {
        restoreFocusRef.current = {
          key: confirm.key,
          mode: "rollback",
          targetRevision: confirm.targetRevision,
        };
        setConfirm(null);
        setFeedback(kind);
        await queryClient
          .invalidateQueries({ queryKey: controlsKey(confirm.actor) })
          .catch(() => undefined);
        return;
      }
      setConfirmError(kind);
      setFeedback(kind === "forbidden" ? "forbidden" : "generic");
    }
  };

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      if (pendingRef.current) return;
      closeConfirm(
        true,
        confirm?.kind === "SET",
        confirm?.kind === "SET" ? "edit" : "rollback",
      );
      return;
    }
    if (event.key !== "Tab") return;
    const items = focusableIn(dialogRef.current);
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (!active || active === first || !items.includes(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !items.includes(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  const updateDraft = (patch: Partial<Draft>) => {
    setDraft((previous) => (previous ? { ...previous, ...patch } : previous));
    setEditError(null);
  };

  const orderedEntries = useMemo(() => {
    const loaded = controlsQuery.data?.items ?? [];
    return [...loaded].sort((a, b) => {
      const order: ControlKey[] = [
        "suggestedReplies.enabled",
        "suggestedReplies.maxCount",
      ];
      return order.indexOf(a.key) - order.indexOf(b.key);
    });
  }, [controlsQuery.data?.items]);

  const feedbackKey: string | null =
    confirmError === "readOnly" || writeBlocked
      ? "controls.readOnly"
      : feedback === "conflict"
        ? "controls.conflict"
        : feedback === "readOnly"
          ? "controls.readOnly"
          : feedback === "forbidden"
            ? "controls.forbidden"
            : feedback === "notFound"
              ? "controls.notFound"
              : feedback === "generic"
                ? "controls.genericError"
                : null;

  return (
    <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="text-xl font-semibold text-[var(--v2-ink)]">
          {t("controls.title")}
        </h1>
        <p className="text-sm text-[var(--v2-muted)]">
          {t("controls.subtitle")}
        </p>
      </header>

      {feedbackKey && !confirm && (
        <p
          role="status"
          aria-live="polite"
          className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3 text-sm text-[var(--v2-ink)]"
        >
          {t(feedbackKey)}
        </p>
      )}

      {savedNotice && (
        <p
          role="status"
          aria-live="polite"
          className="m-0 text-sm text-[var(--v2-success)]"
        >
          {savedNotice}
        </p>
      )}

      {controlsQuery.isError ? (
        <div
          role="alert"
          className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4"
        >
          <span className="min-w-0 text-sm text-[var(--v2-ink)]">
            {t("controls.error")}
          </span>
          <button
            type="button"
            className="v2-btn ui-focus-ring min-h-11"
            onClick={() => {
              void controlsQuery.refetch();
            }}
          >
            {t("controls.retry")}
          </button>
        </div>
      ) : controlsQuery.isPending ? (
        <p className="m-0 text-sm text-[var(--v2-muted)]">
          {t("controls.loading")}
        </p>
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          {orderedEntries.map((entry) => {
            const editing = editingKey === entry.key && draft !== null;
            const label =
              entry.key === "suggestedReplies.enabled"
                ? t("controls.enabledLabel")
                : t("controls.maxLabel");
            const description =
              entry.key === "suggestedReplies.enabled"
                ? t("controls.enabledDescription")
                : t("controls.maxDescription");
            const sourceLabel =
              entry.source === "DB"
                ? t("controls.savedRevision", { revision: entry.revision })
                : t("controls.unconfigured");
            const currentValue =
              editing && draft
                ? entry.valueType === "BOOLEAN"
                  ? String(Boolean(draft.value))
                  : draft.maxInput
                : String(entry.value);
            const currentRollout =
              editing && draft
                ? (normalizeRollout(
                    draft.mode,
                    draft.groupCountInput,
                    draft.activeGroups,
                  ) ?? entry.rollout)
                : entry.rollout;
            const groupCountParsed =
              editing && draft ? parseInteger(draft.groupCountInput) : null;
            const groupCountValid =
              groupCountParsed !== null &&
              groupCountParsed >= GROUP_MIN &&
              groupCountParsed <= GROUP_MAX;
            const groupOptions = Array.from(
              {
                length:
                  groupCountValid && groupCountParsed !== null
                    ? groupCountParsed
                    : 0,
              },
              (_, index) => index,
            );
            return (
              <article
                key={entry.key}
                className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3 sm:p-4"
              >
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <h2 className="m-0 break-words text-base font-semibold text-[var(--v2-ink)]">
                      {label}
                    </h2>
                    <p className="m-0 break-all font-mono text-xs text-[var(--v2-muted)]">
                      {entry.key}
                    </p>
                    <p className="m-0 text-sm text-[var(--v2-muted)]">
                      {description}
                    </p>
                  </div>
                  <span
                    className={`inline-flex min-w-0 max-w-full break-words rounded-full border border-[var(--v2-border)] px-2.5 py-1 text-xs font-medium ${
                      entry.source === "DB"
                        ? "text-[var(--v2-ink)]"
                        : "text-[var(--v2-muted)]"
                    }`}
                  >
                    {sourceLabel}
                  </span>
                </div>

                <dl className="m-0 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                      {t("controls.currentValue")}
                    </dt>
                    <dd className="m-0 min-w-0 break-words text-sm text-[var(--v2-ink)]">
                      {currentValue}
                    </dd>
                  </div>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                      {t("controls.rollout")}
                    </dt>
                    <dd className="m-0 min-w-0 break-words text-sm text-[var(--v2-ink)]">
                      {formatRollout(currentRollout, t)}
                    </dd>
                  </div>
                  {entry.updatedAt && (
                    <div className="flex min-w-0 flex-col gap-0.5 sm:col-span-2">
                      <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                        {t("controls.updatedAt", { date: entry.updatedAt })}
                      </dt>
                      <dd className="m-0 min-w-0 break-words text-sm text-[var(--v2-ink)]">
                        {entry.updatedBy
                          ? t("controls.updatedBy", {
                              actorId: entry.updatedBy,
                            })
                          : entry.updatedAt}
                      </dd>
                    </div>
                  )}
                </dl>

                {editing && draft && (
                  <div className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3">
                    {entry.valueType === "BOOLEAN" ? (
                      <label className="inline-flex min-h-11 min-w-0 items-center gap-2 text-sm font-medium text-[var(--v2-ink)]">
                        <input
                          type="checkbox"
                          className="h-5 w-5 shrink-0"
                          checked={Boolean(draft.value)}
                          onChange={(event) =>
                            updateDraft({ value: event.target.checked })
                          }
                        />
                        <span>{t("controls.enabledCheckbox")}</span>
                      </label>
                    ) : (
                      <div className="flex min-w-0 flex-col gap-1">
                        <label
                          htmlFor={`controls-max-${entry.key}`}
                          className="text-xs font-semibold text-[var(--v2-muted)]"
                        >
                          {t("controls.maxLabel")}
                        </label>
                        <input
                          id={`controls-max-${entry.key}`}
                          type="number"
                          inputMode="numeric"
                          min={MAX_COUNT_MIN}
                          max={MAX_COUNT_MAX}
                          step={1}
                          className="v2-input ui-focus-ring w-full min-w-0"
                          value={draft.maxInput}
                          onChange={(event) =>
                            updateDraft({ maxInput: event.target.value })
                          }
                        />
                      </div>
                    )}

                    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                      <legend className="mb-1 p-0 text-xs font-semibold text-[var(--v2-muted)]">
                        {t("controls.rollout")}
                      </legend>
                      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
                        <label className="inline-flex min-h-11 min-w-0 items-center gap-2 text-sm text-[var(--v2-ink)]">
                          <input
                            type="radio"
                            name={`rollout-mode-${entry.key}`}
                            value="ALL"
                            checked={draft.mode === "ALL"}
                            onChange={() => updateDraft({ mode: "ALL" })}
                          />
                          <span>{t("controls.allAccounts")}</span>
                        </label>
                        <label className="inline-flex min-h-11 min-w-0 items-center gap-2 text-sm text-[var(--v2-ink)]">
                          <input
                            type="radio"
                            name={`rollout-mode-${entry.key}`}
                            value="GROUP"
                            checked={draft.mode === "GROUP"}
                            onChange={() => updateDraft({ mode: "GROUP" })}
                          />
                          <span>{t("controls.groups")}</span>
                        </label>
                      </div>
                      {draft.mode === "GROUP" && (
                        <div className="flex min-w-0 flex-col gap-2">
                          <div className="flex min-w-0 flex-col gap-1 sm:max-w-[220px]">
                            <label
                              htmlFor={`controls-groups-${entry.key}`}
                              className="text-xs font-semibold text-[var(--v2-muted)]"
                            >
                              {t("controls.groupCount")}
                            </label>
                            <input
                              id={`controls-groups-${entry.key}`}
                              type="number"
                              inputMode="numeric"
                              min={GROUP_MIN}
                              max={GROUP_MAX}
                              step={1}
                              className="v2-input ui-focus-ring w-full min-w-0"
                              value={draft.groupCountInput}
                              onChange={(event) => {
                                const nextInput = event.target.value;
                                const parsed = parseInteger(nextInput);
                                const nextActive =
                                  parsed !== null &&
                                  parsed >= GROUP_MIN &&
                                  parsed <= GROUP_MAX
                                    ? draft.activeGroups.filter(
                                        (group) => group < parsed,
                                      )
                                    : draft.activeGroups;
                                updateDraft({
                                  groupCountInput: nextInput,
                                  activeGroups: nextActive,
                                });
                              }}
                            />
                          </div>
                          {groupOptions.length > 0 && (
                            <div className="flex min-w-0 flex-wrap gap-x-2 gap-y-0">
                              {groupOptions.map((group) => (
                                <label
                                  key={group}
                                  className="inline-flex min-h-11 min-w-0 items-center gap-2 text-sm text-[var(--v2-ink)]"
                                >
                                  <input
                                    type="checkbox"
                                    checked={draft.activeGroups.includes(group)}
                                    onChange={(event) => {
                                      const next = event.target.checked
                                        ? [...draft.activeGroups, group]
                                        : draft.activeGroups.filter(
                                            (item) => item !== group,
                                          );
                                      updateDraft({
                                        activeGroups: [...new Set(next)].sort(
                                          (a, b) => a - b,
                                        ),
                                      });
                                    }}
                                  />
                                  <span>
                                    {t("controls.groupOption", { group })}
                                  </span>
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </fieldset>

                    {editError && (
                      <p
                        role="alert"
                        className="m-0 text-sm text-[var(--color-danger)]"
                      >
                        {editError}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {!editing ? (
                    <button
                      type="button"
                      ref={(node) => {
                        if (node) {
                          editButtonRefs.current.set(entry.key, node);
                        } else {
                          editButtonRefs.current.delete(entry.key);
                        }
                      }}
                      className="v2-btn ui-focus-ring min-h-11"
                      hidden={!canManage}
                      disabled={!canManage}
                      onClick={() => startEdit(entry)}
                    >
                      {t("controls.edit")}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="v2-btn v2-btn-primary ui-focus-ring min-h-11"
                        disabled={pending || writeBlocked || !canManage}
                        onClick={() => openSetConfirm(entry)}
                      >
                        {t("controls.save")}
                      </button>
                      <button
                        type="button"
                        className="v2-btn ui-focus-ring min-h-11"
                        onClick={cancelEdit}
                      >
                        {t("controls.cancel")}
                      </button>
                    </>
                  )}
                </div>

                <div className="flex min-w-0 flex-col gap-2">
                  <h3 className="m-0 text-sm font-semibold text-[var(--v2-ink)]">
                    {t("controls.historyTitle")}
                  </h3>
                  {entry.revisions.length === 0 ? (
                    <p className="m-0 text-sm text-[var(--v2-muted)]">
                      {t("controls.noRevisions")}
                    </p>
                  ) : (
                    <ul className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
                      {entry.revisions.map((revision) => (
                        <li
                          key={revision.revision}
                          className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-2"
                        >
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="min-w-0 break-words text-sm text-[var(--v2-ink)]">
                              {t("controls.revisionLine", {
                                revision: revision.revision,
                                value: String(revision.value),
                                rollout: formatRollout(revision.rollout, t),
                              })}
                            </span>
                            <span className="min-w-0 break-words text-xs text-[var(--v2-muted)]">
                              {t("controls.revisionMeta", {
                                createdAt: revision.createdAt,
                                actorId: revision.actorId,
                              })}
                            </span>
                          </div>
                          <button
                            type="button"
                            ref={(node) => {
                              const refKey = `${entry.key}:${revision.revision}`;
                              if (node) {
                                rollbackButtonRefs.current.set(refKey, node);
                              } else {
                                rollbackButtonRefs.current.delete(refKey);
                              }
                            }}
                            className="v2-btn ui-focus-ring min-h-11"
                            hidden={!canManage}
                            disabled={pending || writeBlocked || !canManage}
                            onClick={() => openRollbackConfirm(entry, revision)}
                          >
                            {t("controls.rollbackTo", {
                              revision: revision.revision,
                            })}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {confirm !== null && (
        <div
          className="fixed inset-[0] z-2000 flex items-center justify-center p-4 [background:rgb(14_34_39_/_38%)] [backdrop-filter:blur(8px)] max-sm:items-end max-sm:p-0"
          onClick={(event) => {
            if (event.target === event.currentTarget && !pendingRef.current) {
              closeConfirm(
                true,
                confirm?.kind === "SET",
                confirm?.kind === "SET" ? "edit" : "rollback",
              );
            }
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="controls-confirm-title"
            onKeyDown={handleDialogKeyDown}
            className="max-h-[min(92dvh,720px)] w-full max-w-[480px] min-w-0 overflow-y-auto rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-5 text-[var(--v2-ink)] shadow-[var(--v2-shadow-lg)] max-sm:rounded-b-none"
          >
            <h2
              id="controls-confirm-title"
              className="m-0 mb-3 break-words text-lg font-semibold tracking-tight"
            >
              {confirm.kind === "SET"
                ? t("controls.save")
                : t("controls.rollbackTitle", {
                    revision: confirm.targetRevision,
                  })}
            </h2>
            <div className="mb-3 flex min-w-0 flex-col gap-1 break-words text-sm">
              <p className="m-0 font-medium">
                {t("controls.confirmKey", { key: confirm.key })}
              </p>
              {confirm.kind === "SET" ? (
                <>
                  <p className="m-0">
                    {t("controls.confirmValue", {
                      value: String(confirm.value),
                    })}
                  </p>
                  <p className="m-0">
                    {t("controls.confirmRollout", {
                      rollout: formatRollout(confirm.rollout, t),
                    })}
                  </p>
                  <p className="m-0 text-[var(--v2-muted)]">
                    {t("controls.impact")}
                  </p>
                </>
              ) : (
                <p className="m-0 text-[var(--v2-muted)]">
                  {t("controls.rollbackImpact")}
                </p>
              )}
            </div>

            {confirmError && (
              <p
                role="alert"
                className="mb-3 text-sm text-[var(--color-danger)]"
              >
                {t(
                  confirmError === "readOnly"
                    ? "controls.readOnly"
                    : confirmError === "forbidden"
                      ? "controls.forbidden"
                      : confirmError === "notFound"
                        ? "controls.notFound"
                        : "controls.genericError",
                )}
              </p>
            )}

            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                ref={cancelRef}
                className="v2-btn ui-focus-ring min-h-11"
                disabled={pending}
                onClick={() =>
                  closeConfirm(
                    true,
                    confirm?.kind === "SET",
                    confirm?.kind === "SET" ? "edit" : "rollback",
                  )
                }
              >
                {t("controls.cancel")}
              </button>
              <button
                type="button"
                className="v2-btn v2-btn-primary ui-focus-ring min-h-11"
                disabled={pending || writeBlocked || !canManage}
                onClick={() => {
                  void submitConfirm();
                }}
              >
                {confirm.kind === "SET"
                  ? t("controls.save")
                  : t("controls.rollback")}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
