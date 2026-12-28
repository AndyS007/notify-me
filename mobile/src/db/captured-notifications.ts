import { sql } from "drizzle-orm";
import type { Db } from "./index";
import { OWN_PACKAGE_NAME } from "./app-settings";
import { appSettings, notifications } from "./schema";

type CapturedNotification = Required<
  Pick<
    typeof notifications.$inferInsert,
    | "clientId"
    | "deviceId"
    | "packageName"
    | "appName"
    | "title"
    | "text"
    | "timestamp"
    | "updatedAt"
  >
>;

/**
 * Check the saved opt-in again in the INSERT statement itself. A notification
 * may have been received just before the user disabled capture.
 * Synced notifications are deliberately not subject to this local-write gate.
 */
export async function insertCapturedNotification(
  database: Pick<Db, "all">,
  input: CapturedNotification,
): Promise<boolean> {
  if (!input.packageName || input.packageName === OWN_PACKAGE_NAME)
    return false;

  const rows = await database.all<{ id: number }>(sql`
    INSERT INTO ${notifications}
      (client_id, device_id, package_name, app_name, title, text, timestamp, updated_at)
    SELECT
      ${input.clientId}, ${input.deviceId}, ${input.packageName}, ${input.appName},
      ${input.title}, ${input.text}, ${input.timestamp}, ${input.updatedAt}
    WHERE EXISTS (
      SELECT 1 FROM ${appSettings}
      WHERE ${appSettings.packageName} = ${input.packageName}
        AND ${appSettings.enabled} = 1
    )
    RETURNING id
  `);
  return rows.length > 0;
}
