import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import {
  chapterPagesFor,
  checkBookmarksForUpdates,
  formatDay,
  sortBookmarks,
  type BookmarkSort,
} from '../services/bookmarkUpdates';
import { fetchChapterLists } from '../services/gomanga';
import { detectSourceFromUrl, getSourceById } from '../services/sources';
import {
  clearHistory,
  getAllLinkedSeries,
  getBookmarks,
  getHistory,
  saveBookmarkUpdates,
  toggleBookmark,
} from '../services/storage';
import type { BookmarkItem, HistoryItem, MangaCardItem } from '../services/types';
import type { RootStackParamList } from '../navigation/types';
import { CARD_GRID_PROPS, MangaCard } from '../components/MangaCard';
import { EmptyView } from '../components/StateView';

type NavProp = NativeStackNavigationProp<RootStackParamList>;

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'เมื่อสักครู่';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} ชั่วโมงที่แล้ว`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} วันที่แล้ว`;
  return new Date(timestamp).toLocaleDateString('th-TH');
}

function bookmarkToCard(item: BookmarkItem): MangaCardItem {
  const day = item.latestChapterAt !== undefined ? formatDay(item.latestChapterAt) : '';
  return {
    id: item.canonicalKey || item.seriesUrl,
    sourceId: item.sourceId ?? detectSourceFromUrl(item.seriesUrl).id,
    title: item.title,
    url: item.seriesUrl,
    coverUrl: item.coverUrl,
    type: item.type,
    chapterLabel: [item.latestChapter, day].filter(Boolean).join(' • ') || 'บุ๊กมาร์กแล้ว',
    isChapterLink: false,
    canonicalKey: item.canonicalKey,
    linkedSources: item.linkedSources,
  };
}

export function LibraryScreen() {
  const navigation = useNavigation<NavProp>();
  const [tab, setTab] = useState<'bookmarks' | 'history'>('bookmarks');
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [sort, setSort] = useState<BookmarkSort>('updated');
  const [checking, setChecking] = useState(false);
  const checkingRef = useRef(false);

  const checkForNewChapters = useCallback(async (list: BookmarkItem[], force: boolean) => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    try {
      const linked = await getAllLinkedSeries();
      const updates = await checkBookmarksForUpdates(
        list,
        (b) => fetchChapterLists(chapterPagesFor(b, linked[b.canonicalKey ?? '']?.links ?? [])),
        { force }
      );
      // Reordered once at the end, so cards do not jump around while the sites answer.
      if (updates.size > 0) setBookmarks(await saveBookmarkUpdates(updates));
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  }, []);

  const loadData = useCallback(async () => {
    const [bm, hist] = await Promise.all([getBookmarks(), getHistory()]);
    setBookmarks(bm);
    setHistory(hist);
    void checkForNewChapters(bm, false);
  }, [checkForNewChapters]);

  const cards = useMemo(
    () => sortBookmarks(bookmarks, sort).map(bookmarkToCard),
    [bookmarks, sort]
  );

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData])
  );

  const handleRemoveBookmark = (item: BookmarkItem) => {
    Alert.alert('ลบบุ๊กมาร์ก', `ต้องการลบ "${item.title}" ออกจากชั้นหนังสือหรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบออก',
        style: 'destructive',
        onPress: () => {
          void toggleBookmark({
            canonicalKey: item.canonicalKey,
            sourceId: item.sourceId,
            seriesUrl: item.seriesUrl,
            title: item.title,
            coverUrl: item.coverUrl,
            type: item.type,
            linkedSources: item.linkedSources,
          }).then(() => loadData());
        },
      },
    ]);
  };

  const handleClearHistory = () => {
    if (history.length === 0) return;
    Alert.alert('ล้างประวัติการอ่าน', 'ต้องการล้างรายการอ่านล่าสุดทั้งหมดหรือไม่?', [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ล้างทั้งหมด',
        style: 'destructive',
        onPress: () => {
          void clearHistory().then(() => setHistory([]));
        },
      },
    ]);
  };

  const handlePressBookmark = useCallback(
    (card: { url: string; title: string; coverUrl: string; linkedSources?: BookmarkItem['linkedSources'] }) => {
      navigation.navigate('MangaDetail', {
        seriesUrl: card.url,
        initialTitle: card.title,
        initialCover: card.coverUrl,
        initialLinks: card.linkedSources,
      });
    },
    [navigation]
  );

  const handleLongPressBookmark = useCallback(
    (card: { url: string; title: string; coverUrl: string; type: string; canonicalKey?: string; sourceId?: BookmarkItem['sourceId']; linkedSources?: BookmarkItem['linkedSources'] }) => {
      handleRemoveBookmark({
        seriesUrl: card.url,
        title: card.title,
        coverUrl: card.coverUrl,
        type: card.type,
        canonicalKey: card.canonicalKey,
        sourceId: card.sourceId,
        linkedSources: card.linkedSources,
        addedAt: 0,
      });
    },
    []
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>ชั้นหนังสือ</Text>
        {tab === 'history' && history.length > 0 ? (
          <Pressable onPress={handleClearHistory} hitSlop={8}>
            <Text style={styles.clearBtnText}>ล้างประวัติ</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.segmentWrap}>
        <Pressable
          onPress={() => setTab('bookmarks')}
          style={[styles.segment, tab === 'bookmarks' && styles.segmentActive]}
        >
          <Ionicons
            name="bookmark"
            size={14}
            color={tab === 'bookmarks' ? COLORS.bg : COLORS.textSecondary}
          />
          <Text style={[styles.segmentText, tab === 'bookmarks' && styles.segmentTextActive]}>
            บุ๊กมาร์ก ({bookmarks.length})
          </Text>
        </Pressable>

        <Pressable
          onPress={() => setTab('history')}
          style={[styles.segment, tab === 'history' && styles.segmentActive]}
        >
          <Ionicons
            name="time"
            size={14}
            color={tab === 'history' ? COLORS.bg : COLORS.textSecondary}
          />
          <Text style={[styles.segmentText, tab === 'history' && styles.segmentTextActive]}>
            อ่านล่าสุด ({history.length})
          </Text>
        </Pressable>
      </View>

      {tab === 'bookmarks' && bookmarks.length > 0 ? (
        <View style={styles.sortRow}>
          {checking ? (
            <View style={styles.checking}>
              <ActivityIndicator size="small" color={COLORS.accent} />
              <Text style={styles.checkingText}>กำลังเช็กตอนใหม่...</Text>
            </View>
          ) : (
            <View />
          )}
          <Pressable
            onPress={() => setSort((prev) => (prev === 'updated' ? 'added' : 'updated'))}
            style={({ pressed }) => [styles.sortBtn, pressed && styles.pressed]}
          >
            <Ionicons name="swap-vertical" size={14} color={COLORS.accent} />
            <Text style={styles.sortText}>
              {sort === 'updated' ? 'เรียง: อัปเดตล่าสุด' : 'เรียง: เพิ่มล่าสุด'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {tab === 'bookmarks' ? (
        <FlatList
          key="bookmarks-grid"
          data={cards}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={false}
              onRefresh={() => void checkForNewChapters(bookmarks, true)}
              tintColor={COLORS.accent}
              colors={[COLORS.accent]}
              progressBackgroundColor={COLORS.surface}
            />
          }
          numColumns={2}
          columnWrapperStyle={styles.row}
          contentContainerStyle={[
            styles.gridContent,
            bookmarks.length === 0 && styles.emptyContent,
          ]}
          {...CARD_GRID_PROPS}
          renderItem={({ item }) => (
            <View style={styles.gridItem}>
              <MangaCard
                item={item}
                onPressItem={handlePressBookmark}
                onLongPressItem={handleLongPressBookmark}
              />
            </View>
          )}
          ListEmptyComponent={
            <EmptyView
              icon="bookmark-outline"
              title="ยังไม่มีเรื่องที่บันทึกไว้"
              subtitle="กดปุ่มบุ๊กมาร์กในหน้ารายละเอียดเรื่องเพื่อเก็บไว้ที่นี่"
            />
          }
        />
      ) : (
        <FlatList
          key="history-list"
          data={history}
          keyExtractor={(item) => item.seriesKey}
          contentContainerStyle={[
            styles.historyContent,
            history.length === 0 && styles.emptyContent,
          ]}
          renderItem={({ item }) => {
            const cfg = getSourceById(
              item.sourceId ?? detectSourceFromUrl(item.chapterUrl).id
            );
            return (
              <Pressable
                onPress={() =>
                  navigation.navigate('Reader', {
                    chapterUrl: item.chapterUrl,
                    title: item.seriesTitle,
                    chapterLabel: item.chapterLabel,
                    chapterNum: item.chapterNum,
                    coverUrl: item.coverUrl,
                    seriesUrl: item.seriesUrl ?? undefined,
                    seriesTitle: item.seriesTitle,
                    canonicalKey: item.canonicalKey,
                    sourceId: item.sourceId,
                  })
                }
                style={({ pressed }) => [styles.historyRow, pressed && styles.pressed]}
              >
                {item.coverUrl ? (
                  <Image
                    source={{ uri: item.coverUrl }}
                    style={styles.historyCover}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <View style={[styles.historyCover, styles.coverFallback]}>
                    <Ionicons name="book-outline" size={20} color={COLORS.textMuted} />
                  </View>
                )}

                <View style={styles.historyInfo}>
                  <Text style={styles.historyTitle} numberOfLines={2}>
                    {item.seriesTitle}
                  </Text>
                  <View style={styles.historyMetaRow}>
                    <View style={[styles.sourceTag, { backgroundColor: cfg.badgeColor }]}>
                      <Text style={styles.sourceTagText}>{cfg.shortName}</Text>
                    </View>
                    <View style={styles.chapterPill}>
                      <Text style={styles.chapterPillText} numberOfLines={1}>
                        {item.chapterLabel || 'อ่านต่อ'}
                      </Text>
                    </View>
                    <Text style={styles.historyTime}>{formatRelativeTime(item.readAt)}</Text>
                  </View>
                </View>

                <Pressable
                  hitSlop={10}
                  onPress={(e) => {
                    e.stopPropagation?.();
                    navigation.navigate('MangaDetail', {
                      seriesUrl: item.seriesUrl ?? undefined,
                      resolveFromChapterUrl: item.seriesUrl ? undefined : item.chapterUrl,
                      initialTitle: item.seriesTitle,
                      initialCover: item.coverUrl,
                      initialLinks: item.linkedSources,
                    });
                  }}
                  style={styles.detailIconBtn}
                >
                  <Ionicons name="list-outline" size={20} color={COLORS.textSecondary} />
                </Pressable>
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <EmptyView
              icon="time-outline"
              title="ยังไม่มีประวัติการอ่าน"
              subtitle="เมื่อเปิดอ่านตอนใดตอนหนึ่ง ระบบจะบันทึกไว้เพื่อให้กลับมาอ่านต่อได้ทันที"
            />
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 10,
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '800',
  },
  clearBtnText: {
    color: COLORS.danger,
    fontSize: 13,
    fontWeight: '600',
  },
  segmentWrap: {
    flexDirection: 'row',
    marginHorizontal: 14,
    marginBottom: 10,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 4,
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 9,
  },
  segmentActive: {
    backgroundColor: COLORS.accent,
  },
  segmentText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  segmentTextActive: {
    color: COLORS.bg,
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 14,
  },
  checking: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkingText: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  sortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  sortText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  gridContent: {
    padding: 12,
    paddingBottom: 24,
  },
  row: {
    gap: 10,
    marginBottom: 10,
  },
  gridItem: {
    flex: 1,
    maxWidth: '50%',
  },
  historyContent: {
    padding: 12,
    gap: 10,
    paddingBottom: 24,
  },
  emptyContent: {
    flexGrow: 1,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    gap: 12,
  },
  historyCover: {
    width: 58,
    height: 80,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceElevated,
  },
  coverFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyInfo: {
    flex: 1,
    gap: 8,
  },
  historyTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 19,
  },
  historyMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  sourceTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  sourceTagText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
  chapterPill: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  chapterPillText: {
    color: COLORS.accent,
    fontSize: 11.5,
    fontWeight: '700',
  },
  historyTime: {
    color: COLORS.textMuted,
    fontSize: 11.5,
  },
  detailIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.78,
  },
});
