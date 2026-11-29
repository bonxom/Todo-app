import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type TouchEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  GalleryHorizontalEnd,
  Link2,
  List,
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

const MAX_DOT_INDICATORS = 7;
const SWIPE_THRESHOLD_PX = 40;

const INPUT_CLASS =
  "ui-focus-ring box-border min-h-[44px] w-full min-w-0 rounded-[9px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-input-fill,var(--color-surface,#ffffff))] px-2.5 py-2 text-[0.8125rem] text-[var(--v2-ink,var(--color-text,#1f2328))] transition-[border-color,box-shadow] duration-150 focus:border-[var(--v2-accent,var(--color-accent,#456b8c))] focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_16%,transparent)] disabled:cursor-default disabled:opacity-60";

const FIELD_LABEL_CLASS =
  "grid min-w-0 gap-1 text-[0.72rem] font-medium text-[var(--v2-muted,var(--color-text-muted,#667085))]";

const SECONDARY_GLASS_BTN_CLASS =
  "task-proposal-glass-btn ui-focus-ring relative inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[linear-gradient(145deg,var(--v2-glass-fill,var(--color-surface,#ffffff)),var(--v2-shell-fill,var(--color-surface-muted,#f1f3f5)))] px-3.5 py-1.5 text-[0.78rem] font-semibold !text-[var(--v2-ink,var(--color-text,#1f2328))] shadow-[inset_0_1px_0_var(--v2-glass-border,rgb(255_255_255_/_85%)),inset_0_-1px_0_color-mix(in_srgb,var(--v2-border,var(--color-line,#d9dee5))_70%,transparent),0_4px_12px_-6px_rgb(16_45_55_/_20%),0_1px_2px_rgb(16_45_55_/_6%)] backdrop-blur-[12px] backdrop-saturate-150 transition-[background-color,border-color,box-shadow,transform,opacity] duration-150 hover:border-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_38%,var(--v2-border,var(--color-line,#d9dee5)))] hover:shadow-[inset_0_1px_0_var(--v2-glass-border,rgb(255_255_255_/_95%)),0_6px_16px_-8px_var(--v2-accent,var(--color-accent,#456b8c))] active:translate-y-[1px] disabled:cursor-default disabled:opacity-45 disabled:active:translate-y-0";

const PRIMARY_GLASS_BTN_CLASS =
  "task-proposal-glass-btn ui-focus-ring relative inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-full border border-[color-mix(in_srgb,var(--v2-glass-border,rgb(255_255_255_/_50%))_45%,transparent)] bg-[linear-gradient(155deg,color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_86%,#ffffff),var(--v2-accent,var(--color-accent,#456b8c))_58%,color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_88%,#000000))] px-4 py-1.5 text-[0.78rem] font-semibold !text-[var(--v2-accent-ink,var(--color-primary-text,#ffffff))] shadow-[inset_0_1px_0_rgb(255_255_255_/_46%),inset_0_-1px_0_rgb(0_0_0_/_14%),0_8px_18px_-8px_var(--v2-accent,var(--color-accent,#456b8c))] backdrop-blur-[12px] backdrop-saturate-150 transition-[filter,box-shadow,transform,opacity] duration-150 hover:brightness-[1.06] active:translate-y-[1px] disabled:cursor-default disabled:opacity-45 disabled:active:translate-y-0";

type ViewMode = "slide" | "list";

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
  const [viewMode, setViewMode] = useState<ViewMode>("slide");
  const [activeIndex, setActiveIndex] = useState(0);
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
  const touchStartRef = useRef<{
    x: number;
    y: number;
    ignore: boolean;
  } | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const totalCount = commands.length;
  const hasMultiple = totalCount > 1;
  const safeIndex = totalCount > 0 ? Math.min(activeIndex, totalCount - 1) : 0;
  const effectiveViewMode: ViewMode = hasMultiple ? viewMode : "slide";
  const currentCommand = commands[safeIndex];
  const failedKey = view.result?.failed?.key;

  const goToSlide = (nextIndex: number) => {
    if (totalCount === 0) return;
    setActiveIndex(Math.max(0, Math.min(totalCount - 1, nextIndex)));
    setViewMode("slide");
  };

  const handleNavKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowLeft" && safeIndex > 0) {
      event.preventDefault();
      goToSlide(safeIndex - 1);
    } else if (event.key === "ArrowRight" && safeIndex < totalCount - 1) {
      event.preventDefault();
      goToSlide(safeIndex + 1);
    }
  };

  const handleTouchStart = (event: TouchEvent<HTMLElement>) => {
    if (!hasMultiple || event.touches.length !== 1) return;
    const target = event.target as HTMLElement | null;
    const ignore = Boolean(
      target?.closest("input, textarea, select, option, button"),
    );
    const touch = event.touches[0]!;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, ignore };
  };

  const handleTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.ignore || event.changedTouches.length !== 1) return;
    const touch = event.changedTouches[0]!;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (
      Math.abs(deltaX) < SWIPE_THRESHOLD_PX ||
      Math.abs(deltaX) <= Math.abs(deltaY) * 1.2
    ) {
      return;
    }
    if (deltaX < 0 && safeIndex < totalCount - 1) {
      goToSlide(safeIndex + 1);
    } else if (deltaX > 0 && safeIndex > 0) {
      goToSlide(safeIndex - 1);
    }
  };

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

  const currentEntries = currentCommand
    ? Object.entries(
        "data" in currentCommand
          ? currentCommand.data
          : "changes" in currentCommand
            ? currentCommand.changes
            : {},
      )
    : [];
  const currentTargetName =
    currentCommand && "id" in currentCommand
      ? currentCommand.id.startsWith("$")
        ? referenceLabel(currentCommand.id, currentCommand.key)
        : (view.targets?.[currentCommand.key] ?? currentCommand.id)
      : undefined;

  return (
    <section
      className="a2ui-glass-shell @container/workspace-preview flex min-w-0 flex-col gap-2.5 overflow-hidden p-3 text-[var(--v2-ink,var(--color-text,#1f2328))] sm:p-3.5"
      aria-label={view.title}
      aria-busy={busy}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--v2-border,var(--color-line,#d9dee5))] pb-2">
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

      {hasMultiple && (
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-input-fill,var(--color-surface-muted,#f1f3f5))] px-2.5 py-0.5 text-[0.72rem] font-semibold tabular-nums text-[var(--v2-muted,var(--color-text-muted,#667085))]">
            {safeIndex + 1} / {totalCount}
          </span>
          <div
            role="group"
            aria-label={t("proposalViewMode")}
            className="inline-flex items-center rounded-[10px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-input-fill,var(--color-surface-muted,#f1f3f5))] p-0.5"
          >
            <button
              type="button"
              aria-label={t("proposalSlideView")}
              title={t("proposalSlideView")}
              aria-pressed={effectiveViewMode === "slide"}
              onClick={() => setViewMode("slide")}
              className={`ui-focus-ring inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] border-0 transition-colors duration-150 ${
                effectiveViewMode === "slide"
                  ? "bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] !text-[var(--v2-accent,var(--color-accent,#456b8c))] shadow-[var(--v2-shadow-sm,var(--shadow-xs))]"
                  : "bg-transparent !text-[var(--v2-muted,var(--color-text-muted,#667085))] hover:!text-[var(--v2-ink,var(--color-text,#1f2328))]"
              }`}
            >
              <GalleryHorizontalEnd size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={t("proposalListView")}
              title={t("proposalListView")}
              aria-pressed={effectiveViewMode === "list"}
              onClick={() => setViewMode("list")}
              className={`ui-focus-ring inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] border-0 transition-colors duration-150 ${
                effectiveViewMode === "list"
                  ? "bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] !text-[var(--v2-accent,var(--color-accent,#456b8c))] shadow-[var(--v2-shadow-sm,var(--shadow-xs))]"
                  : "bg-transparent !text-[var(--v2-muted,var(--color-text-muted,#667085))] hover:!text-[var(--v2-ink,var(--color-text,#1f2328))]"
              }`}
            >
              <List size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {effectiveViewMode === "slide" && currentCommand ? (
        <div
          data-workspace-slide-card={currentCommand.key}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className={`@container/workspace-card min-w-0 overflow-hidden rounded-[14px] border transition-[border-color,background-color,opacity] duration-150 ${
            previewResolved
              ? "border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[color-mix(in_srgb,var(--v2-surface-solid,var(--color-surface-muted,#f1f3f5))_68%,transparent)]"
              : "border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[color-mix(in_srgb,var(--v2-surface-solid,var(--color-surface,#ffffff))_82%,transparent)] shadow-[inset_0_1px_0_color-mix(in_srgb,var(--v2-glass-border,rgb(255_255_255_/_60%))_70%,transparent),var(--v2-shadow-sm,var(--shadow-xs))]"
          }`}
        >
          <div className="p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[0.78rem] font-semibold text-[var(--v2-ink,var(--color-text,#1f2328))]">
                <span className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_14%,transparent)] px-1.5 text-[0.68rem] font-bold tabular-nums text-[var(--v2-accent,var(--color-accent,#456b8c))]">
                  {safeIndex + 1}
                </span>
                <CommandIcon action={currentCommand.action} />
                <span>
                  {t(
                    `workspaceOperations.${currentCommand.action.replace(".", "_")}`,
                  )}
                </span>
              </span>
              {currentTargetName && (
                <span className="max-w-full truncate rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-input-fill,var(--color-surface-muted,#f1f3f5))] px-2 py-0.5 text-[0.72rem] font-medium text-[var(--v2-muted,var(--color-text-muted,#667085))]">
                  {currentTargetName}
                </span>
              )}
            </div>

            {currentEntries.length > 0 && (
              <div className="grid grid-cols-1 gap-2.5 @[340px]/workspace-card:grid-cols-2">
                {currentEntries.map(([field, value]) =>
                  previewField(currentCommand, field, value),
                )}
              </div>
            )}
          </div>

          {hasMultiple && (
            <nav
              aria-label={t("workspaceSlideNavigation")}
              onKeyDown={handleNavKeyDown}
              className="flex items-center justify-between gap-2 border-t border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[color-mix(in_srgb,var(--v2-input-fill,var(--color-surface-muted,#f1f3f5))_60%,transparent)] px-2 py-1.5"
            >
              <button
                type="button"
                disabled={safeIndex === 0}
                onClick={() => goToSlide(safeIndex - 1)}
                aria-label={t("workspacePreviousStep")}
                title={t("workspacePreviousStep")}
                className="ui-focus-ring inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border-0 bg-transparent !text-[var(--v2-ink,var(--color-text,#1f2328))] transition-colors duration-150 hover:bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] disabled:cursor-default disabled:opacity-30"
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>

              <div className="flex min-w-0 flex-1 items-center justify-center gap-2.5">
                {totalCount <= MAX_DOT_INDICATORS ? (
                  <div className="flex items-center gap-1.5">
                    {commands.map((dotCommand, idx) => {
                      const isDotActive = idx === safeIndex;
                      const isDotFailed =
                        Boolean(failedKey) && dotCommand.key === failedKey;
                      return (
                        <button
                          key={dotCommand.key}
                          type="button"
                          onClick={() => goToSlide(idx)}
                          aria-label={t("workspaceGoToStep", {
                            index: idx + 1,
                          })}
                          aria-current={isDotActive ? "step" : undefined}
                          className={`ui-focus-ring h-1.5 cursor-pointer rounded-full border-0 p-0 transition-all duration-150 ${
                            isDotActive ? "w-5" : "w-1.5"
                          } ${
                            isDotFailed
                              ? "bg-[var(--color-danger,#b25547)]"
                              : isDotActive
                                ? "bg-[var(--v2-accent,var(--color-accent,#456b8c))]"
                                : "bg-[color-mix(in_srgb,var(--v2-muted,var(--color-text-muted,#667085))_38%,transparent)] hover:bg-[var(--v2-muted,var(--color-text-muted,#667085))]"
                          }`}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div
                    aria-hidden="true"
                    className="h-1.5 w-24 max-w-[120px] flex-1 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--v2-border,var(--color-line,#d9dee5))_75%,transparent)]"
                  >
                    <div
                      className="h-full min-w-[10px] rounded-full bg-[var(--v2-accent,var(--color-accent,#456b8c))] transition-[width] duration-200"
                      style={{
                        width: `${((safeIndex + 1) / totalCount) * 100}%`,
                      }}
                    />
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={safeIndex >= totalCount - 1}
                onClick={() => goToSlide(safeIndex + 1)}
                aria-label={t("workspaceNextStep")}
                title={t("workspaceNextStep")}
                className="ui-focus-ring inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border-0 bg-transparent !text-[var(--v2-ink,var(--color-text,#1f2328))] transition-colors duration-150 hover:bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] disabled:cursor-default disabled:opacity-30"
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </nav>
          )}
        </div>
      ) : (
        <div className="min-w-0 overflow-hidden rounded-[14px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[color-mix(in_srgb,var(--v2-surface-solid,var(--color-surface,#ffffff))_82%,transparent)] shadow-[var(--v2-shadow-sm,var(--shadow-xs))]">
          <ol className="m-0 max-h-[280px] list-none divide-y divide-[var(--v2-border,var(--color-line,#d9dee5))] overflow-y-auto p-0">
            {commands.map((command, idx) => {
              const isActive = idx === safeIndex;
              const isFailed = Boolean(failedKey) && command.key === failedKey;
              const summary = commandSummary(
                command,
                view.targets,
                referenceLabel,
              );
              return (
                <li key={command.key}>
                  <button
                    type="button"
                    onClick={() => goToSlide(idx)}
                    aria-current={isActive ? "step" : undefined}
                    className={`ui-focus-ring flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 border-0 px-3 py-2 text-left transition-colors duration-150 ${
                      isActive
                        ? "bg-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_9%,transparent)]"
                        : "bg-transparent hover:bg-[color-mix(in_srgb,var(--v2-border,var(--color-line,#d9dee5))_28%,transparent)]"
                    }`}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="inline-flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_14%,transparent)] px-1.5 text-[0.68rem] font-bold tabular-nums text-[var(--v2-accent,var(--color-accent,#456b8c))]">
                        {idx + 1}
                      </span>
                      <CommandIcon action={command.action} />
                      <span className="min-w-0 truncate text-[0.8rem] font-medium text-[var(--v2-ink,var(--color-text,#1f2328))]">
                        {summary ||
                          t(
                            `workspaceOperations.${command.action.replace(".", "_")}`,
                          )}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 text-[0.7rem] text-[var(--v2-muted,var(--color-text-muted,#667085))]">
                      {isFailed && (
                        <AlertCircle
                          size={12}
                          className="text-[var(--color-danger,#b25547)]"
                          aria-hidden="true"
                        />
                      )}
                      <span>
                        {t(
                          `workspaceOperations.${command.action.replace(".", "_")}`,
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {(view.result?.results.length ?? 0) > 0 && (
        <p className="m-0 flex items-center gap-1.5 rounded-[10px] bg-[var(--color-success-soft,#eaf4ef)] px-2.5 py-2 text-[0.77rem] font-medium text-[var(--v2-success,var(--color-success,#2f7d5a))]">
          <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
          <span>
            {t("workspaceCommitted", { count: view.result?.results.length })}
          </span>
        </p>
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
              className={SECONDARY_GLASS_BTN_CLASS}
              disabled={busy || disabled}
              onClick={() => void execute(frozen)}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>{t("uiActionRetry")}</span>
            </button>
          )}
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
        <button
          type="button"
          className="ui-focus-ring mr-auto inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-transparent bg-transparent px-3 py-1.5 text-[0.78rem] font-medium !text-[var(--v2-muted,var(--color-text-muted,#667085))] transition-colors duration-150 hover:bg-[var(--color-danger-soft,#f9ecea)] hover:!text-[var(--color-danger,#b25547)] disabled:cursor-default disabled:opacity-45"
          disabled={locked || previewResolved}
          onClick={() => submit("cancel")}
        >
          <X size={14} aria-hidden="true" />
          <span>{t("workspaceCancel")}</span>
        </button>
        <button
          type="button"
          className={PRIMARY_GLASS_BTN_CLASS}
          disabled={locked || previewResolved}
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
    </section>
  );
}
