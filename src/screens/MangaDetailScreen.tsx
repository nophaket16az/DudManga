import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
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
import {
  fetchMangaDetail,
  findLinkedSourcesForSeries,
  resolveSeriesUrlFromChapter,
  searchAllSources,
} from '../services/gomanga';
import { findLatestChapter } from '../services/bookmarkUpdates';
import { isTitleHidden } from '../services/hiddenTitles';
import {
  buildCanonicalSeriesKey,
  combineLinks,
  extractSearchQueryFromTitle,
  mergeChaptersAcrossSources,
  visibleLinks,
} from '../services/seriesMatcher';
import { ALL_SOURCE_IDS, getSourceById, type SourceId } from '../services/sources';
import {
  addManualLinkToSeries,
  getHistory,
  getLinkedSeries,
  getReadChapterKeys,
  getReadChapters,
  getSyncSources,
  isBookmarked,
  isChapterMarkedRead,
  removeLinkFromSeries,
  saveLinkedSeries,
  toggleBookmark,
} from '../services/storage';
import type {
  HistoryItem,
  LinkedSeriesRef,
  MangaCardItem,
  MangaDetail,
  SyncedChapter,
} from '../services/types';
import type { RootStackParamList } from '../navigation/types';
import { ErrorView, LoadingView } from '../components/StateView';
import { confirmRemoveBookmark } from '../components/confirmRemoveBookmark';
import { confirmHideTitle, showTitleAgain, useHiddenTitles } from '../components/useHiddenTitles';
import { useSyncSources } from '../components/useVisibleSources';

type DetailRouteProp = RouteProp<RootStackParamList, 'MangaDetail'>;
type NavProp = NativeStackNavigationProp<RootStackParamList>;

interface ChapterRowProps {
  item: SyncedChapter;
  isRead: boolean;
  onPress: (ch: SyncedChapter) => void;
}

const ChapterRow = memo(function ChapterRowBase({
  item,
  isRead,
  onPress,
}: ChapterRowProps) {
  return (
    <Pressable
      onPress={() => onPress(item)}
      style={({ pressed }) => [
        styles.chapterRow,
        isRead && styles.chapterRowRead,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.chapterLeft}>
        <View style={styles.chapterTitleRow}>
          <Text
            style={[styles.chapterTitle, isRead && styles.chapterTitleRead]}
            numberOfLines={1}
          >
            {item.label}
          </Text>
          <View style={styles.mirrorTags}>
            {item.mirrors.map((m) => {
              const cfg = getSourceById(m.sourceId);
              return (
                <View
                  key={m.sourceId}
                  style={[styles.mirrorTag, { backgroundColor: cfg.badgeColor }]}
                >
                  <Text style={styles.mirrorTagText}>{cfg.shortName}</Text>
                </View>
              );
            })}
          </View>
        </View>
        {item.date ? <Text style={styles.chapterDate}>{item.date}</Text> : null}
      </View>

      {isRead ? (
        <Ionicons name="checkmark-circle" size={18} color={COLORS.accent} />
      ) : (
        <Ionicons name="chevron-forward" size={17} color={COLORS.textMuted} />
      )}
    </Pressable>
  );
});

function toLinks(card: MangaCardItem): LinkedSeriesRef[] {
  if (card.linkedSources && card.linkedSources.length > 0) return card.linkedSources;
  return [
    {
      sourceId: card.sourceId,
      seriesUrl: card.url,
      title: card.title,
      latestChapter: card.chapterLabel,
      coverUrl: card.coverUrl,
    },
  ];
}

export function MangaDetailScreen() {
  const insets = useSafeAreaInsets();
  const route = useRoute<DetailRouteProp>();
  const navigation = useNavigation<NavProp>();
  const {
    seriesUrl: paramSeriesUrl,
    resolveFromChapterUrl,
    initialTitle,
    initialCover,
    initialLinks,
    chosenSources,
  } = route.params;

  const [detail, setDetail] = useState<MangaDetail | null>(null);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(paramSeriesUrl ?? null);
  const [canonicalKey, setCanonicalKey] = useState<string>('');
  // Every known link is kept and saved; only the ones to synced sites are shown and loaded.
  const [linkedSources, setLinkedSources] = useState<LinkedSeriesRef[]>(initialLinks ?? []);
  const syncSources = useSyncSources(chosenSources) ?? ALL_SOURCE_IDS;
  const [sourceDetails, setSourceDetails] = useState<Record<string, MangaDetail>>({});
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<'all' | SourceId>('all');
  const [syncing, setSyncing] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [bookmarked, setBookmarked] = useState(false);
  const [readSet, setReadSet] = useState<Set<string>>(new Set());
  const [readKeySet, setReadKeySet] = useState<Set<string>>(new Set());
  const [historyEntry, setHistoryEntry] = useState<HistoryItem | null>(null);

  const [sortDesc, setSortDesc] = useState(true);
  const [chapterQuery, setChapterQuery] = useState('');
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);

  // Manual link modal state
  const [linkModalVisible, setLinkModalVisible] = useState(false);
  const [linkQuery, setLinkQuery] = useState('');
  const [linkResults, setLinkResults] = useState<LinkedSeriesRef[]>([]);
  const [linkSearching, setLinkSearching] = useState(false);

  const hydrateExtraDetails = useCallback(
    async (
      primaryDetail: MangaDetail,
      links: LinkedSeriesRef[],
      existingDetails: Record<string, MangaDetail>
    ) => {
      const nextDetails: Record<string, MangaDetail> = {
        ...existingDetails,
        [primaryDetail.sourceId]: primaryDetail,
      };
      const toFetch = links.filter(
        (l) => l.sourceId !== primaryDetail.sourceId && !nextDetails[l.sourceId]
      );
      if (toFetch.length === 0) {
        setSourceDetails(nextDetails);
        return nextDetails;
      }

      const settled = await Promise.allSettled(
        toFetch.map((l) => fetchMangaDetail(l.seriesUrl))
      );
      for (let i = 0; i < toFetch.length; i++) {
        const res = settled[i];
        if (res.status === 'fulfilled') {
          nextDetails[toFetch[i].sourceId] = res.value;
        }
      }
      setSourceDetails(nextDetails);
      return nextDetails;
    },
    []
  );

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSelectedSourceFilter('all');
    try {
      let targetUrl = paramSeriesUrl ?? null;
      if (!targetUrl && resolveFromChapterUrl) {
        targetUrl = await resolveSeriesUrlFromChapter(resolveFromChapterUrl);
      }
      if (!targetUrl) {
        throw new Error('ไม่พบลิงก์หน้ารายละเอียดของเรื่องนี้');
      }
      setResolvedUrl(targetUrl);

      const primary = await fetchMangaDetail(targetUrl);
      const cKey = buildCanonicalSeriesKey(primary.title) || targetUrl.toLowerCase();
      setDetail(primary);
      setCanonicalKey(cKey);
      setSourceDetails({ [primary.sourceId]: primary });

      const savedBm = await isBookmarked({
        seriesUrl: targetUrl,
        canonicalKey: cKey,
        title: primary.title,
        linkedSources: initialLinks,
      });
      setBookmarked(savedBm);
      setLoading(false);

      // Sync chapters across the other websites in the background without blocking UI.
      setSyncing(true);
      try {
        const sources = await getSyncSources(chosenSources);
        const [saved, discovered] = await Promise.all([
          getLinkedSeries(cKey),
          findLinkedSourcesForSeries(
            primary.title,
            primary.sourceId,
            targetUrl,
            primary.altTitles,
            sources
          ),
        ]);

        const mergedLinks = combineLinks(
          {
            sourceId: primary.sourceId,
            seriesUrl: targetUrl,
            title: primary.title,
            coverUrl: primary.coverUrl || undefined,
          },
          [...saved.links, ...(initialLinks ?? []), ...discovered],
          saved.removedUrls ?? []
        );
        setLinkedSources(mergedLinks);
        await saveLinkedSeries(cKey, primary.title, mergedLinks, saved.removedUrls);
        await hydrateExtraDetails(primary, visibleLinks(mergedLinks, sources, primary.sourceId), {
          [primary.sourceId]: primary,
        });
      } finally {
        setSyncing(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'โหลดข้อมูลเรื่องไม่สำเร็จ');
      setLoading(false);
    }
  }, [paramSeriesUrl, resolveFromChapterUrl, initialLinks, chosenSources, hydrateExtraDetails]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        const [reads, readKeys, hist] = await Promise.all([
          getReadChapters(),
          getReadChapterKeys(),
          getHistory(),
        ]);
        setReadSet(reads);
        setReadKeySet(readKeys);
        if (resolvedUrl || canonicalKey) {
          setHistoryEntry(
            hist.find(
              (h) =>
                (canonicalKey && (h.canonicalKey === canonicalKey || h.seriesKey === canonicalKey)) ||
                (resolvedUrl && h.seriesUrl === resolvedUrl)
            ) ?? null
          );
          if (resolvedUrl) {
            setBookmarked(
              await isBookmarked({
                seriesUrl: resolvedUrl,
                canonicalKey,
                title: detail?.title ?? '',
                linkedSources,
              })
            );
          }
        }
      })();
    }, [resolvedUrl, canonicalKey, detail?.title, linkedSources])
  );

  const hiddenTitles = useHiddenTitles();
  const titleRef = useMemo(
    () =>
      detail && resolvedUrl
        ? {
            canonicalKey: canonicalKey || undefined,
            seriesUrl: resolvedUrl,
            title: detail.title,
            coverUrl: detail.coverUrl || initialCover || '',
            linkedSources,
          }
        : null,
    [detail, resolvedUrl, canonicalKey, initialCover, linkedSources]
  );
  const hidden = useMemo(
    () => titleRef !== null && isTitleHidden(hiddenTitles, titleRef),
    [hiddenTitles, titleRef]
  );

  const shownLinks = useMemo(
    () => visibleLinks(linkedSources, syncSources, detail?.sourceId),
    [linkedSources, syncSources, detail?.sourceId]
  );

  const syncedChapters = useMemo<SyncedChapter[]>(() => {
    if (!detail) return [];
    const entries = shownLinks
      .map((l) => {
        const d = sourceDetails[l.sourceId];
        return d ? { sourceId: l.sourceId, seriesUrl: l.seriesUrl, detail: d } : null;
      })
      .filter(
        (e): e is { sourceId: SourceId; seriesUrl: string; detail: MangaDetail } => e !== null
      );
    if (entries.length === 0) {
      entries.push({
        sourceId: detail.sourceId,
        seriesUrl: resolvedUrl ?? detail.seriesUrl,
        detail,
      });
    }
    return mergeChaptersAcrossSources(entries);
  }, [detail, shownLinks, sourceDetails, resolvedUrl]);

  const filteredChapters = useMemo(() => {
    let base =
      selectedSourceFilter === 'all'
        ? syncedChapters
        : syncedChapters.filter((ch) =>
            ch.mirrors.some((m) => m.sourceId === selectedSourceFilter)
          );
    if (!sortDesc) {
      base = [...base].reverse();
    }
    const q = chapterQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (ch) => ch.label.toLowerCase().includes(q) || ch.key.toLowerCase().includes(q)
    );
  }, [syncedChapters, selectedSourceFilter, sortDesc, chapterQuery]);

  const handleToggleBookmark = async () => {
    if (!detail || !resolvedUrl) return;
    const next = await toggleBookmark({
      canonicalKey: canonicalKey || undefined,
      sourceId: detail.sourceId,
      seriesUrl: resolvedUrl,
      title: detail.title,
      coverUrl: detail.coverUrl || initialCover || '',
      type: detail.type,
      linkedSources,
      ...findLatestChapter(Object.values(sourceDetails).flatMap((d) => d.chapters)),
    });
    setBookmarked(next);
  };

  const openReaderForSyncedChapter = useCallback(
    (ch: SyncedChapter) => {
      const preferred =
        selectedSourceFilter !== 'all'
          ? ch.mirrors.find((m) => m.sourceId === selectedSourceFilter) ?? ch.mirrors[0]
          : ch.mirrors[0];
      if (!preferred) return;

      navigation.navigate('Reader', {
        chapterUrl: preferred.url,
        title: detail?.title ?? initialTitle,
        chapterLabel: ch.label,
        chapterNum: ch.numericOrder >= 0 ? ch.key : undefined,
        coverUrl: detail?.coverUrl ?? initialCover,
        seriesUrl: resolvedUrl ?? undefined,
        seriesTitle: detail?.title ?? initialTitle,
        canonicalKey: canonicalKey || undefined,
        sourceId: preferred.sourceId,
        chapterMirrors: ch.mirrors,
        syncedChapters,
      });
    },
    [
      navigation,
      selectedSourceFilter,
      detail,
      initialTitle,
      initialCover,
      resolvedUrl,
      canonicalKey,
      syncedChapters,
    ]
  );

  const openLinkModal = () => {
    const initialQ = detail ? extractSearchQueryFromTitle(detail.title) : '';
    setLinkQuery(initialQ);
    setLinkResults([]);
    setLinkModalVisible(true);
    if (initialQ) {
      void runManualLinkSearch(initialQ);
    }
  };

  const runManualLinkSearch = async (query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setLinkSearching(true);
    try {
      const results = await searchAllSources(trimmed, syncSources, false);
      // This page itself stands for its own site.
      setLinkResults(results.flatMap(toLinks).filter((l) => l.sourceId !== detail?.sourceId));
    } finally {
      setLinkSearching(false);
    }
  };

  const handleAddManualLink = async (ref: LinkedSeriesRef) => {
    if (!detail || !canonicalKey) return;
    const nextLinks = await addManualLinkToSeries(canonicalKey, detail.title, ref);
    setLinkedSources(nextLinks);
    setLinkModalVisible(false);
    setSyncing(true);
    try {
      // The site may have been linked to another title until now, so its chapters are loaded again.
      const { [ref.sourceId]: _replaced, ...otherDetails } = sourceDetails;
      await hydrateExtraDetails(
        detail,
        visibleLinks(nextLinks, syncSources, detail.sourceId),
        otherDetails
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleRemoveLink = (sourceId: SourceId) => {
    if (!detail || !canonicalKey || sourceId === detail.sourceId) return;
    const cfg = getSourceById(sourceId);
    Alert.alert('ยกเลิกการเชื่อมเว็บ', `ต้องการยกเลิกการซิงค์จาก ${cfg.name} หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ยกเลิกการเชื่อม',
        style: 'destructive',
        onPress: () => {
          void removeLinkFromSeries(canonicalKey, sourceId).then((nextLinks) => {
            setLinkedSources(nextLinks);
            if (selectedSourceFilter === sourceId) {
              setSelectedSourceFilter('all');
            }
          });
        },
      },
    ]);
  };

  const firstChapter = syncedChapters[syncedChapters.length - 1] ?? null;
  const latestChapter = syncedChapters[0] ?? null;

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
              transition={0}
              allowDownscaling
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
              </View>
            </View>
          </View>
        </View>

        <View style={styles.actionRow}>
          <Pressable
            disabled={!historyEntry && !firstChapter}
            onPress={() => {
              if (historyEntry) {
                const matchedSynced = historyEntry.chapterNum
                  ? syncedChapters.find((c) => c.key === historyEntry.chapterNum)
                  : undefined;
                navigation.navigate('Reader', {
                  chapterUrl: historyEntry.chapterUrl,
                  title: detail.title,
                  chapterLabel: historyEntry.chapterLabel,
                  chapterNum: historyEntry.chapterNum,
                  coverUrl: cover,
                  seriesUrl: resolvedUrl ?? undefined,
                  seriesTitle: detail.title,
                  canonicalKey: canonicalKey || undefined,
                  sourceId: historyEntry.sourceId,
                  chapterMirrors: matchedSynced?.mirrors,
                  syncedChapters,
                });
              } else if (firstChapter) {
                openReaderForSyncedChapter(firstChapter);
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
              onPress={() => openReaderForSyncedChapter(latestChapter)}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
            >
              <Text style={styles.secondaryBtnText}>ตอนล่าสุด</Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => {
              if (bookmarked) {
                confirmRemoveBookmark(
                  { title: detail.title, coverUrl: cover },
                  () => void handleToggleBookmark()
                );
              } else {
                void handleToggleBookmark();
              }
            }}
            accessibilityLabel={bookmarked ? 'เอาบุ๊กมาร์กออก' : 'บุ๊กมาร์ก'}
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

        <View style={styles.syncSection}>
          <View style={styles.syncHeaderRow}>
            <Text style={styles.syncTitle}>
              แหล่งที่เชื่อมไว้ ({shownLinks.length || 1} เว็บ)
            </Text>
            {syncing ? (
              <View style={styles.syncingIndicator}>
                <ActivityIndicator size="small" color={COLORS.accent} />
                <Text style={styles.syncingText}>กำลังซิงค์ตอน...</Text>
              </View>
            ) : syncSources.some((id) => id !== detail.sourceId) ? (
              <Pressable onPress={openLinkModal} style={styles.addLinkBtn}>
                <Ionicons name="link" size={13} color={COLORS.accent} />
                <Text style={styles.addLinkText}>เชื่อมเว็บเพิ่ม</Text>
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.syncChipRow}
          >
            <Pressable
              onPress={() => setSelectedSourceFilter('all')}
              style={[
                styles.syncChip,
                selectedSourceFilter === 'all' && styles.syncChipActive,
              ]}
            >
              <Text
                style={[
                  styles.syncChipText,
                  selectedSourceFilter === 'all' && styles.syncChipTextActive,
                ]}
              >
                ซิงค์รวม ({syncedChapters.length})
              </Text>
            </Pressable>

            {shownLinks.map((link) => {
              const cfg = getSourceById(link.sourceId);
              const count = sourceDetails[link.sourceId]?.chapters.length;
              const active = selectedSourceFilter === link.sourceId;
              return (
                <Pressable
                  key={link.sourceId}
                  onPress={() => setSelectedSourceFilter(link.sourceId)}
                  onLongPress={() => handleRemoveLink(link.sourceId)}
                  style={[
                    styles.syncChip,
                    active && { backgroundColor: cfg.badgeColor, borderColor: cfg.badgeColor },
                  ]}
                >
                  <View
                    style={[
                      styles.syncDot,
                      { backgroundColor: active ? '#FFFFFF' : cfg.badgeColor },
                    ]}
                  />
                  <Text
                    style={[
                      styles.syncChipText,
                      active && styles.syncChipTextActive,
                    ]}
                  >
                    {cfg.shortName}
                    {typeof count === 'number' ? ` (${count})` : ''}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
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
            รายชื่อตอน ({filteredChapters.length})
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
        {titleRef ? (
          <Pressable
            onPress={() => (hidden ? showTitleAgain(titleRef) : confirmHideTitle(titleRef))}
            style={styles.backBtn}
            hitSlop={8}
            accessibilityLabel={hidden ? 'เลิกซ่อนเรื่องนี้' : 'ซ่อนเรื่องนี้'}
          >
            <Ionicons
              name={hidden ? 'eye-off' : 'eye-off-outline'}
              size={21}
              color={hidden ? COLORS.danger : COLORS.textSecondary}
            />
          </Pressable>
        ) : (
          <View style={styles.backBtn} />
        )}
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
          keyExtractor={(item) => item.key}
          ListHeaderComponent={renderHeader() ?? undefined}
          contentContainerStyle={{ paddingBottom: 32 + insets.bottom }}
          initialNumToRender={16}
          maxToRenderPerBatch={12}
          windowSize={7}
          removeClippedSubviews
          renderItem={({ item }) => (
            <ChapterRow
              item={item}
              isRead={isChapterMarkedRead(
                readSet,
                readKeySet,
                item.mirrors.map((m) => m.url),
                canonicalKey,
                item.numericOrder >= 0 ? item.key : undefined
              )}
              onPress={openReaderForSyncedChapter}
            />
          )}
          ListEmptyComponent={
            <Text style={styles.emptyChapters}>ไม่พบตอนที่ตรงกับคำค้น</Text>
          }
        />
      )}

      <Modal
        visible={linkModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setLinkModalVisible(false)}
      >
        {/* A modal is its own window, so it measures its own insets. */}
        <SafeAreaProvider>
          {/* Android resizes the window for the keyboard by itself; iOS does not. */}
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalBackdrop}
          >
            <SafeAreaView edges={['bottom']} style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>เชื่อมเรื่องเดียวกันจากเว็บอื่น</Text>
                <Pressable onPress={() => setLinkModalVisible(false)} hitSlop={8}>
                  <Ionicons name="close" size={22} color={COLORS.textSecondary} />
                </Pressable>
              </View>

              <View style={styles.modalSearchRow}>
                <TextInput
                  value={linkQuery}
                  onChangeText={setLinkQuery}
                  placeholder={`พิมพ์ชื่อเรื่องเพื่อค้นหาใน ${syncSources.length} เว็บ...`}
                  placeholderTextColor={COLORS.textMuted}
                  style={styles.modalInput}
                  returnKeyType="search"
                  onSubmitEditing={() => void runManualLinkSearch(linkQuery)}
                />
                <Pressable
                  onPress={() => void runManualLinkSearch(linkQuery)}
                  style={styles.modalSearchBtn}
                >
                  <Text style={styles.modalSearchBtnText}>ค้นหา</Text>
                </Pressable>
              </View>

              {linkSearching ? (
                <View style={styles.modalLoading}>
                  <ActivityIndicator color={COLORS.accent} />
                </View>
              ) : (
                <FlatList
                  data={linkResults}
                  keyExtractor={(item) => `${item.sourceId}:${item.seriesUrl}`}
                  style={styles.modalList}
                  renderItem={({ item }) => {
                    const cfg = getSourceById(item.sourceId);
                    const alreadyLinked = linkedSources.some(
                      (l) => l.sourceId === item.sourceId && l.seriesUrl === item.seriesUrl
                    );
                    return (
                      <Pressable
                        disabled={alreadyLinked}
                        onPress={() => void handleAddManualLink(item)}
                        style={[styles.modalRow, alreadyLinked && styles.modalRowDisabled]}
                      >
                        <View style={[styles.mirrorTag, { backgroundColor: cfg.badgeColor }]}>
                          <Text style={styles.mirrorTagText}>{cfg.shortName}</Text>
                        </View>
                        <View style={styles.modalRowTextWrap}>
                          <Text style={styles.modalRowTitle} numberOfLines={1}>
                            {item.title}
                          </Text>
                          {item.latestChapter ? (
                            <Text style={styles.modalRowSub}>{item.latestChapter}</Text>
                          ) : null}
                        </View>
                        <Text style={styles.modalActionText}>
                          {alreadyLinked ? 'เชื่อมแล้ว' : '+ เชื่อม'}
                        </Text>
                      </Pressable>
                    );
                  }}
                  ListEmptyComponent={
                    <Text style={styles.emptyChapters}>ไม่พบผลลัพธ์</Text>
                  }
                />
              )}
            </SafeAreaView>
          </KeyboardAvoidingView>
        </SafeAreaProvider>
      </Modal>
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
    opacity: 0.16,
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
  syncSection: {
    marginTop: 16,
    gap: 8,
  },
  syncHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  syncTitle: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  syncingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  syncingText: {
    color: COLORS.accent,
    fontSize: 12,
  },
  addLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  addLinkText: {
    color: COLORS.accent,
    fontSize: 11.5,
    fontWeight: '700',
  },
  syncChipRow: {
    paddingHorizontal: 14,
    gap: 7,
  },
  syncChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  syncChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  syncDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  syncChipText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  syncChipTextActive: {
    color: '#0B0D12',
  },
  section: {
    paddingHorizontal: 14,
    marginTop: 16,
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
    gap: 3,
  },
  chapterTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chapterTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },
  chapterTitleRead: {
    color: COLORS.textSecondary,
  },
  // Takes what the chapter number leaves over and wraps, so many sites never push it away.
  mirrorTags: {
    flex: 1,
    minWidth: 120,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  mirrorTag: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  mirrorTagText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: COLORS.bg,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    maxHeight: '78%',
    paddingBottom: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 15.5,
    fontWeight: '800',
  },
  modalSearchRow: {
    flexDirection: 'row',
    gap: 8,
    padding: 14,
  },
  modalInput: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
    color: COLORS.text,
    fontSize: 14,
  },
  modalSearchBtn: {
    backgroundColor: COLORS.accent,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSearchBtnText: {
    color: COLORS.bg,
    fontWeight: '800',
    fontSize: 13,
  },
  modalLoading: {
    paddingVertical: 30,
    alignItems: 'center',
  },
  modalList: {
    paddingHorizontal: 14,
  },
  modalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
  },
  modalRowDisabled: {
    opacity: 0.5,
  },
  modalRowTextWrap: {
    flex: 1,
    gap: 2,
  },
  modalRowTitle: {
    color: COLORS.text,
    fontSize: 13.5,
    fontWeight: '600',
  },
  modalRowSub: {
    color: COLORS.textMuted,
    fontSize: 11.5,
  },
  modalActionText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
