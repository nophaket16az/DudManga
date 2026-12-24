import React from 'react';
import { Image } from 'expo-image';
import {
  getWidgetInfo,
  registerWidgetTaskHandler,
  requestWidgetUpdateById,
  type WidgetInfo,
} from 'react-native-android-widget';
import { refreshBookmarks } from '../services/bookmarkChecker';
import { lastCheckedAt, widgetEntries, widgetLayout } from '../services/bookmarkWidget';
import { getBookmarks, getReadChapterKeys } from '../services/storage';
import { BookmarkWidget, type CoverFile } from './BookmarkWidget';

/** Must match the widget's name in app.json. */
const WIDGET_NAME = 'BookmarkWidget';

// Android stops a widget's background work after 30 seconds. Both parts have to fit, twice for covers.
const CHECK_LIMIT_MS = 14_000;
const COVER_LIMIT_MS = 5_000;

async function loadCover(url: string): Promise<CoverFile | null> {
  if (!url) return null;
  try {
    if (!(await Image.prefetch(url, 'disk'))) return null;
    const path = await Image.getCachePathAsync(url);
    if (!path) return null;
    const { width, height } = await Image.loadAsync(url, { maxWidth: 300 });
    return { uri: path.startsWith('file://') ? path : `file://${path}`, width, height };
  } catch {
    return null;
  }
}

function coverWithinLimit(url: string): Promise<CoverFile | null> {
  return Promise.race([
    loadCover(url),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), COVER_LIMIT_MS)),
  ]);
}

async function renderBookmarks({ width, height }: WidgetInfo) {
  const [bookmarks, readKeys] = await Promise.all([getBookmarks(), getReadChapterKeys()]);
  const layout = widgetLayout(width, height);
  const entries = await Promise.all(
    widgetEntries(bookmarks, readKeys, layout.columns * layout.rows).map(async (entry) => ({
      ...entry,
      cover: await coverWithinLimit(entry.coverUrl),
    }))
  );
  const checkedAt = lastCheckedAt(bookmarks);
  return (
    <BookmarkWidget
      layout={layout}
      entries={entries}
      checkedAt={
        checkedAt
          ? new Date(checkedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
          : undefined
      }
    />
  );
}

export function registerHomeScreenWidget(): void {
  registerWidgetTaskHandler(async ({ widgetAction, widgetInfo, renderWidget }) => {
    if (widgetAction === 'WIDGET_DELETED' || widgetAction === 'WIDGET_CLICK') return;
    renderWidget(await renderBookmarks(widgetInfo));
    if (widgetAction === 'WIDGET_RESIZED') return;
    const updated = await refreshBookmarks(await getBookmarks(), { stopAfterMs: CHECK_LIMIT_MS });
    if (updated) renderWidget(await renderBookmarks(widgetInfo));
  });
}

export async function updateHomeScreenWidget({ check }: { check: boolean }): Promise<void> {
  const widgets = await getWidgetInfo(WIDGET_NAME);
  if (widgets.length === 0) return;
  if (check) await refreshBookmarks(await getBookmarks());
  await Promise.all(
    widgets.map(({ widgetId }) =>
      requestWidgetUpdateById({
        widgetName: WIDGET_NAME,
        widgetId,
        renderWidget: renderBookmarks,
      })
    )
  );
}
