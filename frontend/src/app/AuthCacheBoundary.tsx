import React, { useLayoutEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../stores/useAuthStore";

export interface AuthCacheBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

const DefaultAuthLoading = () => (
  <div className="auth-loading-screen flex min-h-screen flex-col items-center justify-center gap-4">
    <div className="auth-loading-spinner" />
    <p>Checking session...</p>
  </div>
);

const evictAdminCache = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.removeQueries({ queryKey: ["admin"] });
  const mutationCache = queryClient.getMutationCache();
  for (const mutation of mutationCache.findAll({
    predicate: (candidate) => candidate.options.mutationKey?.[0] === "admin",
  })) {
    mutationCache.remove(mutation);
  }
};

export const AuthCacheBoundary: React.FC<AuthCacheBoundaryProps> = ({
  children,
  fallback = <DefaultAuthLoading />,
}) => {
  const sessionRevision = useAuthStore((state) => state.sessionRevision);
  const userRole = useAuthStore((state) => state.user?.role);
  const userId = useAuthStore((state) => state.user?._id ?? state.user?.id);
  const [handledRevision, setHandledRevision] = useState(sessionRevision);
  const queryClient = useQueryClient();

  useLayoutEffect(() => {
    if (sessionRevision !== handledRevision) {
      queryClient.removeQueries();
      queryClient.getMutationCache().clear();
      setHandledRevision(sessionRevision);
    }
  }, [sessionRevision, handledRevision, queryClient]);

  const [handledPrivilege, setHandledPrivilege] = useState({
    role: userRole,
    id: userId,
  });

  useLayoutEffect(() => {
    if (userRole !== handledPrivilege.role || userId !== handledPrivilege.id) {
      // Privilege loss or account identity change does not bump sessionRevision,
      // but admin data/mutations must be discarded without touching personal caches.
      evictAdminCache(queryClient);
      setHandledPrivilege({ role: userRole, id: userId });
    }
  }, [userRole, userId, handledPrivilege, queryClient]);

  if (sessionRevision !== handledRevision) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
};

export default AuthCacheBoundary;
