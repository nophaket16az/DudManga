import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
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
import { searchAllSources } from '../services/gomanga';
import { SOURCES, type SourceFilter } from '../services/sources';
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
  const [selectedSource, setSelectedSource] = useState<SourceFilter>('all');
  const [mangaOnly, setMangaOnly] = useState(true);

  const [items, setItems] = useState<MangaCardItem[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    void getRecentSearches().then(setRecentSearches);
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const executeSearch = useCallback(
    async (rawQuery: string, srcFilter: SourceFilter, onlyManga: boolean) => {
      const query = rawQuery.trim();
      if (!query) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setActiveQuery(query);
      setLoading(true);
      setError(null);
      Keyboard.dismiss();
      void addRecentSearch(query).then(setRecentSearches);

      try {
        const results = await searchAllSources(query, srcFilter, onlyManga, controller.signal);
        setItems(results);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'ค้นหาไม่สำเร็จ');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (activeQuery) {
      void executeSearch(activeQuery, selectedSource, mangaOnly);
    }
  }, [selectedSource, mangaOnly, activeQuery, executeSearch]);

  const handleSubmit = () => {
    if (input.trim()) {
      void executeSearch(input, selectedSource, mangaOnly);
    }
  };

  const handleClear = () => {
    abortRef.current?.abort();
    setInput('');
    setActiveQuery('');
    setItems([]);
    setError(null);
    setLoading(false);
  };

  const handleClearRecent = async () => {
    await clearRecentSearches();
    setRecentSearches([]);
  };

  const handlePressCard = useCallback(
    (item: MangaCardItem) => {
      navigation.navigate('MangaDetail', {
        seriesUrl: item.url,
        initialTitle: item.title,
        initialCover: item.coverUrl,
        initialLinks: item.linkedSources,
      });
    },
    [navigation]
  );

  const renderItem = useCallback(
    ({ item }: { item: MangaCardItem }) => (
      <View style={styles.gridItem}>
        <MangaCard item={item} onPressItem={handlePressCard} />
      </View>
    ),
    [handlePressCard]
  );

  const showIdleState = !activeQuery && !loading && !error;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.searchHeader}>
        <View style={styles.titleRow}>
          <Text style={styles.headerTitle}>ค้นหาการ์ตูน</Text>
          <Pressable
            onPress={() => setMangaOnly((prev) => !prev)}
            style={({ pressed }) => [
              styles.togglePill,
              mangaOnly && styles.togglePillActive,
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.toggleText, mangaOnly && styles.toggleTextActive]}>
              {mangaOnly ? 'เฉพาะมังงะ' : 'ทั้งหมด'}
            </Text>
          </Pressable>
        </View>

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

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.sourceBar}
        >
          <Pressable
            onPress={() => setSelectedSource('all')}
            style={[
              styles.sourceChip,
              selectedSource === 'all' && styles.sourceChipActive,
            ]}
          >
            <Text
              style={[
                styles.sourceChipText,
                selectedSource === 'all' && styles.sourceChipTextActive,
              ]}
            >
              {`รวม ${SOURCES.length} เว็บ`}
            </Text>
          </Pressable>
          {SOURCES.map((src) => {
            const active = selectedSource === src.id;
            return (
              <Pressable
                key={src.id}
                onPress={() => setSelectedSource(src.id)}
                style={[
                  styles.sourceChip,
                  active && { backgroundColor: src.badgeColor, borderColor: src.badgeColor },
                ]}
              >
                <Text
                  style={[
                    styles.sourceChipText,
                    active && styles.sourceChipTextActive,
                  ]}
                >
                  {src.shortName}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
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
                      void executeSearch(term, selectedSource, mangaOnly);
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
            title={`ค้นหาพร้อมกันทั้ง ${SOURCES.length} เว็บ`}
            subtitle="ลองพิมพ์ Kagurabachi, One Punch, Blue Lock หรือคำภาษาไทย — เรื่องเดียวกันจะถูกรวมให้อัตโนมัติ"
          />
        </View>
      ) : loading ? (
        <LoadingView message={`กำลังค้นหา "${activeQuery}"...`} />
      ) : error && items.length === 0 ? (
        <ErrorView
          message={error}
          onRetry={() => void executeSearch(activeQuery, selectedSource, mangaOnly)}
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          numColumns={2}
          renderItem={renderItem}
          columnWrapperStyle={styles.row}
          contentContainerStyle={[styles.listContent, items.length === 0 && styles.emptyContent]}
          initialNumToRender={8}
          maxToRenderPerBatch={6}
          windowSize={5}
          updateCellsBatchingPeriod={50}
          removeClippedSubviews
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
              subtitle={
                mangaOnly
                  ? `ไม่มีผลลัพธ์มังงะสำหรับ "${activeQuery}" ลองสลับเป็น "ทั้งหมด"`
                  : `ไม่มีผลลัพธ์สำหรับ "${activeQuery}" ลองใช้คำค้นที่สั้นลง`
              }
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
  searchHeader: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    gap: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '800',
  },
  togglePill: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 6,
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
  sourceBar: {
    gap: 6,
  },
  sourceChip: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  sourceChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  sourceChipText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  sourceChipTextActive: {
    color: '#0B0D12',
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
  pressed: {
    opacity: 0.78,
  },
});
