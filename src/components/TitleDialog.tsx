import React, { useRef, useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';

interface TitleQuestion {
  title: string;
  coverUrl: string;
  icon: keyof typeof Ionicons.glyphMap;
  question: string;
  body: string;
  note: string;
  confirmLabel: string;
  onConfirm: () => void;
}

let current: TitleQuestion | null = null;
const listeners = new Set<() => void>();

function show(next: TitleQuestion | null): void {
  current = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Asks about one title, with its cover, before something is taken away. */
export function askAboutTitle(question: TitleQuestion): void {
  show(question);
}

const cancel = () => show(null);

function confirm(): void {
  const question = current;
  show(null);
  question?.onConfirm();
}

/** Shown once in the app, for `askAboutTitle` on every screen. */
export function TitleDialog() {
  const asked = useSyncExternalStore(subscribe, () => current);
  // Kept while the dialog fades out, so it does not turn empty first.
  const lastRef = useRef(asked);
  if (asked) lastRef.current = asked;
  const item = lastRef.current;

  return (
    <Modal
      visible={asked !== null}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      onRequestClose={cancel}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={cancel} accessibilityLabel="ปิด" />
        <View style={styles.card} accessibilityViewIsModal>
          <View style={styles.coverWrap}>
            <Image
              source={item?.coverUrl ? { uri: item.coverUrl } : undefined}
              style={styles.cover}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
            <View style={styles.iconBadge}>
              <Ionicons name={item?.icon} size={18} color={COLORS.text} />
            </View>
          </View>

          <Text style={styles.heading}>{item?.question}</Text>
          <Text style={styles.name} numberOfLines={2}>
            {item?.title}
          </Text>
          <Text style={styles.body}>{item?.body}</Text>

          <View style={styles.actions}>
            <Pressable
              onPress={cancel}
              accessibilityRole="button"
              style={({ pressed }) => [styles.button, styles.cancelBtn, pressed && styles.pressed]}
            >
              <Text style={styles.cancelText}>ยกเลิก</Text>
            </Pressable>
            <Pressable
              onPress={confirm}
              accessibilityRole="button"
              style={({ pressed }) => [styles.button, styles.confirmBtn, pressed && styles.pressed]}
            >
              <Text style={styles.confirmText}>{item?.confirmLabel}</Text>
            </Pressable>
          </View>

          <Text style={styles.note}>{item?.note}</Text>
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
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
  },
  coverWrap: {
    marginBottom: 20,
  },
  cover: {
    width: 104,
    height: 144,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceElevated,
  },
  iconBadge: {
    position: 'absolute',
    right: -12,
    bottom: -12,
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 3,
    borderColor: COLORS.surface,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heading: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
  },
  name: {
    color: COLORS.accent,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 6,
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 8,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  button: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtn: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  confirmBtn: {
    backgroundColor: COLORS.danger,
  },
  cancelText: {
    color: COLORS.text,
    fontSize: 14.5,
    fontWeight: '700',
  },
  confirmText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
  },
  note: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 14,
  },
  pressed: {
    opacity: 0.8,
  },
});
