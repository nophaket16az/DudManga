import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  FlatList,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { fetchChapter, USER_AGENT } from '../services/gomanga';
import { buildCanonicalSeriesKey } from '../services/seriesMatcher';
import { detectSourceFromUrl, getSourceById } from '../services/sources';
import { recordHistory } from '../services/storage';
import type { ChapterData, ChapterMirror, SyncedChapter } from '../services/types';
import type { RootStackParamList } from '../navigation/types';
import { ReaderPageImage } from '../components/ReaderPageImage';
import { EmptyView, ErrorView, LoadingView } from '../components/StateView';

type ReaderRouteProp = RouteProp<RootStackParamList, 'Reader'>;
type NavProp = NativeStackNavigationProp<RootStackParamList>;

interface ReaderHudHandle {
  setPageIndex: (idx: number) => void;
}

interface ReaderHudProps {
  visible: boolean;
  topInset: number;
  bottomInset: number;
  seriesTitle: string;
  chapterLabel: string;
  totalPages: number;
  siteShortName: string;
  siteColor: string;
  canSwitchMirror: boolean;
  serverLabel: string | null;
  hasPrev: boolean;
  hasNext: boolean;
  onBack: () => void;
  onSwitchMirror: () => void;
  onSwitchServer: () => void;
  onOpenSeries: () => void;
  onPrev: () => void;
  onNext: () => void;
  onScrollTop: () => void;
}

const ReaderHud = memo(
  forwardRef<ReaderHudHandle, ReaderHudProps>(function ReaderHudInner(
    {
      visible,
      topInset,
      bottomInset,
      seriesTitle,
      chapterLabel,
      totalPages,
      siteShortName,
      siteColor,
      canSwitchMirror,
      serverLabel,
      hasPrev,
      hasNext,
      onBack,
      onSwitchMirror,
      onSwitchServer,
      onOpenSeries,
      onPrev,
      onNext,
      onScrollTop,
    },
    ref
  ) {
    const [pageIndex, setPageIndex] = useState(0);

    useImperativeHandle(ref, () => ({
      setPageIndex: (idx: number) => {
        setPageIndex(idx);
      },
    }));

    if (!visible) return null;

    return (
      <>
        <View style={[styles.topHud, { paddingTop: Math.max(10, topInset + 6) }]}>
          <Pressable onPress={onBack} style={styles.hudIconBtn} hitSlop={8}>
            <Ionicons name="arrow-back" size={22} color={COLORS.text} />
          </Pressable>

          <View style={styles.hudTitleWrap}>
            <Text style={styles.hudSeriesTitle} numberOfLines={1}>
              {seriesTitle}
            </Text>
            <Text style={styles.hudChapterMeta} numberOfLines={1}>
              {chapterLabel}
              {totalPages > 0 ? `  •  หน้า ${pageIndex + 1} / ${totalPages}` : ''}
            </Text>
          </View>

          <Pressable
            disabled={!canSwitchMirror}
            onPress={onSwitchMirror}
            style={[styles.sitePill, { backgroundColor: siteColor }]}
          >
            <Text style={styles.sitePillText}>
              {siteShortName}
              {canSwitchMirror ? ' ⇄' : ''}
            </Text>
          </Pressable>

          {serverLabel ? (
            <Pressable onPress={onSwitchServer} style={styles.sourcePill}>
              <Text style={styles.sourceText}>{serverLabel}</Text>
            </Pressable>
          ) : null}

          <Pressable onPress={onOpenSeries} style={styles.hudIconBtn} hitSlop={8}>
            <Ionicons name="list-outline" size={22} color={COLORS.text} />
          </Pressable>
        </View>

        <View style={[styles.bottomHud, { paddingBottom: Math.max(12, bottomInset + 8) }]}>
          <Pressable
            disabled={!hasPrev}
            onPress={onPrev}
            style={({ pressed }) => [
              styles.navBtn,
              !hasPrev && styles.disabledBtn,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons name="chevron-back" size={16} color={COLORS.text} />
            <Text style={styles.navBtnText}>ตอนก่อน</Text>
          </Pressable>

          <Pressable onPress={onScrollTop} style={styles.centerPill}>
            <Ionicons name="arrow-up" size={14} color={COLORS.accent} />
            <Text style={styles.centerPillText}>
              {totalPages > 0 ? `${pageIndex + 1} / ${totalPages}` : '-'}
            </Text>
          </Pressable>

          <Pressable
            disabled={!hasNext}
            onPress={onNext}
            style={({ pressed }) => [
              styles.navBtn,
              styles.navBtnAccent,
              !hasNext && styles.disabledBtn,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.navBtnAccentText}>ตอนถัดไป</Text>
            <Ionicons name="chevron-forward" size={16} color={COLORS.bg} />
          </Pressable>
        </View>
      </>
    );
  })
);

export function ReaderScreen() {
  const route = useRoute<ReaderRouteProp>();
  const navigation = useNavigation<NavProp>();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();

  const syncedChapters = route.params.syncedChapters;

  const [currentUrl, setCurrentUrl] = useState(route.params.chapterUrl);
  const [chapter, setChapter] = useState<ChapterData | null>(null);
  const [sourceIndex, setSourceIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hudVisible, setHudVisible] = useState(true);

  const listRef = useRef<FlatList<string>>(null);
  const hudRef = useRef<ReaderHudHandle>(null);
  const imagesRef = useRef<string[]>([]);
  const refererRef = useRef<string>('https://www.go-mangax.com/');
  const prefetchedIndexRef = useRef<number>(-1);

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 25 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ index?: number | null }> }) => {
      if (viewableItems.length > 0) {
        const firstIdx = viewableItems[0].index;
        if (typeof firstIdx === 'number') {
          hudRef.current?.setPageIndex(firstIdx);
          if (firstIdx > prefetchedIndexRef.current) {
            prefetchedIndexRef.current = firstIdx;
            const nextUrls = imagesRef.current.slice(firstIdx + 1, firstIdx + 5);
            if (nextUrls.length > 0) {
              void Image.prefetch(nextUrls, {
                headers: {
                  Referer: refererRef.current,
                  'User-Agent': USER_AGENT,
                },
              });
            }
          }
        }
      }
    }
  ).current;

  useEffect(() => {
    setCurrentUrl(route.params.chapterUrl);
  }, [route.params.chapterUrl]);

  const currentSyncedIndex = useMemo(() => {
    if (!syncedChapters || syncedChapters.length === 0) return -1;
    const byUrl = syncedChapters.findIndex((sc) =>
      sc.mirrors.some((m) => m.url === currentUrl)
    );
    if (byUrl !== -1) return byUrl;
    if (route.params.chapterNum) {
      return syncedChapters.findIndex((sc) => sc.key === route.params.chapterNum);
    }
    return -1;
  }, [syncedChapters, currentUrl, route.params.chapterNum]);

  const activeMirrors: ChapterMirror[] = useMemo(() => {
    if (currentSyncedIndex !== -1 && syncedChapters) {
      return syncedChapters[currentSyncedIndex].mirrors;
    }
    return route.params.chapterMirrors ?? [];
  }, [currentSyncedIndex, syncedChapters, route.params.chapterMirrors]);

  const prevSynced: SyncedChapter | null =
    currentSyncedIndex !== -1 && syncedChapters
      ? syncedChapters[currentSyncedIndex + 1] ?? null
      : null;
  const nextSynced: SyncedChapter | null =
    currentSyncedIndex !== -1 && syncedChapters
      ? syncedChapters[currentSyncedIndex - 1] ?? null
      : null;

  const currentSiteConfig = detectSourceFromUrl(currentUrl);
  refererRef.current = `${currentSiteConfig.baseUrl}/`;

  const loadChapter = useCallback(
    async (targetUrl: string) => {
      setLoading(true);
      setError(null);
      setSourceIndex(0);
      prefetchedIndexRef.current = -1;
      hudRef.current?.setPageIndex(0);

      try {
        const data = await fetchChapter(targetUrl);
        setChapter(data);
        requestAnimationFrame(() => {
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
        });

        const seriesTitle =
          data.seriesTitle || route.params.seriesTitle || route.params.title || data.title;
        const seriesUrl = data.seriesUrl ?? route.params.seriesUrl ?? null;
        const canonicalKey =
          route.params.canonicalKey || buildCanonicalSeriesKey(seriesTitle) || undefined;
        const chapterNum = data.chapterNum || route.params.chapterNum;

        void recordHistory({
          seriesKey: canonicalKey ?? seriesUrl ?? seriesTitle,
          canonicalKey,
          sourceId: data.sourceId,
          seriesUrl,
          seriesTitle,
          chapterUrl: targetUrl,
          chapterLabel: data.chapterLabel || route.params.chapterLabel || data.title,
          chapterNum,
          coverUrl: route.params.coverUrl ?? '',
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'โหลดตอนไม่สำเร็จ');
      } finally {
        setLoading(false);
      }
    },
    [
      route.params.seriesTitle,
      route.params.title,
      route.params.seriesUrl,
      route.params.canonicalKey,
      route.params.chapterNum,
      route.params.chapterLabel,
      route.params.coverUrl,
    ]
  );

  useEffect(() => {
    void loadChapter(currentUrl);
  }, [currentUrl, loadChapter]);

  const toggleHud = useCallback(() => {
    setHudVisible((prev) => !prev);
  }, []);

  const images = useMemo(
    () => chapter?.sources[sourceIndex]?.images ?? chapter?.images ?? [],
    [chapter, sourceIndex]
  );
  imagesRef.current = images;

  const pickPreferredMirrorUrl = useCallback(
    (target: SyncedChapter | null): string | null => {
      if (!target || target.mirrors.length === 0) return null;
      const sameSite = target.mirrors.find((m) => m.sourceId === currentSiteConfig.id);
      return (sameSite ?? target.mirrors[0]).url;
    },
    [currentSiteConfig.id]
  );

  const prevUrl = pickPreferredMirrorUrl(prevSynced) ?? chapter?.prevUrl ?? null;
  const nextUrl = pickPreferredMirrorUrl(nextSynced) ?? chapter?.nextUrl ?? null;

  const goToChapter = useCallback((url: string | null) => {
    if (!url) return;
    setCurrentUrl(url);
  }, []);

  const cycleWebsiteMirror = useCallback(() => {
    if (activeMirrors.length <= 1) return;
    const idx = activeMirrors.findIndex((m) => m.url === currentUrl);
    const nextMirror = activeMirrors[(idx + 1) % activeMirrors.length];
    if (nextMirror) setCurrentUrl(nextMirror.url);
  }, [activeMirrors, currentUrl]);

  const openSeriesDetail = useCallback(() => {
    const seriesUrl = chapter?.seriesUrl ?? route.params.seriesUrl;
    navigation.navigate('MangaDetail', {
      seriesUrl: seriesUrl ?? undefined,
      resolveFromChapterUrl: seriesUrl ? undefined : currentUrl,
      initialTitle: chapter?.seriesTitle ?? route.params.seriesTitle ?? route.params.title,
      initialCover: route.params.coverUrl,
    });
  }, [chapter, route.params, navigation, currentUrl]);

  const cycleServer = useCallback(() => {
    if (!chapter || chapter.sources.length <= 1) return;
    setSourceIndex((prev) => (prev + 1) % chapter.sources.length);
  }, [chapter]);

  const handleScrollTop = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  const renderPage = useCallback(
    ({ item, index }: { item: string; index: number }) => (
      <ReaderPageImage
        uri={item}
        refererBaseUrl={currentSiteConfig.baseUrl}
        index={index}
        total={images.length}
        width={screenWidth}
        onToggleHud={toggleHud}
      />
    ),
    [currentSiteConfig.baseUrl, images.length, screenWidth, toggleHud]
  );

  const footerElement = useMemo(
    () => (
      <View style={[styles.footerCard, { paddingBottom: Math.max(28, insets.bottom + 20) }]}>
        <Text style={styles.footerHeading}>
          จบ {chapter?.chapterLabel || 'ตอนนี้'}
        </Text>
        <Text style={styles.footerSub}>
          {chapter?.seriesTitle || route.params.seriesTitle || route.params.title}
        </Text>

        <Pressable
          disabled={!nextUrl}
          onPress={() => goToChapter(nextUrl)}
          style={({ pressed }) => [
            styles.nextBigBtn,
            !nextUrl && styles.disabledBtn,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.nextBigBtnText}>
            {nextUrl
              ? nextSynced
                ? `อ่าน ${nextSynced.label} (${getSourceById(
                    (
                      nextSynced.mirrors.find((m) => m.sourceId === currentSiteConfig.id) ??
                      nextSynced.mirrors[0]
                    ).sourceId
                  ).shortName}) →`
                : 'อ่านตอนถัดไป →'
              : 'ยังไม่มีตอนถัดไป'}
          </Text>
        </Pressable>

        <View style={styles.footerBtnRow}>
          <Pressable
            disabled={!prevUrl}
            onPress={() => goToChapter(prevUrl)}
            style={({ pressed }) => [
              styles.footerSmallBtn,
              !prevUrl && styles.disabledBtn,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.footerSmallText}>← ตอนก่อนหน้า</Text>
          </Pressable>

          <Pressable
            onPress={openSeriesDetail}
            style={({ pressed }) => [styles.footerSmallBtn, pressed && styles.pressed]}
          >
            <Text style={styles.footerSmallText}>รายชื่อตอนทั้งหมด</Text>
          </Pressable>
        </View>
      </View>
    ),
    [
      insets.bottom,
      chapter,
      route.params.seriesTitle,
      route.params.title,
      nextUrl,
      prevUrl,
      nextSynced,
      currentSiteConfig.id,
      goToChapter,
      openSeriesDetail,
    ]
  );

  return (
    <View style={styles.container}>
      <StatusBar hidden={!hudVisible} barStyle="light-content" />

      {loading ? (
        <LoadingView message={`กำลังโหลดจาก ${currentSiteConfig.name}...`} />
      ) : error ? (
        <View style={styles.flex}>
          <ErrorView message={error} onRetry={() => void loadChapter(currentUrl)} />
          {activeMirrors.length > 1 ? (
            <Pressable onPress={cycleWebsiteMirror} style={styles.errorMirrorBtn}>
              <Text style={styles.errorMirrorText}>สลับไปโหลดจากเว็บอื่นแทน</Text>
            </Pressable>
          ) : null}
        </View>
      ) : images.length === 0 ? (
        <Pressable style={styles.flex} onPress={toggleHud}>
          <EmptyView
            icon="images-outline"
            title="ยังไม่มีภาพในตอนนี้"
            subtitle="เว็บไซต์ต้นทางยังไม่ได้ลงภาพสำหรับตอนนี้"
          />
        </Pressable>
      ) : (
        <FlatList
          ref={listRef}
          data={images}
          keyExtractor={(item, idx) => `${currentUrl}#${sourceIndex}#${idx}#${item}`}
          renderItem={renderPage}
          removeClippedSubviews={false}
          windowSize={7}
          initialNumToRender={4}
          maxToRenderPerBatch={4}
          viewabilityConfig={viewabilityConfig}
          onViewableItemsChanged={onViewableItemsChanged}
          showsVerticalScrollIndicator={false}
          ListFooterComponent={footerElement}
        />
      )}

      <ReaderHud
        ref={hudRef}
        visible={hudVisible}
        topInset={insets.top}
        bottomInset={insets.bottom}
        seriesTitle={
          chapter?.seriesTitle || route.params.seriesTitle || route.params.title || 'กำลังอ่าน'
        }
        chapterLabel={chapter?.chapterLabel || route.params.chapterLabel || ''}
        totalPages={images.length}
        siteShortName={currentSiteConfig.shortName}
        siteColor={currentSiteConfig.badgeColor}
        canSwitchMirror={activeMirrors.length > 1}
        serverLabel={
          chapter && chapter.sources.length > 1
            ? chapter.sources[sourceIndex]?.source ?? `S${sourceIndex + 1}`
            : null
        }
        hasPrev={Boolean(prevUrl)}
        hasNext={Boolean(nextUrl)}
        onBack={() => navigation.goBack()}
        onSwitchMirror={cycleWebsiteMirror}
        onSwitchServer={cycleServer}
        onOpenSeries={openSeriesDetail}
        onPrev={() => goToChapter(prevUrl)}
        onNext={() => goToChapter(nextUrl)}
        onScrollTop={handleScrollTop}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  flex: {
    flex: 1,
    justifyContent: 'center',
  },
  errorMirrorBtn: {
    alignSelf: 'center',
    marginBottom: 40,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.accent,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  errorMirrorText: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  topHud: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(11, 13, 18, 0.9)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 8,
    paddingBottom: 10,
    gap: 6,
  },
  hudIconBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  hudTitleWrap: {
    flex: 1,
  },
  hudSeriesTitle: {
    color: COLORS.text,
    fontSize: 13.5,
    fontWeight: '700',
  },
  hudChapterMeta: {
    color: COLORS.accent,
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 1,
  },
  sitePill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  sitePillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  sourcePill: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
  },
  sourceText: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '700',
  },
  bottomHud: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(11, 13, 18, 0.92)',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 10,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    height: 40,
    borderRadius: 10,
  },
  navBtnText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '700',
  },
  navBtnAccent: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  navBtnAccentText: {
    color: COLORS.bg,
    fontSize: 13,
    fontWeight: '800',
  },
  centerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  centerPillText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
  },
  footerCard: {
    backgroundColor: COLORS.bg,
    paddingHorizontal: 20,
    paddingTop: 28,
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  footerHeading: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
  },
  footerSub: {
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 8,
  },
  nextBigBtn: {
    width: '100%',
    backgroundColor: COLORS.accent,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  nextBigBtnText: {
    color: COLORS.bg,
    fontSize: 15,
    fontWeight: '800',
  },
  footerBtnRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 4,
  },
  footerSmallBtn: {
    flex: 1,
    height: 42,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerSmallText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  disabledBtn: {
    opacity: 0.35,
  },
  pressed: {
    opacity: 0.78,
  },
});
