import { File, Paths } from "expo-file-system";

export async function restore(uri: string) {
  return new File(uri).size > 0 ? uri : null;
}

export async function download(url: string, pkg: string) {
  const file = new File(Paths.cache, `shared-${encodeURIComponent(pkg)}.png`);
  // Android streams into the destination. A failed transfer must never look
  // like a cache hit when SQLite still references an evicted file.
  const temp = new File(Paths.cache, file.name + ".tmp");
  try {
    await File.downloadFileAsync(url, temp, { idempotent: true });
    if (!temp.size) return null;
    // Expo moves asynchronously. Only expose the URI once the PNG is readable.
    await temp.move(file, { overwrite: true });
    return file.uri;
  } finally {
    if (temp.uri !== file.uri && temp.exists) temp.delete();
  }
}

export function readPng(uri: string) {
  return new File(uri).arrayBuffer();
}

export async function clearWebIcons() {
  // Native files live in the OS-managed cache.
}
