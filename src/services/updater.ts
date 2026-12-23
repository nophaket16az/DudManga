import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../version';
import {
  manifestFromReleasePage,
  parseUpdateManifest,
  releasePageForApi,
  type UpdateInfo,
} from './updaterParser';

const UPDATE_URL_KEY = '@dudmanga/update_url';
export const DEFAULT_UPDATE_URL =
  'https://api.github.com/repos/nophaket16az/DudManga/releases/latest';

/** iOS cannot install an app from inside another app, so iPhones are sent here instead. */
export const RELEASE_PAGE_URL = 'https://github.com/nophaket16az/DudManga/releases/latest';

export type { UpdateInfo };

export interface DownloadProgress {
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
}

export async function getUpdateUrl(): Promise<string> {
  try {
    const saved = (await AsyncStorage.getItem(UPDATE_URL_KEY))?.trim();
    return saved || DEFAULT_UPDATE_URL;
  } catch {
    return DEFAULT_UPDATE_URL;
  }
}

export async function setUpdateUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(UPDATE_URL_KEY, url.trim());
}

/**
 * GitHub allows 60 API calls an hour per IP address, which phones on one network share. Its
 * release page has no such limit and names the latest version in the URL it redirects to.
 */
async function fetchReleasePageManifest(apiUrl: string, signal: AbortSignal): Promise<unknown> {
  const page = releasePageForApi(apiUrl);
  if (!page) return null;
  const res = await fetch(page, { method: 'HEAD', signal });
  return res.ok ? manifestFromReleasePage(res.url) : null;
}

export async function checkForAppUpdate(overrideUrl?: string): Promise<UpdateInfo> {
  const url = (overrideUrl ?? (await getUpdateUrl())).trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new Error('กรุณาตั้งค่า URL สำหรับเช็กอัปเดต (http/https)');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      headers: {
        'Cache-Control': 'no-cache',
        Accept: 'application/json',
        'User-Agent': 'DudManga-App',
      },
      signal: controller.signal,
    });
    const limited = res.status === 403 || res.status === 429;
    const json = res.ok
      ? ((await res.json()) as unknown)
      : limited && (await fetchReleasePageManifest(url, controller.signal));
    if (!json) {
      throw new Error(`เช็กอัปเดตไม่สำเร็จ (HTTP ${res.status})`);
    }
    const info = parseUpdateManifest(json, APP_VERSION_CODE, APP_VERSION_NAME);
    if (!info.versionName && info.versionCode <= 0) {
      throw new Error('รูปแบบไฟล์ข้อมูลอัปเดตไม่ถูกต้อง');
    }
    return info;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('หมดเวลาเชื่อมต่อเซิร์ฟเวอร์อัปเดต');
    }
    throw err instanceof Error ? err : new Error('เช็กอัปเดตไม่สำเร็จ');
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function downloadAndInstallApk(
  apkUrl: string,
  onProgress?: (p: DownloadProgress) => void
): Promise<void> {
  if (Platform.OS !== 'android') {
    throw new Error('การติดตั้ง APK รองรับเฉพาะบน Android');
  }
  if (!apkUrl || !/^https?:\/\//i.test(apkUrl)) {
    throw new Error('ไม่พบลิงก์ดาวน์โหลด APK ที่ถูกต้อง');
  }

  const destPath = `${FileSystem.cacheDirectory ?? ''}DudManga-update.apk`;
  if (!FileSystem.cacheDirectory) {
    throw new Error('ไม่สามารถเข้าถึงพื้นที่ชั่วคราวของเครื่องได้');
  }

  try {
    await FileSystem.deleteAsync(destPath, { idempotent: true });
  } catch {
    // ignore cleanup error
  }

  const downloadResumable = FileSystem.createDownloadResumable(
    apkUrl,
    destPath,
    {},
    (status) => {
      const total = status.totalBytesExpectedToWrite;
      const done = status.totalBytesWritten;
      onProgress?.({
        progress: total > 0 ? Math.min(1, done / total) : 0,
        downloadedBytes: done,
        totalBytes: total,
      });
    }
  );

  const result = await downloadResumable.downloadAsync();
  if (!result || result.status < 200 || result.status >= 300) {
    throw new Error(`ดาวน์โหลด APK ไม่สำเร็จ (HTTP ${result?.status ?? 'error'})`);
  }

  // Loaded here because the native module only exists on Android.
  const IntentLauncher =
    require('expo-intent-launcher') as typeof import('expo-intent-launcher');
  const contentUri = await FileSystem.getContentUriAsync(result.uri);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    flags: 1 | 268435456, // FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK
    type: 'application/vnd.android.package-archive',
  });
}
