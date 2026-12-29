import { and, desc, eq, isNull, or } from "drizzle-orm";
import type { Db } from "./index";
import { appSettings, notifications } from "./schema";

export type AppSummary = {
  packageName: string;
  appName: string;
  icon: string | null;
  totalCount: number;
  latestTimestamp: number;
  latestTitle: string;
  latestText: string;
};

/** Keep the list reference stable when a database refresh changes no visible data. */
export function reuseUnchangedAppSummaries(
  previous: AppSummary[],
  next: AppSummary[],
): AppSummary[] {
  return previous.length === next.length &&
    previous.every((a, index) => {
      const b = next[index];
      return (
        a.packageName === b.packageName &&
        a.appName === b.appName &&
        a.icon === b.icon &&
        a.totalCount === b.totalCount &&
        a.latestTimestamp === b.latestTimestamp &&
        a.latestTitle === b.latestTitle &&
        a.latestText === b.latestText
      );
    })
    ? previous
    : next;
}

/**
 * A missing settings row must not hide already-synced notifications.
 * Local capture is opt-in independently of historical visibility.
 * Keep the enabled predicate in WHERE, so an explicitly disabled row cannot
 * be mistaken for a missing row by the LEFT JOIN.
 */
export async function queryAppSummaries(
  database: Pick<Db, "select">,
): Promise<AppSummary[]> {
  const rows = await database
    .select({
      packageName: notifications.packageName,
      appName: notifications.appName,
      icon: notifications.icon,
      timestamp: notifications.timestamp,
      title: notifications.title,
      text: notifications.text,
    })
    .from(notifications)
    .leftJoin(
      appSettings,
      eq(notifications.packageName, appSettings.packageName),
    )
    .where(
      and(
        isNull(notifications.deletedAt),
        or(isNull(appSettings.packageName), eq(appSettings.enabled, 1)),
      ),
    )
    .orderBy(desc(notifications.timestamp));

  const byPkg = new Map<
    string,
    { latest: (typeof rows)[number]; count: number }
  >();
  for (const r of rows) {
    const existing = byPkg.get(r.packageName);
    if (!existing) {
      byPkg.set(r.packageName, { latest: r, count: 1 });
    } else {
      existing.count++;
      // rows are already sorted DESC, so the first hit is the latest
    }
  }

  return Array.from(byPkg.values())
    .map(({ latest, count }) => ({
      packageName: latest.packageName,
      appName: latest.appName || latest.packageName,
      icon: latest.icon,
      totalCount: count,
      latestTimestamp: latest.timestamp,
      latestTitle: latest.title,
      latestText: latest.text,
    }))
    .sort((a, b) => b.latestTimestamp - a.latestTimestamp);
}
