const CACHE = "notify-me-app-icons-v1";
const PREFIX = "/.notify-me/app-icons/";

export async function restore(uri: string) {
  // Old rows and browsers without Cache Storage use short-lived signed URLs.
  if (!uri.startsWith(PREFIX)) return uri;
  try {
    const cache = await caches.open(CACHE);
    const response = await cache.match(uri);
    const image = await response?.blob();
    return image?.size ? image : null;
  } catch {
    return null;
  }
}

export async function download(url: string, pkg: string) {
  // An <img> can still display a cross-origin URL when fetch is blocked by CORS.
  if (!globalThis.caches) return url;
    if (!globalThis.caches) return url;
  try {
    const cache = await caches.open(CACHE);
    const response = await fetch(url);
    if (!response.ok) return null;
    const image = await response.blob();
    if (!image.size) return null;
    if (image.type !== "image/png") return url;
    const uri = PREFIX + encodeURIComponent(pkg) + ".png";
    // Store just the bytes, without the original signed response URL or headers.
    await cache.put(uri, new Response(image));
    return { uri, image };
  } catch {
    return url;
  }
}

export async function clearWebIcons() {
  try {
    await caches.delete(CACHE);
  } catch {
    // Storage restrictions should never prevent sign-out.
  }
}

export async function readPng(): Promise<ArrayBuffer> {
  throw new Error("Local app icons are unavailable on web");
}
