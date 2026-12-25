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
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Dimensions,
  FlatList,
  Platform,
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
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { chapterCache, USER_AGENT } from '../services/gomanga';
import { getPageSize, probePageSizes } from '../services/pageSizes';
import {
  buildPageLayouts,
  countPagesToPrefetch,
  findPageAtOffset,
  firstPageBeyondList,
  graphicsBudgetBytes,
  isGiantStrip,
  listWindowSize,
  MAX_LIST_WINDOW,
  type PageLayout,
} from '../services/readerLayout';
import { buildCanonicalSeriesKey, findSyncedIndex } from '../services/seriesMatcher';
import { detectSourceFromUrl, getSourceById } from '../services/sources';
import { SAVES_FILES_ONLY, savePagesAhead } from '../services/savePagesAhead';
import { recordHistory } from '../services/storage';
import type { ChapterData, ChapterMirror, SyncedChapter } from '../services/types';
import type { RootStackParamList } from '../navigation/types';
import { ReaderPageImage } from '../components/ReaderPageImage';
import { EmptyView, ErrorView, LoadingView } from '../components/StateView';

type ReaderRouteProp = RouteProp<RootStackParamList, 'Reader'>;
type NavProp = NativeStackNavigationProp<RootStackParamList>;

const PAGES_MEASURED_BEFORE_SHOWING = 3;
const MAX_WAIT_FOR_SIZES_MS = 700;
const SIZE_UPDATE_INTERVAL_MS = 150;
const HISTORY_DELAY_MS = 800;
const PRELOAD_NEXT_CHAPTER_AT = 0.6;
const FIRST_PAGES = 2;
const KEEP_READING_POSITION = { minIndexForVisible: 0 };

function imageHeaders(chapterUrl: string): Record<string, string> {
  return {
    Referer: `${detectSourceFromUrl(chapterUrl).baseUrl}/`,
    'User-Agent': USER_AGENT,
  };
}

/** Measures the first pages so the list opens at its real size, without waiting on a slow server. */
async function measureFirstPages(data: ChapterData, chapterUrl: string): Promise<void> {
  const first = (data.sources[0]?.images ?? data.images).slice(0, PAGES_MEASURED_BEFORE_SHOWING);
  await Promise.race([
    probePageSizes(first, imageHeaders(chapterUrl)),
    new Promise<void>((resolve) => setTimeout(resolve, MAX_WAIT_FOR_SIZES_MS)),
  ]);
}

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
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const syncedChapters = route.params.syncedChapters;

  const [currentUrl, setCurrentUrl] = useState(route.params.chapterUrl);
  const [chapter, setChapter] = useState<ChapterData | null>(null);
  const [sourceIndex, setSourceIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hudVisible, setHudVisible] = useState(true);
  const [sizesVersion, setSizesVersion] = useState(0);
  const [scrolledListKey, setScrolledListKey] = useState<string | null>(null);

  const listRef = useRef<FlatList<string>>(null);
  const hudRef = useRef<ReaderHudHandle>(null);
  const imagesRef = useRef<string[]>([]);
  const layoutsRef = useRef<PageLayout[]>([]);
  const headersRef = useRef<Record<string, string>>({});
  const windowSizeRef = useRef(MAX_LIST_WINDOW);
  const nextUrlRef = useRef<string | null>(null);
  const pageIndexRef = useRef(-1);
  const offsetRef = useRef(0);
  const loadIdRef = useRef(0);
  const preloadedNextRef = useRef<string | null>(null);

  useEffect(() => {
    setCurrentUrl(route.params.chapterUrl);
  }, [route.params.chapterUrl]);

  // The number in the route belongs to the chapter that was opened first, not to later ones.
  const currentChapterNum =
    currentUrl === route.params.chapterUrl
      ? route.params.chapterNum
      : chapter?.chapterUrl === currentUrl
        ? chapter.chapterNum
        : undefined;
  const currentSyncedIndex = useMemo(
    () => findSyncedIndex(syncedChapters, currentUrl, currentChapterNum),
    [syncedChapters, currentUrl, currentChapterNum]
  );

  const activeMirrors: ChapterMirror[] = useMemo(() => {
    if (currentSyncedIndex !== -1 && syncedChapters) {
      return syncedChapters[currentSyncedIndex].mirrors;
    }
    // These are pages of the chapter that was opened first.
    const mirrors = route.params.chapterMirrors ?? [];
    return currentUrl === route.params.chapterUrl || mirrors.some((m) => m.url === currentUrl)
      ? mirrors
      : [];
  }, [
    currentSyncedIndex,
    syncedChapters,
    currentUrl,
    route.params.chapterUrl,
    route.params.chapterMirrors,
  ]);

  const prevSynced: SyncedChapter | null =
    currentSyncedIndex !== -1 && syncedChapters
      ? syncedChapters[currentSyncedIndex + 1] ?? null
      : null;
  const nextSynced: SyncedChapter | null =
    currentSyncedIndex !== -1 && syncedChapters
      ? syncedChapters[currentSyncedIndex - 1] ?? null
      : null;

  const currentSiteConfig = detectSourceFromUrl(currentUrl);
  const loadChapter = useCallback(
    async (targetUrl: string) => {
      const loadId = ++loadIdRef.current;
      const isStale = () => loadIdRef.current !== loadId;
      setError(null);
      if (!chapterCache.peek(targetUrl)) setLoading(true);

      try {
        const data = await chapterCache.load(targetUrl);
        await measureFirstPages(data, targetUrl);
        if (isStale()) return;
        pageIndexRef.current = -1;
        offsetRef.current = 0;
        hudRef.current?.setPageIndex(0);
        setSourceIndex(0);
        setChapter(data);

        const seriesTitle =
          data.seriesTitle || route.params.seriesTitle || route.params.title || data.title;
        const seriesUrl = data.seriesUrl ?? route.params.seriesUrl ?? null;
        const canonicalKey =
          route.params.canonicalKey || buildCanonicalSeriesKey(seriesTitle) || undefined;
        const chapterNum =
          data.chapterNum ||
          (targetUrl === route.params.chapterUrl ? route.params.chapterNum : undefined);

        // Saving parses the whole reading history, so keep it clear of the opening frames.
        setTimeout(() => {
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
        }, HISTORY_DELAY_MS);
      } catch (err) {
        if (isStale()) return;
        setError(err instanceof Error ? err.message : 'โหลดตอนไม่สำเร็จ');
      } finally {
        if (!isStale()) setLoading(false);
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
    return () => {
      loadIdRef.current++;
    };
  }, [currentUrl, loadChapter]);

  const toggleHud = useCallback(() => {
    setHudVisible((prev) => !prev);
  }, []);

  const images = useMemo(
    () => chapter?.sources[sourceIndex]?.images ?? chapter?.images ?? [],
    [chapter, sourceIndex]
  );
  const headers = useMemo(
    () => imageHeaders(chapter?.chapterUrl || currentUrl),
    [chapter?.chapterUrl, currentUrl]
  );
  const layouts = useMemo(
    () => buildPageLayouts(images.map(getPageSize), screenWidth),
    // sizesVersion signals that getPageSize has new answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [images, screenWidth, sizesVersion]
  );
  // Only Android limits graphics memory by screen size.
  const windowSize = useMemo(() => {
    if (Platform.OS !== 'android') return MAX_LIST_WINDOW;
    const screen = Dimensions.get('screen');
    return listWindowSize(
      images.map(getPageSize),
      layouts,
      screenHeight,
      graphicsBudgetBytes(screen.width * screen.scale, screen.height * screen.scale)
    );
  }, [images, layouts, screenHeight]);
  imagesRef.current = images;
  layoutsRef.current = layouts;
  headersRef.current = headers;
  windowSizeRef.current = windowSize;

  const refreshSizes = useCallback(() => setSizesVersion((v) => v + 1), []);

  // Learn every page's real height up front so nothing resizes while the reader is scrolling.
  useEffect(() => {
    if (images.length === 0) return;
    let cancelled = false;
    let measured = images.filter(getPageSize).length;
    const publish = () => {
      const count = images.filter(getPageSize).length;
      if (cancelled || count === measured) return;
      measured = count;
      refreshSizes();
    };
    const timer = setInterval(publish, SIZE_UPDATE_INTERVAL_MS);
    void probePageSizes(images, headers, () => cancelled).then(() => {
      clearInterval(timer);
      publish();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [images, headers, refreshSizes]);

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

  nextUrlRef.current = nextUrl;

  const preloadNextChapter = useCallback(() => {
    const url = nextUrlRef.current;
    if (!url || preloadedNextRef.current === url) return;
    preloadedNextRef.current = url;
    chapterCache
      .load(url)
      .then(async (data) => {
        await measureFirstPages(data, url);
        const first = (data.sources[0]?.images ?? data.images)[0];
        if (first && (SAVES_FILES_ONLY || !isGiantStrip(getPageSize(first)))) {
          savePagesAhead([first], imageHeaders(url));
        }
      })
      .catch(() => {
        preloadedNextRef.current = null;
      });
  }, []);

  const updatePosition = useCallback(
    (offset: number) => {
      const pages = layoutsRef.current;
      const last = pages[pages.length - 1];
      offsetRef.current = offset;
      if (!last) return;

      const index = findPageAtOffset(pages, offset + screenHeight / 2);
      if (index !== pageIndexRef.current) {
        pageIndexRef.current = index;
        hudRef.current?.setPageIndex(index);
        const urls = imagesRef.current;
        const first = firstPageBeyondList(pages, offset, screenHeight, windowSizeRef.current);
        const count = countPagesToPrefetch(urls.map(getPageSize), first, SAVES_FILES_ONLY);
        savePagesAhead(urls.slice(first, first + count), headersRef.current);
      }
      if (offset + screenHeight >= (last.offset + last.length) * PRELOAD_NEXT_CHAPTER_AT) {
        preloadNextChapter();
      }
    },
    [screenHeight, preloadNextChapter]
  );

  const listKey = `${chapter?.chapterUrl}#${sourceIndex}`;
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      setScrolledListKey(listKey);
      updatePosition(event.nativeEvent.contentOffset.y);
    },
    [listKey, updatePosition]
  );

  useEffect(() => {
    if (!loading && images.length > 0) updatePosition(offsetRef.current);
  }, [loading, images, updatePosition]);

  const getItemLayout = useCallback((_: unknown, index: number) => layouts[index], [layouts]);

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
    // Go back to the title's page when it is right behind, so pages do not pile up.
    const { routes, index } = navigation.getState();
    if (routes[index - 1]?.name === 'MangaDetail') {
      navigation.goBack();
      return;
    }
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
        headers={headers}
        index={index}
        total={images.length}
        width={screenWidth}
        height={layouts[index].length}
        onToggleHud={toggleHud}
        onSizeLearned={refreshSizes}
      />
    ),
    [headers, images.length, layouts, screenWidth, toggleHud, refreshSizes]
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
          key={listKey}
          ref={listRef}
          data={images}
          keyExtractor={(item, idx) => `${idx}#${item}`}
          renderItem={renderPage}
          getItemLayout={getItemLayout}
          removeClippedSubviews={false}
          windowSize={windowSize}
          // The list never lets go of these pages, so stop asking for them once it is moving.
          initialNumToRender={scrolledListKey === listKey ? 0 : FIRST_PAGES}
          maxToRenderPerBatch={2}
          maintainVisibleContentPosition={KEEP_READING_POSITION}
          onScroll={handleScroll}
          scrollEventThrottle={64}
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
