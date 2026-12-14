import { useState } from "react";
import { Link } from "react-router-dom";
import {
  useInfiniteQuery,
  useQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useSessionKey } from "./useSkillQueries";
import {
  restoreDraft,
  draftPage,
  readDraft,
  discardDraft,
  type DraftRef,
  type Snapshot,
} from "@/shared/services/agentDraftService";

type Entry = DraftRef & { name: string; expiresAt: string };
export default function DraftLibrary() {
  const { t } = useTranslation("v2");
  const session = useSessionKey();
  const client = useQueryClient();
  const queryKey = ["drafts", session];
  const list = useInfiniteQuery({
    queryKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      draftPage<Entry>(undefined, pageParam, signal),
    getNextPageParam: (p) => p.next,
  });
  const discard = useMutation({
    mutationFn: discardDraft,
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });
  return (
    <section className="v2-glass-panel grid gap-3 p-4">
      <h2 className="font-semibold">{t("draftList")}</h2>
      {list.isLoading && <p role="status">{t("draftLoading")}</p>}
      {list.isError && (
        <button className="v2-btn" onClick={() => list.refetch()}>
          {t("retry")}
        </button>
      )}
      {discard.isError && <p role="alert">{t("draftConflict")}</p>}
      {list.data?.pages[0].items.length === 0 && <p>{t("draftEmpty")}</p>}
      {list.data?.pages
        .flatMap((p) => p.items)
        .map((item) => (
          <article
            key={item.draftId}
            className="grid min-w-0 gap-2 border-t border-[var(--v2-border)] pt-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                className="break-words font-medium underline"
                to={
                  "/v2/agents/skills/new?draft=" +
                  item.draftId +
                  "&rev=" +
                  item.draftRevision
                }
              >
                {item.name || t("newSkillDraft")}
              </Link>
              <span className="text-xs">
                {t("draftExpires")}{" "}
                {new Date(item.expiresAt).toLocaleDateString()}
              </span>
              <button
                className="v2-btn"
                disabled={discard.isPending}
                onClick={() => {
                  if (window.confirm(t("discardConfirm"))) discard.mutate(item);
                }}
              >
                {t("discardDraft")}
              </button>
            </div>
            <History item={item} />
          </article>
        ))}
      {list.hasNextPage && (
        <button
          disabled={list.isFetchingNextPage}
          className="v2-btn"
          onClick={() => list.fetchNextPage()}
        >
          {t("draftMore")}
        </button>
      )}
    </section>
  );
}

function History({ item }: { item: Entry }) {
  const { t } = useTranslation("v2");
  const session = useSessionKey();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<number>();
  const pages = useInfiniteQuery({
    queryKey: ["drafts", session, item.draftId, item.draftRevision],
    initialPageParam: undefined as string | undefined,
    enabled: open,
    queryFn: ({ pageParam, signal }) =>
      draftPage<{ revision: number; createdAt: string }>(
        item.draftId,
        pageParam,
        signal,
      ),
    getNextPageParam: (p) => p.next,
  });
  const preview = useQuery<Snapshot>({
    queryKey: ["draft", session, item.draftId, selected],
    enabled: !!selected && open,
    queryFn: ({ signal }) =>
      readDraft({ ...item, draftRevision: selected! }, signal),
    retry: false,
  });
  const client = useQueryClient();
  const restore = useMutation({
    mutationFn: () => restoreDraft(item, selected!),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["drafts", session] }),
  });
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-sm">{t("draftHistory")}</summary>
      <div className="flex flex-wrap gap-2 py-2">
        {pages.data?.pages
          .flatMap((p) => p.items)
          .map((r) => (
            <button
              className="v2-btn"
              key={r.revision}
              onClick={() => setSelected(r.revision)}
            >
              v{r.revision} · {new Date(r.createdAt).toLocaleString()}
            </button>
          ))}
        {pages.hasNextPage && (
          <button className="v2-btn" onClick={() => pages.fetchNextPage()}>
            {t("draftMore")}
          </button>
        )}
      </div>
      {pages.isError && (
        <button onClick={() => pages.refetch()}>{t("retry")}</button>
      )}
      {preview.isError && <p>{t("draftUnavailable")}</p>}
      {restore.isError && <p role="alert">{t("draftConflict")}</p>}
      {preview.data && (
        <div className="grid gap-2">
          <strong>{preview.data.form.name}</strong>
          <span>{preview.data.form.description}</span>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words">
            {preview.data.form.instructions}
          </pre>
          {selected !== item.draftRevision && (
            <button
              disabled={restore.isPending}
              className="v2-btn"
              onClick={() => restore.mutate()}
            >
              {t("draftRestore")}
            </button>
          )}
        </div>
      )}
    </details>
  );
}
