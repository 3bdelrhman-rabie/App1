import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  FileAudio,
  Film,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import { loadMediaBlob } from '../data/db';
import { summarizeMediaAttachments } from '../data/driveClient';
import type { MediaAttachment } from '../domain/types';
import { useShopStore } from '../state/useShopStore';
import { CloudItemSyncButton } from './CloudItemSyncButton';

function formatBytesShort(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const GoogleSignInButton: React.FC<{
  onClick: () => void;
  disabled?: boolean;
  label: string;
}> = ({ onClick, disabled, label }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="inline-flex items-center gap-2.5 px-4 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold shadow-xs hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 min-h-[40px]"
  >
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="w-4 h-4 shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
    <span>{label}</span>
  </button>
);

export const MediaKindSummaryStrip: React.FC<{
  items: MediaAttachment[];
  showAllZero?: boolean;
}> = ({ items, showAllZero = false }) => {
  const { state, strings } = useShopStore();
  const isAr = state?.settings.language !== 'en';
  const summary = summarizeMediaAttachments(items);

  if (
    !showAllZero &&
    summary.photosTotal === 0 &&
    summary.videosTotal === 0 &&
    summary.audioTotal === 0
  ) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
      {summary.photosTotal > 0 && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
          <ImageIcon className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
          <span>
            {strings.mediaPhotosCount}: <strong className="font-mono-num">{summary.photosTotal}</strong>
          </span>
          {summary.photosDriveOnly > 0 && (
            <span className="text-[11px] text-sky-700 dark:text-sky-300">
              ({summary.photosDriveOnly} {isAr ? 'على Drive' : 'on Drive'})
            </span>
          )}
        </span>
      )}

      {summary.videosTotal > 0 && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
          <Film className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          <span>
            {strings.mediaVideosCount}: <strong className="font-mono-num">{summary.videosTotal}</strong>
          </span>
          {summary.videosDriveOnly > 0 && (
            <span className="text-[11px] text-sky-700 dark:text-sky-300">
              ({summary.videosDriveOnly} {isAr ? 'على Drive' : 'on Drive'})
            </span>
          )}
        </span>
      )}

      {summary.audioTotal > 0 && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
          <FileAudio className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>
            {strings.mediaAudioCount}: <strong className="font-mono-num">{summary.audioTotal}</strong>
          </span>
          {summary.audioDriveOnly > 0 && (
            <span className="text-[11px] text-sky-700 dark:text-sky-300">
              ({summary.audioDriveOnly} {isAr ? 'على Drive' : 'on Drive'})
            </span>
          )}
        </span>
      )}
    </div>
  );
};

export const MediaGallery: React.FC<{
  items: MediaAttachment[];
  onRemove: (uuid: string) => void;
  onDownloaded?: (uuid: string, dataUrl: string) => void;
}> = ({ items, onRemove, onDownloaded }) => {
  const { state, strings, downloadingMediaUuids, downloadMediaOnDemand, requestConfirm, showToast } =
    useShopStore();
  const [viewerItem, setViewerItem] = useState<{
    media: MediaAttachment;
    url: string;
    isObjectUrl?: boolean;
  } | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
    };
  }, []);

  const closeViewer = () => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
    setViewerItem(null);
  };

  const liveItems = items.filter((m) => !m.deletedAt);
  if (liveItems.length === 0) return null;

  const isAr = state?.settings.language !== 'en';

  const openPlayableUrl = async (item: MediaAttachment, rawUrl: string) => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
    if (rawUrl.startsWith('idb-blob://')) {
      const blob = await loadMediaBlob(item.uuid);
      if (blob) {
        const objUrl = URL.createObjectURL(blob);
        activeObjectUrlRef.current = objUrl;
        setViewerItem({ media: item, url: objUrl, isObjectUrl: true });
        return true;
      }
      return false;
    }
    setViewerItem({ media: item, url: rawUrl });
    return true;
  };

  const handleOpenItem = async (item: MediaAttachment) => {
    if (item.localDataUrl) {
      const ok = await openPlayableUrl(item, item.localDataUrl);
      if (ok) return;
    }
    if (item.driveFileId) {
      const downloadedUrl = await downloadMediaOnDemand(item.uuid, item);
      if (downloadedUrl) {
        onDownloaded?.(item.uuid, downloadedUrl);
        await openPlayableUrl(
          { ...item, localDataUrl: downloadedUrl, status: 'UPLOADED' },
          downloadedUrl
        );
        return;
      }
    }
    showToast(
      isAr ? 'تعذر العثور على ملف الوسائط محلياً أو تنزيله' : 'Unable to open or download media file'
    );
  };

  return (
    <div className="space-y-2.5">
      <MediaKindSummaryStrip items={liveItems} />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {liveItems.map((m) => {
          const isDownloading = downloadingMediaUuids.includes(m.uuid);
          const hasLocal = Boolean(m.localDataUrl);
          const hasDrive = Boolean(m.driveFileId);
          const isDriveOnly = hasDrive && !hasLocal;

          const statusText = isDownloading
            ? strings.mediaDownloading
            : hasLocal && hasDrive
            ? strings.mediaOnDeviceAndDrive
            : isDriveOnly
            ? strings.mediaOnDriveOnly
            : m.status === 'FAILED'
            ? strings.mediaFailedUpload
            : strings.mediaOnDeviceOnly;

          return (
            <div
              key={m.uuid}
              className={`rounded-lg border flex items-center gap-2 p-2 transition-colors ${
                isDriveOnly
                  ? 'border-sky-200 dark:border-sky-800 bg-sky-50/40 dark:bg-sky-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
              }`}
            >
              <button
                type="button"
                onClick={() => void handleOpenItem(m)}
                disabled={isDownloading}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-start rounded hover:opacity-90"
              >
                <div className="w-12 h-12 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 overflow-hidden relative">
                  {m.thumbnailDataUrl ? (
                    <img
                      src={m.thumbnailDataUrl}
                      alt={m.label}
                      className={`w-full h-full object-cover ${isDriveOnly ? 'opacity-75' : ''}`}
                    />
                  ) : m.kind === 'VIDEO' ? (
                    <Film className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                  ) : m.kind === 'AUDIO' ? (
                    <FileAudio className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                  )}

                  {isDownloading ? (
                    <span className="absolute inset-0 bg-black/50 flex items-center justify-center text-white">
                      <Loader2 className="w-4 h-4 animate-spin" />
                    </span>
                  ) : isDriveOnly ? (
                    <span className="absolute inset-0 bg-black/35 flex items-center justify-center text-white">
                      <CloudDownload className="w-4 h-4" />
                    </span>
                  ) : (m.kind === 'VIDEO' || m.kind === 'AUDIO') && hasLocal ? (
                    <span className="absolute bottom-0.5 end-0.5 bg-black/65 rounded-full p-0.5 text-white">
                      <Play className="w-2.5 h-2.5" />
                    </span>
                  ) : null}
                </div>

                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-semibold text-xs truncate text-slate-900 dark:text-slate-100">
                    {m.label || m.originalName}
                  </p>
                  <p className="text-[11px] text-slate-500 ltr-run font-mono-num">
                    {formatBytesShort(m.processedSize ?? m.originalSize)}
                  </p>
                  <p
                    className={`text-[11px] flex items-center gap-1 truncate ${
                      isDriveOnly
                        ? 'text-sky-700 dark:text-sky-300 font-medium'
                        : hasLocal && hasDrive
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : m.status === 'FAILED'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-500'
                    }`}
                  >
                    {isDriveOnly ? (
                      <CloudDownload className="w-3 h-3 shrink-0" />
                    ) : hasLocal && hasDrive ? (
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                    ) : hasDrive ? (
                      <Cloud className="w-3 h-3 shrink-0" />
                    ) : (
                      <HardDrive className="w-3 h-3 shrink-0" />
                    )}
                    <span className="truncate">{statusText}</span>
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                {!m.deletedAt && Boolean(m.ownerUuid) && (
                  <CloudItemSyncButton
                    colName="media"
                    uuid={m.uuid}
                    label={m.label || m.originalName}
                    compact
                  />
                )}
                <button
                  type="button"
                  onClick={async () => {
                    const name = m.label || m.originalName;
                    const ok = await requestConfirm({
                      title: isAr ? 'تأكيد حذف المرفق' : 'Confirm Delete Attachment',
                      message: isAr
                        ? `هل تريد حذف المرفق "${name}"؟`
                        : `Delete attachment "${name}"?`,
                      confirmLabel: strings.delete,
                      tone: 'danger',
                    });
                    if (!ok) return;
                    onRemove(m.uuid);
                  }}
                  className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded shrink-0"
                  aria-label={`${strings.delete} ${m.label || m.originalName}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Viewer & Player Modal */}
      {viewerItem && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-sm truncate">
                  {viewerItem.media.label || viewerItem.media.originalName}
                </p>
                <p className="text-[11px] text-slate-500">
                  {viewerItem.media.slot} ·{' '}
                  {formatBytesShort(viewerItem.media.processedSize ?? viewerItem.media.originalSize)}
                  {viewerItem.media.driveFileId
                    ? isAr
                      ? ' · محفوظ على الهاتف و Google Drive'
                      : ' · Saved on device & Google Drive'
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={closeViewer}
                aria-label={strings.close}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 bg-slate-950 flex items-center justify-center min-h-[260px]">
              {viewerItem.media.kind === 'IMAGE' && (
                <img
                  src={viewerItem.url}
                  alt={viewerItem.media.label}
                  className="max-h-[70vh] max-w-full object-contain rounded"
                />
              )}
              {viewerItem.media.kind === 'VIDEO' && (
                <video
                  src={viewerItem.url}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[70vh] w-full rounded bg-black"
                />
              )}
              {viewerItem.media.kind === 'AUDIO' && (
                <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-xl p-6 space-y-4 text-center">
                  <FileAudio className="w-10 h-10 mx-auto text-emerald-600" />
                  <p className="text-sm font-semibold">
                    {viewerItem.media.label || viewerItem.media.originalName}
                  </p>
                  {viewerItem.media.audioConsentGiven && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      {isAr ? 'مرفق يدوي بموافقة العميل' : 'Manual upload with customer consent'}
                    </p>
                  )}
                  <audio src={viewerItem.url} controls autoPlay className="w-full" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
