import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "./index";
import { notifications, type NotificationRecord } from "./schema";

// Keep each IN clause below SQLite's variable limit, including the update parameters.
const DELETE_BATCH_SIZE = 500;

export async function queryNotificationIds(
  database: Pick<Db, "select">,
  packageName: string,
): Promise<number[]> {
  if (!packageName) return [];
  const rows = await database
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.packageName, packageName),
        isNull(notifications.deletedAt),
      ),
    );
  return rows.map((row) => row.id);
}

/** With no ids, clear the app's entire local history, not just the loaded page. */
export async function deleteAppNotifications(
  database: Pick<Db, "update">,
  packageName: string,
  ids?: readonly number[],
  now = Date.now(),
): Promise<void> {
  if (!packageName) return;
  const scope = and(
    eq(notifications.packageName, packageName),
    isNull(notifications.deletedAt),
  );
  const markDeleted = (selected?: readonly number[]) =>
    database
      .update(notifications)
      .set({
        deletedAt: now,
        // LWW must advance even if a row was created or synced in the same ms.
        updatedAt: sql<number>`max(${notifications.updatedAt} + 1, ${now})`,
        synced: 0,
      })
      .where(
        selected ? and(scope, inArray(notifications.id, selected)) : scope,
      );

  if (ids === undefined) {
    await markDeleted();
  } else {
    for (let i = 0; i < ids.length; i += DELETE_BATCH_SIZE) {
      await markDeleted(ids.slice(i, i + DELETE_BATCH_SIZE));
    }
  }
}

/** Never acknowledge an older snapshot over a newer local edit/delete. */
export async function acknowledgeNotificationPush(
  database: Pick<Db, "update">,
  id: number,
  updatedAt: number,
  revision: number,
  accepted: boolean,
): Promise<void> {
  await database
    .update(notifications)
    .set({ serverRevision: revision, ...(accepted ? { synced: 1 } : {}) })
    .where(
      and(eq(notifications.id, id), eq(notifications.updatedAt, updatedAt)),
    );
}

type PulledNotification = Pick<
  NotificationRecord,
  | "clientId"
  | "deviceId"
  | "packageName"
  | "appName"
  | "title"
  | "text"
  | "timestamp"
  | "updatedAt"
  | "deletedAt"
  | "serverRevision"
>;

/**
 * Both a tapped notification and the revision feed use this atomic upsert.
 * Concurrent arrivals cannot insert twice or overwrite a newer local edit.
 */
export async function upsertPulledNotification(
  database: Pick<Db, "insert">,
  record: PulledNotification,
): Promise<number> {
  const { clientId, ...fields } = record;
  const rows = await database
    .insert(notifications)
    .values({ clientId, ...fields, synced: 1 })
    .onConflictDoUpdate({
      target: notifications.clientId,
      set: { ...fields, synced: 1 },
      setWhere: lt(notifications.updatedAt, record.updatedAt),
    })
    .returning({ id: notifications.id });
  return rows.length;
}
