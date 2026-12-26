import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { searchAllSources } from '../services/gomanga';
import { getKnownStories } from '../services/knownStories';
import { joinLinkedCards } from '../services/linkedCards';
import { checkSimilarCards } from '../services/storyChecker';
import { getSourceById, type SourceFilter, type SourceId } from '../services/sources';
import {
  addRecentSearch,
  clearRecentSearches,
  getAllLinkedSeries,
  getRecentSearches,
} from '../services/storage';
import type { LinkedSeriesRecord, MangaCardItem } from '../services/types';
import type { RootStackParamList } from '../navigation/types';
import { CardGrid } from '../components/CardGrid';
import { hideCard, useCardMarks } from '../components/useCardMarks';
import { useVisibleSources } from '../components/useVisibleSources';
import { EmptyView, ErrorView, LoadingView } from '../components/StateView';

type NavProp = NativeStackNavigationProp<RootStackParamList>;

export function SearchScreen() {
  const navigation = useNavigation<NavProp>();

  const [input, setInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const visibleSources = useVisibleSources();
  const [chosenSource, setChosenSource] = useState<SourceFilter>('all');
  // The chosen site can be hidden in the settings afterwards.
  const selectedSource = visibleSources?.find((id) => id === chosenSource) ?? 'all';
  const sources = useMemo(
    () => (selectedSource === 'all' ? visibleSources : [selectedSource]),
    [selectedSource, visibleSources]
  );
  const [mangaOnly, setMangaOnly] = useState(false);

  const [results, setResults] = useState<MangaCardItem[]>([]);
  const [linkedSeries, setLinkedSeries] = useState<LinkedSeriesRecord[]>([]);
  const [sameStories, setSameStories] = useState<ReadonlySet<string>>(new Set());
  const [checkingStories, setCheckingStories] = useState(false);
  const items = useMemo(
    () => joinLinkedCards(results, linkedSeries, sameStories, getKnownStories()),
    [results, linkedSeries, sameStories]
  );
  const cards = useCardMarks(items);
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

  // Titles can be linked or unlinked on the page that a result opens.
  useFocusEffect(
    useCallback(() => {
      void getAllLinkedSeries().then((all) => setLinkedSeries(Object.values(all)));
    }, [])
  );

  // Goes on where it stopped when the reader comes back from a title.
  useFocusEffect(
    useCallback(() => {
      if (results.length < 2) return;
      const controller = new AbortController();
      void checkSimilarCards(results, controller.signal, {
        onSameStories: setSameStories,
        onChecking: setCheckingStories,
      });
      return () => {
        controller.abort();
        setCheckingStories(false);
      };
    }, [results])
  );

  const executeSearch = useCallback(
    async (rawQuery: string, sites: SourceId[] | null, onlyManga: boolean) => {
      const query = rawQuery.trim();
      if (!query || !sites) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);
      setResults([]);
      Keyboard.dismiss();
      void addRecentSearch(query).then(setRecentSearches);

      try {
        const found = await searchAllSources(query, sites, onlyManga, controller.signal);
        if (controller.signal.aborted) return;
        setResults(found);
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
      void executeSearch(activeQuery, sources, mangaOnly);
    }
  }, [sources, mangaOnly, activeQuery, executeSearch]);

  // A new query is searched by the effect above; the same one again has to be asked for.
  const submitQuery = (rawQuery: string) => {
    const query = rawQuery.trim();
    if (query && query === activeQuery) void executeSearch(query, sources, mangaOnly);
    else if (query) setActiveQuery(query);
  };

  const handleClear = () => {
    abortRef.current?.abort();
    setInput('');
    setActiveQuery('');
    setResults([]);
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
        chosenSources: selectedSource === 'all' ? undefined : [selectedSource],
      });
    },
    [navigation, selectedSource]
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
            onSubmitEditing={() => submitQuery(input)}
          />
          {input.length > 0 ? (
            <Pressable onPress={handleClear} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {visibleSources && visibleSources.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.sourceBar}
          >
            <Pressable
              onPress={() => setChosenSource('all')}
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
                {`รวม ${visibleSources.length} เว็บ`}
              </Text>
            </Pressable>
            {visibleSources.map(getSourceById).map((src) => {
              const active = selectedSource === src.id;
              return (
                <Pressable
                  key={src.id}
                  onPress={() => setChosenSource(src.id)}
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
        ) : null}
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
                      submitQuery(term);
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
            title={
              visibleSources && visibleSources.length > 1
                ? `ค้นหาพร้อมกันทั้ง ${visibleSources.length} เว็บ`
                : 'ค้นหาการ์ตูน'
            }
            subtitle="ลองพิมพ์ Kagurabachi, One Punch, Blue Lock หรือคำภาษาไทย — เรื่องเดียวกันจะถูกรวมให้อัตโนมัติ"
          />
        </View>
      ) : loading ? (
        <LoadingView message={`กำลังค้นหา "${activeQuery}"...`} />
      ) : error && items.length === 0 ? (
        <ErrorView
          message={error}
          onRetry={() => void executeSearch(activeQuery, sources, mangaOnly)}
        />
      ) : (
        <CardGrid
          items={cards}
          onPressItem={handlePressCard}
          onLongPressItem={hideCard}
          ListHeaderComponent={
            items.length > 0 ? (
              <Text style={styles.resultMeta}>
                ผลการค้นหา &quot;{activeQuery}&quot; ({cards.length} เรื่อง
                {cards.length < items.length ? ` • ซ่อนไว้ ${items.length - cards.length}` : ''})
                {checkingStories ? ' • กำลังเช็คเรื่องที่คล้ายกัน...' : ''}
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyView
              icon="sad-outline"
              title={items.length > 0 ? 'เรื่องที่พบถูกซ่อนไว้' : 'ไม่พบเรื่องที่ตรงกัน'}
              subtitle={
                items.length > 0
                  ? 'เรื่องนี้อยู่ในแบล็กลิสต์ เลิกซ่อนได้ในหน้าตั้งค่า'
                  : mangaOnly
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
  resultMeta: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    marginBottom: 10,
    paddingHorizontal: 7,
  },
  pressed: {
    opacity: 0.78,
  },
});
