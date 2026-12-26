import { useAuthStore } from "@/stores/useAuthStore";
import { usePageBinding } from "@/features/agent/pageContext";
import { useContext, useEffect, useState, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AgentSessionContext } from "@/features/agent/agentSessionContext";
import AddProjectForm from "@/features/tasks/components/Form/AddProjectForm";
import type { Project } from "@/shared/types/domain";
import TaskEditor from "../components/TaskEditor";
import { useDashboardModel } from "../hooks/useDashboardModel";
import DashboardSummary from "../components/DashboardSummary";
import DashboardFocusStrip from "../components/DashboardFocusStrip";
import DashboardChatNow from "../components/DashboardChatNow";
import DashboardProjectsRail from "../components/DashboardProjectsRail";
import TaskToolbar from "../components/TaskToolbar";
import TaskCollection from "../components/TaskCollection";
import TaskPagination from "../components/TaskPagination";
import TaskDetailsDialog from "../components/TaskDetailsDialog";
import V2Dialog from "../components/V2Dialog";

export default function DashboardPage() {
  const { t } = useTranslation("v2");
  const { t: tWorkspace } = useTranslation("workspace");
  const navigate = useNavigate();
  const agentSession = useContext(AgentSessionContext);
  const taskPanel = useRef<HTMLElement>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedTaskId = searchParams.get("taskId");

  const {
    searchDraft,
    setSearchDraft,
    submitSearch,
    status,
    setStatus,
    projectId,
    setProjectId,
    clearFilters,
    pageNo,
    setPageNo,
    tasksQuery,
    statsQuery,
    projectsQuery,
    focusMetrics,
  } = useDashboardModel();

  const project = projectsQuery.data?.find((item) => item._id === projectId);
  usePageBinding(
    !selectedTaskId && project && /^[a-f0-9]{24}$/i.test(project._id)
      ? {
          key: "project:" + project._id,
          data: { kind: "project", id: project._id },
        }
      : !selectedTaskId && !projectId
        ? {
            key: "dashboard",
            data: { kind: "dashboard" },
          }
        : null,
  );
  const handleOpenTask = (taskId: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("taskId", taskId);
      return next;
    });
  };

  const handleCloseTask = () => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("taskId");
        return next;
      },
      { replace: true },
    );
  };

  const chat = agentSession?.chat;
  const session = useAuthStore((s) => s.sessionRevision);
  const [entry, setEntry] = useState<{
    text: string;
    projectId: string;
    session: typeof session;
    ready: boolean;
  }>();
  const sent = useRef<typeof entry>(undefined);
  const [sendFailed, setSendFailed] = useState(false);
  const busy = Boolean(
    entry || chat?.pending || chat?.sending || chat?.isStreaming,
  );
  const handleQuickChatSend = (prompt: string) => {
    const text = prompt.trim();
    if (!text || busy || !chat) return;
    setSendFailed(false);
    setEntry({ text, projectId, session, ready: false });
  };

  // Cancel queued prompts if the user changes scope before history finishes loading.
  if (
    entry &&
    (entry.projectId !== projectId ||
      selectedTaskId ||
      entry.session !== session)
  )
    setEntry(undefined);

  // Reset and send in separate renders so the sender sees the new project,
  // empty conversation and cleared interaction.
  useEffect(() => {
    if (
      !entry ||
      sent.current === entry ||
      !chat ||
      chat.loading ||
      chat.sending ||
      chat.isStreaming
    )
      return;
    const frame = requestAnimationFrame(() => {
      if (!entry.ready) {
        if (chat.pending || !chat.resetConversation(projectId || undefined)) {
          setSendFailed(true);
          setEntry(undefined);
          return;
        }
        setEntry({ ...entry, ready: true });
        return;
      }
      sent.current = entry;
      void chat.send(entry.text);
      navigate(
        projectId
          ? `/v2/agents?project=${encodeURIComponent(projectId)}`
          : "/v2/agents",
        { state: { assistantHandoff: true, entryTransition: "zoom-out" } },
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [entry, chat, projectId, navigate]);

  const hasActiveFilters = Boolean(searchDraft || status || projectId);
  const tasksData = tasksQuery.data?.data;
  const pageInfo = tasksQuery.data?.pageInfo;

  useEffect(() => {
    if (pageInfo && pageInfo.totalPage > 0 && pageNo > pageInfo.totalPage) {
      setPageNo(pageInfo.totalPage);
    }
  }, [pageInfo, pageNo, setPageNo]);

  return (
    <div data-testid="v2-dashboard-page" className="v2-dashboard flex flex-col">
      <h1 className="sr-only">{t("dashboard")}</h1>

      {/* Row 1: Summary Statistics */}
      <DashboardSummary
        stats={statsQuery.data}
        isLoading={statsQuery.isLoading}
        isError={statsQuery.isError}
        overdueCount={focusMetrics.overdueCount}
      />

      {/* Row 2: Today's Focus Strip */}
      <DashboardFocusStrip
        stats={statsQuery.data}
        overdueCount={focusMetrics.overdueCount}
        highPriorityCount={focusMetrics.highPriorityCount}
        activeStatus={status}
        onSelectStatus={(next) => {
          setStatus(next);
          const panel = taskPanel.current;
          // On stacked layouts the toolbar and results are below the fold.
          if (
            panel &&
            panel.getBoundingClientRect().top >= window.innerHeight
          ) {
            panel.focus({ preventScroll: true });
            panel.scrollIntoView({ block: "start" });
          }
        }}
        busy={busy}
        onQuickChatSend={handleQuickChatSend}
      />

      {/* Row 3: Chat Now Launchpad */}
      <DashboardChatNow
        project={project}
        stats={statsQuery.data}
        onSend={handleQuickChatSend}
        busy={busy}
      />
      {sendFailed && <p role="alert">{t("chatBusy")}</p>}
      {entry && <p role="status">{t("openingChat")}</p>}

      {/* Row 4: Projects Progress Rail + Task Collection Workspace */}
      <div className="v2-dashboard-main-grid grid grid-cols-[256px_minmax(0,1fr)] items-start gap-[18px] [@container_workspace_(max-width:940px)]:grid-cols-1">
        <DashboardProjectsRail
          projects={projectsQuery.data}
          totalTasksCount={
            statsQuery.data?.totalTasks ?? pageInfo?.totalCount ?? 0
          }
          selectedProjectId={projectId}
          onSelectProject={setProjectId}
          onCreateProject={() => setShowCreateProject(true)}
        />

        <section
          ref={taskPanel}
          aria-label={t("tasks")}
          tabIndex={-1}
          className="v2-workspace-panel min-w-0 scroll-mt-4 overflow-hidden"
        >
          {/* Toolbar */}
          <TaskToolbar
            searchDraft={searchDraft}
            onSearchChange={setSearchDraft}
            onSubmitSearch={submitSearch}
            status={status}
            onStatusChange={setStatus}
            onCreate={() => setIsCreating(true)}
          />

          {/* Task List */}
          <TaskCollection
            tasks={tasksData}
            isLoading={tasksQuery.isLoading}
            isError={tasksQuery.isError}
            error={tasksQuery.error}
            onRetry={() => void tasksQuery.refetch()}
            onClearFilters={clearFilters}
            hasActiveFilters={hasActiveFilters}
            onOpenTask={handleOpenTask}
            onCreate={() => setIsCreating(true)}
          />

          {/* Pagination */}
          {pageInfo && pageInfo.totalPage > 1 && (
            <TaskPagination
              pageNo={pageNo}
              totalPage={pageInfo.totalPage}
              onPageChange={setPageNo}
              disabled={tasksQuery.isFetching}
            />
          )}
        </section>
      </div>

      {isCreating && (
        <TaskEditor
          initialProjectId={
            projectsQuery.data?.find(
              (project) =>
                project._id === projectId && project.status === "active",
            )?._id
          }
          onCancel={() => setIsCreating(false)}
          onSaved={() => setIsCreating(false)}
        />
      )}

      <V2Dialog
        open={showCreateProject}
        title={tWorkspace("addProjectCasedAddproject")}
        onClose={() => setShowCreateProject(false)}
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto p-5"
      >
        <AddProjectForm
          version="v2"
          onClose={() => setShowCreateProject(false)}
          onProjectCreated={(created: Project) => {
            setProjectId(created._id);
            setShowCreateProject(false);
          }}
          onProjectSaved={undefined}
        />
      </V2Dialog>

      {/* Details Dialog */}
      {selectedTaskId && (
        <TaskDetailsDialog taskId={selectedTaskId} onClose={handleCloseTask} />
      )}
    </div>
  );
}
