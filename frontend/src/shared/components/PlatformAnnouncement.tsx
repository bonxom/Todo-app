import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import axiosInstance from "@/shared/services/httpClient";
import { useAuthStore } from "@/stores/useAuthStore";

export type PublicAnnouncement = {
  id: string;
  revision: number;
  title: string;
  body: string;
  startsAt: string;
  endsAt: string;
  publishedAt: string | null;
};

type AnnouncementsResponse = {
  items: PublicAnnouncement[];
  asOf: string;
};

const isoUtcSchema = z.string().datetime();
const publicAnnouncementSchema: z.ZodType<PublicAnnouncement> = z
  .object({
    id: z.string().min(1).max(128),
    revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(2000),
    startsAt: isoUtcSchema,
    endsAt: isoUtcSchema,
    publishedAt: isoUtcSchema.nullable(),
  })
  .strict();

const announcementsResponseSchema: z.ZodType<AnnouncementsResponse> = z
  .object({
    items: z.array(publicAnnouncementSchema).max(20),
    asOf: isoUtcSchema,
  })
  .strict();

const EMPTY_KEYS: ReadonlySet<string> = new Set();

type DismissedState = {
  scope: string;
  keys: ReadonlySet<string>;
};

const readActor = () => {
  const state = useAuthStore.getState();
  const user = state.user;
  const id = user?._id ?? user?.id ?? "";
  return { id: id || "", revision: state.sessionRevision };
};

const isCurrentActor = (actorId: string, revision: number): boolean => {
  const state = useAuthStore.getState();
  const current = readActor();
  return (
    current.id === actorId &&
    current.revision === revision &&
    state.isAuthReady &&
    Boolean(state.token || state.refreshToken)
  );
};

const fetchAnnouncements = async (
  signal: AbortSignal,
  actorId: string,
  revision: number,
): Promise<AnnouncementsResponse> => {
  if (signal.aborted || !isCurrentActor(actorId, revision)) {
    const error = new Error("Announcement session changed");
    error.name = "AbortError";
    throw error;
  }
  const response = await axiosInstance.get<AnnouncementsResponse>(
    "/api/announcements",
    { signal },
  );
  if (signal.aborted || !isCurrentActor(actorId, revision)) {
    const error = new Error("Announcement session changed");
    error.name = "AbortError";
    throw error;
  }
  const parsed = announcementsResponseSchema.safeParse(response.data);
  if (!parsed.success) {
    throw new Error("Invalid announcements response");
  }
  return parsed.data;
};

const isEligibleAt = (item: PublicAnnouncement, now: number): boolean => {
  const start = Date.parse(item.startsAt);
  const end = Date.parse(item.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  return start <= now && now < end;
};

export function PlatformAnnouncement() {
  const { t } = useTranslation("admin");
  const queryClient = useQueryClient();
  const actorId = useAuthStore(
    (state) => state.user?._id ?? state.user?.id ?? "",
  );
  const revision = useAuthStore((state) => state.sessionRevision);
  const authenticated = useAuthStore(
    (state) => state.isAuthReady && Boolean(state.token || state.refreshToken),
  );

  const enabled = authenticated && actorId !== "";
  const scope = `${actorId}:${revision}`;
  const queryKey = useMemo(
    () => ["announcements", "personal", actorId, revision] as const,
    [actorId, revision],
  );
  const previousKeyRef = useRef(queryKey);

  const [dismissed, setDismissed] = useState<DismissedState>({
    scope,
    keys: EMPTY_KEYS,
  });

  useEffect(() => {
    const previousKey = previousKeyRef.current;
    if (previousKey === queryKey) return;
    previousKeyRef.current = queryKey;
    void queryClient
      .cancelQueries({ queryKey: previousKey, exact: true })
      .catch(() => undefined);
    queryClient.removeQueries({ queryKey: previousKey, exact: true });
  }, [queryClient, queryKey]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return undefined;
    const refetchIfVisible = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      if (!isCurrentActor(actorId, revision)) return;
      void queryClient
        .invalidateQueries({ queryKey, exact: true })
        .catch(() => undefined);
    };
    window.addEventListener("focus", refetchIfVisible);
    return () => {
      window.removeEventListener("focus", refetchIfVisible);
    };
  }, [enabled, queryClient, queryKey, actorId, revision]);

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchAnnouncements(signal, actorId, revision),
    enabled,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchOnReconnect: true,
    refetchInterval: enabled ? 60_000 : false,
    refetchIntervalInBackground: false,
  });

  if (!enabled || query.isPending || query.isError || !query.data) {
    return null;
  }

  const activeDismissed =
    dismissed.scope === scope ? dismissed.keys : EMPTY_KEYS;
  const now = Date.parse(query.data.asOf);
  const items = query.data.items.filter(
    (item) =>
      isEligibleAt(item, now) &&
      !activeDismissed.has(`${item.id}:${item.revision}`),
  );

  if (items.length === 0) {
    return null;
  }

  const dismiss = (item: PublicAnnouncement) => {
    const entryKey = `${item.id}:${item.revision}`;
    setDismissed((current) => {
      const keys = new Set(current.scope === scope ? current.keys : EMPTY_KEYS);
      keys.add(entryKey);
      return { scope, keys };
    });
  };

  return (
    <section
      aria-label={t("announcements.label")}
      aria-live="polite"
      className="mb-4 flex w-full min-w-0 max-w-full flex-col gap-2"
    >
      {items.map((item) => (
        <article
          key={`${item.id}:${item.revision}`}
          className="flex min-w-0 flex-col gap-3 rounded-[16px] border p-[14px_16px] shadow-sm [background:var(--v2-surface-solid,var(--color-surface))] [border-color:var(--v2-border,var(--color-line))] [color:var(--v2-ink,var(--color-text))] sm:flex-row sm:items-start sm:justify-between"
        >
          <div className="min-w-0 flex-1">
            <p className="m-0 whitespace-pre-line text-sm font-semibold leading-snug [overflow-wrap:anywhere]">
              {item.title}
            </p>
            <p className="m-0 mt-1 whitespace-pre-line text-sm leading-relaxed [overflow-wrap:anywhere] [color:var(--v2-muted,var(--color-text-muted))]">
              {item.body}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dismiss(item)}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center self-start rounded-[12px] border px-3 py-2 text-[13px] font-semibold [background:var(--v2-input-fill,var(--color-surface-muted))] [border-color:var(--v2-border,var(--color-line))] [color:var(--v2-ink,var(--color-text))] hover:[background:var(--v2-glass-fill,var(--color-accent-soft))] focus-visible:outline-2 focus-visible:outline-offset-2 [outline-color:var(--v2-accent,var(--color-accent))]"
          >
            {t("announcements.dismiss")}
          </button>
        </article>
      ))}
    </section>
  );
}

export default PlatformAnnouncement;
