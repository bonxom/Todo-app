import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  FolderKanban,
  Link2,
  ListTodo,
  Loader2,
  RotateCcw,
  Tag,
  X,
} from "lucide-react";
import { conversationKeys } from "@/features/agent/useInfiniteConversations";
import { ApiError, getApiErrorMessage } from "@/shared/services/apiError";
import { workspaceActionService } from "@/shared/services/workspaceActionService";
import {
  parseWorkspaceSurface,
  type WorkspaceActionInput,
  type WorkspaceCommand,
  type WorkspaceView,
} from "@/shared/types/A2UI/workspace";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import { generateUUID } from "@/shared/utils/id";
import { useAuthStore } from "@/stores/useAuthStore";
import { invalidateWorkspaceQueries } from "../../../api/invalidation";
import MarkdownText from "../MarkdownText";

const INPUT_CLASS =
  "ui-focus-ring box-border min-h-[44px] w-full min-w-0 rounded-[9px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-input-fill,var(--color-surface,#ffffff))] px-2.5 py-2 text-[0.8125rem] text-[var(--v2-ink,var(--color-text,#1f2328))] transition-[border-color,box-shadow] duration-150 focus:border-[var(--v2-accent,var(--color-accent,#456b8c))] focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_16%,transparent)] disabled:cursor-default disabled:opacity-60";

const FIELD_LABEL_CLASS =
  "grid min-w-0 gap-1 text-[0.72rem] font-medium text-[var(--v2-muted,var(--color-text-muted,#667085))]";

const SECONDARY_BTN_CLASS =
  "ui-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] px-3.5 py-2 text-[0.78rem] font-semibold !text-[var(--v2-ink,var(--color-text,#1f2328))] transition-colors duration-150 hover:bg-[var(--v2-input-fill,var(--color-surface-muted,#f1f3f5))] disabled:cursor-default disabled:opacity-45";

const PRIMARY_BTN_CLASS =
  "ui-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-transparent bg-[var(--v2-accent,var(--color-accent,#456b8c))] px-4 py-2 text-[0.78rem] font-semibold !text-[var(--v2-accent-ink,var(--color-primary-text,#ffffff))] transition-opacity duration-150 hover:opacity-90 disabled:cursor-default disabled:opacity-45";

function localDate(value: string) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

function CommandIcon({ action }: { action: WorkspaceCommand["action"] }) {
  if (action.startsWith("project."))
    return (
      <FolderKanban
        size={13}
        className="shrink-0 text-[var(--v2-accent,var(--color-accent,#456b8c))]"
        aria-hidden="true"
      />
    );
  if (action.startsWith("category."))
    return (
      <Tag
        size={13}
        className="shrink-0 text-[var(--v2-accent,var(--color-accent,#456b8c))]"
        aria-hidden="true"
      />
    );
  return (
    <ListTodo
      size={13}
      className="shrink-0 text-[var(--v2-accent,var(--color-accent,#456b8c))]"
      aria-hidden="true"
    />
  );
}

function commandSummary(
  command: WorkspaceCommand,
  targets: Record<string, string> | undefined,
  resolveRef: (ref: string, commandKey: string) => string,
): string | undefined {
  const payload =
    "data" in command
      ? command.data
      : "changes" in command
        ? command.changes
        : {};
  if ("title" in payload && typeof payload.title === "string" && payload.title)
    return payload.title;
  if ("name" in payload && typeof payload.name === "string" && payload.name)
    return payload.name;
  if ("id" in command) {
    return command.id.startsWith("$")
      ? resolveRef(command.id, command.key)
      : (targets?.[command.key] ?? command.id);
  }
  return undefined;
}

export interface WorkspaceSurfaceMessageProps {
  surface: UiSurfaceEnvelope;
  conversationId: string;
  turnId: string;
  disabled?: boolean;
}

export function WorkspaceSurfaceMessage(props: WorkspaceSurfaceMessageProps) {
  const revision = useAuthStore((s) => s.sessionRevision);
  const workspace = parseWorkspaceSurface(props.surface);
  if (!workspace || workspace.resource !== "changes")
    return <MarkdownText text={props.surface.text} />;
  return (
    <WorkspaceContent
      key={`${revision}:${props.conversationId}:${props.turnId}:${props.surface.a2ui.surfaceId}`}
      {...props}
      initial={workspace}
    />
  );
}

function WorkspaceContent({
  surface,
  conversationId,
  turnId,
  disabled = false,
  initial,
}: WorkspaceSurfaceMessageProps & { initial: WorkspaceView }) {
  const { t } = useTranslation("agent");
  const queryClient = useQueryClient();
  const [view, setView] = useState(initial);
  const [commands, setCommands] = useState(initial.commands ?? []);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [showTerminalDetails, setShowTerminalDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [frozen, setFrozen] = useState<WorkspaceActionInput | null>(() =>
    initial.state === "partial"
      ? {
          requestId: surface.a2ui.surfaceId,
          action: "apply",
          commands: initial.commands,
        }
      : null,
  );
  const [error, setError] = useState<string | null>(() =>
    initial.state === "partial"
      ? (initial.result?.failed?.message ?? t("workspacePartial"))
      : null,
  );
  const inFlight = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const failedKey = view.result?.failed?.key;
  const label = (field: string) => t(`workspaceFields.${field}`);
  const stateLabel = (state: string) => t(`workspaceStatuses.${state}`);
  const locked = disabled || busy || frozen !== null;
  const previewResolved =
    view.state === "applied" || view.state === "cancelled";

  const statusPillClass =
    view.state === "applied"
      ? "bg-[var(--color-success-soft,#eaf4ef)] text-[var(--v2-success,var(--color-success,#2f7d5a))]"
      : view.state === "cancelled"
        ? "bg-[var(--v2-input-fill,var(--color-surface-muted,#f1f3f5))] text-[var(--v2-muted,var(--color-text-muted,#667085))]"
        : view.state === "partial"
          ? "bg-[var(--color-warning-soft,#faf0df)] text-[var(--v2-warning,var(--color-warning,#a46a2a))]"
          : "bg-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_13%,transparent)] text-[var(--v2-accent,var(--color-accent,#456b8c))]";

  async function execute(input: WorkspaceActionInput) {
    if (disabled || inFlight.current) return;
    inFlight.current = true;
    const revision = useAuthStore.getState().sessionRevision;
    const current = () =>
      alive.current && useAuthStore.getState().sessionRevision === revision;
    setBusy(true);
    setError(null);
    setFrozen(input);
    try {
      const response = await workspaceActionService.submit(
        { conversationId, turnId, surfaceId: surface.a2ui.surfaceId },
        input,
      );
      if (!current()) return;
      setView(response.workspace);
      setCommands(response.workspace.commands ?? []);
      const partial =
        response.result?.outcome === "partial" ||
        response.workspace.state === "partial";
      if (!partial) setFrozen(null);
      else
        setError(
          response.result?.failed?.message ??
            response.workspace.result?.failed?.message ??
            t("workspacePartial"),
        );
      if (input.action === "apply") {
        await Promise.allSettled([
          invalidateWorkspaceQueries(queryClient),
          queryClient.invalidateQueries({ queryKey: conversationKeys.all }),
        ]);
      } else if (input.action === "cancel") {
        await queryClient.invalidateQueries({ queryKey: conversationKeys.all });
      }
    } catch (failure) {
      if (!current()) return;
      const definitive =
        failure instanceof ApiError &&
        failure.status !== undefined &&
        failure.status >= 400 &&
        failure.status < 500;
      if (definitive) setFrozen(null);
      setError(
        definitive
          ? getApiErrorMessage(failure, t("uiActionFailed"))
          : t("workspaceUncertain"),
      );
    } finally {
      inFlight.current = false;
      if (current()) setBusy(false);
    }
  }

  function submit(
    action: WorkspaceActionInput["action"],
    extra: Partial<WorkspaceActionInput> = {},
  ) {
    if (locked) return;
    void execute({
      requestId: action === "apply" ? surface.a2ui.surfaceId : generateUUID(),
      action,
      ...extra,
    });
  }

  function selectControl(
    value: string,
    options: { value: string; label: string }[],
    onChange: (value: string) => void,
    accessible: string,
    disabledValue = locked,
  ) {
    return (
      <select
        className={INPUT_CLASS}
        aria-label={accessible}
        value={value}
        disabled={disabledValue}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }

  function optionsFor(field: string) {
    if (field === "priority")
      return ["Low", "Medium", "High"].map((value) => ({
        value,
        label: stateLabel(value),
      }));
    if (field === "status")
      return ["in-progress", "completed", "given-up"].map((value) => ({
        value,
        label: stateLabel(value),
      }));
    return [
      ...(field === "projectId"
        ? [{ value: "", label: t("workspaceNone") }]
        : []),
      ...(field === "projectId" ? view.projects : view.categories).map(
        (option) => ({ value: option.id, label: option.name }),
      ),
    ];
  }

  function referenceLabel(reference: string, commandKey: string) {
    const index = commands.findIndex((command) => command.key === commandKey);
    const source = commands
      .slice(0, index)
      .find((command) => command.key === reference.slice(1));
    if (!source) return t("workspaceLinkedItem");
    const values =
      "data" in source
        ? source.data
        : "changes" in source
          ? source.changes
          : {};
    const name =
      "name" in values
        ? values.name
        : "title" in values
          ? values.title
          : undefined;
    return (
      name ||
      view.targets?.[source.key] ||
      t(`workspaceOperations.${source.action.replace(".", "_")}`)
    );
  }

  function previewField(
    command: WorkspaceCommand,
    field: string,
    value: unknown,
  ) {
    if (typeof value !== "string" && value !== null) return null;
    const isReference =
      (field === "projectId" || field === "categoryId") &&
      typeof value === "string" &&
      value.startsWith("$");
    const save = (draft: string) =>
      setCommands((items) =>
        items.map((item) => {
          if (
            item.key !== command.key ||
            !("data" in item || "changes" in item)
          )
            return item;
          const property = "data" in item ? "data" : "changes";
          return {
            ...item,
            [property]: {
              ...("data" in item ? item.data : item.changes),
              [field]: field.endsWith("Date")
                ? draft
                  ? new Date(draft).toISOString()
                  : null
                : field === "projectId"
                  ? draft || null
                  : draft,
            },
          } as WorkspaceCommand;
        }),
      );

    const accessible = `${label(field)}: ${command.key}`;
    const fullRow =
      field === "title" || field === "name" || field === "description";
    const spanClass = fullRow ? "col-span-full" : "";
    const date = field === "startDate" || field === "dueDate";

    if (isReference) {
      return (
        <div
          key={field}
          role="group"
          aria-label={accessible}
          className={`${FIELD_LABEL_CLASS} ${spanClass}`}
        >
          <span>{label(field)}</span>
          <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[9px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_9%,var(--v2-input-fill,var(--color-surface-muted,#f1f3f5)))] px-2.5 py-1.5 text-[0.8125rem] font-medium text-[var(--v2-ink,var(--color-text,#1f2328))] [overflow-wrap:anywhere]">
            <Link2
              size={13}
              className="shrink-0 text-[var(--v2-accent,var(--color-accent,#456b8c))]"
              aria-hidden="true"
            />
            <span>{referenceLabel(value, command.key)}</span>
          </span>
        </div>
      );
    }

    if (["priority", "status", "projectId", "categoryId"].includes(field)) {
      const options =
        field === "status" && command.action.startsWith("project.")
          ? ["active", "completed"].map((v) => ({
              value: v,
              label: stateLabel(v),
            }))
          : optionsFor(field);
      return (
        <label key={field} className={`${FIELD_LABEL_CLASS} ${spanClass}`}>
          <span>{label(field)}</span>
          {selectControl(
            value ?? "",
            options,
            save,
            accessible,
            locked || previewResolved,
          )}
        </label>
      );
    }

    if (field === "description") {
      return (
        <label key={field} className={`${FIELD_LABEL_CLASS} ${spanClass}`}>
          <span>{label(field)}</span>
          <textarea
            className={`${INPUT_CLASS} min-h-[64px] resize-y leading-relaxed`}
            aria-label={accessible}
            rows={2}
            value={value ?? ""}
            disabled={locked || previewResolved}
            onChange={(event) => save(event.target.value)}
          />
        </label>
      );
    }

    if (field === "color") {
      const colorValue = value ?? "#456b8c";
      return (
        <label key={field} className={`${FIELD_LABEL_CLASS} ${spanClass}`}>
          <span>{label(field)}</span>
          <span className="inline-flex min-h-[44px] items-center gap-2.5 rounded-[9px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-input-fill,var(--color-surface,#ffffff))] px-2.5 py-1">
            <input
              className="ui-focus-ring h-7 w-9 shrink-0 cursor-pointer rounded-[6px] border-0 bg-transparent p-0 disabled:cursor-default disabled:opacity-60"
              aria-label={accessible}
              type="color"
              value={colorValue}
              disabled={locked || previewResolved}
              onChange={(event) => save(event.target.value)}
            />
            <span className="font-mono text-[0.75rem] uppercase tracking-[0.03em] text-[var(--v2-muted,var(--color-text-muted,#667085))]">
              {colorValue}
            </span>
          </span>
        </label>
      );
    }

    return (
      <label key={field} className={`${FIELD_LABEL_CLASS} ${spanClass}`}>
        <span>{label(field)}</span>
        <input
          className={`${INPUT_CLASS} ${fullRow ? "font-medium" : ""}`}
          aria-label={accessible}
          type={date ? "datetime-local" : "text"}
          value={date ? localDate(value ?? "") : (value ?? "")}
          disabled={locked || previewResolved}
          onChange={(event) => save(event.target.value)}
        />
      </label>
    );
  }

  const commandList = (
    <ol className="m-0 min-w-0 list-none divide-y divide-[var(--v2-border,var(--color-line,#d9dee5))] border-y border-[var(--v2-border,var(--color-line,#d9dee5))] p-0">
      {commands.map((command, idx) => {
        const isFailed = Boolean(failedKey) && command.key === failedKey;
        const isExpanded = Boolean(expandedKeys[command.key]);
        const operationLabel = t(
          `workspaceOperations.${command.action.replace(".", "_")}`,
        );
        const summary = commandSummary(command, view.targets, referenceLabel);
        const targetName =
          "id" in command
            ? command.id.startsWith("$")
              ? referenceLabel(command.id, command.key)
              : (view.targets?.[command.key] ?? command.id)
            : undefined;
        const entries = Object.entries(
          "data" in command
            ? command.data
            : "changes" in command
              ? command.changes
              : {},
        );
        const rowTitle = summary || operationLabel;
        const panelId = `workspace-command-details-${command.key}`;

        return (
          <li key={command.key} className="min-w-0 py-2">
            <div className="flex min-h-[44px] min-w-0 flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-[8.5rem] flex-1 items-start gap-2 py-1.5">
                <span className="mt-0.5 inline-flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_14%,transparent)] px-1.5 text-[0.68rem] font-bold tabular-nums text-[var(--v2-accent,var(--color-accent,#456b8c))]">
                  {idx + 1}
                </span>
                <span className="mt-1 shrink-0">
                  <CommandIcon action={command.action} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="break-words text-[0.85rem] font-medium leading-[1.35] text-[var(--v2-ink,var(--color-text,#1f2328))]">
                    {rowTitle}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.72rem] text-[var(--v2-muted,var(--color-text-muted,#667085))]">
                    <span>{operationLabel}</span>
                    {targetName && targetName !== rowTitle && (
                      <span className="break-words">· {targetName}</span>
                    )}
                    {isFailed && (
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--color-danger,#b25547)]">
                        <AlertCircle size={12} aria-hidden="true" />
                        <span>
                          {view.result?.failed?.message ?? t("failed")}
                        </span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                aria-expanded={isExpanded}
                aria-controls={panelId}
                aria-label={t("proposalDetailsFor", { title: rowTitle })}
                onClick={() =>
                  setExpandedKeys((prev) => ({
                    ...prev,
                    [command.key]: !prev[command.key],
                  }))
                }
                className="ui-focus-ring inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1 rounded-[9px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] px-2.5 py-1.5 text-[0.75rem] font-medium !text-[var(--v2-ink,var(--color-text,#1f2328))] transition-colors duration-150 hover:bg-[var(--v2-input-fill,var(--color-surface-muted,#f1f3f5))]"
              >
                <span>{t("proposalDetails")}</span>
                <ChevronDown
                  size={14}
                  className={`transition-transform duration-150 ${
                    isExpanded ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
            </div>

            {isExpanded && (
              <div
                id={panelId}
                className="@container/workspace-card mt-1.5 pr-1 pb-2 pl-2 sm:pl-7"
              >
                {entries.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2.5 @[340px]/workspace-card:grid-cols-2">
                    {entries.map(([field, value]) =>
                      previewField(command, field, value),
                    )}
                  </div>
                ) : (
                  <p className="m-0 text-[0.78rem] text-[var(--v2-muted,var(--color-text-muted,#667085))] wrap-anywhere">
                    {operationLabel}
                    {targetName ? `: ${targetName}` : ""}
                  </p>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );

  return (
    <section
      className="flex min-w-0 flex-col gap-2.5 text-[var(--v2-ink,var(--color-text,#1f2328))]"
      aria-label={view.title}
      aria-busy={busy}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <h3 className="m-0 min-w-0 flex-1 break-words text-[0.875rem] font-semibold tracking-[-0.012em] text-[var(--v2-ink,var(--color-text,#1f2328))]">
          {view.title}
        </h3>
        <span
          role={busy || view.state !== "ready" ? "status" : undefined}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[0.71rem] font-semibold ${statusPillClass}`}
        >
          {busy && (
            <Loader2 size={11} className="animate-spin" aria-hidden="true" />
          )}
          {!busy && view.state === "applied" && (
            <CheckCircle2 size={11} aria-hidden="true" />
          )}
          {busy ? t("workspaceSaving") : t(`workspaceStates.${view.state}`)}
        </span>
      </header>

      {(view.result?.results.length ?? 0) > 0 && (
        <p className="m-0 flex items-center gap-1.5 rounded-[10px] bg-[var(--color-success-soft,#eaf4ef)] px-2.5 py-2 text-[0.77rem] font-medium text-[var(--v2-success,var(--color-success,#2f7d5a))]">
          <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
          <span>
            {t("workspaceCommitted", { count: view.result?.results.length })}
          </span>
        </p>
      )}

      {previewResolved ? (
        <div className="min-w-0">
          <button
            type="button"
            aria-expanded={showTerminalDetails}
            onClick={() => setShowTerminalDetails((prev) => !prev)}
            className="ui-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[9px] border border-transparent bg-transparent px-1.5 py-1.5 text-[0.78rem] font-medium !text-[var(--v2-muted,var(--color-text-muted,#667085))] transition-colors duration-150 hover:!text-[var(--v2-ink,var(--color-text,#1f2328))]"
          >
            <span>
              {t("proposalOriginalDetails", { count: commands.length })}
            </span>
            <ChevronDown
              size={14}
              className={`transition-transform duration-150 ${
                showTerminalDetails ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {showTerminalDetails && <div className="mt-1.5">{commandList}</div>}
        </div>
      ) : (
        commandList
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--color-danger-soft,#f9ecea)] px-2.5 py-2 text-[0.77rem] font-medium text-[var(--color-danger,#b25547)]"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </span>
          {frozen && (
            <button
              type="button"
              className={SECONDARY_BTN_CLASS}
              disabled={busy || disabled}
              onClick={() => void execute(frozen)}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>{t("uiActionRetry")}</span>
            </button>
          )}
        </div>
      )}

      {!previewResolved && (
        <footer className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
          <button
            type="button"
            className="ui-focus-ring mr-auto inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-transparent bg-transparent px-3 py-2 text-[0.78rem] font-medium !text-[var(--v2-muted,var(--color-text-muted,#667085))] transition-colors duration-150 hover:bg-[var(--color-danger-soft,#f9ecea)] hover:!text-[var(--color-danger,#b25547)] disabled:cursor-default disabled:opacity-45"
            disabled={locked}
            onClick={() => submit("cancel")}
          >
            <X size={14} aria-hidden="true" />
            <span>{t("workspaceCancel")}</span>
          </button>
          <button
            type="button"
            className={PRIMARY_BTN_CLASS}
            disabled={locked}
            onClick={() => submit("apply", { commands })}
          >
            {busy ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Check size={14} aria-hidden="true" />
            )}
            <span>{t("workspaceApply")}</span>
          </button>
        </footer>
      )}
    </section>
  );
}
