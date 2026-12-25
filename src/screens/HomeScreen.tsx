import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Dimensions,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { fetchAggregatedCatalog } from '../services/gomanga';
import { appendSeriesCards } from '../services/seriesMatcher';
import {
  ALL_SOURCE_IDS,
  getSourceById,
  MIN_MERGED_SOURCES,
  type SourceFilter,
  type SourceId,
} from '../services/sources';
import {
  getHomeSource,
  getMergedSources,
  saveHomeSource,
  saveMergedSources,
} from '../services/storage';
import {
  checkForAppUpdate,
  getUpdateUrl,
  type UpdateInfo,
} from '../services/updater';
import type { MangaCardItem } from '../services/types';
import type { RootStackParamList } from '../navigation/types';
import { CardGrid } from '../components/CardGrid';
import { hideCard, useCardMarks } from '../components/useCardMarks';
import { useVisibleSources } from '../components/useVisibleSources';
import { EmptyView, ErrorView, LoadingView } from '../components/StateView';
import { SourcePickerModal } from '../components/SourcePickerModal';
import { UpdateModal } from '../components/UpdateModal';

type NavProp = NativeStackNavigationProp<RootStackParamList>;

const AUTO_REFRESH_MS = 2 * 60 * 1000;

function formatTimeHHMM(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function HomeScreen() {
  const navigation = useNavigation<NavProp>();

  const visibleSources = useVisibleSources();
  const [selectedSource, setSelectedSource] = useState<SourceFilter | null>(null);
  const [mergedSources, setMergedSources] = useState<SourceId[]>([]);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [mangaOnly, setMangaOnly] = useState(false);

  const [items, setItems] = useState<MangaCardItem[]>([]);
  const cards = useCardMarks(items);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [updateModalVisible, setUpdateModalVisible] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(null);

  const sourceBarRef = useRef<ScrollViewInstance>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  // A newer load aborts the previous one, so late results never replace newer ones.
  const requestRef = useRef<AbortController | null>(null);
  const lastFetchedRef = useRef<number>(0);

  const loadPage = useCallback(
    async (
      targetPage: number,
      mode: 'initial' | 'refresh' | 'more',
      sites: SourceId[],
      onlyManga: boolean
    ) => {
      if (requestRef.current && mode === 'more') return;
      requestRef.current?.abort();
      const request = new AbortController();
      requestRef.current = request;

      if (mode === 'initial') {
        setLoading(true);
        setItems([]);
        setError(null);
      } else if (mode === 'refresh') {
        setRefreshing(true);
        setError(null);
      } else {
        setLoadingMore(true);
      }

      const previous = mode === 'more' ? itemsRef.current : [];
      const showItems = (loaded: MangaCardItem[]) =>
        setItems(appendSeriesCards(previous, loaded));

      try {
        const result = await fetchAggregatedCatalog(
          sites,
          targetPage,
          onlyManga,
          request.signal,
          // A refresh keeps the current list until everything has arrived, so it never shrinks.
          mode === 'refresh'
            ? undefined
            : (partial) => {
                if (request.signal.aborted) return;
                showItems(partial);
                setLoading(false);
                setLoadingMore(true);
              }
        );
        if (request.signal.aborted) return;
        showItems(result.items);
        if (mode !== 'more') {
          const now = Date.now();
          lastFetchedRef.current = now;
          setLastUpdatedAt(now);
        }
        setPage(result.page);
        setHasNextPage(result.hasNextPage);
      } catch (err) {
        if (request.signal.aborted) return;
        const message = err instanceof Error ? err.message : 'โหลดข้อมูลไม่สำเร็จ';
        if (mode === 'initial' || mode === 'refresh') {
          setError(message);
        }
      } finally {
        // An aborted load leaves these to the load that replaced it.
        if (requestRef.current === request) {
          requestRef.current = null;
          setLoading(false);
          setRefreshing(false);
          setLoadingMore(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!visibleSources) return;
    void Promise.all([getHomeSource(visibleSources), getMergedSources(visibleSources)]).then(
      ([source, merged]) => {
        setMergedSources(merged);
        setSelectedSource(source);
      }
    );
  }, [visibleSources]);

  // Compared by content, so the list only loads again when its own sites change.
  const siteKey = selectedSource === 'all' ? mergedSources.join() : selectedSource;
  const sites = useMemo(() => (siteKey ? (siteKey.split(',') as SourceId[]) : null), [siteKey]);

  const handleSelectSource = (source: SourceFilter) => {
    setSelectedSource(source);
    void saveHomeSource(source);
  };

  const handleSaveMerged = (chosen: SourceId[]) => {
    setPickerVisible(false);
    setMergedSources(chosen);
    // Choosing every site also covers the hidden ones, for when they are shown again.
    void saveMergedSources(chosen.length === visibleSources?.length ? ALL_SOURCE_IDS : chosen);
    handleSelectSource('all');
  };

  const reload = useCallback(
    (mode: 'initial' | 'refresh') => {
      if (sites) void loadPage(1, mode, sites, mangaOnly);
    },
    [loadPage, sites, mangaOnly]
  );

  useEffect(() => reload('initial'), [reload]);

  // Silent update check on startup if the user has already saved an update URL.
  useEffect(() => {
    void getUpdateUrl().then((url) => {
      if (!url) return;
      checkForAppUpdate(url)
        .then((info) => {
          if (info.isNewer) setAvailableUpdate(info);
        })
        .catch(() => {
          // silent background check
        });
    });
  }, []);

  // Auto-refresh quietly when returning to the app after > 2 minutes.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const stale = Date.now() - lastFetchedRef.current > AUTO_REFRESH_MS;
      if (state === 'active' && stale && !requestRef.current) {
        reload('refresh');
      }
    });
    return () => sub.remove();
  }, [reload]);

  const handleLoadMore = useCallback(() => {
    if (sites && !loading && !refreshing && !loadingMore && hasNextPage) {
      void loadPage(page + 1, 'more', sites, mangaOnly);
    }
  }, [loading, refreshing, loadingMore, hasNextPage, loadPage, page, sites, mangaOnly]);

  const handlePressCard = useCallback(
    (item: MangaCardItem) => {
      navigation.navigate('MangaDetail', {
        seriesUrl: item.url,
        initialTitle: item.title,
        initialCover: item.coverUrl,
        initialLinks: item.linkedSources,
        chosenSources: sites ?? undefined,
      });
    },
    [navigation, sites]
  );

  const merged = selectedSource === 'all';
  const mergedLabel = `รวม ${mergedSources.length} เว็บ`;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.brand}>DudManga</Text>
          <Text style={styles.subtitle}>
            {merged ? mergedLabel : selectedSource ? getSourceById(selectedSource).name : ''}
            {lastUpdatedAt ? ` • อัปเดต ${formatTimeHHMM(lastUpdatedAt)}` : ''}
          </Text>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            onPress={() => setUpdateModalVisible(true)}
            style={({ pressed }) => [styles.updateIconBtn, pressed && styles.pressed]}
            hitSlop={6}
          >
            <Ionicons
              name="cloud-download-outline"
              size={19}
              color={availableUpdate ? COLORS.accent : COLORS.textSecondary}
            />
            {availableUpdate ? <View style={styles.updateDot} /> : null}
          </Pressable>

          <Pressable
            onPress={() => navigation.navigate('Settings')}
            style={({ pressed }) => [styles.updateIconBtn, pressed && styles.pressed]}
            accessibilityLabel="ตั้งค่า"
            hitSlop={6}
          >
            <Ionicons name="settings-outline" size={18} color={COLORS.textSecondary} />
          </Pressable>

          <Pressable
            onPress={() => setMangaOnly((prev) => !prev)}
            style={({ pressed }) => [
              styles.togglePill,
              mangaOnly && styles.togglePillActive,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name={mangaOnly ? 'book' : 'albums-outline'}
              size={13}
              color={mangaOnly ? COLORS.bg : COLORS.textSecondary}
            />
            <Text style={[styles.toggleText, mangaOnly && styles.toggleTextActive]}>
              {mangaOnly ? 'เฉพาะมังงะ' : 'ทั้งหมด'}
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.sourceBarWrap}>
        <ScrollView
          // Laid out again once the saved site is known, so its chip can be scrolled into view.
          key={selectedSource ? 'ready' : 'loading'}
          ref={sourceBarRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.sourceBar}
        >
          {selectedSource && visibleSources && visibleSources.length >= MIN_MERGED_SOURCES ? (
            <View style={[styles.mergedChip, merged && styles.mergedChipActive]}>
              <Pressable
                onPress={() => handleSelectSource('all')}
                accessibilityState={{ selected: merged }}
                style={styles.mergedLabel}
              >
                <Text style={[styles.sourceChipText, merged && styles.sourceChipTextActive]}>
                  {mergedLabel}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setPickerVisible(true)}
                accessibilityLabel="เลือกเว็บที่จะรวม"
                style={[styles.mergedSettings, merged && styles.mergedSettingsActive]}
              >
                <Ionicons
                  name="options-outline"
                  size={15}
                  color={merged ? COLORS.bg : COLORS.textSecondary}
                />
              </Pressable>
            </View>
          ) : null}
          {(visibleSources ?? []).map(getSourceById).map((src) => {
            const active = selectedSource === src.id;
            return (
              <Pressable
                key={src.id}
                onPress={() => handleSelectSource(src.id)}
                onLayout={(event) => {
                  const { x, width } = event.nativeEvent.layout;
                  if (!active || x + width <= Dimensions.get('window').width) return;
                  sourceBarRef.current?.scrollTo({ x: x - 60, animated: false });
                }}
                style={[
                  styles.sourceChip,
                  active && { backgroundColor: src.badgeColor, borderColor: src.badgeColor },
                ]}
              >
                <View
                  style={[
                    styles.sourceDot,
                    { backgroundColor: active ? '#FFFFFF' : src.badgeColor },
                  ]}
                />
                <Text
                  style={[
                    styles.sourceChipText,
                    active && styles.sourceChipTextActive,
                  ]}
                >
                  {src.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {loading ? (
        <LoadingView message="กำลังดึงรายการมังงะล่าสุด..." />
      ) : error && items.length === 0 ? (
        <ErrorView
          message={error}
          onRetry={() => reload('initial')}
        />
      ) : (
        <CardGrid
          items={cards}
          onPressItem={handlePressCard}
          onLongPressItem={hideCard}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => reload('refresh')}
              tintColor={COLORS.accent}
              colors={[COLORS.accent]}
              progressBackgroundColor={COLORS.surface}
            />
          }
          onEndReached={handleLoadMore}
          ListEmptyComponent={
            <EmptyView
              icon="newspaper-outline"
              title="ไม่พบรายการมังงะ"
              subtitle="ลองเปลี่ยนแหล่งเว็บ หรือดึงลงเพื่อรีเฟรชอีกครั้ง"
            />
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={COLORS.accent} />
                <Text style={styles.footerText}>กำลังโหลดเพิ่ม...</Text>
              </View>
            ) : !hasNextPage && items.length > 0 ? (
              <Text style={styles.endText}>สิ้นสุดรายการแล้ว</Text>
            ) : undefined
          }
        />
      )}

      <SourcePickerModal
        visible={pickerVisible}
        sources={visibleSources ?? []}
        selected={mergedSources}
        onClose={() => setPickerVisible(false)}
        onSave={handleSaveMerged}
      />

      <UpdateModal
        visible={updateModalVisible}
        initialInfo={availableUpdate}
        onClose={() => setUpdateModalVisible(false)}
        onUpdateFound={setAvailableUpdate}
      />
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
    paddingBottom: 8,
    gap: 10,
  },
  headerLeft: {
    flex: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  updateIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  updateDot: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: COLORS.accent,
  },
  brand: {
    color: COLORS.accent,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  subtitle: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    marginTop: 1,
  },
  togglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  togglePillActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  toggleText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  toggleTextActive: {
    color: COLORS.bg,
  },
  sourceBarWrap: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    paddingBottom: 10,
  },
  sourceBar: {
    paddingHorizontal: 14,
    gap: 8,
  },
  sourceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 999,
  },
  mergedChip: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
  },
  mergedChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  mergedLabel: {
    justifyContent: 'center',
    paddingLeft: 12,
    paddingRight: 9,
    paddingVertical: 6.5,
  },
  mergedSettings: {
    justifyContent: 'center',
    paddingLeft: 9,
    paddingRight: 12,
    borderLeftWidth: 1,
    borderLeftColor: COLORS.border,
  },
  mergedSettingsActive: {
    borderLeftColor: COLORS.accentDark,
  },
  sourceDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  sourceChipText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  sourceChipTextActive: {
    color: '#0B0D12',
  },
  footerLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 18,
  },
  footerText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
  },
  endText: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 18,
  },
  pressed: {
    opacity: 0.8,
  },
});
