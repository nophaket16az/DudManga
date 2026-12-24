import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../version';
import {
  checkForAppUpdate,
  DEFAULT_UPDATE_URL,
  downloadAndInstallApk,
  getUpdateUrl,
  RELEASE_PAGE_URL,
  setUpdateUrl,
  type DownloadProgress,
  type UpdateInfo,
} from '../services/updater';

interface UpdateModalProps {
  visible: boolean;
  initialInfo: UpdateInfo | null;
  onClose: () => void;
  onUpdateFound: (info: UpdateInfo | null) => void;
}

function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateModal({
  visible,
  initialInfo,
  onClose,
  onUpdateFound,
}: UpdateModalProps) {
  const [urlInput, setUrlInput] = useState('');
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [info, setInfo] = useState<UpdateInfo | null>(initialInfo);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    setInfo(initialInfo);
  }, [initialInfo]);

  useEffect(() => {
    if (visible) {
      setError(null);
      setStatusMsg(null);
      void getUpdateUrl().then((saved) => {
        if (saved) setUrlInput(saved);
      });
    }
  }, [visible]);

  const handleSaveAndCheck = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setError('กรุณาใส่ URL ของ version.json หรือ GitHub Releases API');
      return;
    }
    setChecking(true);
    setError(null);
    setStatusMsg(null);
    try {
      await setUpdateUrl(trimmed);
      const result = await checkForAppUpdate(trimmed);
      setInfo(result);
      onUpdateFound(result.isNewer ? result : null);
      if (!result.isNewer) {
        setStatusMsg(`คุณใช้เวอร์ชันล่าสุดแล้ว (v${APP_VERSION_NAME})`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เช็กอัปเดตไม่สำเร็จ');
    } finally {
      setChecking(false);
    }
  };

  const handleDownload = async () => {
    if (Platform.OS !== 'android') {
      try {
        await Linking.openURL(RELEASE_PAGE_URL);
      } catch {
        setError('เปิดหน้าดาวน์โหลดไม่สำเร็จ');
      }
      return;
    }
    if (!info?.apkUrl) {
      setError('ไม่พบลิงก์ดาวน์โหลด APK ในข้อมูลอัปเดต');
      return;
    }
    setDownloading(true);
    setError(null);
    setProgress({ progress: 0, downloadedBytes: 0, totalBytes: 0 });
    try {
      await downloadAndInstallApk(info.apkUrl, setProgress);
      setStatusMsg('เปิดหน้าติดตั้งแล้ว กรุณากดยืนยันอัปเดตบนมือถือ');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ดาวน์โหลด/ติดตั้งไม่สำเร็จ');
    } finally {
      setDownloading(false);
    }
  };

  const pct = progress ? Math.round(progress.progress * 100) : 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!downloading) onClose();
      }}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Ionicons name="cloud-download-outline" size={20} color={COLORS.accent} />
              <Text style={styles.title}>อัปเดตแอป DudManga</Text>
            </View>
            <Pressable
              disabled={downloading}
              onPress={onClose}
              hitSlop={8}
            >
              <Ionicons name="close" size={22} color={COLORS.textSecondary} />
            </Pressable>
          </View>

          <Text style={styles.currentVersion}>
            เวอร์ชันปัจจุบัน: v{APP_VERSION_NAME} (build {APP_VERSION_CODE})
          </Text>

          <Text style={styles.label}>URL เช็กอัปเดต (version.json หรือ GitHub Releases API)</Text>
          <TextInput
            value={urlInput}
            onChangeText={setUrlInput}
            placeholder={DEFAULT_UPDATE_URL}
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
          />

          <Pressable
            disabled={checking || downloading}
            onPress={() => void handleSaveAndCheck()}
            style={({ pressed }) => [
              styles.checkBtn,
              (checking || downloading) && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            {checking ? (
              <ActivityIndicator size="small" color={COLORS.bg} />
            ) : (
              <Text style={styles.checkBtnText}>บันทึก &amp; เช็กอัปเดต</Text>
            )}
          </Pressable>

          {info?.isNewer ? (
            <View style={styles.updateBox}>
              <Text style={styles.updateTitle}>
                พบเวอร์ชันใหม่ v{info.versionName}
                {info.versionCode > 0 ? ` (build ${info.versionCode})` : ''}
              </Text>
              {info.changelog ? (
                <ScrollView style={styles.changelogBox}>
                  <Text style={styles.changelog}>{info.changelog}</Text>
                </ScrollView>
              ) : null}

              {downloading && progress ? (
                <View style={styles.progressWrap}>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${pct}%` }]} />
                  </View>
                  <Text style={styles.progressText}>
                    {pct}%
                    {progress.totalBytes > 0
                      ? ` (${formatMB(progress.downloadedBytes)} / ${formatMB(progress.totalBytes)})`
                      : ''}
                  </Text>
                </View>
              ) : (
                <Pressable
                  onPress={() => void handleDownload()}
                  style={({ pressed }) => [styles.installBtn, pressed && styles.pressed]}
                >
                  <Ionicons name="download-outline" size={17} color={COLORS.bg} />
                  <Text style={styles.installBtnText}>
                    {Platform.OS === 'android' ? 'ดาวน์โหลดและติดตั้ง' : 'เปิดหน้าดาวน์โหลด'}
                  </Text>
                </Pressable>
              )}
            </View>
          ) : null}

          {statusMsg ? <Text style={styles.statusText}>{statusMsg}</Text> : null}
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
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
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '800',
  },
  currentVersion: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
  },
  label: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 4,
  },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
    color: COLORS.text,
    fontSize: 13,
  },
  checkBtn: {
    backgroundColor: COLORS.accent,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkBtnText: {
    color: COLORS.bg,
    fontSize: 13.5,
    fontWeight: '800',
  },
  updateBox: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: 12,
    padding: 12,
    gap: 8,
    marginTop: 4,
  },
  updateTitle: {
    color: COLORS.accent,
    fontSize: 14,
    fontWeight: '800',
  },
  // Long notes scroll, so the install button stays on the screen.
  changelogBox: {
    maxHeight: 220,
  },
  changelog: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  progressWrap: {
    gap: 6,
  },
  progressTrack: {
    height: 8,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.accent,
  },
  progressText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  installBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.accent,
    height: 42,
    borderRadius: 10,
  },
  installBtnText: {
    color: COLORS.bg,
    fontSize: 13.5,
    fontWeight: '800',
  },
  statusText: {
    color: COLORS.accent,
    fontSize: 12.5,
    textAlign: 'center',
  },
  errorText: {
    color: COLORS.danger,
    fontSize: 12.5,
    textAlign: 'center',
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.8,
  },
});
