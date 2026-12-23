import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { fetchChapter } from '../services/gomanga';
import { recordHistory } from '../services/storage';
import type { ChapterData } from '../services/types';
import type { RootStackParamList } from '../navigation/types';
import { ReaderPageImage } from '../components/ReaderPageImage';
import { EmptyView, ErrorView, LoadingView } from '../components/StateView';

type ReaderRouteProp = RouteProp<RootStackParamList, 'Reader'>;
type NavProp = NativeStackNavigationProp<RootStackParamList>;

export function ReaderScreen() {
  const route = useRoute<ReaderRouteProp>();
  const navigation = useNavigation<NavProp>();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();

  const [currentUrl, setCurrentUrl] = useState(route.params.chapterUrl);
  const [chapter, setChapter] = useState<ChapterData | null>(null);
  const [sourceIndex, setSourceIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [hudVisible, setHudVisible] = useState(true);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);

  const listRef = useRef<FlatList<string>>(null);
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 25 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ index?: number | null }> }) => {
      if (viewableItems.length > 0) {
        const firstIdx = viewableItems[0].index;
        if (typeof firstIdx === 'number') {
          setCurrentPageIndex(firstIdx);
        }
      }
    }
  ).current;

  useEffect(() => {
    setCurrentUrl(route.params.chapterUrl);
  }, [route.params.chapterUrl]);

  const loadChapter = useCallback(
    async (targetUrl: string) => {
      setLoading(true);
      setError(null);
      setCurrentPageIndex(0);
      setSourceIndex(0);

      try {
        const data = await fetchChapter(targetUrl);
        setChapter(data);
        requestAnimationFrame(() => {
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
        });

        const seriesTitle =
          data.seriesTitle || route.params.seriesTitle || route.params.title || data.title;
        const seriesUrl = data.seriesUrl ?? route.params.seriesUrl ?? null;

        void recordHistory({
          seriesKey: seriesUrl ?? seriesTitle,
          seriesUrl,
          seriesTitle,
          chapterUrl: targetUrl,
          chapterLabel: data.chapterLabel || route.params.chapterLabel || data.title,
          coverUrl: route.params.coverUrl ?? '',
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'โหลดตอนไม่สำเร็จ');
      } finally {
        setLoading(false);
      }
    },
    [route.params.seriesTitle, route.params.title, route.params.seriesUrl, route.params.chapterLabel, route.params.coverUrl]
  );

  useEffect(() => {
    void loadChapter(currentUrl);
  }, [currentUrl, loadChapter]);

  const toggleHud = useCallback(() => {
    setHudVisible((prev) => !prev);
  }, []);

  const images = chapter?.sources[sourceIndex]?.images ?? chapter?.images ?? [];

  const goToChapter = (url: string | null) => {
    if (!url) return;
    setCurrentUrl(url);
  };

  const openSeriesDetail = () => {
    const seriesUrl = chapter?.seriesUrl ?? route.params.seriesUrl;
    navigation.navigate('MangaDetail', {
      seriesUrl: seriesUrl ?? undefined,
      resolveFromChapterUrl: seriesUrl ? undefined : currentUrl,
      initialTitle: chapter?.seriesTitle ?? route.params.seriesTitle ?? route.params.title,
      initialCover: route.params.coverUrl,
    });
  };

  const cycleSource = () => {
    if (!chapter || chapter.sources.length <= 1) return;
    setSourceIndex((prev) => (prev + 1) % chapter.sources.length);
  };

  return (
    <View style={styles.container}>
      <StatusBar hidden={!hudVisible} barStyle="light-content" />

      {loading ? (
        <LoadingView message="กำลังโหลดหน้าการ์ตูน..." />
      ) : error ? (
        <ErrorView message={error} onRetry={() => void loadChapter(currentUrl)} />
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
          renderItem={({ item, index }) => (
            <ReaderPageImage
              uri={item}
              index={index}
              total={images.length}
              width={screenWidth}
              onToggleHud={toggleHud}
            />
          )}
          removeClippedSubviews={false}
          windowSize={7}
          initialNumToRender={4}
          maxToRenderPerBatch={4}
          viewabilityConfig={viewabilityConfig}
          onViewableItemsChanged={onViewableItemsChanged}
          showsVerticalScrollIndicator={false}
          ListFooterComponent={
            <View style={[styles.footerCard, { paddingBottom: Math.max(28, insets.bottom + 20) }]}>
              <Text style={styles.footerHeading}>
                จบ {chapter?.chapterLabel || 'ตอนนี้'}
              </Text>
              <Text style={styles.footerSub}>
                {chapter?.seriesTitle || route.params.seriesTitle || route.params.title}
              </Text>

              <Pressable
                disabled={!chapter?.nextUrl}
                onPress={() => goToChapter(chapter?.nextUrl ?? null)}
                style={({ pressed }) => [
                  styles.nextBigBtn,
                  !chapter?.nextUrl && styles.disabledBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.nextBigBtnText}>
                  {chapter?.nextUrl ? 'อ่านตอนถัดไป →' : 'ยังไม่มีตอนถัดไป'}
                </Text>
              </Pressable>

              <View style={styles.footerBtnRow}>
                <Pressable
                  disabled={!chapter?.prevUrl}
                  onPress={() => goToChapter(chapter?.prevUrl ?? null)}
                  style={({ pressed }) => [
                    styles.footerSmallBtn,
                    !chapter?.prevUrl && styles.disabledBtn,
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
          }
        />
      )}

      {hudVisible ? (
        <>
          <View style={[styles.topHud, { paddingTop: Math.max(10, insets.top + 6) }]}>
            <Pressable onPress={() => navigation.goBack()} style={styles.hudIconBtn} hitSlop={8}>
              <Ionicons name="arrow-back" size={22} color={COLORS.text} />
            </Pressable>

            <View style={styles.hudTitleWrap}>
              <Text style={styles.hudSeriesTitle} numberOfLines={1}>
                {chapter?.seriesTitle || route.params.seriesTitle || route.params.title || 'กำลังอ่าน'}
              </Text>
              <Text style={styles.hudChapterMeta} numberOfLines={1}>
                {chapter?.chapterLabel || route.params.chapterLabel || ''}
                {images.length > 0 ? `  •  หน้า ${currentPageIndex + 1} / ${images.length}` : ''}
              </Text>
            </View>

            {chapter && chapter.sources.length > 1 ? (
              <Pressable onPress={cycleSource} style={styles.sourcePill}>
                <Text style={styles.sourceText}>
                  {chapter.sources[sourceIndex]?.source ?? `S${sourceIndex + 1}`}
                </Text>
              </Pressable>
            ) : null}

            <Pressable onPress={openSeriesDetail} style={styles.hudIconBtn} hitSlop={8}>
              <Ionicons name="list-outline" size={22} color={COLORS.text} />
            </Pressable>
          </View>

          <View style={[styles.bottomHud, { paddingBottom: Math.max(12, insets.bottom + 8) }]}>
            <Pressable
              disabled={!chapter?.prevUrl}
              onPress={() => goToChapter(chapter?.prevUrl ?? null)}
              style={({ pressed }) => [
                styles.navBtn,
                !chapter?.prevUrl && styles.disabledBtn,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name="chevron-back" size={16} color={COLORS.text} />
              <Text style={styles.navBtnText}>ตอนก่อน</Text>
            </Pressable>

            <Pressable
              onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
              style={styles.centerPill}
            >
              <Ionicons name="arrow-up" size={14} color={COLORS.accent} />
              <Text style={styles.centerPillText}>
                {images.length > 0 ? `${currentPageIndex + 1} / ${images.length}` : '-'}
              </Text>
            </Pressable>

            <Pressable
              disabled={!chapter?.nextUrl}
              onPress={() => goToChapter(chapter?.nextUrl ?? null)}
              style={({ pressed }) => [
                styles.navBtn,
                styles.navBtnAccent,
                !chapter?.nextUrl && styles.disabledBtn,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.navBtnAccentText}>ตอนถัดไป</Text>
              <Ionicons name="chevron-forward" size={16} color={COLORS.bg} />
            </Pressable>
          </View>
        </>
      ) : null}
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
    width: 40,
    height: 40,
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
