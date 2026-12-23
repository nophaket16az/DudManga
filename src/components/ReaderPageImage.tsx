import React, { memo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image, type ImageLoadEventData } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { REQUEST_HEADERS } from '../services/gomanga';

interface ReaderPageImageProps {
  uri: string;
  index: number;
  total: number;
  width: number;
  onToggleHud: () => void;
}

function ReaderPageImageBase({
  uri,
  index,
  total,
  width,
  onToggleHud,
}: ReaderPageImageProps) {
  const [aspectRatio, setAspectRatio] = useState<number>(0.65);
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [retryKey, setRetryKey] = useState(0);

  const height = Math.max(120, Math.round(width / aspectRatio));

  const handleLoad = (event: ImageLoadEventData) => {
    const srcW = event.source?.width ?? 0;
    const srcH = event.source?.height ?? 0;
    if (srcW > 0 && srcH > 0) {
      setAspectRatio(srcW / srcH);
    }
    setStatus('loaded');
  };

  const handleRetry = () => {
    setStatus('loading');
    setRetryKey((k) => k + 1);
  };

  if (status === 'error') {
    return (
      <Pressable
        onPress={handleRetry}
        style={[styles.errorBox, { width }]}
      >
        <Ionicons name="alert-circle-outline" size={26} color={COLORS.warning} />
        <Text style={styles.errorText}>
          โหลดภาพหน้า {index + 1} ไม่สำเร็จ — แตะเพื่อลองใหม่
        </Text>
      </Pressable>
    );
  }

  return (
    <Pressable onPress={onToggleHud} style={{ width, height, backgroundColor: '#000000' }}>
      <Image
        key={`${uri}#${retryKey}`}
        source={{
          uri,
          headers: {
            Referer: REQUEST_HEADERS.Referer,
            'User-Agent': REQUEST_HEADERS['User-Agent'],
          },
        }}
        style={{ width, height }}
        contentFit="fill"
        cachePolicy="memory-disk"
        transition={100}
        onLoad={handleLoad}
        onError={() => setStatus('error')}
      />
      {status === 'loading' ? (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <ActivityIndicator size="small" color={COLORS.accent} />
          <Text style={styles.loadingText}>
            กำลังโหลดหน้า {index + 1} / {total}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export const ReaderPageImage = memo(ReaderPageImageBase);

const styles = StyleSheet.create({
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#10131A',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
  },
  errorBox: {
    height: 180,
    backgroundColor: '#141821',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  errorText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
});
