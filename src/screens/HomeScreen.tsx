import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { fetchAuthorUpdates } from '../services/gomanga';
import { groupUpdatesBySeries, normalizeUrl } from '../services/parser';
import type { MangaCardItem } from '../services/types';
import type { RootStackParamList } from '../navigation/types';
import { MangaCard } from '../components/MangaCard';
import { EmptyView, ErrorView, LoadingView } from '../components/StateView';

type NavProp = NativeStackNavigationProp<RootStackParamList>;

export function HomeScreen() {
  const navigation = useNavigation<NavProp>();

  const [rawItems, setRawItems] = useState<MangaCardItem[]>([]);
  const [page, setPage] = useState(1);
  const [maxPage, setMaxPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [groupSeries, setGroupSeries] = useState(true);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const seenUrlsRef = useRef<Set<string>>(new Set());
  const isFetchingRef = useRef(false);

  const loadPage = useCallback(async (targetPage: number, mode: 'initial' | 'refresh' | 'more') => {
    if (isFetchingRef.current && mode === 'more') return;
    isFetchingRef.current = true;

    if (mode === 'initial') {
      setLoading(true);
      setError(null);
    } else if (mode === 'refresh') {
      setRefreshing(true);
      setError(null);
    } else {
      setLoadingMore(true);
    }

    try {
      const result = await fetchAuthorUpdates(targetPage);
      if (mode === 'initial' || mode === 'refresh') {
        const nextSet = new Set<string>();
        const deduped: MangaCardItem[] = [];
        for (const item of result.items) {
          const norm = normalizeUrl(item.url);
          if (!nextSet.has(norm)) {
            nextSet.add(norm);
            deduped.push(item);
          }
        }
        seenUrlsRef.current = nextSet;
        setRawItems(deduped);
      } else {
        setRawItems((prev) => {
          const next = [...prev];
          for (const item of result.items) {
            const norm = normalizeUrl(item.url);
            if (!seenUrlsRef.current.has(norm)) {
              seenUrlsRef.current.add(norm);
              next.push(item);
            }
          }
          return next;
        });
      }
      setPage(result.page);
      setMaxPage(result.maxPage);
      setHasNextPage(result.hasNextPage);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'โหลดข้อมูลไม่สำเร็จ';
      if (mode === 'initial' || mode === 'refresh') {
        setError(message);
      }
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    void loadPage(1, 'initial');
  }, [loadPage]);

  const displayItems = useMemo(
    () => (groupSeries ? groupUpdatesBySeries(rawItems) : rawItems),
    [rawItems, groupSeries]
  );

  const handleLoadMore = () => {
    if (!loading && !refreshing && !loadingMore && hasNextPage) {
      void loadPage(page + 1, 'more');
    }
  };

  const renderItem = useCallback(
    ({ item }: { item: MangaCardItem }) => (
      <View style={styles.gridItem}>
        <MangaCard
          item={item}
          showAllChaptersChip
          onPress={() =>
            navigation.navigate('Reader', {
              chapterUrl: item.url,
              title: item.title,
              chapterLabel: item.chapterLabel,
              coverUrl: item.coverUrl,
              seriesTitle: item.title,
            })
          }
          onPressAllChapters={() =>
            navigation.navigate('MangaDetail', {
              resolveFromChapterUrl: item.url,
              initialTitle: item.title,
              initialCover: item.coverUrl,
            })
          }
        />
      </View>
    ),
    [navigation]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.brand}>GoManga</Text>
          <Text style={styles.subtitle}>
            อัปเดตล่าสุดจาก author/gomanga
            {maxPage > 1 ? ` • หน้า ${page}/${maxPage.toLocaleString()}` : ''}
          </Text>
        </View>

        <Pressable
          onPress={() => setGroupSeries((prev) => !prev)}
          style={({ pressed }) => [
            styles.togglePill,
            groupSeries && styles.togglePillActive,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name={groupSeries ? 'layers' : 'list'}
            size={14}
            color={groupSeries ? COLORS.bg : COLORS.textSecondary}
          />
          <Text style={[styles.toggleText, groupSeries && styles.toggleTextActive]}>
            {groupSeries ? 'รวบเรื่องซ้ำ' : 'แสดงทุกตอน'}
          </Text>
        </Pressable>
      </View>

      {loading ? (
        <LoadingView message="กำลังดึงตอนอัปเดตล่าสุด..." />
      ) : error && rawItems.length === 0 ? (
        <ErrorView message={error} onRetry={() => void loadPage(1, 'initial')} />
      ) : (
        <FlatList
          data={displayItems}
          keyExtractor={(item) => item.id}
          numColumns={2}
          renderItem={renderItem}
          columnWrapperStyle={styles.row}
          contentContainerStyle={[
            styles.listContent,
            displayItems.length === 0 && styles.emptyContent,
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadPage(1, 'refresh')}
              tintColor={COLORS.accent}
              colors={[COLORS.accent]}
              progressBackgroundColor={COLORS.surface}
            />
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.5}
          ListEmptyComponent={
            <EmptyView
              icon="newspaper-outline"
              title="ไม่พบรายการอัปเดต"
              subtitle="ลองดึงลงเพื่อรีเฟรชอีกครั้ง"
            />
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={COLORS.accent} />
                <Text style={styles.footerText}>กำลังโหลดหน้าถัดไป...</Text>
              </View>
            ) : !hasNextPage && displayItems.length > 0 ? (
              <Text style={styles.endText}>สิ้นสุดรายการแล้ว</Text>
            ) : undefined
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
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    gap: 10,
  },
  headerLeft: {
    flex: 1,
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
  listContent: {
    padding: 12,
    paddingBottom: 24,
  },
  emptyContent: {
    flexGrow: 1,
  },
  row: {
    gap: 10,
    marginBottom: 10,
  },
  gridItem: {
    flex: 1,
    maxWidth: '50%',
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
