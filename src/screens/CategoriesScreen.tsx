import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { COLORS, getTypeBadgeColor } from '../theme';
import { useVisibleSources } from '../components/useVisibleSources';
import { CATEGORIES, COMIC_TYPES, sourcesForCategory } from '../services/categories';
import type { RootStackParamList } from '../navigation/types';

export function CategoriesScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const visibleSources = useVisibleSources() ?? undefined;
  const categories = CATEGORIES.filter((c) => sourcesForCategory(c, visibleSources).length > 0);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <Text style={styles.title}>หมวดหมู่</Text>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.sectionTitle}>ตามประเทศ</Text>
        <View style={styles.grid}>
          {COMIC_TYPES.map((type) => (
            <Pressable
              key={type.id}
              onPress={() => navigation.navigate('Category', { type: type.id })}
              style={({ pressed }) => [
                styles.typeTile,
                { backgroundColor: getTypeBadgeColor(type.id) },
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.typeText}>{type.label}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>ตามแนวเรื่อง</Text>
        <View style={styles.grid}>
          {categories.map((cat) => (
            <Pressable
              key={cat.id}
              onPress={() => navigation.navigate('Category', { categoryId: cat.id })}
              style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
            >
              <Text style={styles.tileText}>{cat.label}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  title: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 10,
  },
  content: {
    paddingHorizontal: 14,
    paddingBottom: 24,
  },
  sectionTitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 8,
    marginBottom: 10,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 12,
  },
  typeTile: {
    flexGrow: 1,
    flexBasis: '30%',
    minHeight: 56,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  typeText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    textAlign: 'center',
  },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  tileText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
});
