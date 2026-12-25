import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import {
  COMIC_TYPES,
  getCategoryById,
  sourcesForCategory,
  type ComicType,
} from '../services/categories';
import { fetchCategoryCatalog } from '../services/gomanga';
import { appendSeriesCards } from '../services/seriesMatcher';
import { getSourceById, type SourceFilter } from '../services/sources';
import type { MangaCardItem } from '../services/types';
import type { RootStackParamList } from '../navigation/types';
import { CardGrid } from '../components/CardGrid';
import { hideCard, useCardMarks } from '../components/useCardMarks';
import { useVisibleSources } from '../components/useVisibleSources';
import { EmptyView, ErrorView, LoadingView } from '../components/StateView';

type LoadMode = 'initial' | 'refresh' | 'more';

function Chip({
  label,
  active,
  color = COLORS.accent,
  onPress,
}: {
  label: string;
  active: boolean;
  color?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityState={{ selected: active }}
      style={[styles.chip, active && { backgroundColor: color, borderColor: color }]}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

export function CategoryScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<RouteProp<RootStackParamList, 'Category'>>();
  const category = getCategoryById(params.categoryId);

  const [type, setType] = useState<ComicType | undefined>(params.type);
  const [source, setSource] = useState<SourceFilter>('all');
  const visibleSources = useVisibleSources();
  const categorySources = useMemo(
    () => visibleSources && sourcesForCategory(category, visibleSources),
    [category, visibleSources]
  );
  const [items, setItems] = useState<MangaCardItem[]>([]);
  const cards = useCardMarks(items);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState<LoadMode | null>('initial');
  const [error, setError] = useState<string | null>(null);

  // Changing a filter aborts the previous request, so late results never replace newer ones.
  const requestRef = useRef<AbortController | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const load = useCallback(
    async (targetPage: number, mode: LoadMode) => {
      if (!categorySources) return;
      requestRef.current?.abort();
      const request = new AbortController();
      requestRef.current = request;
      setLoading(mode);
      setError(null);
      const previous = mode === 'more' ? itemsRef.current : [];
      const showItems = (loaded: MangaCardItem[]) =>
        setItems(appendSeriesCards(previous, loaded));
      try {
        const result = await fetchCategoryCatalog(
          {
            category,
            type,
            sources: source === 'all' ? categorySources : [source],
            page: targetPage,
          },
          request.signal,
          // A refresh keeps the current list until everything has arrived, so it never shrinks.
          mode === 'refresh'
            ? undefined
            : (partial) => {
                if (request.signal.aborted) return;
                showItems(partial);
                setLoading('more');
              }
        );
        if (request.signal.aborted) return;
        showItems(result.items);
        setPage(targetPage);
        setHasNextPage(result.hasNextPage);
      } catch (err) {
        if (request.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'โหลดข้อมูลไม่สำเร็จ');
      }
      setLoading(null);
    },
    [category, type, source, categorySources]
  );

  useEffect(() => {
    setItems([]);
    void load(1, 'initial');
    return () => requestRef.current?.abort();
  }, [load]);

  const handlePressCard = useCallback(
    (item: MangaCardItem) => {
      navigation.navigate('MangaDetail', {
        seriesUrl: item.url,
        initialTitle: item.title,
        initialCover: item.coverUrl,
        initialLinks: item.linkedSources,
        chosenSources: source === 'all' ? undefined : [source],
      });
    },
    [navigation, source]
  );

  const title = category?.label ?? COMIC_TYPES.find((t) => t.id === type)?.label ?? 'ทุกประเภท';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() => navigation.goBack()}
          hitSlop={8}
          accessibilityLabel="ย้อนกลับ"
          style={styles.backBtn}
        >
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
      </View>

      <View style={styles.filters}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          <Chip label="ทุกประเภท" active={!type} onPress={() => setType(undefined)} />
          {COMIC_TYPES.map((t) => (
            <Chip
              key={t.id}
              label={t.label}
              active={type === t.id}
              onPress={() => setType(t.id)}
            />
          ))}
        </ScrollView>
        {categorySources && categorySources.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            <Chip label="ทุกเว็บ" active={source === 'all'} onPress={() => setSource('all')} />
            {categorySources.map((id) => {
              const src = getSourceById(id);
              return (
                <Chip
                  key={id}
                  label={src.shortName}
                  color={src.badgeColor}
                  active={source === id}
                  onPress={() => setSource(id)}
                />
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      {loading === 'initial' ? (
        <LoadingView message="กำลังโหลดหมวดหมู่..." />
      ) : error && items.length === 0 ? (
        <ErrorView message={error} onRetry={() => void load(1, 'initial')} />
      ) : (
        <CardGrid
          items={cards}
          onPressItem={handlePressCard}
          onLongPressItem={hideCard}
          bottomInset={insets.bottom}
          refreshControl={
            <RefreshControl
              refreshing={loading === 'refresh'}
              onRefresh={() => void load(1, 'refresh')}
              tintColor={COLORS.accent}
              colors={[COLORS.accent]}
              progressBackgroundColor={COLORS.surface}
            />
          }
          onEndReached={() => {
            if (!loading && !error && hasNextPage) void load(page + 1, 'more');
          }}
          ListEmptyComponent={
            <EmptyView
              icon="albums-outline"
              title="ไม่พบเรื่องในหมวดนี้"
              subtitle="ลองเปลี่ยนประเภทหรือเว็บ"
            />
          }
          ListFooterComponent={
            loading === 'more' ? (
              <ActivityIndicator color={COLORS.accent} style={styles.footer} />
            ) : error ? (
              <Pressable onPress={() => void load(page + 1, 'more')} style={styles.footer}>
                <Text style={styles.retryText}>โหลดต่อไม่สำเร็จ แตะเพื่อลองใหม่</Text>
              </Pressable>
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  backBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
  },
  filters: {
    gap: 8,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  chipRow: {
    paddingHorizontal: 14,
    gap: 8,
  },
  chip: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 999,
  },
  chipText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  chipTextActive: {
    color: COLORS.bg,
  },
  footer: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  retryText: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: '700',
  },
});
