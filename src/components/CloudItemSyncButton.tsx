import React from 'react';
import { Check, Cloud, CloudUpload } from 'lucide-react';
import { sanitizeFirestoreId, type SyncableCollectionName } from '../data/firebasePayload';
import { useShopStore } from '../state/useShopStore';

export const CloudItemSyncButton: React.FC<{
  colName: SyncableCollectionName;
  uuid: string;
  label: string;
  compact?: boolean;
}> = ({ colName, uuid, label, compact = false }) => {
  const {
    state,
    strings,
    cloudUser,
    itemSyncProgress,
    getItemCloudStatus,
    uploadCloudEntity,
    deleteCloudEntity,
    requestConfirm,
    setActiveNav,
    showToast,
  } = useShopStore();

  const isAr = state?.settings.language !== 'en';
  const status = getItemCloudStatus(colName, uuid);
  const progressKey = `${colName}:${sanitizeFirestoreId(uuid)}`;
  const activeProgress = itemSyncProgress[progressKey];
  const percent = activeProgress ? Math.min(100, Math.max(0, Math.round(activeProgress.percent))) : 0;

  const sizeClass = compact ? 'h-8 px-2 text-[11px]' : 'h-9 px-2.5 text-xs';

  if (status === 'UPLOADING' || status === 'DELETING') {
    const r = 11;
    const circumference = 2 * Math.PI * r;
    const dashOffset = circumference - (percent / 100) * circumference;
    const isDeleting = status === 'DELETING';
    return (
      <span
        role="status"
        aria-label={isDeleting ? `${strings.cloudItemDeleteServer} ${percent}%` : `${percent}%`}
        className={`inline-flex items-center gap-1.5 rounded-lg border select-none shrink-0 font-mono-num tabular-nums ${sizeClass} ${
          isDeleting
            ? 'border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
            : 'border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
        }`}
      >
        <svg className="w-5 h-5 -rotate-90 shrink-0" viewBox="0 0 28 28" aria-hidden="true">
          <circle
            cx="14"
            cy="14"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.22"
            strokeWidth="2.8"
          />
          <circle
            cx="14"
            cy="14"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-all duration-200"
          />
        </svg>
        <span className="font-bold ltr-run">{percent}%</span>
      </span>
    );
  }

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();

    if (!cloudUser || status === 'SIGNED_OUT') {
      const goSettings = await requestConfirm({
        title: isAr ? 'تسجيل الدخول للسحابة' : 'Cloud Sign-In Required',
        message: isAr
          ? `لرفع "${label}" إلى السيرفر، سجّل الدخول لحسابك السحابي أولاً. هل تريد الانتقال لصفحة الإعدادات؟`
          : `Sign in to your cloud account first to upload "${label}". Open Settings now?`,
        confirmLabel: isAr ? 'فتح الإعدادات' : 'Open Settings',
        tone: 'primary',
      });
      if (goSettings) {
        setActiveNav('SETTINGS');
      } else {
        showToast(strings.cloudItemSignInFirst);
      }
      return;
    }

    if (status === 'SYNCED') {
      const ok = await requestConfirm({
        title: isAr ? 'تأكيد الحذف من السيرفر' : 'Confirm Delete from Server',
        message: isAr
          ? `هل تريد حذف "${label}" من السيرفر تماماً؟\n(ستبقى النسخة المحلية محفوظة في التطبيق على جهازك ويمكنك إعادة رفعها في أي وقت)`
          : `Completely delete "${label}" from the server?\n(Your local copy stays safely on this device and can be uploaded again anytime)`,
        confirmLabel: strings.cloudItemDeleteServer,
        tone: 'danger',
      });
      if (!ok) return;
      await deleteCloudEntity(colName, uuid);
      return;
    }

    const isModified = status === 'MODIFIED';
    const ok = await requestConfirm({
      title: isModified
        ? isAr
          ? 'تأكيد تحديث البيانات على السيرفر'
          : 'Confirm Update on Server'
        : isAr
        ? 'تأكيد الرفع للسيرفر'
        : 'Confirm Upload to Server',
      message: isModified
        ? isAr
          ? `تم تعديل "${label}" محلياً عن النسخة الموجودة على السيرفر. هل تريد رفع التحديث وتعديل البيانات على السيرفر بدون تكرار؟`
          : `"${label}" has local edits compared to the server. Upload and update the existing server item without duplicating?`
        : isAr
        ? `هل تريد رفع "${label}" إلى السيرفر الآن؟`
        : `Upload "${label}" to the server now?`,
      confirmLabel: isModified
        ? isAr
          ? 'رفع التحديث'
          : 'Upload Update'
        : isAr
        ? 'رفع الآن'
        : 'Upload Now',
      tone: 'primary',
    });
    if (!ok) return;
    await uploadCloudEntity(colName, uuid);
  };

  if (status === 'SYNCED') {
    return (
      <button
        type="button"
        onClick={(e) => void handleClick(e)}
        title={strings.cloudItemSynced}
        aria-label={`${label}: ${strings.cloudItemSynced}`}
        className={`inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 transition-colors shrink-0 ${sizeClass}`}
      >
        <span className="relative inline-flex items-center justify-center">
          <Cloud className="w-4 h-4" />
          <Check className="w-2.5 h-2.5 stroke-[3] -ms-1.5 mt-1.5 text-emerald-600 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950 rounded-full" />
        </span>
      </button>
    );
  }

  if (status === 'MODIFIED') {
    return (
      <button
        type="button"
        onClick={(e) => void handleClick(e)}
        title={strings.cloudItemModified}
        aria-label={`${label}: ${strings.cloudItemModified}`}
        className={`inline-flex items-center justify-center gap-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60 transition-colors shrink-0 relative ${sizeClass}`}
      >
        <CloudUpload className="w-4 h-4" />
        <span
          className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
          aria-hidden="true"
        />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => void handleClick(e)}
      title={status === 'SIGNED_OUT' ? strings.cloudItemSignInFirst : strings.cloudItemUpload}
      aria-label={`${label}: ${status === 'SIGNED_OUT' ? strings.cloudItemSignInFirst : strings.cloudItemUpload}`}
      className={`inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-sky-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors shrink-0 ${
        status === 'SIGNED_OUT' ? 'opacity-60' : ''
      } ${sizeClass}`}
    >
      <CloudUpload className="w-4 h-4" />
    </button>
  );
};
