import React from 'react';
import {
  FlexWidget,
  ImageWidget,
  OverlapWidget,
  TextWidget,
  type ImageWidgetSource,
} from 'react-native-android-widget';
import {
  WIDGET_CAPTION_HEIGHT,
  WIDGET_GAP,
  WIDGET_HEADER_HEIGHT,
  WIDGET_PADDING,
  type WidgetEntry,
  type WidgetLayout,
} from '../services/bookmarkWidget';
import { COLORS } from '../theme';

/** A cover saved on the phone. */
export interface CoverFile {
  uri: string;
  width: number;
  height: number;
}

interface BookmarkWidgetProps {
  layout: WidgetLayout;
  entries: (WidgetEntry & { cover: CoverFile | null })[];
  checkedAt?: string;
}

const COVER_RADIUS = 12;
// The library cannot remove a picture's colours, so a read title gets a grey veil instead.
const READ_VEIL = 'rgba(72, 76, 84, 0.72)';

function Cover({ entry, layout }: { entry: BookmarkWidgetProps['entries'][number]; layout: WidgetLayout }) {
  const { coverWidth: width, coverHeight: height } = layout;
  const { cover } = entry;
  // The library stretches a picture to the given size, so keep its shape and let the box crop it.
  const scale = cover ? Math.max(width / cover.width, height / cover.height) : 1;
  return (
    <OverlapWidget style={{ width, height }}>
      <FlexWidget
        style={{
          width,
          height,
          borderRadius: COVER_RADIUS,
          backgroundColor: COLORS.surfaceElevated,
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {cover ? (
          <ImageWidget
            image={cover.uri as ImageWidgetSource}
            imageWidth={Math.ceil(cover.width * scale)}
            imageHeight={Math.ceil(cover.height * scale)}
            resizeMode="cover"
            style={{ width, height }}
          />
        ) : (
          <TextWidget
            text={entry.title}
            maxLines={3}
            truncate="END"
            style={{ color: COLORS.textSecondary, fontSize: 11, textAlign: 'center', padding: 6 }}
          />
        )}
      </FlexWidget>
      {entry.isRead ? (
        <FlexWidget
          style={{ width, height, borderRadius: COVER_RADIUS, backgroundColor: READ_VEIL }}
        />
      ) : null}
      {entry.isNew ? (
        <FlexWidget style={{ width, flexDirection: 'row', justifyContent: 'flex-end', padding: 6 }}>
          <TextWidget
            text="ใหม่"
            allowFontScaling={false}
            style={{
              backgroundColor: COLORS.accent,
              color: COLORS.bg,
              fontSize: 11,
              fontWeight: '700',
              borderRadius: 6,
              paddingHorizontal: 7,
              paddingVertical: 1,
            }}
          />
        </FlexWidget>
      ) : null}
    </OverlapWidget>
  );
}

/** Drawn by the phone's home screen from a picture of this tree: no hooks, state or timers here. */
export function BookmarkWidget({ layout, entries, checkedAt }: BookmarkWidgetProps) {
  const frame = {
    width: 'match_parent',
    height: 'match_parent',
    backgroundColor: COLORS.bg,
    borderRadius: 24,
    padding: WIDGET_PADDING,
  } as const;

  if (entries.length === 0) {
    return (
      <FlexWidget
        clickAction="OPEN_APP"
        style={{ ...frame, alignItems: 'center', justifyContent: 'center' }}
      >
        <TextWidget
          text="ยังไม่มีบุ๊กมาร์ก"
          style={{ color: COLORS.text, fontSize: 14, fontWeight: '700' }}
        />
        <TextWidget
          text="แตะเพื่อเปิดแอป"
          style={{ color: COLORS.textSecondary, fontSize: 12, marginTop: 4 }}
        />
      </FlexWidget>
    );
  }

  const rows = Array.from({ length: Math.ceil(entries.length / layout.columns) }, (_, row) =>
    entries.slice(row * layout.columns, (row + 1) * layout.columns)
  );
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...frame, flexDirection: 'column' }}>
      {layout.showHeader ? (
        <FlexWidget
          style={{
            width: 'match_parent',
            height: WIDGET_HEADER_HEIGHT,
            flexDirection: 'row',
            justifyContent: 'space-between',
          }}
        >
          <TextWidget
            text="DudManga"
            allowFontScaling={false}
            style={{ color: COLORS.accent, fontSize: 13, fontWeight: '700' }}
          />
          <TextWidget
            text={checkedAt ? `เช็กล่าสุด ${checkedAt}` : ''}
            allowFontScaling={false}
            style={{ color: COLORS.textSecondary, fontSize: 11 }}
          />
        </FlexWidget>
      ) : null}
      <FlexWidget style={{ flexDirection: 'column', flexGap: WIDGET_GAP }}>
        {rows.map((row, index) => (
          <FlexWidget key={index} style={{ flexDirection: 'row', flexGap: WIDGET_GAP }}>
            {row.map((entry) => (
              <FlexWidget
                key={entry.link}
                clickAction="OPEN_URI"
                clickActionData={{ uri: entry.link }}
                accessibilityLabel={[
                  entry.title,
                  entry.chapter,
                  entry.isNew ? 'ใหม่' : entry.isRead ? 'อ่านแล้ว' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{
                  width: layout.coverWidth,
                  height: layout.coverHeight + WIDGET_CAPTION_HEIGHT,
                  flexDirection: 'column',
                }}
              >
                <Cover entry={entry} layout={layout} />
                <TextWidget
                  text={entry.chapter || entry.title}
                  maxLines={1}
                  truncate="END"
                  allowFontScaling={false}
                  style={{
                    color: entry.isRead ? COLORS.textMuted : COLORS.accent,
                    fontSize: 12.5,
                    fontWeight: '700',
                    marginTop: 3,
                  }}
                />
                <TextWidget
                  text={entry.day}
                  maxLines={1}
                  allowFontScaling={false}
                  style={{ color: entry.isRead ? COLORS.textMuted : COLORS.textSecondary, fontSize: 11 }}
                />
              </FlexWidget>
            ))}
          </FlexWidget>
        ))}
      </FlexWidget>
    </FlexWidget>
  );
}
