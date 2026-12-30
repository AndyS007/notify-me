import { and, count, desc, eq, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Db } from "./index";
import { SMS_PACKAGE_NAME } from "./app-settings";
import { appSettings, notifications } from "./schema";

export type AppSummary = {
  packageName: string;
  appName: string;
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
 * Keep settings filtering in WHERE, so a disabled row cannot be mistaken for
 * a missing row. Aggregate only live rows and fetch the newest row per app.
 */
export async function queryAppSummaries(
  database: Pick<Db, "select">,
): Promise<AppSummary[]> {
  // Only read the indexed package name when counting rows. SQLite groups the
  // notifications and returns one row per app, without transferring every
  // notification's text over the native/JS boundary.
  const counts = database
    .select({
      packageName: notifications.packageName,
      totalCount: count().as("total_count"),
    })
    .from(notifications)
    .where(isNull(notifications.deletedAt))
    .groupBy(notifications.packageName)
    .as("app_counts");

  // With the active (package_name, timestamp, id) partial index, SQLite can
  // reverse-scan a single app's range to find its newest live notification.
  const candidate = alias(notifications, "candidate");
  const latestId = database
    .select({ id: candidate.id })
    .from(candidate)
    .where(
      and(
        eq(candidate.packageName, counts.packageName),
        isNull(candidate.deletedAt),
      ),
    )
    .orderBy(desc(candidate.timestamp), desc(candidate.id))
    .limit(1);

  const rows = await database
    .select({
      packageName: notifications.packageName,
      appName: notifications.appName,
      totalCount: counts.totalCount,
      latestTimestamp: notifications.timestamp,
      latestTitle: notifications.title,
      latestText: notifications.text,
    })
    .from(counts)
    .innerJoin(notifications, eq(notifications.id, sql`(${latestId})`))
    .leftJoin(appSettings, eq(counts.packageName, appSettings.packageName))
    .where(or(isNull(appSettings.packageName), eq(appSettings.enabled, 1)))
    // SMS is a built-in inbox, not an installed app. Pin it before slicing
    // pages in useAppSummaries; ordinary apps keep newest-first ordering.
    .orderBy(
      desc(sql`${counts.packageName} = ${SMS_PACKAGE_NAME}`),
      desc(notifications.timestamp),
      desc(notifications.id),
    );

  return rows.map((row) => ({
    ...row,
    appName: row.appName || row.packageName,
  }));
}
