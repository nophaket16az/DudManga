import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { showTitleAgain, useHiddenTitles } from '../components/useHiddenTitles';
import {
  applySyncHidden,
  applyVisibleSources,
  useSyncHidden,
  useVisibleSources,
} from '../components/useVisibleSources';
import {
  HAS_PERFORMANCE_MODE,
  isPerformanceModeOn,
  setPerformanceMode,
} from '../services/performanceMode';
import { ALL_SOURCE_IDS, SOURCES, type SourceId } from '../services/sources';
import { saveSyncHiddenSources, saveVisibleSources } from '../services/storage';
import type { RootStackParamList } from '../navigation/types';

const PICTURE_MODES = [
  { performance: false, name: 'แบบเดิม', detail: 'ใช้ได้กับทุกเครื่อง' },
  {
    performance: true,
    name: 'Performance',
    detail: 'สำหรับเครื่องไม่แรง ตัดรูปยาวเป็นชิ้นสั้นแล้วต่อกัน และเตรียมรูปไว้ก่อนเลื่อนถึง',
  },
];

function PictureModePicker() {
  const [performance, setPerformance] = useState<boolean | null>(null);

  useEffect(() => {
    isPerformanceModeOn().then(setPerformance, () => setPerformance(false));
  }, []);

  const choose = (next: boolean) => {
    if (next === performance) return;
    setPerformance(next);
    setPerformanceMode(next).catch(() => setPerformance(!next));
  };

  return (
    <>
      <View style={[styles.sectionHeader, styles.nextSection]}>
        <Text style={styles.sectionTitle}>การแสดงรูป</Text>
      </View>
      <View style={styles.card}>
        {PICTURE_MODES.map((mode, index) => {
          const on = mode.performance === performance;
          return (
            <Pressable
              key={mode.name}
              onPress={() => choose(mode.performance)}
              accessibilityRole="radio"
              accessibilityLabel={mode.name}
              accessibilityState={{ checked: on }}
              style={({ pressed }) => [
                styles.row,
                index > 0 && styles.rowBorder,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.modeText}>
                <Text style={styles.modeName}>{mode.name}</Text>
                <Text style={styles.modeDetail}>{mode.detail}</Text>
              </View>
              <Ionicons
                name={on ? 'radio-button-on' : 'radio-button-off'}
                size={22}
                color={on ? COLORS.accent : COLORS.textMuted}
              />
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.hint}>
        ถ้าเปิด Performance แล้วรูปแสดงผิดปกติ ให้เปลี่ยนกลับเป็นแบบเดิม
      </Text>
    </>
  );
}

export function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const hiddenTitles = useHiddenTitles();
  const saved = useVisibleSources();
  const syncHidden = useSyncHidden() ?? false;
  const [draft, setDraft] = useState<SourceId[] | null>(null);
  const visible = draft ?? saved ?? [];

  // The other screens load again once, on leaving, instead of after every switch.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(
    () => () => {
      if (draftRef.current) applyVisibleSources(draftRef.current);
    },
    []
  );

  const change = (next: SourceId[]) => {
    setDraft(next);
    void saveVisibleSources(next);
  };
  const toggle = (id: SourceId) =>
    change(ALL_SOURCE_IDS.filter((s) => (s === id ? !visible.includes(s) : visible.includes(s))));

  const toggleSyncHidden = () => {
    applySyncHidden(!syncHidden);
    void saveSyncHiddenSources(!syncHidden);
  };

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
        <Text style={styles.title}>ตั้งค่า</Text>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>
            เว็บที่แสดง ({visible.length}/{SOURCES.length})
          </Text>
          {visible.length < SOURCES.length ? (
            <Pressable onPress={() => change([...ALL_SOURCE_IDS])} hitSlop={10}>
              <Text style={styles.showAll}>เปิดทั้งหมด</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.card}>
          {SOURCES.map((src, index) => {
            const on = visible.includes(src.id);
            const last = on && visible.length === 1;
            return (
              <Pressable
                key={src.id}
                onPress={() => toggle(src.id)}
                disabled={last}
                accessibilityRole="switch"
                accessibilityLabel={src.name}
                accessibilityState={{ checked: on, disabled: last }}
                style={({ pressed }) => [
                  styles.row,
                  index > 0 && styles.rowBorder,
                  pressed && styles.pressed,
                ]}
              >
                <View style={[styles.dot, { backgroundColor: src.badgeColor }]} />
                <Text style={[styles.name, !on && styles.nameOff]}>{src.name}</Text>
                {/* The whole row is the button, so the switch only shows the state. */}
                <View pointerEvents="none" style={last && styles.disabled}>
                  <Switch
                    value={on}
                    thumbColor={COLORS.text}
                    trackColor={{ false: COLORS.border, true: COLORS.accentDark }}
                  />
                </View>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.hint}>
          เว็บที่ปิดจะไม่แสดงและไม่โหลดในหน้าอัปเดตล่าสุด หมวดหมู่ และค้นหา ต้องเปิดไว้อย่างน้อย 1
          เว็บ
        </Text>

        <View style={[styles.card, styles.syncCard]}>
          <Pressable
            onPress={toggleSyncHidden}
            accessibilityRole="switch"
            accessibilityLabel="ซิงค์ตอนกับเว็บที่ปิดไว้"
            accessibilityState={{ checked: syncHidden }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <View style={styles.modeText}>
              <Text style={styles.modeName}>ซิงค์ตอนกับเว็บที่ปิดไว้</Text>
              <Text style={styles.modeDetail}>
                {syncHidden
                  ? 'เปิดเรื่องแล้วยังเห็นตอนจากทุกเว็บ และบุ๊กมาร์กยังเช็กตอนใหม่จากทุกเว็บ'
                  : 'เปิดเรื่องแล้วเห็นตอนจากเว็บที่เปิดไว้เท่านั้น โหลดน้อยกว่า'}
              </Text>
            </View>
            <View pointerEvents="none">
              <Switch
                value={syncHidden}
                thumbColor={COLORS.text}
                trackColor={{ false: COLORS.border, true: COLORS.accentDark }}
              />
            </View>
          </Pressable>
        </View>

        <Text style={styles.hint}>
          บุ๊กมาร์กและประวัติการอ่านยังอยู่ครบ เรื่องที่บันทึกไว้จากเว็บที่ปิดก็ยังเปิดอ่านได้
        </Text>

        {HAS_PERFORMANCE_MODE ? <PictureModePicker /> : null}

        <View style={[styles.sectionHeader, styles.nextSection]}>
          <Text style={styles.sectionTitle}>แบล็กลิสต์ ({hiddenTitles.length} เรื่อง)</Text>
        </View>

        {hiddenTitles.length > 0 ? (
          <View style={styles.card}>
            {hiddenTitles.map((item, index) => (
              <View key={item.seriesUrl} style={[styles.row, index > 0 && styles.rowBorder]}>
                <Image
                  source={item.coverUrl ? { uri: item.coverUrl } : undefined}
                  style={styles.cover}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
                <Text style={styles.name} numberOfLines={2}>
                  {item.title}
                </Text>
                <Pressable
                  onPress={() => showTitleAgain(item)}
                  hitSlop={8}
                  accessibilityLabel={`เลิกซ่อน ${item.title}`}
                  style={({ pressed }) => [styles.unhideBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.unhideText}>เลิกซ่อน</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        <Text style={styles.hint}>
          กดค้างที่การ์ดของเรื่องที่ไม่อยากเห็นเพื่อซ่อน เรื่องนั้นจะไม่ขึ้นในหน้าอัปเดตล่าสุด
          หมวดหมู่ และค้นหา ส่วนในชั้นหนังสือยังอยู่เหมือนเดิม
        </Text>
      </ScrollView>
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
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
  },
  content: {
    paddingHorizontal: 14,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  sectionTitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  showAll: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 50,
  },
  rowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  name: {
    flex: 1,
    color: COLORS.text,
    fontSize: 14.5,
    fontWeight: '700',
  },
  nameOff: {
    color: COLORS.textMuted,
  },
  modeText: {
    flex: 1,
    paddingVertical: 11,
    gap: 3,
  },
  modeName: {
    color: COLORS.text,
    fontSize: 14.5,
    fontWeight: '700',
  },
  modeDetail: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  syncCard: {
    marginTop: 12,
  },
  nextSection: {
    marginTop: 18,
  },
  cover: {
    width: 38,
    height: 53,
    borderRadius: 6,
    marginVertical: 8,
    backgroundColor: COLORS.surfaceElevated,
  },
  unhideBtn: {
    backgroundColor: COLORS.accentSoft,
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  unhideText: {
    color: COLORS.accent,
    fontSize: 12.5,
    fontWeight: '700',
  },
  hint: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 19,
    marginTop: 12,
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.8,
  },
});
