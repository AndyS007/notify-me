import { eq } from "drizzle-orm";
import type { Db } from "./index";
import { syncState } from "./schema";

// Read from SQLite, including in the Android headless capture task.
const FORWARDING_PAUSED = "notification_forwarding_paused";

export async function queryForwardingPaused(
  database: Pick<Db, "select">,
): Promise<boolean> {
  const rows = await database
    .select({ value: syncState.value })
    .from(syncState)
    .where(eq(syncState.key, FORWARDING_PAUSED))
    .limit(1);
  return rows[0]?.value === "1";
}

export async function writeForwardingPaused(
  database: Pick<Db, "insert">,
  paused: boolean,
): Promise<void> {
  const value = paused ? "1" : "0";
  await database
    .insert(syncState)
    .values({ key: FORWARDING_PAUSED, value })
    .onConflictDoUpdate({ target: syncState.key, set: { value } });
}

/** Suppress both pending uploads while paused and captures made while paused. */
export function shouldSuppressPush(paused: boolean, capturedPaused: number) {
  return paused || capturedPaused === 1;
}
