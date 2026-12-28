import { db } from "@db";
import { queryAppSummaries, type AppSummary } from "@db/app-summaries";
import { useCallback, useEffect, useState } from "react";

export type { AppSummary } from "@db/app-summaries";

const DEFAULT_PAGE_SIZE = 30;

/**
 * Local-first source for the chat-list screen: returns one row per app,
 * picking the row with the highest timestamp per `packageName`. Pagination is
 * by app count, sliced from the in-memory grouped list.
 *
 * The remote `pullSync()` is invoked separately by the screen and
 * writes into the same `notifications` table, so the next refresh here picks
 * up the freshly-pulled rows automatically.
 *
 * Grouping and settings filtering are handled by `queryAppSummaries`.
 */
export function useAppSummaries(pageSize: number = DEFAULT_PAGE_SIZE) {
  const [allSummaries, setAllSummaries] = useState<AppSummary[]>([]);
  const [items, setItems] = useState<AppSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    const summaries = await queryAppSummaries(db);
    setAllSummaries(summaries);
    setLoading(false);
  }, []);

  // Slice into the visible page whenever the underlying list or page changes.
  useEffect(() => {
    setItems(allSummaries.slice(0, (page + 1) * pageSize));
  }, [allSummaries, page, pageSize]);

  const refresh = useCallback(async () => {
    setLoading(true);
    await load();
    setPage(0);
  }, [load]);

  const loadMore = useCallback(() => {
    setPage((p) => {
      const next = p + 1;
      // Only advance if the next page would actually reveal new items.
      return next * pageSize < allSummaries.length ? next : p;
    });
  }, [allSummaries.length, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  const hasMore = items.length < allSummaries.length;

  return { items, loading, hasMore, refresh, loadMore };
}
