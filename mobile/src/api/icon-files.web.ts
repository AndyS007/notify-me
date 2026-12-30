// The browser caches HTTP images. Only Android publishes installed icons.
export const available = () => true;
export const download = async (url: string) => url;
export async function readPng(): Promise<ArrayBuffer> {
  throw new Error("Local app icons are unavailable on web");
}
