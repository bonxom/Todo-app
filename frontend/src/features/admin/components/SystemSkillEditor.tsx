import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import MarkdownText from "@/features/tasks/components/chat/MarkdownText";
import { safeSkillPreviewMarkdown } from "./safeSkillPreviewMarkdown";
import {
  useSkillVersion,
  useSkillVersions,
  type SkillActivation,
  type SkillDetail,
  type SkillVersionMetadata,
} from "../api/systemSkills";

export type SystemSkillActionKind =
  | "PUBLISH"
  | "ENABLE"
  | "DISABLE"
  | "ARCHIVE"
  | "RESTORE"
  | "ROLLBACK"
  | "DISCARD_DRAFT";

export interface SystemSkillEditorSaveInput {
  id: string;
  description: string;
  instructions: string;
  activation: SkillActivation;
}

export interface SystemSkillEditorProps {
  mode: "create" | "existing";
  detail: SkillDetail | null;
  detailReady: boolean;
  writesEnabled: boolean;
  pending: boolean;
  savedNonce: number;
  onSaveDraft: (input: SystemSkillEditorSaveInput) => void;
  onAction: (
    action: SystemSkillActionKind,
    version?: SkillVersionMetadata,
  ) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

type EditorForm = SystemSkillEditorSaveInput;

type DiffLine = { type: "same" | "added" | "removed"; text: string };

const EMPTY_FORM: EditorForm = {
  id: "",
  description: "",
  instructions: "",
  activation: "on_demand",
};

const MAX_DESCRIPTION = 500;
const MAX_INSTRUCTIONS = 10000;
const SKILL_ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function baselineFromDetail(detail: SkillDetail | null): EditorForm {
  if (!detail) return { ...EMPTY_FORM };
  if (detail.draft) {
    return {
      id: detail.id,
      description: detail.draft.description,
      instructions: detail.draft.instructions,
      activation: detail.draft.activation,
    };
  }
  if (detail.published) {
    return {
      id: detail.id,
      description: detail.published.description,
      instructions: detail.published.instructions,
      activation: detail.published.activation,
    };
  }
  return {
    id: detail.id,
    description: detail.description,
    instructions: "",
    activation: detail.activation,
  };
}

const sameForm = (left: EditorForm, right: EditorForm): boolean =>
  left.id === right.id &&
  left.description === right.description &&
  left.instructions === right.instructions &&
  left.activation === right.activation;

function lineDiff(before: string, after: string): DiffLine[] {
  const left = before.length === 0 ? [] : before.split(/\r?\n/);
  const right = after.length === 0 ? [] : after.split(/\r?\n/);
  const maxCells = 250000;
  if (left.length * right.length > maxCells) {
    return [
      ...left.map((text) => ({ type: "removed" as const, text })),
      ...right.map((text) => ({ type: "added" as const, text })),
    ];
  }
  const rows = left.length;
  const cols = right.length;
  const table = new Uint32Array((rows + 1) * (cols + 1));
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      table[i * (cols + 1) + j] =
        left[i] === right[j]
          ? table[(i + 1) * (cols + 1) + j + 1] + 1
          : Math.max(
              table[(i + 1) * (cols + 1) + j],
              table[i * (cols + 1) + j + 1],
            );
    }
  }
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (left[i] === right[j]) {
      lines.push({ type: "same", text: left[i] });
      i += 1;
      j += 1;
    } else if (
      table[(i + 1) * (cols + 1) + j] >= table[i * (cols + 1) + j + 1]
    ) {
      lines.push({ type: "removed", text: left[i] });
      i += 1;
    } else {
      lines.push({ type: "added", text: right[j] });
      j += 1;
    }
  }
  while (i < rows) {
    lines.push({ type: "removed", text: left[i] });
    i += 1;
  }
  while (j < cols) {
    lines.push({ type: "added", text: right[j] });
    j += 1;
  }
  return lines;
}

function VersionSnapshot({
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
      <p role="status" className="m-0 text-xs text-[var(--v2-muted)]">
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
    <div className="mt-2 flex min-w-0 flex-col gap-1 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-2">
      <p className="m-0 break-words text-xs font-semibold text-[var(--v2-ink)]">
        {snapshot.description}
      </p>
      <div className="min-w-0 break-words text-sm text-[var(--v2-ink)] [&_*]:max-w-full">
        <MarkdownText text={safeSkillPreviewMarkdown(snapshot.instructions)} />
      </div>
    </div>
  );
}

export function SystemSkillEditor({
  mode,
  detail,
  detailReady,
  writesEnabled,
  pending,
  savedNonce,
  onSaveDraft,
  onAction,
  onDirtyChange,
}: SystemSkillEditorProps) {
  const { t } = useTranslation("admin");
  const fieldId = useId();
  const idFieldId = `${fieldId}-id`;
  const descriptionFieldId = `${fieldId}-description`;
  const activationFieldId = `${fieldId}-activation`;
  const instructionsFieldId = `${fieldId}-instructions`;

  const baseline = useMemo(() => baselineFromDetail(detail), [detail]);
  const [localDraft, setLocalDraft] = useState<{
    form: EditorForm;
    savedNonce: number;
  } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [inspectVersion, setInspectVersion] = useState<string | null>(null);

  const form =
    localDraft?.savedNonce === savedNonce ? localDraft.form : baseline;

  const dirty =
    mode === "create"
      ? form.id.trim() !== "" ||
        form.description !== "" ||
        form.instructions !== "" ||
        form.activation !== "on_demand"
      : !sameForm(form, baseline);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const instructionsLength = form.instructions.length;
  const descriptionLength = form.description.length;
  const idValid =
    mode === "existing" ||
    (form.id.trim().length >= 1 &&
      form.id.trim().length <= 64 &&
      SKILL_ID_PATTERN.test(form.id.trim()));
  const descriptionValid =
    form.description.trim().length >= 1 &&
    form.description.trim().length <= MAX_DESCRIPTION;
  const instructionsValid =
    form.instructions.trim().length >= 1 &&
    form.instructions.length <= MAX_INSTRUCTIONS;
  const valid = idValid && descriptionValid && instructionsValid;

  const existingDetail = mode === "existing" ? detail : null;
  const archived = Boolean(existingDetail?.archived);
  const requiredConversation = existingDetail?.id === "conversation";
  const hasPublished =
    Boolean(existingDetail?.publishedVersion) ||
    Boolean(existingDetail?.published);
  const hasDraft = Boolean(existingDetail?.draft || existingDetail?.hasDraft);

  const saveEnabled =
    writesEnabled && !pending && valid && (mode === "create" || dirty);
  const publishEnabled =
    mode === "existing" &&
    writesEnabled &&
    !pending &&
    !archived &&
    detailReady &&
    hasDraft &&
    !dirty &&
    valid;

  const canAct =
    writesEnabled && !pending && Boolean(existingDetail) && detailReady;
  const showDiscard =
    mode === "existing" &&
    (Boolean(existingDetail?.draft) || dirty || hasDraft);

  const skillId = existingDetail?.id ?? null;
  const versionsQuery = useSkillVersions(historyOpen ? skillId : null);
  const versions = versionsQuery.data?.items ?? [];

  const previewMarkdown = useMemo(
    () => safeSkillPreviewMarkdown(form.instructions),
    [form.instructions],
  );

  const published = existingDetail?.published ?? null;
  const instructionDiff = useMemo(
    () =>
      published ? lineDiff(published.instructions, form.instructions) : [],
    [published, form.instructions],
  );
  const descriptionChanged = Boolean(
    published && published.description !== form.description,
  );
  const activationChanged = Boolean(
    published && published.activation !== form.activation,
  );

  const activationLabel = (activation: SkillActivation): string =>
    t(
      activation === "always"
        ? "systemSkills.editor.activationOptions.always"
        : "systemSkills.editor.activationOptions.on_demand",
    );

  const updateForm = <K extends keyof EditorForm>(
    key: K,
    value: EditorForm[K],
  ) => {
    setLocalDraft((previous) => {
      const current =
        previous?.savedNonce === savedNonce ? previous.form : baseline;
      const next = { ...current, [key]: value };
      return sameForm(next, baseline) ? null : { form: next, savedNonce };
    });
  };

  const submitDraft = () => {
    if (!saveEnabled) return;
    onSaveDraft({
      id: mode === "create" ? form.id.trim() : (existingDetail?.id ?? ""),
      description: form.description,
      instructions: form.instructions,
      activation: form.activation,
    });
  };

  const rollbackIsCurrent = (version: SkillVersionMetadata): boolean =>
    Boolean(existingDetail) &&
    version.version === existingDetail?.publishedVersion;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          className="v2-btn ui-focus-ring min-h-11"
          aria-pressed={previewOpen}
          onClick={() => setPreviewOpen((open) => !open)}
        >
          {t("systemSkills.editor.preview")}
        </button>
        <button
          type="button"
          className="v2-btn v2-btn-primary ui-focus-ring min-h-11"
          disabled={!saveEnabled}
          aria-busy={pending}
          onClick={submitDraft}
        >
          {t("systemSkills.editor.saveDraft")}
        </button>
        {mode === "existing" && (
          <button
            type="button"
            className="v2-btn v2-btn-primary ui-focus-ring min-h-11"
            disabled={!publishEnabled}
            onClick={() => onAction("PUBLISH")}
          >
            {t("systemSkills.actions.publish")}
          </button>
        )}
        {showDiscard && (
          <button
            type="button"
            className="v2-btn ui-focus-ring min-h-11"
            disabled={!writesEnabled || pending}
            onClick={() => onAction("DISCARD_DRAFT")}
          >
            {t("systemSkills.editor.discardDraft")}
          </button>
        )}
        {pending && (
          <span
            role="status"
            aria-live="polite"
            className="text-xs font-medium text-[var(--v2-muted)]"
          >
            {t("systemSkills.editor.saving")}
          </span>
        )}
      </div>

      {mode === "existing" && existingDetail && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {archived ? (
            <button
              type="button"
              className="v2-btn ui-focus-ring min-h-11"
              disabled={!canAct}
              onClick={() => onAction("RESTORE")}
            >
              {t("systemSkills.actions.restore")}
            </button>
          ) : (
            <>
              {hasPublished && existingDetail.enabled && (
                <button
                  type="button"
                  className="v2-btn ui-focus-ring min-h-11"
                  disabled={!canAct || requiredConversation}
                  onClick={() => onAction("DISABLE")}
                >
                  {t("systemSkills.actions.disable")}
                </button>
              )}
              {hasPublished && !existingDetail.enabled && (
                <button
                  type="button"
                  className="v2-btn ui-focus-ring min-h-11"
                  disabled={!canAct}
                  onClick={() => onAction("ENABLE")}
                >
                  {t("systemSkills.actions.enable")}
                </button>
              )}
              <button
                type="button"
                className="v2-btn ui-focus-ring min-h-11 text-[var(--color-danger)]"
                disabled={!canAct || requiredConversation}
                onClick={() => onAction("ARCHIVE")}
              >
                {t("systemSkills.actions.archive")}
              </button>
            </>
          )}
          <button
            type="button"
            className="v2-btn ui-focus-ring min-h-11"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((open) => !open)}
          >
            {t("systemSkills.editor.history")}
          </button>
        </div>
      )}

      <div className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3">
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor={idFieldId}
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("systemSkills.editor.fields.id")}
            </label>
            <input
              id={idFieldId}
              type="text"
              autoComplete="off"
              spellCheck={false}
              maxLength={64}
              readOnly={mode === "existing"}
              aria-invalid={!idValid}
              placeholder={t("systemSkills.editor.placeholders.id")}
              className="v2-input ui-focus-ring min-h-11 min-w-0 max-w-full font-mono"
              value={form.id}
              onChange={(event) => updateForm("id", event.target.value)}
            />
            {!idValid && (
              <p
                role="alert"
                className="m-0 text-xs text-[var(--color-danger)]"
              >
                {t("systemSkills.editor.validation.id")}
              </p>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor={activationFieldId}
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("systemSkills.editor.fields.activation")}
            </label>
            <select
              id={activationFieldId}
              className="v2-select v2-input min-h-11 min-w-0 max-w-full"
              value={form.activation}
              disabled={
                pending ||
                !writesEnabled ||
                (mode === "existing" && requiredConversation)
              }
              onChange={(event) =>
                updateForm("activation", event.target.value as SkillActivation)
              }
            >
              <option value="on_demand">
                {t("systemSkills.editor.activationOptions.on_demand")}
              </option>
              <option value="always">
                {t("systemSkills.editor.activationOptions.always")}
              </option>
            </select>
            {requiredConversation && (
              <p className="m-0 text-xs text-[var(--v2-muted)]">
                {t("systemSkills.editor.requiredConversation")}
              </p>
            )}
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={descriptionFieldId}
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("systemSkills.editor.fields.description")}
            </label>
            <span className="text-xs text-[var(--v2-muted)]">
              {t("systemSkills.editor.counts.description", {
                count: descriptionLength,
              })}
            </span>
          </div>
          <textarea
            id={descriptionFieldId}
            rows={2}
            maxLength={MAX_DESCRIPTION}
            disabled={pending}
            aria-invalid={!descriptionValid}
            placeholder={t("systemSkills.editor.placeholders.description")}
            className="v2-textarea v2-input min-h-[72px] min-w-0 max-w-full resize-y"
            value={form.description}
            onChange={(event) => updateForm("description", event.target.value)}
          />
          {!descriptionValid && (
            <p role="alert" className="m-0 text-xs text-[var(--color-danger)]">
              {t("systemSkills.editor.validation.description")}
            </p>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={instructionsFieldId}
              className="text-xs font-semibold text-[var(--v2-muted)]"
            >
              {t("systemSkills.editor.fields.instructions")}
            </label>
            <span
              className={`text-xs ${
                instructionsLength > MAX_INSTRUCTIONS
                  ? "text-[var(--color-danger)]"
                  : "text-[var(--v2-muted)]"
              }`}
            >
              {t("systemSkills.editor.counts.instructions", {
                count: instructionsLength,
              })}
            </span>
          </div>
          <textarea
            id={instructionsFieldId}
            rows={10}
            maxLength={MAX_INSTRUCTIONS}
            disabled={pending}
            spellCheck={false}
            aria-invalid={!instructionsValid}
            placeholder={t("systemSkills.editor.placeholders.instructions")}
            className="v2-textarea v2-input min-h-[220px] min-w-0 max-w-full resize-y font-mono text-sm"
            value={form.instructions}
            onChange={(event) => updateForm("instructions", event.target.value)}
          />
          {!instructionsValid && (
            <p role="alert" className="m-0 text-xs text-[var(--color-danger)]">
              {t("systemSkills.editor.validation.instructions")}
            </p>
          )}
        </div>

        <p className="m-0 break-words text-xs text-[var(--v2-muted)] [overflow-wrap:anywhere]">
          {mode === "create"
            ? t("systemSkills.editor.hintCreate")
            : dirty
              ? t("systemSkills.editor.hintDirty")
              : hasDraft
                ? t("systemSkills.editor.hintDraft")
                : t("systemSkills.editor.hintClean")}
        </p>
      </div>

      {previewOpen && (
        <section
          aria-label={t("systemSkills.editor.previewTitle")}
          className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3"
        >
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold text-[var(--v2-ink)]">
              {t("systemSkills.editor.previewTitle")}
            </h3>
            {mode === "existing" && published && (
              <button
                type="button"
                className="v2-btn ui-focus-ring min-h-11"
                aria-expanded={showDiff}
                onClick={() => setShowDiff((open) => !open)}
              >
                {showDiff
                  ? t("systemSkills.editor.hideDiff")
                  : t("systemSkills.editor.showDiff")}
              </button>
            )}
          </div>
          <p className="m-0 break-words text-sm font-medium text-[var(--v2-ink)] [overflow-wrap:anywhere]">
            {form.description.trim()}
          </p>
          <div className="min-w-0 break-words text-sm text-[var(--v2-ink)] [overflow-wrap:anywhere] [&_*]:max-w-full [&_pre]:overflow-x-auto">
            {form.instructions.trim().length > 0 ? (
              <MarkdownText text={previewMarkdown} />
            ) : (
              <p className="m-0 text-sm text-[var(--v2-muted)]">
                {t("systemSkills.editor.previewEmpty")}
              </p>
            )}
          </div>
          {mode === "existing" && published && showDiff && (
            <div className="flex min-w-0 flex-col gap-2 border-t border-[var(--v2-border)] pt-3">
              <h4 className="m-0 text-xs font-semibold text-[var(--v2-muted)]">
                {t("systemSkills.editor.diffTitle")}
              </h4>
              {!published ? (
                <p className="m-0 text-xs text-[var(--v2-muted)]">
                  {t("systemSkills.editor.diffNoPublished")}
                </p>
              ) : (
                <>
                  {descriptionChanged && (
                    <div className="flex min-w-0 flex-col gap-1 text-xs">
                      <span className="font-semibold text-[var(--v2-muted)]">
                        {t("systemSkills.editor.diffDescription")}
                      </span>
                      <span className="break-words text-[var(--color-danger)] [overflow-wrap:anywhere]">
                        - {published.description}
                      </span>
                      <span className="break-words text-[var(--v2-success)] [overflow-wrap:anywhere]">
                        + {form.description}
                      </span>
                    </div>
                  )}
                  {activationChanged && (
                    <p className="m-0 break-words text-xs text-[var(--v2-ink)]">
                      {t("systemSkills.editor.diffActivation", {
                        before: activationLabel(published.activation),
                        after: activationLabel(form.activation),
                      })}
                    </p>
                  )}
                  {instructionDiff.every((line) => line.type === "same") ? (
                    <p className="m-0 text-xs text-[var(--v2-muted)]">
                      {t("systemSkills.editor.diffEmpty")}
                    </p>
                  ) : (
                    <pre className="m-0 max-h-[220px] max-w-full overflow-auto whitespace-pre-wrap break-words rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-input-fill)] p-2 font-mono text-xs">
                      {instructionDiff.map((line, index) => (
                        <span
                          key={index}
                          className={`block min-w-0 break-words [overflow-wrap:anywhere] ${
                            line.type === "added"
                              ? "text-[var(--v2-success)]"
                              : line.type === "removed"
                                ? "text-[var(--color-danger)]"
                                : "text-[var(--v2-muted)]"
                          }`}
                        >
                          {line.type === "added"
                            ? "+ "
                            : line.type === "removed"
                              ? "- "
                              : "  "}
                          {line.text}
                        </span>
                      ))}
                    </pre>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      )}

      {mode === "existing" && historyOpen && skillId && (
        <section
          aria-label={t("systemSkills.editor.historyTitle")}
          className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-3"
        >
          <h3 className="m-0 text-sm font-semibold text-[var(--v2-ink)]">
            {t("systemSkills.editor.historyTitle")}
          </h3>
          {versionsQuery.isError ? (
            <p role="alert" className="m-0 text-sm text-[var(--color-danger)]">
              {t("systemSkills.editor.historyError")}
            </p>
          ) : versionsQuery.isPending ? (
            <p
              role="status"
              aria-live="polite"
              className="m-0 text-sm text-[var(--v2-muted)]"
            >
              {t("systemSkills.editor.historyLoading")}
            </p>
          ) : versions.length === 0 ? (
            <p className="m-0 text-sm text-[var(--v2-muted)]">
              {t("systemSkills.editor.historyEmpty")}
            </p>
          ) : (
            <ul className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
              {versions.map((version) => {
                const current = rollbackIsCurrent(version);
                const showRollback = versions.length <= 1 || !current;
                const inspecting = inspectVersion === version.version;
                return (
                  <li
                    key={version.publicationId}
                    className="flex min-w-0 flex-col gap-2 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-2"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="inline-flex min-h-6 items-center rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--v2-ink)]">
                        {t("systemSkills.editor.historyLine", {
                          sequence: version.sequence,
                          activation: activationLabel(version.activation),
                          createdAt: version.createdAt,
                        })}
                      </span>
                      {current && (
                        <span className="inline-flex min-h-6 items-center rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--v2-success)]">
                          {t("systemSkills.editor.historyLatest")}
                        </span>
                      )}
                    </div>
                    <p className="m-0 break-words text-sm text-[var(--v2-ink)] [overflow-wrap:anywhere]">
                      {version.description}
                    </p>
                    <p className="m-0 break-all font-mono text-xs text-[var(--v2-muted)]">
                      {t("systemSkills.editor.historyMeta", {
                        publicationId: version.publicationId,
                        shorter: version.version.slice(0, 12),
                      })}
                    </p>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {versions.length === 1 && current && (
                        <span className="min-w-0 break-words text-xs text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                          {t("systemSkills.editor.historyImmutable")}
                        </span>
                      )}
                      {showRollback && (
                        <button
                          type="button"
                          className="v2-btn ui-focus-ring min-h-11"
                          disabled={
                            !writesEnabled ||
                            pending ||
                            archived ||
                            !detailReady ||
                            Boolean(existingDetail?.draft)
                          }
                          onClick={() => onAction("ROLLBACK", version)}
                        >
                          {t("systemSkills.editor.rollback")}
                        </button>
                      )}
                      <button
                        type="button"
                        className="v2-btn ui-focus-ring min-h-11"
                        aria-expanded={inspecting}
                        onClick={() =>
                          setInspectVersion(inspecting ? null : version.version)
                        }
                      >
                        {inspecting
                          ? t("systemSkills.editor.closeVersion")
                          : t("systemSkills.editor.viewVersion")}
                      </button>
                    </div>
                    {inspecting && (
                      <VersionSnapshot
                        skillId={skillId}
                        version={version.version}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

export default SystemSkillEditor;
