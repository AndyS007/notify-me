import { eq } from "drizzle-orm";
import { db } from "@db";
import { sharedIcons } from "@db/schema";
import { available, download, readPng } from "./icon-files";
import { ApiError, client } from "./client";
import { createSharedIconResolver } from "./app-icon-resolver";

const MAX_ICON_BYTES = 256 * 1024;

function iconParams(pkg: string) {
  return { path: { pkg } };
}

async function getIconAccess(pkg: string) {
  const { data } = await client.GET("/app-icons/{pkg}", {
    params: iconParams(pkg),
  });
  return data;
}

async function publishIcon(pkg: string, icon: string): Promise<boolean> {
  const bytes = await readPng(icon);
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_ICON_BYTES) return false;

  try {
    await client.POST("/app-icons/{pkg}", {
      params: iconParams(pkg),
      headers: { "Content-Type": "image/png" },
      body: icon,
      // The generated schema represents the PNG as a string; send raw bytes.
      bodySerializer: () => bytes,
    });
  } catch (error) {
    // Another device may have published this package concurrently.
    if (!(error instanceof ApiError && error.status === 409)) throw error;
  }
  return true;
}

export const sharedIcon = createSharedIconResolver({
  getAccess: getIconAccess,
  available,
  download,
  async read(packageName) {
    const [row] = await db
      .select()
      .from(sharedIcons)
      .where(eq(sharedIcons.packageName, packageName));
    return row;
  },
  async write(packageName, entry) {
    await db
      .insert(sharedIcons)
      .values({ packageName, ...entry })
      .onConflictDoUpdate({ target: sharedIcons.packageName, set: entry });
  },
  publish: publishIcon,
});
