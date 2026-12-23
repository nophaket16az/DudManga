import React, { memo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image, type ImageLoadEventData } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { USER_AGENT } from '../services/gomanga';
import { detectSourceFromUrl } from '../services/sources';

const aspectRatioCache = new Map<string, number>();

interface ReaderPageImageProps {
  uri: string;
  refererBaseUrl?: string;
  index: number;
  total: number;
  width: number;
  onToggleHud: () => void;
}

function ReaderPageImageBase({
  uri,
  refererBaseUrl,
  index,
  total,
  width,
  onToggleHud,
}: ReaderPageImageProps) {
  const cachedRatio = aspectRatioCache.get(uri);
  const [aspectRatio, setAspectRatio] = useState<number>(cachedRatio ?? 0.65);
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(
    cachedRatio ? 'loaded' : 'loading'
  );
  const [retryKey, setRetryKey] = useState(0);

  const height = Math.max(120, Math.round(width / aspectRatio));
  const referer = refererBaseUrl
    ? `${refererBaseUrl.replace(/\/+$/, '')}/`
    : `${detectSourceFromUrl(uri).baseUrl}/`;

  const handleLoad = (event: ImageLoadEventData) => {
    const srcW = event.source?.width ?? 0;
    const srcH = event.source?.height ?? 0;
    if (srcW > 0 && srcH > 0) {
      const ratio = srcW / srcH;
      aspectRatioCache.set(uri, ratio);
      if (Math.abs(ratio - aspectRatio) > 0.01) {
        setAspectRatio(ratio);
      }
    }
    setStatus('loaded');
  };

  const handleRetry = () => {
    setStatus('loading');
    setRetryKey((k) => k + 1);
  };

  if (status === 'error') {
    return (
      <Pressable onPress={handleRetry} style={[styles.errorBox, { width }]}>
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
            Referer: referer,
            'User-Agent': USER_AGENT,
          },
        }}
        style={{ width, height }}
        contentFit="fill"
        cachePolicy="memory-disk"
        recyclingKey={uri}
        allowDownscaling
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
