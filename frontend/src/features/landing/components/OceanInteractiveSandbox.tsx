import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Check, Plus, RotateCcw, Sparkles } from "lucide-react";
import Glass3DCard from "./Glass3DCard";

type SandboxFilter = "all" | "todo" | "completed";

interface SandboxTask {
  id: string;
  titleKey?: string;
  customTitle?: string;
  projectKey: "launch" | "ai" | "rhythm";
  priority: "High" | "Medium";
  completed: boolean;
}

const INITIAL_TASKS: SandboxTask[] = [
  {
    id: "seed-1",
    titleKey: "landingV2.sandbox.seedTasks.t1",
    projectKey: "launch",
    priority: "High",
    completed: true,
  },
  {
    id: "seed-2",
    titleKey: "landingV2.sandbox.seedTasks.t2",
    projectKey: "ai",
    priority: "High",
    completed: false,
  },
  {
    id: "seed-3",
    titleKey: "landingV2.sandbox.seedTasks.t3",
    projectKey: "rhythm",
    priority: "Medium",
    completed: false,
  },
];

const PROPOSED_TASKS: SandboxTask[] = [
  {
    id: "proposal-1",
    titleKey: "landingV2.sandbox.proposedTasks.p1",
    projectKey: "ai",
    priority: "High",
    completed: false,
  },
  {
    id: "proposal-2",
    titleKey: "landingV2.sandbox.proposedTasks.p2",
    projectKey: "rhythm",
    priority: "Medium",
    completed: false,
  },
];

interface OceanInteractiveSandboxProps {
  paused?: boolean;
}

export default function OceanInteractiveSandbox({
  paused = false,
}: OceanInteractiveSandboxProps) {
  const { t } = useTranslation("account");
  const [tasks, setTasks] = useState<SandboxTask[]>(INITIAL_TASKS);
  const [filter, setFilter] = useState<SandboxFilter>("all");
  const [draft, setDraft] = useState("");
  const [proposalConfirmed, setProposalConfirmed] = useState(false);

  const completedCount = tasks.filter((item) => item.completed).length;
  const percent = tasks.length
    ? Math.round((completedCount / tasks.length) * 100)
    : 0;

  const visibleTasks = tasks.filter((item) => {
    if (filter === "todo") return !item.completed;
    if (filter === "completed") return item.completed;
    return true;
  });

  const resolveTitle = (task: SandboxTask) =>
    task.customTitle ?? (task.titleKey ? t(task.titleKey) : "");

  const toggleTask = (id: string) => {
    setTasks((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, completed: !item.completed } : item,
      ),
    );
  };

  const handleAddTask = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    setTasks((prev) => [
      {
        id: `custom-${Date.now()}`,
        customTitle: cleaned,
        projectKey: "launch",
        priority: "Medium",
        completed: false,
      },
      ...prev,
    ]);
    setDraft("");
  };

  const handleConfirmProposal = () => {
    if (proposalConfirmed) return;
    setTasks((prev) => {
      const existingIds = new Set(prev.map((item) => item.id));
      const toAdd = PROPOSED_TASKS.filter((item) => !existingIds.has(item.id));
      return [...toAdd, ...prev];
    });
    setProposalConfirmed(true);
  };

  const handleResetProposal = () => {
    setTasks((prev) => prev.filter((item) => !item.id.startsWith("proposal-")));
    setProposalConfirmed(false);
  };

  return (
    <section
      id="try-it"
      className="landing-v2-container scroll-mt-24 py-8 md:py-20"
      aria-labelledby="sandbox-heading"
    >
      <div
        className="mb-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between"
        data-reveal="left"
      >
        <div className="max-w-2xl">
          <p className="landing-v2-eyebrow mb-3">
            <span className="landing-v2-dot" aria-hidden="true" />
            {t("landingV2.sandbox.eyebrow")}
          </p>
          <h2
            id="sandbox-heading"
            className="text-[clamp(1.85rem,3.4vw,2.85rem)] font-semibold leading-[1.12] tracking-[-0.03em] text-[var(--lv2-ink)]"
          >
            {t("landingV2.sandbox.title")}{" "}
            <span className="font-normal text-[var(--lv2-muted)]">
              {t("landingV2.sandbox.titleMuted")}
            </span>
          </h2>
        </div>
        <p className="max-w-md text-[0.95rem] leading-[1.68] text-[var(--lv2-muted)]">
          {t("landingV2.sandbox.subtitle")}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Interactive Task Surface */}
        <Glass3DCard
          className="lg:col-span-7"
          innerClassName="p-5 sm:p-6"
          maxTilt={3.5}
          paused={paused}
          data-reveal="left"
        >
          {/* Progress & Filter Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[0.76rem] font-semibold uppercase tracking-[0.12em] text-[var(--lv2-muted)]">
                {t("landingV2.sandbox.progressLabel")}
              </span>
              <div className="mt-0.5 flex items-baseline gap-2.5">
                <span
                  data-testid="sandbox-progress-value"
                  className="text-[1.75rem] font-bold tracking-[-0.03em] text-[var(--lv2-ink)]"
                >
                  {percent}%
                </span>
                <span className="text-[0.82rem] text-[var(--lv2-muted)]">
                  {completedCount}/{tasks.length}
                </span>
              </div>
            </div>

            <div
              className="flex items-center gap-1 rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-input-fill)] p-1"
              role="group"
              aria-label={t("landingV2.sandbox.progressLabel")}
            >
              {(
                [
                  ["all", t("landingV2.sandbox.allTasks")],
                  ["todo", t("landingV2.sandbox.todo")],
                  ["completed", t("landingV2.sandbox.completed")],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  aria-pressed={filter === key}
                  className={`min-h-[34px] rounded-full px-3 text-[0.8rem] font-semibold transition-colors ${
                    filter === key
                      ? "landing-v2-tab-active"
                      : "landing-v2-tab-idle"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Ocean Progress Bar */}
          <div
            className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--lv2-accent)_14%,transparent)]"
            aria-hidden="true"
          >
            <div
              className="h-full rounded-full bg-[linear-gradient(90deg,var(--lv2-progress-start),var(--lv2-progress-end))] transition-[width] duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>

          {/* Quick Add Task Form */}
          <form onSubmit={handleAddTask} className="mt-4 flex gap-2">
            <input
              type="text"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-label={t("landingV2.sandbox.inputLabel")}
              placeholder={t("landingV2.sandbox.inputPlaceholder")}
              className="min-h-[44px] flex-1 rounded-[14px] border border-[var(--lv2-border)] bg-[var(--lv2-input-fill)] px-3.5 text-[0.9rem] text-[var(--lv2-ink)] placeholder:text-[var(--lv2-muted)] focus:border-[var(--lv2-accent)] focus:outline-none"
            />
            <button
              type="submit"
              className="landing-v2-btn-primary inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[14px] px-4 text-[0.86rem] font-semibold transition-transform hover:-translate-y-0.5"
            >
              <Plus size={16} aria-hidden="true" />
              <span>{t("landingV2.sandbox.addTask")}</span>
            </button>
          </form>

          {/* Task Rows */}
          <ul
            data-testid="sandbox-task-list"
            className="mt-4 divide-y divide-[var(--lv2-border)] rounded-[16px] border border-[var(--lv2-border)] bg-[var(--lv2-surface-solid)]"
          >
            {visibleTasks.map((task) => {
              const title = resolveTitle(task);
              const ariaAction = task.completed
                ? t("markTaskIncomplete", { title })
                : t("completeTask", { title });
              return (
                <li
                  key={task.id}
                  className="flex items-center gap-3 px-3.5 py-3 transition-colors hover:bg-[var(--lv2-pill-hover)]"
                >
                  <button
                    type="button"
                    aria-label={ariaAction}
                    aria-pressed={task.completed}
                    onClick={() => toggleTask(task.id)}
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border transition-all ${
                      task.completed
                        ? "landing-v2-check-done"
                        : "landing-v2-check-empty hover:border-[var(--lv2-accent)]"
                    }`}
                  >
                    <Check size={13} strokeWidth={2.8} aria-hidden="true" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-[0.9rem] font-medium ${
                        task.completed
                          ? "text-[var(--lv2-muted)] line-through"
                          : "text-[var(--lv2-ink)]"
                      }`}
                    >
                      {title}
                    </p>
                  </div>
                  <span className="hidden rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-accent-soft)] px-2.5 py-0.5 text-[0.72rem] font-medium text-[var(--lv2-accent)] sm:inline-block">
                    {t(`landingV2.sandbox.projects.${task.projectKey}`)}
                  </span>
                </li>
              );
            })}
          </ul>
        </Glass3DCard>

        {/* Simulated Live A2UI Proposal Card */}
        <Glass3DCard
          className="lg:col-span-5"
          innerClassName="flex h-full flex-col justify-between p-5 sm:p-6"
          maxTilt={4.5}
          paused={paused}
          data-reveal="right"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lv2-border)] bg-[var(--lv2-accent-soft)] px-3 py-1 text-[0.74rem] font-semibold text-[var(--lv2-accent)]">
                <Sparkles size={13} aria-hidden="true" />
                {t("landingV2.sandbox.a2uiCardBadge")}
              </span>
              {proposalConfirmed && (
                <button
                  type="button"
                  onClick={handleResetProposal}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[0.76rem] font-medium text-[var(--lv2-muted)] transition-colors hover:text-[var(--lv2-ink)]"
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  {t("landingV2.sandbox.a2uiResetBtn")}
                </button>
              )}
            </div>

            <h3 className="mt-4 text-[1.12rem] font-semibold text-[var(--lv2-ink)]">
              {proposalConfirmed
                ? t("landingV2.sandbox.a2uiCardConfirmed")
                : t("landingV2.sandbox.a2uiCardTitle")}
            </h3>

            <div className="mt-4 space-y-2.5">
              {PROPOSED_TASKS.map((item) => (
                <div
                  key={item.id}
                  className="rounded-[16px] border border-[var(--lv2-border)] bg-[var(--lv2-surface-solid)] p-3.5 shadow-[var(--lv2-shadow-sm)]"
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-[6px] bg-[var(--lv2-accent)] text-[var(--lv2-accent-ink)]"
                      aria-hidden="true"
                    >
                      <Check size={12} strokeWidth={2.8} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[0.88rem] font-semibold text-[var(--lv2-ink)]">
                        {item.titleKey ? t(item.titleKey) : ""}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[var(--lv2-accent-soft)] px-2 py-0.5 text-[0.7rem] font-semibold text-[var(--lv2-accent)]">
                          {item.priority}
                        </span>
                        <span className="rounded-full border border-[var(--lv2-border)] px-2 py-0.5 text-[0.7rem] text-[var(--lv2-muted)]">
                          {t(`landingV2.sandbox.projects.${item.projectKey}`)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-6 flex items-center justify-end gap-2 border-t border-[var(--lv2-border)] pt-4">
            <button
              type="button"
              disabled={proposalConfirmed}
              onClick={handleConfirmProposal}
              className="landing-v2-btn-primary inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full px-5 text-[0.88rem] font-semibold transition-all hover:-translate-y-0.5 disabled:opacity-60"
            >
              <Check size={16} aria-hidden="true" />
              <span>
                {proposalConfirmed
                  ? t("landingV2.sandbox.a2uiConfirmedBtn")
                  : t("landingV2.sandbox.a2uiConfirmBtn")}
              </span>
            </button>
          </div>
        </Glass3DCard>
      </div>
    </section>
  );
}
