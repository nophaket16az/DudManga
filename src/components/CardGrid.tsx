import React, { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { FlashList, type FlashListProps } from '@shopify/flash-list';
import type { MangaCardItem } from '../services/types';
import { MangaCard } from './MangaCard';

interface CardGridProps
  extends Pick<
    FlashListProps<MangaCardItem>,
    | 'refreshControl'
    | 'onEndReached'
    | 'ListHeaderComponent'
    | 'ListFooterComponent'
    | 'ListEmptyComponent'
  > {
  items: MangaCardItem[];
  onPressItem: (item: MangaCardItem) => void;
  onLongPressItem?: (item: MangaCardItem) => void;
  /** Extra space under the last row, for screens without a tab bar. */
  bottomInset?: number;
}

const keyExtractor = (item: MangaCardItem) => item.id;

// Sites answer one after another and their cards are sorted in between the ones already shown.
// Holding on to the first visible card would then push a reader at the top down the list.
const KEEP_SCROLL_OFFSET = { disabled: true };

/** Two-column grid of manga cards. Cards that leave the screen are reused for the next ones. */
export function CardGrid({
  items,
  onPressItem,
  onLongPressItem,
  bottomInset = 0,
  ...listProps
}: CardGridProps) {
  const renderItem = useCallback(
    ({ item }: { item: MangaCardItem }) => (
      <View style={styles.cell}>
        <MangaCard item={item} onPressItem={onPressItem} onLongPressItem={onLongPressItem} />
      </View>
    ),
    [onPressItem, onLongPressItem]
  );

  return (
    <FlashList
      {...listProps}
      data={items}
      keyExtractor={keyExtractor}
      numColumns={2}
      renderItem={renderItem}
      onEndReachedThreshold={0.5}
      maintainVisibleContentPosition={KEEP_SCROLL_OFFSET}
      contentContainerStyle={[styles.content, { paddingBottom: 24 + bottomInset }]}
    />
  );
}

const styles = StyleSheet.create({
  // Each cell brings half of the gap between the columns, so 7 + 5 leaves 12 at the screen edges.
  content: {
    flexGrow: 1,
    paddingTop: 12,
    paddingHorizontal: 7,
  },
  cell: {
    flex: 1,
    paddingHorizontal: 5,
    marginBottom: 10,
  },
});
