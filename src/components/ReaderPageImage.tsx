import React, { memo, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image, type ImageLoadEventData } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { getPageSize, rememberPageSize } from '../services/pageSizes';
import { isGiantStrip } from '../services/readerLayout';

interface ReaderPageImageProps {
  uri: string;
  headers: Record<string, string>;
  index: number;
  total: number;
  width: number;
  height: number;
  onToggleHud: () => void;
  onSizeLearned: () => void;
}

function ReaderPageImageBase({
  uri,
  headers,
  index,
  total,
  width,
  height,
  onToggleHud,
  onSizeLearned,
}: ReaderPageImageProps) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [retryKey, setRetryKey] = useState(0);
  // 16-bit colour halves what Android sends to the graphics chip, which is what stalls scrolling on
  // giant strips. Fixed at mount, because changing it would reload the picture.
  const [decodeFormat] = useState<'rgb' | 'argb'>(() =>
    isGiantStrip(getPageSize(uri)) ? 'rgb' : 'argb'
  );
  const source = useMemo(() => ({ uri, headers }), [uri, headers]);

  const handleLoad = (event: ImageLoadEventData) => {
    const srcW = event.source?.width ?? 0;
    const srcH = event.source?.height ?? 0;
    // Only needed when the size could not be read before the image loaded.
    if (srcW > 0 && srcH > 0 && !getPageSize(uri)) {
      rememberPageSize(uri, { width: srcW, height: srcH });
      onSizeLearned();
    }
    setStatus('loaded');
  };

  const handleRetry = () => {
    setStatus('loading');
    setRetryKey((k) => k + 1);
  };

  if (status === 'error') {
    return (
      <Pressable onPress={handleRetry} style={[styles.errorBox, { width, height }]}>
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
        source={source}
        style={{ width, height }}
        contentFit="fill"
        cachePolicy="memory-disk"
        recyclingKey={uri}
        allowDownscaling
        decodeFormat={decodeFormat}
        transition={0}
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
    // Strips can be ten screens tall, so keep the message near the top edge.
    paddingTop: 160,
    gap: 8,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
  },
  errorBox: {
    backgroundColor: '#141821',
    alignItems: 'center',
    paddingTop: 160,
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
