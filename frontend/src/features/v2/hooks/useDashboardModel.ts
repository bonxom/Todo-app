import { useState, useCallback } from "react";
import { useTasksQuery } from "@/features/tasks/api/taskQueries";
import { useProjectsQuery } from "@/features/tasks/api/projectQueries";
import { useStatsQuery } from "@/features/statistics/api/statQueries";
import { useSettingsStore } from "@/stores/useSettingsStore";
import type { TaskStatus } from "@/shared/types/domain";

export function useDashboardModel() {
  const [searchDraft, setSearchDraft] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [status, setStatusState] = useState<TaskStatus | "">(
    () => useSettingsStore.getState().workspace.defaultTaskStatus,
  );
  const [projectId, setProjectIdState] = useState<string>("");
  const [pageNo, setPageNo] = useState(1);

  const submitSearch = useCallback(() => {
    setSubmittedSearch(searchDraft.trim());
    setPageNo(1);
  }, [searchDraft]);

  const setStatus = useCallback((value: TaskStatus | "") => {
    setStatusState(value);
    setPageNo(1);
  }, []);

  const setProjectId = useCallback((value: string) => {
    setProjectIdState(value);
    setPageNo(1);
  }, []);

  const clearFilters = useCallback(() => {
    setSearchDraft("");
    setSubmittedSearch("");
    setStatusState("");
    setProjectIdState("");
    setPageNo(1);
  }, []);

  const tasksQuery = useTasksQuery({
    pageNo,
    pageSize: 10,
    sort: "dueDate:asc_createdAt:desc",
    search: submittedSearch || undefined,
    status: (status as TaskStatus) || undefined,
    projectId: projectId || undefined,
  });

  const statsQuery = useStatsQuery({
    refetchInterval: 60_000,
    refetchOnWindowFocus: "always",
  });
  const projectsQuery = useProjectsQuery();

  const focusMetrics = {
    overdueCount: statsQuery.data?.overdueCount ?? 0,
    highPriorityCount: statsQuery.data?.highPriorityCount ?? 0,
  };

  return {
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
  };
}
