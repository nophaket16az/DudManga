import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  useFocusEffect,
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, getTypeBadgeColor } from '../theme';
import { fetchMangaDetail, resolveSeriesUrlFromChapter } from '../services/gomanga';
import { normalizeUrl } from '../services/parser';
import {
  getHistory,
  getReadChapters,
  isBookmarked,
  toggleBookmark,
} from '../services/storage';
import type { ChapterSummary, HistoryItem, MangaDetail } from '../services/types';
import type { RootStackParamList } from '../navigation/types';
import { ErrorView, LoadingView } from '../components/StateView';

type DetailRouteProp = RouteProp<RootStackParamList, 'MangaDetail'>;
type NavProp = NativeStackNavigationProp<RootStackParamList>;

export function MangaDetailScreen() {
  const route = useRoute<DetailRouteProp>();
  const navigation = useNavigation<NavProp>();
  const { seriesUrl: paramSeriesUrl, resolveFromChapterUrl, initialTitle, initialCover } =
    route.params;

  const [detail, setDetail] = useState<MangaDetail | null>(null);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(paramSeriesUrl ?? null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [bookmarked, setBookmarked] = useState(false);
  const [readSet, setReadSet] = useState<Set<string>>(new Set());
  const [historyEntry, setHistoryEntry] = useState<HistoryItem | null>(null);

  const [sortDesc, setSortDesc] = useState(true);
  const [chapterQuery, setChapterQuery] = useState('');
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let targetUrl = paramSeriesUrl ?? null;
      if (!targetUrl && resolveFromChapterUrl) {
        targetUrl = await resolveSeriesUrlFromChapter(resolveFromChapterUrl);
      }
      if (!targetUrl) {
        throw new Error('ไม่พบลิงก์หน้ารายละเอียดของเรื่องนี้');
      }
      setResolvedUrl(targetUrl);
      const data = await fetchMangaDetail(targetUrl);
      setDetail(data);
      const saved = await isBookmarked(targetUrl);
      setBookmarked(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'โหลดข้อมูลเรื่องไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }, [paramSeriesUrl, resolveFromChapterUrl]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        const [reads, hist] = await Promise.all([getReadChapters(), getHistory()]);
        setReadSet(reads);
        if (resolvedUrl) {
          const norm = normalizeUrl(resolvedUrl);
          setHistoryEntry(hist.find((h) => h.seriesKey === norm) ?? null);
          setBookmarked(await isBookmarked(resolvedUrl));
        }
      })();
    }, [resolvedUrl])
  );

  const handleToggleBookmark = async () => {
    if (!detail || !resolvedUrl) return;
    const next = await toggleBookmark({
      seriesUrl: resolvedUrl,
      title: detail.title,
      coverUrl: detail.coverUrl || initialCover || '',
      type: detail.type,
    });
    setBookmarked(next);
  };

  const filteredChapters = useMemo(() => {
    if (!detail) return [];
    const base = sortDesc ? detail.chapters : [...detail.chapters].reverse();
    const q = chapterQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (ch) => ch.title.toLowerCase().includes(q) || ch.number.toLowerCase().includes(q)
    );
  }, [detail, sortDesc, chapterQuery]);

  const openReader = useCallback(
    (ch: ChapterSummary) => {
      navigation.navigate('Reader', {
        chapterUrl: ch.url,
        title: detail?.title ?? initialTitle,
        chapterLabel: ch.title,
        coverUrl: detail?.coverUrl ?? initialCover,
        seriesUrl: resolvedUrl ?? undefined,
        seriesTitle: detail?.title ?? initialTitle,
      });
    },
    [navigation, detail, initialTitle, initialCover, resolvedUrl]
  );

  const firstChapter = detail?.chapters[detail.chapters.length - 1] ?? null;
  const latestChapter = detail?.chapters[0] ?? null;

  const renderHeader = () => {
    if (!detail) return null;
    const cover = detail.coverUrl || initialCover || '';

    return (
      <View>
        <View style={styles.heroWrap}>
          {cover ? (
            <Image
              source={{ uri: cover }}
              style={styles.heroBackdrop}
              contentFit="cover"
              blurRadius={18}
            />
          ) : null}
          <View style={styles.heroOverlay} />

          <View style={styles.heroContent}>
            {cover ? (
              <Image
                source={{ uri: cover }}
                style={styles.heroCover}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : (
              <View style={[styles.heroCover, styles.coverFallback]}>
                <Ionicons name="image-outline" size={30} color={COLORS.textMuted} />
              </View>
            )}

            <View style={styles.heroInfo}>
              <Text style={styles.title}>{detail.title || initialTitle}</Text>
              {detail.altTitles ? (
                <Text style={styles.altTitle} numberOfLines={2}>
                  {detail.altTitles}
                </Text>
              ) : null}

              <View style={styles.metaChips}>
                {detail.type ? (
                  <View
                    style={[
                      styles.metaChip,
                      { backgroundColor: getTypeBadgeColor(detail.type) },
                    ]}
                  >
                    <Text style={styles.metaChipLight}>{detail.type}</Text>
                  </View>
                ) : null}
                {detail.status ? (
                  <View style={styles.metaChipDark}>
                    <Text style={styles.metaChipText}>{detail.status}</Text>
                  </View>
                ) : null}
                {detail.rating ? (
                  <View style={styles.metaChipDark}>
                    <Ionicons name="star" size={11} color={COLORS.warning} />
                    <Text style={styles.metaChipText}>{detail.rating}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          </View>
        </View>

        <View style={styles.actionRow}>
          <Pressable
            disabled={!historyEntry && !firstChapter}
            onPress={() => {
              if (historyEntry) {
                navigation.navigate('Reader', {
                  chapterUrl: historyEntry.chapterUrl,
                  title: detail.title,
                  chapterLabel: historyEntry.chapterLabel,
                  coverUrl: cover,
                  seriesUrl: resolvedUrl ?? undefined,
                  seriesTitle: detail.title,
                });
              } else if (firstChapter) {
                openReader(firstChapter);
              }
            }}
            style={({ pressed }) => [
              styles.primaryBtn,
              !historyEntry && !firstChapter && styles.disabledBtn,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons name="play" size={16} color={COLORS.bg} />
            <Text style={styles.primaryBtnText} numberOfLines={1}>
              {historyEntry ? `อ่านต่อ ${historyEntry.chapterLabel}` : 'เริ่มอ่านตอนแรก'}
            </Text>
          </Pressable>

          {latestChapter ? (
            <Pressable
              onPress={() => openReader(latestChapter)}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
            >
              <Text style={styles.secondaryBtnText}>ตอนล่าสุด</Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => void handleToggleBookmark()}
            style={({ pressed }) => [
              styles.iconBtn,
              bookmarked && styles.iconBtnActive,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name={bookmarked ? 'bookmark' : 'bookmark-outline'}
              size={20}
              color={bookmarked ? COLORS.bg : COLORS.text}
            />
          </Pressable>
        </View>

        {detail.synopsis ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>เรื่องย่อ</Text>
            <Text
              style={styles.synopsis}
              numberOfLines={synopsisExpanded ? undefined : 4}
            >
              {detail.synopsis}
            </Text>
            <Pressable
              onPress={() => setSynopsisExpanded((prev) => !prev)}
              hitSlop={6}
              style={styles.expandBtn}
            >
              <Text style={styles.expandText}>
                {synopsisExpanded ? 'ย่อข้อความ' : 'อ่านเพิ่มเติม'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {detail.genres.length > 0 ? (
          <View style={styles.genreWrap}>
            {detail.genres.map((genre) => (
              <View key={genre} style={styles.genreChip}>
                <Text style={styles.genreText}>{genre}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {detail.author || detail.artist || detail.released ? (
          <View style={styles.infoBox}>
            {detail.author ? (
              <Text style={styles.infoLine}>
                <Text style={styles.infoLabel}>นักเขียน: </Text>
                {detail.author}
              </Text>
            ) : null}
            {detail.artist ? (
              <Text style={styles.infoLine}>
                <Text style={styles.infoLabel}>นักวาด: </Text>
                {detail.artist}
              </Text>
            ) : null}
            {detail.released ? (
              <Text style={styles.infoLine}>
                <Text style={styles.infoLabel}>ปีที่ปล่อย: </Text>
                {detail.released}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.chapterHeader}>
          <Text style={styles.sectionTitle}>
            รายชื่อตอน ({detail.chapters.length})
          </Text>
          <Pressable
            onPress={() => setSortDesc((prev) => !prev)}
            style={({ pressed }) => [styles.sortBtn, pressed && styles.pressed]}
          >
            <Ionicons name="swap-vertical" size={14} color={COLORS.accent} />
            <Text style={styles.sortText}>
              {sortDesc ? 'ใหม่ → เก่า' : 'เก่า → ใหม่'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.filterBox}>
          <Ionicons name="filter" size={15} color={COLORS.textMuted} />
          <TextInput
            value={chapterQuery}
            onChangeText={setChapterQuery}
            placeholder="ค้นหาเลขตอน..."
            placeholderTextColor={COLORS.textMuted}
            style={styles.filterInput}
          />
          {chapterQuery ? (
            <Pressable onPress={() => setChapterQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()} style={styles.backBtn} hitSlop={8}>
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </Pressable>
        <Text style={styles.topBarTitle} numberOfLines={1}>
          {detail?.title || initialTitle || 'รายละเอียดเรื่อง'}
        </Text>
        <View style={styles.backBtn} />
      </View>

      {loading ? (
        <LoadingView message="กำลังโหลดรายละเอียดเรื่อง..." />
      ) : error || !detail ? (
        <ErrorView
          message={error ?? 'ไม่พบข้อมูลเรื่อง'}
          onRetry={() => void loadDetail()}
        />
      ) : (
        <FlatList
          data={filteredChapters}
          keyExtractor={(item) => item.url}
          ListHeaderComponent={renderHeader}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const isRead = readSet.has(normalizeUrl(item.url));
            return (
              <Pressable
                onPress={() => openReader(item)}
                style={({ pressed }) => [
                  styles.chapterRow,
                  isRead && styles.chapterRowRead,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.chapterLeft}>
                  <Text
                    style={[styles.chapterTitle, isRead && styles.chapterTitleRead]}
                    numberOfLines={1}
                  >
                    {item.title}
                  </Text>
                  {item.date ? (
                    <Text style={styles.chapterDate}>{item.date}</Text>
                  ) : null}
                </View>

                {isRead ? (
                  <Ionicons name="checkmark-circle" size={18} color={COLORS.accent} />
                ) : (
                  <Ionicons name="chevron-forward" size={17} color={COLORS.textMuted} />
                )}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <Text style={styles.emptyChapters}>ไม่พบตอนที่ตรงกับคำค้น</Text>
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    height: 50,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    flex: 1,
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
    marginHorizontal: 8,
  },
  listContent: {
    paddingBottom: 32,
  },
  heroWrap: {
    position: 'relative',
    overflow: 'hidden',
    paddingHorizontal: 14,
    paddingVertical: 18,
  },
  heroBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.35,
  },
  heroOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(11, 13, 18, 0.72)',
  },
  heroContent: {
    flexDirection: 'row',
    gap: 14,
  },
  heroCover: {
    width: 112,
    height: 156,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  coverFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroInfo: {
    flex: 1,
    justifyContent: 'center',
    gap: 8,
  },
  title: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 23,
  },
  altTitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  metaChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  metaChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  metaChipLight: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  metaChipDark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  metaChipText: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    marginTop: 14,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.accent,
    height: 44,
    borderRadius: 11,
    paddingHorizontal: 12,
  },
  primaryBtnText: {
    color: COLORS.bg,
    fontSize: 13.5,
    fontWeight: '800',
  },
  secondaryBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '700',
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 11,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  disabledBtn: {
    opacity: 0.45,
  },
  section: {
    paddingHorizontal: 14,
    marginTop: 18,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 6,
  },
  synopsis: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    lineHeight: 21,
  },
  expandBtn: {
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  expandText: {
    color: COLORS.accent,
    fontSize: 12.5,
    fontWeight: '700',
  },
  genreWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 14,
    marginTop: 14,
  },
  genreChip: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  genreText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
  },
  infoBox: {
    marginHorizontal: 14,
    marginTop: 14,
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 4,
  },
  infoLine: {
    color: COLORS.text,
    fontSize: 12.5,
  },
  infoLabel: {
    color: COLORS.textMuted,
    fontWeight: '600',
  },
  chapterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    marginTop: 20,
    marginBottom: 8,
  },
  sortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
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
  filterBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginBottom: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 40,
  },
  filterInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 13.5,
    paddingVertical: 0,
  },
  chapterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 14,
    marginBottom: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  chapterRowRead: {
    opacity: 0.65,
  },
  chapterLeft: {
    flex: 1,
    gap: 2,
  },
  chapterTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  chapterTitleRead: {
    color: COLORS.textSecondary,
  },
  chapterDate: {
    color: COLORS.textMuted,
    fontSize: 11.5,
  },
  emptyChapters: {
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 24,
  },
  pressed: {
    opacity: 0.78,
  },
});
