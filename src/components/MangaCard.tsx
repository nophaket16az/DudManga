import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, getTypeBadgeColor } from '../theme';
import { getSourceById, type SourceId } from '../services/sources';
import type { MangaCardItem } from '../services/types';

interface MangaCardProps {
  item: MangaCardItem;
  onPressItem: (item: MangaCardItem) => void;
  onPressAllChapters?: (item: MangaCardItem) => void;
  onLongPressItem?: (item: MangaCardItem) => void;
  showAllChaptersChip?: boolean;
}

function MangaCardBase({
  item,
  onPressItem,
  onPressAllChapters,
  onLongPressItem,
  showAllChaptersChip = false,
}: MangaCardProps) {
  const badgeColor = getTypeBadgeColor(item.type);

  const sourceIds: SourceId[] =
    item.linkedSources && item.linkedSources.length > 0
      ? item.linkedSources.map((l) => l.sourceId)
      : [item.sourceId];
  const uniqueSources = [...new Set(sourceIds)];
  const visibleSources = uniqueSources.slice(0, 3);
  const extraSourcesCount = Math.max(0, uniqueSources.length - visibleSources.length);

  return (
    <Pressable
      onPress={() => onPressItem(item)}
      onLongPress={onLongPressItem ? () => onLongPressItem(item) : undefined}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
    >
      <View style={styles.coverWrap}>
        {item.coverUrl ? (
          <Image
            source={{ uri: item.coverUrl }}
            style={styles.cover}
            contentFit="cover"
            transition={0}
            recyclingKey={item.coverUrl}
            allowDownscaling
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={[styles.cover, styles.coverFallback]}>
            <Ionicons name="image-outline" size={26} color={COLORS.textMuted} />
          </View>
        )}

        {item.type ? (
          <View style={[styles.typeBadge, { backgroundColor: badgeColor }]}>
            <Text style={styles.typeText} numberOfLines={1}>
              {item.type}
            </Text>
          </View>
        ) : null}

        {item.extraChaptersCount && item.extraChaptersCount > 0 ? (
          <View style={styles.extraBadge}>
            <Text style={styles.extraText}>+{item.extraChaptersCount} ตอน</Text>
          </View>
        ) : item.rating ? (
          <View style={styles.ratingBadge}>
            <Ionicons name="star" size={10} color={COLORS.warning} />
            <Text style={styles.ratingText}>{item.rating}</Text>
          </View>
        ) : null}

        <View style={styles.sourceBadgeRow}>
          {visibleSources.map((sid) => {
            const cfg = getSourceById(sid);
            return (
              <View
                key={sid}
                style={[styles.sourcePill, { backgroundColor: cfg.badgeColor }]}
              >
                <Text style={styles.sourcePillText}>{cfg.shortName}</Text>
              </View>
            );
          })}
          {extraSourcesCount > 0 ? (
            <View style={styles.sourceMorePill}>
              <Text style={styles.sourcePillText}>+{extraSourcesCount}</Text>
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.meta}>
        <Text style={styles.title} numberOfLines={2}>
          {item.title}
        </Text>

        <View style={styles.footerRow}>
          {item.chapterLabel ? (
            <View style={styles.chapterPill}>
              <Text style={styles.chapterText} numberOfLines={1}>
                {item.chapterLabel}
              </Text>
            </View>
          ) : (
            <View />
          )}

          {showAllChaptersChip && onPressAllChapters ? (
            <Pressable
              hitSlop={8}
              onPress={(e) => {
                e.stopPropagation?.();
                onPressAllChapters(item);
              }}
              style={({ pressed }) => [styles.allBtn, pressed && styles.allBtnPressed]}
            >
              <Text style={styles.allBtnText}>ทุกตอน</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

export const MangaCard = memo(MangaCardBase);

/**
 * List settings for a two-column grid of cards. The numbers count rows, not cards: adding several
 * rows in one go blocks the screen long enough to see, so rows are added one at a time, further ahead.
 */
export const CARD_GRID_PROPS = {
  initialNumToRender: 4,
  maxToRenderPerBatch: 1,
  windowSize: 7,
  updateCellsBatchingPeriod: 50,
  removeClippedSubviews: true,
} as const;

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardPressed: {
    opacity: 0.85,
  },
  coverWrap: {
    width: '100%',
    aspectRatio: 0.72,
    backgroundColor: COLORS.surfaceElevated,
    position: 'relative',
  },
  cover: {
    width: '100%',
    height: '100%',
  },
  coverFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  typeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  extraBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(11, 13, 18, 0.84)',
    borderWidth: 1,
    borderColor: COLORS.accent,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  extraText: {
    color: COLORS.accent,
    fontSize: 10,
    fontWeight: '700',
  },
  ratingBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(11, 13, 18, 0.84)',
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  ratingText: {
    color: COLORS.text,
    fontSize: 10.5,
    fontWeight: '700',
  },
  sourceBadgeRow: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    right: 6,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  sourcePill: {
    paddingHorizontal: 5.5,
    paddingVertical: 2,
    borderRadius: 5,
    opacity: 0.94,
  },
  sourceMorePill: {
    paddingHorizontal: 5.5,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: 'rgba(11, 13, 18, 0.85)',
  },
  sourcePillText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  meta: {
    padding: 9,
    gap: 8,
    flex: 1,
    justifyContent: 'space-between',
  },
  title: {
    color: COLORS.text,
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
    minHeight: 34,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  chapterPill: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    flexShrink: 1,
  },
  chapterText: {
    color: COLORS.accent,
    fontSize: 10.5,
    fontWeight: '700',
  },
  allBtn: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  allBtnPressed: {
    opacity: 0.7,
  },
  allBtnText: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '600',
  },
});
