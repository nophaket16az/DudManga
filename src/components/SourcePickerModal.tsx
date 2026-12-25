import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { getSourceById, MIN_MERGED_SOURCES, type SourceId } from '../services/sources';

interface Props {
  visible: boolean;
  sources: SourceId[];
  selected: SourceId[];
  onClose: () => void;
  onSave: (sources: SourceId[]) => void;
}

/** Lets the reader choose which sites the combined home list loads. */
export function SourcePickerModal({ visible, sources, selected, onClose, onSave }: Props) {
  const [draft, setDraft] = useState<SourceId[]>(selected);

  useEffect(() => {
    if (visible) setDraft(selected);
  }, [visible, selected]);

  const canSave = draft.length >= MIN_MERGED_SOURCES;
  const toggle = (id: SourceId) =>
    setDraft((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="ปิด" />
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>เลือกเว็บที่จะรวม</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="ปิดหน้าต่าง">
              <Ionicons name="close" size={22} color={COLORS.textSecondary} />
            </Pressable>
          </View>
          <Text style={styles.hint}>ยิ่งเลือกน้อย ยิ่งโหลดเร็วและใช้เน็ตน้อยลง</Text>

          <ScrollView style={styles.list}>
            {sources.map(getSourceById).map((src) => {
              const checked = draft.includes(src.id);
              return (
                <Pressable
                  key={src.id}
                  onPress={() => toggle(src.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  style={({ pressed }) => [styles.option, pressed && styles.pressed]}
                >
                  <View style={[styles.dot, { backgroundColor: src.badgeColor }]} />
                  <Text style={[styles.optionText, !checked && styles.optionTextOff]}>
                    {src.name}
                  </Text>
                  <Ionicons
                    name={checked ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={checked ? COLORS.accent : COLORS.textMuted}
                  />
                </Pressable>
              );
            })}
          </ScrollView>

          <Pressable
            onPress={() => onSave(draft)}
            disabled={!canSave}
            style={({ pressed }) => [
              styles.saveBtn,
              !canSave && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.saveText}>
              {canSave
                ? `รวม ${draft.length} เว็บนี้`
                : `เลือกอย่างน้อย ${MIN_MERGED_SOURCES} เว็บ`}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '100%',
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '800',
  },
  hint: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    marginTop: 4,
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
    marginVertical: 10,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  optionText: {
    flex: 1,
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  optionTextOff: {
    color: COLORS.textMuted,
  },
  saveBtn: {
    backgroundColor: COLORS.accent,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: {
    color: COLORS.bg,
    fontSize: 13.5,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.8,
  },
});
