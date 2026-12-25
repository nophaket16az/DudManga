import { Platform } from 'react-native';
import { Image } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';

export const SAVES_FILES_ONLY = Platform.OS === 'android';

const saved = new Set<string>();
let fileCount = 0;

async function savePage(url: string, headers: Record<string, string>): Promise<void> {
  if (await Image.getCachePathAsync(url)) return;
  const file = `${FileSystem.cacheDirectory}page-ahead-${Date.now()}-${fileCount++}`;
  try {
    const { status, headers: reply } = await FileSystem.downloadAsync(url, file, { headers });
    const type = Object.entries(reply).find(([name]) => name.toLowerCase() === 'content-type')?.[1];
    if (status !== 200 || type?.startsWith('text/')) throw new Error(`HTTP ${status}`);
    await Image.writeToCacheAsync(file, url);
  } finally {
    await FileSystem.deleteAsync(file, { idempotent: true });
  }
}

/**
 * Downloads pages before the list needs them. On Android `Image.prefetch` also decodes a full copy
 * that the page cannot reuse, which keeps a slow phone busy while it scrolls, so only the file is
 * saved there. The page finds it because expo-image names cached files after their address.
 */
export function savePagesAhead(urls: string[], headers: Record<string, string>): void {
  const wanted = urls.filter((url) => !saved.has(url));
  if (wanted.length === 0) return;
  wanted.forEach((url) => saved.add(url));
  if (!SAVES_FILES_ONLY) {
    void Image.prefetch(wanted, { headers });
    return;
  }
  for (const url of wanted) {
    // The page downloads the picture itself when this fails.
    savePage(url, headers).catch(() => saved.delete(url));
  }
}
