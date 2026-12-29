import { db } from "@db";
import {
  queryAppSummaries,
  reuseUnchangedAppSummaries,
  type AppSummary,
} from "@db/app-summaries";
import { reportError } from "@utils/error-reporter";
import { useCallback, useEffect, useMemo, useState } from "react";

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
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);

  // Initial load has its own state; subsequent reads are silent and preserve
  // the current page. The manual pull-to-refresh indicator is owned by the
  // sync hook, not by SQLite reads.
  const refresh = useCallback(async () => {
    try {
      const summaries = await queryAppSummaries(db);
      setAllSummaries((previous) =>
        reuseUnchangedAppSummaries(previous, summaries),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const items = useMemo(
    () => allSummaries.slice(0, (page + 1) * pageSize),
    [allSummaries, page, pageSize],
  );

  const loadMore = useCallback(() => {
    setPage((p) => {
      const next = p + 1;
      // Only advance if the next page would actually reveal new items.
      return next * pageSize < allSummaries.length ? next : p;
    });
  }, [allSummaries.length, pageSize]);

  useEffect(() => {
    refresh().catch(reportError);
  }, [refresh]);

  const hasMore = items.length < allSummaries.length;

  return { items, loading, hasMore, refresh, loadMore };
}
