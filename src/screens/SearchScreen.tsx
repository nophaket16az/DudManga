import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { searchManga } from '../services/gomanga';
import { normalizeUrl } from '../services/parser';
import {
  addRecentSearch,
  clearRecentSearches,
  getRecentSearches,
} from '../services/storage';
import type { MangaCardItem } from '../services/types';
import type { RootStackParamList } from '../navigation/types';
import { MangaCard } from '../components/MangaCard';
import { EmptyView, ErrorView, LoadingView } from '../components/StateView';

type NavProp = NativeStackNavigationProp<RootStackParamList>;

export function SearchScreen() {
  const navigation = useNavigation<NavProp>();

  const [input, setInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [items, setItems] = useState<MangaCardItem[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const seenUrlsRef = useRef<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    void getRecentSearches().then(setRecentSearches);
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const executeSearch = useCallback(async (rawQuery: string, targetPage = 1, append = false) => {
    const query = rawQuery.trim();
    if (!query) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (append) {
      setLoadingMore(true);
    } else {
      setActiveQuery(query);
      setLoading(true);
      setError(null);
      Keyboard.dismiss();
      void addRecentSearch(query).then(setRecentSearches);
    }

    try {
      const result = await searchManga(query, targetPage, controller.signal);
      if (append) {
        setItems((prev) => {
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
      } else {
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
        setItems(deduped);
      }
      setPage(result.page);
      setHasNextPage(result.hasNextPage);
    } catch (err) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : 'ค้นหาไม่สำเร็จ';
      if (!append) setError(msg);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  const handleSubmit = () => {
    if (input.trim()) {
      void executeSearch(input, 1, false);
    }
  };

  const handleClear = () => {
    abortRef.current?.abort();
    setInput('');
    setActiveQuery('');
    setItems([]);
    setError(null);
    setHasNextPage(false);
    setPage(1);
    setLoading(false);
    setLoadingMore(false);
  };

  const handleLoadMore = () => {
    if (!loading && !loadingMore && hasNextPage && activeQuery) {
      void executeSearch(activeQuery, page + 1, true);
    }
  };

  const handleClearRecent = async () => {
    await clearRecentSearches();
    setRecentSearches([]);
  };

  const renderItem = useCallback(
    ({ item }: { item: MangaCardItem }) => (
      <View style={styles.gridItem}>
        <MangaCard
          item={item}
          onPress={() =>
            navigation.navigate('MangaDetail', {
              seriesUrl: item.url,
              initialTitle: item.title,
              initialCover: item.coverUrl,
            })
          }
        />
      </View>
    ),
    [navigation]
  );

  const showIdleState = !activeQuery && !loading && !error;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.searchHeader}>
        <Text style={styles.headerTitle}>ค้นหาการ์ตูน</Text>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color={COLORS.textMuted} />
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="พิมพ์ชื่อเรื่อง (ไทย / อังกฤษ)..."
            placeholderTextColor={COLORS.textMuted}
            style={styles.searchInput}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            onSubmitEditing={handleSubmit}
          />
          {input.length > 0 ? (
            <Pressable onPress={handleClear} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {showIdleState ? (
        <View style={styles.idleContainer}>
          {recentSearches.length > 0 ? (
            <View style={styles.recentSection}>
              <View style={styles.recentHeader}>
                <Text style={styles.recentTitle}>ค้นหาล่าสุด</Text>
                <Pressable onPress={() => void handleClearRecent()} hitSlop={8}>
                  <Text style={styles.clearRecentText}>ล้างทั้งหมด</Text>
                </Pressable>
              </View>
              <View style={styles.chipWrap}>
                {recentSearches.map((term) => (
                  <Pressable
                    key={term}
                    onPress={() => {
                      setInput(term);
                      void executeSearch(term, 1, false);
                    }}
                    style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
                  >
                    <Ionicons name="time-outline" size={13} color={COLORS.textSecondary} />
                    <Text style={styles.chipText}>{term}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          <EmptyView
            icon="search-outline"
            title="ค้นหาจากคลัง Go-Manga"
            subtitle="ลองพิมพ์คำเช่น เกิดใหม่, Solo, จอมเวท หรือชื่อเรื่องที่ต้องการ"
          />
        </View>
      ) : loading ? (
        <LoadingView message={`กำลังค้นหา "${activeQuery}"...`} />
      ) : error && items.length === 0 ? (
        <ErrorView message={error} onRetry={() => void executeSearch(activeQuery, 1, false)} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          numColumns={2}
          renderItem={renderItem}
          columnWrapperStyle={styles.row}
          contentContainerStyle={[styles.listContent, items.length === 0 && styles.emptyContent]}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.5}
          ListHeaderComponent={
            items.length > 0 ? (
              <Text style={styles.resultMeta}>
                ผลการค้นหา &quot;{activeQuery}&quot; ({items.length} เรื่อง)
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyView
              icon="sad-outline"
              title="ไม่พบเรื่องที่ตรงกัน"
              subtitle={`ไม่มีผลลัพธ์สำหรับ "${activeQuery}" ลองใช้คำค้นที่สั้นลง`}
            />
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={COLORS.accent} />
                <Text style={styles.footerText}>กำลังโหลดเพิ่มเติม...</Text>
              </View>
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
  searchHeader: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    gap: 10,
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '800',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 14.5,
    paddingVertical: 0,
  },
  idleContainer: {
    flex: 1,
  },
  recentSection: {
    padding: 14,
    gap: 10,
  },
  recentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  recentTitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  clearRecentText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: '600',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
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
  chipText: {
    color: COLORS.text,
    fontSize: 12.5,
  },
  listContent: {
    padding: 12,
    paddingBottom: 24,
  },
  emptyContent: {
    flexGrow: 1,
  },
  resultMeta: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    marginBottom: 10,
    paddingHorizontal: 2,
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
  pressed: {
    opacity: 0.78,
  },
});
