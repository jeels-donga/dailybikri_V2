import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { useTheme } from '../context/ThemeContext';
import { useTranslation } from '../context/LanguageContext';
import {
  AttachmentParentType,
  AttachmentRecord,
  MAX_ATTACHMENTS_PER_RECORD,
  PendingAttachment,
  base64ToUint8Array,
  deleteAttachment,
  fetchAttachmentFile,
  formatAttachmentSize,
  listAttachments,
  pickAttachmentFile,
  uploadAttachment,
} from '../utils/attachments';
import { SkeletonBone } from './Skeleton';

export interface AttachmentManagerProps {
  parentType: AttachmentParentType;
  parentId?: string;
  pending: PendingAttachment[];
  onPendingChange: (next: PendingAttachment[]) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

/**
 * Bill / receipt attachments for a purchase or an expense. Files upload right away
 * for a saved record, and are queued while the record is still being created.
 */
export default function AttachmentManager({
  parentType,
  parentId = '',
  pending,
  onPendingChange,
  onShowToast,
}: AttachmentManagerProps) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const [serverItems, setServerItems] = useState<AttachmentRecord[]>([]);
  const [uploadingItems, setUploadingItems] = useState<Array<AttachmentRecord & { tempId: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<AttachmentRecord | null>(null);

  const isSaved = Boolean(parentId);
  const queued = Array.isArray(pending) ? pending : [];
  const total = serverItems.length + queued.length + uploadingItems.length;
  const atLimit = total >= MAX_ATTACHMENTS_PER_RECORD;

  useEffect(() => {
    let cancelled = false;
    if (!isSaved) {
      setServerItems([]);
      return () => {
        cancelled = true;
      };
    }
    setLoading(true);
    listAttachments({ parentType, parentId })
      .then((items) => {
        if (!cancelled) setServerItems(items);
      })
      .catch((err: Error) => {
        if (!cancelled) onShowToast('error', err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parentType, parentId]);

  const reload = async () => {
    if (!isSaved) return;
    try {
      setServerItems(await listAttachments({ parentType, parentId }));
    } catch (err) {
      onShowToast('error', (err as Error).message);
    }
  };

  const handlePick = async () => {
    if (atLimit) {
      onShowToast('error', t('You can attach at most {{count}} bill documents.', { count: MAX_ATTACHMENTS_PER_RECORD }));
      return;
    }
    setBusy(true);
    try {
      const item = await pickAttachmentFile();
      if (!item) return;
      if (!isSaved) {
        onPendingChange([...queued, item]);
        return;
      }

      // Saved record: show the bill at once, then upload in the background.
      const tempId = `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      setUploadingItems((prev) => [...prev, { ...item, tempId }]);
      uploadAttachment({ parentType, parentId, item })
        .then((saved) => {
          if (saved) setServerItems((prev) => [...prev, saved]);
          onShowToast('success', t('Bill attached.'));
        })
        .catch((err: Error) => {
          onShowToast('error', err?.message || t('Could not upload this attachment.'));
        })
        .finally(() => {
          setUploadingItems((prev) => prev.filter((entry) => entry.tempId !== tempId));
        });
    } catch (err) {
      onShowToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (item: AttachmentRecord & { queued?: boolean; source?: AttachmentRecord }) => {
    if (!item.id) {
      // Unsaved bill: drop it at once. Nothing reached the server yet.
      onPendingChange(queued.filter((entry) => entry !== (item.source || item)));
      return;
    }
    setBusy(true);
    try {
      await deleteAttachment(item.id);
      await reload();
      onShowToast('success', t('Attachment removed.'));
    } catch (err) {
      onShowToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleOpen = async (item: AttachmentRecord) => {
    try {
      const full =
        item.url || item.uri || item.dataUrl ? item : await fetchAttachmentFile(String(item.id));
      const mediaUri = String(full.url || full.uri || full.dataUrl || '');
      if (!mediaUri) throw new Error(t('This attachment could not be opened.'));
      if (String(full.mimeType || '').startsWith('image/')) {
        setPreview(full);
        return;
      }
      if (Platform.OS === 'web') {
        if (full.url && typeof window !== 'undefined') {
          window.open(full.url, '_blank', 'noopener,noreferrer');
          return;
        }
        setPreview(full);
        return;
      }
      const fileName = String(full.fileName || 'bill-document.pdf');
      const target = new File(Paths.cache, fileName);
      if (full.url) {
        await File.downloadFileAsync(full.url, target, { idempotent: true });
      } else if (full.uri) {
        const src = new File(full.uri);
        await src.copy(target);
      } else {
        target.write(base64ToUint8Array(mediaUri.split(',')[1] || ''));
      }
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(target.uri, {
          mimeType: String(full.mimeType || 'application/pdf'),
          dialogTitle: t('Bill document'),
        });
      }
    } catch (err) {
      onShowToast('error', (err as Error).message);
    }
  };

  const rows: Array<
    AttachmentRecord & { queued?: boolean; uploading?: boolean; tempId?: string; source?: AttachmentRecord }
  > = [
    ...serverItems.map((item) => ({ ...item, queued: false })),
    ...queued.map((item) => ({ ...item, queued: true, source: item })),
    ...uploadingItems.map((item) => ({ ...item, queued: false, uploading: true })),
  ];

  return (
    <View style={[styles.box, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: tokens.text }]}>
            {t('Bill Attachments')} {total > 0 ? `(${total}/${MAX_ATTACHMENTS_PER_RECORD})` : ''}
          </Text>
          <Text style={[styles.hint, { color: tokens.textMuted }]}>
            {t('PNG, JPG, WebP, GIF or PDF up to 4 MB each.')}
          </Text>
        </View>
        <TouchableOpacity
          onPress={handlePick}
          disabled={busy || atLimit}
          style={[
            styles.addBtn,
            {
              borderColor: tokens.borderStrong,
              backgroundColor: tokens.card,
              opacity: busy || atLimit ? 0.5 : 1,
            },
          ]}
        >
          {busy ? (
            <ActivityIndicator size="small" color={tokens.textMuted} />
          ) : (
            <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('Attach')}</Text>
          )}
        </TouchableOpacity>
      </View>

      {loading && rows.length === 0
        ? [0, 1].map((i) => (
            <View
              key={`att-skeleton-${i}`}
              style={[styles.row, { backgroundColor: tokens.card, borderColor: tokens.border }]}
            >
              <View style={{ flex: 1, gap: 6 }}>
                <SkeletonBone width="60%" height={11} />
                <SkeletonBone width="35%" height={9} />
              </View>
              <SkeletonBone width={28} height={28} />
              <SkeletonBone width={28} height={28} />
            </View>
          ))
        : null}

      {!loading && rows.length === 0 ? (
        <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('No bill documents attached yet.')}</Text>
      ) : null}

      {rows.map((item, idx) => (
        <View
          key={item.tempId || item.id || `${item.fileName}-${idx}`}
          style={[styles.row, { backgroundColor: tokens.card, borderColor: tokens.border }]}
        >
          <TouchableOpacity style={{ flex: 1 }} onPress={() => handleOpen(item)}>
            <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>
              {item.fileName || item.name || t('Bill document')}
            </Text>
            <Text style={{ fontSize: 10, color: tokens.textMuted }}>
              {[
                item.uploading ? t('Uploading...') : item.queued ? t('Pending save') : t('Saved'),
                formatAttachmentSize(item.size),
              ]
                .filter(Boolean)
                .join(' • ')}
            </Text>
          </TouchableOpacity>
          {item.uploading ? (
            <ActivityIndicator size="small" color={tokens.textMuted} />
          ) : (
            <>
              <TouchableOpacity onPress={() => handleOpen(item)} style={styles.rowAction}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.blueText }}>{t('View')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleRemove(item)}
                disabled={busy}
                style={styles.rowAction}
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>{t('Remove')}</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      ))}

      <Modal visible={Boolean(preview)} animationType="fade" transparent onRequestClose={() => setPreview(null)}>
        <View style={styles.previewOverlay}>
          <View style={[styles.previewCard, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <View style={styles.previewHeader}>
              <Text numberOfLines={1} style={[styles.previewTitle, { color: tokens.text }]}>
                {preview?.fileName || preview?.name || t('Bill document')}
              </Text>
              <TouchableOpacity onPress={() => setPreview(null)} style={styles.rowAction}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }}>{t('Close')}</Text>
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: 10, alignItems: 'center' }}>
              {String(preview?.mimeType || '').startsWith('image/') ? (
                <Image
                  source={{ uri: String(preview?.url || preview?.uri || preview?.dataUrl || '') }}
                  style={{ width: '100%', height: 420 }}
                  resizeMode="contain"
                />
              ) : (
                <Text style={{ fontSize: 12, color: tokens.textSecondary, textAlign: 'center' }}>
                  {t('PDF bill attached. Use View on a device with a PDF reader to open it.')}
                </Text>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: { fontSize: 12, fontWeight: '800' },
  hint: { fontSize: 10, marginTop: 1 },
  addBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minWidth: 64,
    alignItems: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  rowAction: { paddingHorizontal: 6, paddingVertical: 2 },
  previewOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.65)',
    justifyContent: 'center',
    padding: 16,
  },
  previewCard: {
    borderWidth: 1,
    borderRadius: 16,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148,163,184,0.4)',
  },
  previewTitle: { flex: 1, fontSize: 12, fontWeight: '800' },
});
