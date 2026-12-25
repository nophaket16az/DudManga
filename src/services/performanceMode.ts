import { Platform } from 'react-native';
import { Image } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';

/** The setting changes how Android draws pictures, see plugins/with-android-performance-mode.js. */
export const HAS_PERFORMANCE_MODE = Platform.OS === 'android';

// The native picture decoder looks for this file, so it is also where the choice is saved.
const SETTING_FILE = `${FileSystem.documentDirectory}performance-mode`;

export async function isPerformanceModeOn(): Promise<boolean> {
  return (await FileSystem.getInfoAsync(SETTING_FILE)).exists;
}

export async function setPerformanceMode(on: boolean): Promise<void> {
  if (on) await FileSystem.writeAsStringAsync(SETTING_FILE, '');
  else await FileSystem.deleteAsync(SETTING_FILE, { idempotent: true });
  // Pictures in memory are still in the form of the other setting.
  await Image.clearMemoryCache();
}
