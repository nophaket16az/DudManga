import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, getTypeBadgeColor } from '../theme';
import type { MangaCardItem } from '../services/types';

interface MangaCardProps {
  item: MangaCardItem;
  onPress: () => void;
  onPressAllChapters?: () => void;
  onLongPress?: () => void;
  showAllChaptersChip?: boolean;
}

function MangaCardBase({
  item,
  onPress,
  onPressAllChapters,
  onLongPress,
  showAllChaptersChip = false,
}: MangaCardProps) {
  const badgeColor = getTypeBadgeColor(item.type);

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
    >
      <View style={styles.coverWrap}>
        {item.coverUrl ? (
          <Image
            source={{ uri: item.coverUrl }}
            style={styles.cover}
            contentFit="cover"
            transition={180}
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
                onPressAllChapters();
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
    transform: [{ scale: 0.985 }],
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
