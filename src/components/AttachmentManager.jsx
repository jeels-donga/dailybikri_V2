import React, { useEffect, useRef, useState } from 'react';
import { LuPaperclip, LuPlus, LuTrash2, LuEye, LuX, LuDownload, LuLoaderCircle } from 'react-icons/lu';
import { useTranslation } from '../context/LanguageContext';
import {
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENTS_PER_RECORD,
  deleteAttachment,
  fetchAttachmentFile,
  fileToPendingAttachment,
  formatAttachmentSize,
  listAttachments,
  uploadAttachment
} from '../utils/attachments';
import { Skeleton } from './common/Skeleton';

/**
 * Bills / receipts attached to a purchase or an expense.
 * With a saved parent (parentId) files upload immediately; while creating a record
 * the picked files are queued in `pending` and uploaded by the form after save.
 */
export default function AttachmentManager({
  parentType,
  parentId = '',
  token = '',
  pending = [],
  onPendingChange,
  onError,
  title
}) {
  const { t } = useTranslation();
  const inputRef = useRef(null);
  const [serverItems, setServerItems] = useState([]);
  const [uploadingItems, setUploadingItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);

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
    listAttachments({ parentType, parentId, token })
      .then((items) => {
        if (!cancelled) setServerItems(items);
      })
      .catch((err) => {
        if (!cancelled) onError?.(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parentType, parentId, token]);

  const reload = async () => {
    if (!isSaved) return;
    try {
      setServerItems(await listAttachments({ parentType, parentId, token }));
    } catch (err) {
      onError?.(err.message);
    }
  };

  const handlePick = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;

    const room = MAX_ATTACHMENTS_PER_RECORD - total;
    if (room <= 0) {
      onError?.(t('You can attach at most {{count}} bill documents.', { count: MAX_ATTACHMENTS_PER_RECORD }));
      return;
    }
    const selected = files.slice(0, room);

    // Unsaved record: the form uploads these queued files after it saves.
    if (!isSaved) {
      setBusy(true);
      try {
        let next = queued;
        for (const file of selected) {
          const item = await fileToPendingAttachment(file);
          next = [...next, item];
          onPendingChange?.([...next]);
        }
      } catch (err) {
        onError?.(err.message);
      } finally {
        setBusy(false);
      }
      return;
    }

    // Saved record: show each bill at once, then upload in the background.
    const picked = [];
    setBusy(true);
    try {
      for (const file of selected) {
        try {
          const item = await fileToPendingAttachment(file);
          const tempId = `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          setUploadingItems((prev) => [...prev, { ...item, tempId }]);
          picked.push({ tempId, item });
        } catch (err) {
          onError?.(err.message);
        }
      }
    } finally {
      setBusy(false);
    }

    for (const { tempId, item } of picked) {
      uploadAttachment({ parentType, parentId, token, item })
        .then((saved) => {
          if (saved) setServerItems((prev) => [...prev, saved]);
        })
        .catch((err) => {
          onError?.(err?.message || t('Could not upload this attachment.'));
        })
        .finally(() => {
          setUploadingItems((prev) => prev.filter((entry) => entry.tempId !== tempId));
        });
    }
  };

  const handleRemove = async (item) => {
    if (item.id) {
      setBusy(true);
      try {
        await deleteAttachment({ id: item.id, token });
        await reload();
      } catch (err) {
        onError?.(err.message);
      } finally {
        setBusy(false);
      }
      return;
    }
    // Unsaved (queued) bill: drop it at once. Nothing was sent to the server yet.
    onPendingChange?.(queued.filter((entry) => entry !== (item.source || item)));
  };

  const handlePreview = async (item) => {
    if (item.url || item.dataUrl) {
      setPreview(item);
      return;
    }
    setBusy(true);
    try {
      setPreview(await fetchAttachmentFile({ id: item.id, token }));
    } catch (err) {
      onError?.(err.message);
    } finally {
      setBusy(false);
    }
  };

  const rows = [
    ...serverItems.map((item) => ({ ...item, queued: false })),
    ...queued.map((item) => ({ ...item, queued: true, source: item })),
    ...uploadingItems.map((item) => ({ ...item, queued: false, uploading: true }))
  ];

  return (
    <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <LuPaperclip className="w-4 h-4 text-gray-500" />
          <span className="text-[11px] font-bold text-gray-700">
            {title || t('Bill Attachments')}
          </span>
          <span className="text-[10px] font-semibold text-gray-400">
            {total}/{MAX_ATTACHMENTS_PER_RECORD}
          </span>
        </div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy || atLimit}
          className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-[11px] font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50 flex items-center gap-1 cursor-pointer"
        >
          {busy ? <LuLoaderCircle className="w-3.5 h-3.5 animate-spin" /> : <LuPlus className="w-3.5 h-3.5" />}
          {t('Attach')}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ATTACHMENT_ACCEPT}
          multiple
          onChange={handlePick}
          className="hidden"
        />
      </div>

      <p className="text-[10px] text-gray-400">
        {t('PNG, JPG, WebP, GIF or PDF up to 4 MB each.')}
      </p>

      {loading &&
        rows.length === 0 &&
        [0, 1].map((i) => (
          <div
            key={`att-skeleton-${i}`}
            className="flex items-center gap-2 bg-white border border-gray-200 rounded-lg px-2.5 py-2"
          >
            <div className="flex-1 min-w-0 space-y-1.5">
              <Skeleton className="h-3 w-32 rounded" />
              <Skeleton className="h-2.5 w-20 rounded" />
            </div>
            <Skeleton className="h-7 w-7 rounded-md" />
            <Skeleton className="h-7 w-7 rounded-md" />
          </div>
        ))}

      {!loading && rows.length === 0 && (
        <p className="text-[11px] text-gray-400">
          {t('No bill documents attached yet.')}
        </p>
      )}

      {rows.map((item, idx) => (
        <div
          key={item.tempId || item.id || `${item.fileName}-${idx}`}
          className={`flex items-center gap-2 bg-white border rounded-lg px-2.5 py-2 ${
            item.uploading ? 'border-dashed border-gray-300' : 'border-gray-200'
          }`}
        >
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-semibold text-gray-800 truncate">
              {item.fileName || item.name || t('Bill document')}
            </p>
            <p className="text-[10px] text-gray-400">
              {[
                item.uploading ? t('Uploading...') : item.queued ? t('Pending save') : t('Saved'),
                formatAttachmentSize(item.size)
              ]
                .filter(Boolean)
                .join(' • ')}
            </p>
          </div>
          {item.uploading ? (
            <span className="p-1.5 text-gray-400" title={t('Uploading...')}>
              <LuLoaderCircle className="w-4 h-4 animate-spin" />
            </span>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handlePreview(item)}
                title={t('View attachment')}
                className="p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 cursor-pointer"
              >
                <LuEye className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleRemove(item)}
                disabled={busy}
                title={t('Remove attachment')}
                className="p-1.5 rounded-md text-rose-500 hover:text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
              >
                <LuTrash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      ))}

      {preview && (() => {
        const previewSrc = preview.url || preview.dataUrl || '';
        return (
        <div
          className="fixed inset-0 z-[60] bg-gray-900/60 flex items-center justify-center p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-100">
              <p className="text-xs font-bold text-gray-800 truncate">
                {preview.fileName || preview.name || t('Bill document')}
              </p>
              <div className="flex items-center gap-1">
                <a
                  href={previewSrc}
                  download={preview.fileName || 'bill-document'}
                  target={preview.url ? '_blank' : undefined}
                  rel={preview.url ? 'noopener noreferrer' : undefined}
                  className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100"
                  title={t('Download')}
                >
                  <LuDownload className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100 cursor-pointer"
                >
                  <LuX className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="overflow-auto p-3 bg-gray-50 flex items-center justify-center">
              {String(preview.mimeType || '').startsWith('image/') ? (
                <img
                  src={previewSrc}
                  alt={preview.fileName || 'Bill'}
                  className="max-w-full max-h-[75dvh] object-contain rounded-lg"
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <iframe
                  src={previewSrc}
                  title={preview.fileName || 'Bill document'}
                  className="w-full h-[75dvh] rounded-lg bg-white"
                  loading="lazy"
                />
              )}
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
}
