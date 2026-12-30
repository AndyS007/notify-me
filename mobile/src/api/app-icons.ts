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

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function downloadIcon(url: string): Promise<string | null> {
  const response = await fetch(url);
  if (!response.ok) return null;
  return encodeBase64(new Uint8Array(await response.arrayBuffer()));
}

async function publishIcon(pkg: string, icon: string): Promise<boolean> {
  const bytes = Uint8Array.from(atob(icon), (char) => char.charCodeAt(0));
  if (bytes.length === 0 || bytes.length > MAX_ICON_BYTES) return false;

  try {
    await client.POST("/app-icons/{pkg}", {
      params: iconParams(pkg),
      headers: { "Content-Type": "image/png" },
      body: icon,
      // The generated schema represents the PNG as a string; send raw bytes.
      bodySerializer: () => bytes.buffer,
    });
  } catch (error) {
    // Another device may have published this package concurrently.
    if (!(error instanceof ApiError && error.status === 409)) throw error;
  }
  return true;
}

export const sharedIcon = createSharedIconResolver({
  getAccess: getIconAccess,
  download: downloadIcon,
  publish: publishIcon,
});
