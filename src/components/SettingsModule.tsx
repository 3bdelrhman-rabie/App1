import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCopy,
  CloudDownload,
  Download,
  FolderPlus,
  Image as ImageIcon,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  UploadCloud,
} from 'lucide-react';
import {
  buildRedactedDiagnostics,
  clearDraftExpense,
  clearDraftRecord,
  exportAccountsCsv,
  exportExpensesCsv,
  parseAndValidateBackupJson,
  runIntegrityCheck,
} from '../data/db';
import { getDriveRuntimeStatus } from '../data/driveClient';
import {
  getPlatformOAuthOverrides,
  savePlatformOAuthOverrides,
  type PlatformOAuthOverrides,
} from '../data/platformAuth';
import { estimateMediaCacheBytes } from '../data/media';
import { getStaffRoleLabel } from '../domain/i18n';
import { formatInstantDisplay } from '../domain/time';
import type {
  ExpenseDefaultHandling,
  IntegrityReport,
  LanguageCode,
  NumeralsMode,
  PdfLanguage,
  PdfPaperSize,
  PdfType,
  RecordSortOption,
  StaffMember,
  StaffRole,
} from '../domain/types';
import { useShopStore } from '../state/useShopStore';
import { hashPinSecure, PinChallengeModal } from './AppLockGate';
import { CloudAuthPanel } from './CloudAuthPanel';
import { CloudItemSyncButton } from './CloudItemSyncButton';
import { GoogleSignInButton } from './MediaGallery';
import { MoneyText } from './MoneyText';

export const SettingsModule: React.FC = () => {
  const {
    state,
    strings,
    updateSettings,
    updateState,
    restoreRecord,
    restoreExpense,
    showToast,
    requestConfirm,
    driveHasActiveSession,
    driveBusy,
    driveProgressText,
    connectGoogleDrive,
    disconnectGoogleDrive,
    syncWithGoogleDrive,
    createDriveBackup,
    restoreFromGoogleDrive,
    prunePreviewCache,
    clearLocalDataAndReset,
    cloudUser,
    cloudSyncState,
    cloudSyncError,
    cloudActionBusy,
    autoCloudSyncEnabled,
    cloudAutoSyncConfirmed,
    setAutoCloudSyncEnabled,
    signOutCloudSync,
    pushCloudSyncNow,
    restoreCloudStateOnly,
    backupAndShareCloud,
  } = useShopStore();

  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('STAFF');
  const [newPin, setNewPin] = useState('');
  const [integrityReport, setIntegrityReport] = useState<IntegrityReport | null>(null);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [pendingPinAction, setPendingPinAction] = useState<(() => void) | null>(null);
  const [platformOAuth, setPlatformOAuth] = useState<PlatformOAuthOverrides>(() =>
    getPlatformOAuthOverrides()
  );

  const [textDrafts, setTextDrafts] = useState({
    shopName: state?.settings.shopName ?? '',
    shopPhones: state?.settings.shopPhones ?? '',
    shopAddress: state?.settings.shopAddress ?? '',
    receiptTerms: state?.settings.receiptTerms ?? '',
    signatureLines: state?.settings.signatureLines ?? '',
    currencySymbol: state?.settings.currency.symbol ?? '',
    timeZone: state?.settings.timeZone ?? '',
    defaultCountryCode: state?.settings.defaultCountryCode ?? '',
    googleClientId: state?.settings.googleClientId ?? '',
    expectedOwnerEmail: state?.settings.expectedOwnerEmail ?? '',
  });
  const debounceTimersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!state) return;
    setTextDrafts({
      shopName: state.settings.shopName,
      shopPhones: state.settings.shopPhones,
      shopAddress: state.settings.shopAddress,
      receiptTerms: state.settings.receiptTerms,
      signatureLines: state.settings.signatureLines,
      currencySymbol: state.settings.currency.symbol,
      timeZone: state.settings.timeZone,
      defaultCountryCode: state.settings.defaultCountryCode,
      googleClientId: state.settings.googleClientId,
      expectedOwnerEmail: state.settings.expectedOwnerEmail,
    });
  }, [
    state?.settings.shopName,
    state?.settings.shopPhones,
    state?.settings.shopAddress,
    state?.settings.receiptTerms,
    state?.settings.signatureLines,
    state?.settings.currency.symbol,
    state?.settings.timeZone,
    state?.settings.defaultCountryCode,
    state?.settings.googleClientId,
    state?.settings.expectedOwnerEmail,
  ]);

  useEffect(() => {
    return () => {
      for (const timerId of Object.values(debounceTimersRef.current)) {
        window.clearTimeout(timerId);
      }
    };
  }, []);

  if (!state) return null;
  const { settings, staff, records, expenses, customLists, listItems, media } = state;
  const isAr = settings.language === 'ar';
  const driveStatus = getDriveRuntimeStatus(state, driveHasActiveSession);

  const commitDraftField = (key: keyof typeof textDrafts, rawValue: string) => {
    const timer = debounceTimersRef.current[key];
    if (timer) {
      window.clearTimeout(timer);
      delete debounceTimersRef.current[key];
    }
    if (key === 'currencySymbol') {
      if (rawValue !== settings.currency.symbol) {
        updateSettings({ currency: { ...settings.currency, symbol: rawValue } });
      }
      return;
    }
    const nextVal =
      key === 'googleClientId' || key === 'expectedOwnerEmail' ? rawValue.trim() : rawValue;
    if (nextVal !== settings[key]) {
      updateSettings({ [key]: nextVal } as Partial<typeof settings>);
    }
  };

  const handleDraftFieldChange = (key: keyof typeof textDrafts, value: string) => {
    setTextDrafts((prev) => ({ ...prev, [key]: value }));
    const existingTimer = debounceTimersRef.current[key];
    if (existingTimer) window.clearTimeout(existingTimer);
    debounceTimersRef.current[key] = window.setTimeout(() => {
      delete debounceTimersRef.current[key];
      commitDraftField(key, value);
    }, 400);
  };

  const deletedRecords = records.filter((r) => r.deletedAt !== null);
  const deletedExpenses = expenses.filter((e) => e.deletedAt !== null);
  const deletedLists = customLists.filter((l) => l.deletedAt !== null);
  const deletedListItems = listItems.filter((i) => i.deletedAt !== null);
  const mediaBytes = estimateMediaCacheBytes(media);
  const cleanableCacheBytes = estimateMediaCacheBytes(media.filter((m) => Boolean(m.driveFileId)));

  const runWithPinChallenge = (action: () => void) => {
    if (settings.sensitiveScreenLock && settings.appLockEnabled && settings.appLockPinHash) {
      setPendingPinAction(() => action);
    } else {
      action();
    }
  };

  const handleExportJson = () => {
    const nowIso = new Date().toISOString();
    const dateSlug = nowIso.slice(0, 10);
    const backupEntry = {
      uuid: 'bak-' + crypto.randomUUID(),
      folderName: `Backup_${dateSlug}`,
      mode: 'FULL' as const,
      createdAt: nowIso,
      status: 'COMPLETE' as const,
      totalItems: 1,
      copiedItems: 1,
      errors: [] as string[],
    };
    const nextBackups = [backupEntry, ...state.backups];
    const exportPayload = {
      ...state,
      settings: {
        ...state.settings,
        shopName: textDrafts.shopName,
        shopPhones: textDrafts.shopPhones,
        shopAddress: textDrafts.shopAddress,
        receiptTerms: textDrafts.receiptTerms,
        signatureLines: textDrafts.signatureLines,
        currency: { ...state.settings.currency, symbol: textDrafts.currencySymbol },
        timeZone: textDrafts.timeZone,
        defaultCountryCode: textDrafts.defaultCountryCode,
        googleClientId: textDrafts.googleClientId.trim(),
        expectedOwnerEmail: textDrafts.expectedOwnerEmail.trim(),
        appLockEnabled: false,
        appLockPinHash: null,
      },
      backups: nextBackups,
    };
    const json = JSON.stringify(exportPayload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Backup_${dateSlug}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    updateState((prev) => ({
      ...prev,
      backups: [backupEntry, ...prev.backups],
    }));
    showToast(isAr ? 'تم تنزيل النسخة الاحتياطية كاملة' : 'Full JSON Backup exported');
  };

  const handleImportJson = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const res = parseAndValidateBackupJson(text);
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    const confirmed = await requestConfirm({
      title: isAr ? 'تأكيد استعادة النسخة' : 'Confirm Backup Restore',
      message: isAr
        ? `سيتم استبدال البيانات المحلية بهذه النسخة (${res.state.records.length} سجل، ${res.state.expenses.length} مصروف). متابعة؟`
        : `Restore ${res.state.records.length} records and ${res.state.expenses.length} expenses?`,
      confirmLabel: isAr ? 'استبدال واستعادة' : 'Replace & Restore',
      tone: 'danger',
    });
    if (!confirmed) {
      return;
    }
    clearDraftRecord();
    clearDraftExpense();
    updateState(() => res.state);
    setIntegrityReport(res.integrity);
    showToast(
      res.integrity.passed
        ? isAr
          ? 'تمت الاستعادة بنجاح واجتاز فحص السلامة'
          : 'Restored and passed integrity check'
        : isAr
        ? 'تمت الاستعادة مع وجود تنبيهات في فحص السلامة'
        : 'Restored with integrity warnings'
    );
  };

  const handleAddStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim()) return;
    const nowIso = new Date().toISOString();
    const member: StaffMember = {
      uuid: 'staff-' + crypto.randomUUID(),
      name: newStaffName.trim(),
      role: newStaffRole,
      active: true,
      sortOrder: staff.length,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    };
    updateState((prev) => ({ ...prev, staff: [...prev.staff, member] }));
    setNewStaffName('');
  };

  return (
    <div className="space-y-4 max-w-4xl mx-auto pb-12 text-sm">
      {/* 1. Shop Profile */}
      <Section title={strings.settingsShopProfile}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">
              {isAr ? 'اسم المحل / الورشة' : 'Shop Name'}
            </label>
            <input
              type="text"
              value={textDrafts.shopName}
              onChange={(e) => handleDraftFieldChange('shopName', e.target.value)}
              onBlur={() => commitDraftField('shopName', textDrafts.shopName)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              {isAr ? 'هواتف المحل' : 'Shop Phones'}
            </label>
            <input
              type="text"
              value={textDrafts.shopPhones}
              onChange={(e) => handleDraftFieldChange('shopPhones', e.target.value)}
              onBlur={() => commitDraftField('shopPhones', textDrafts.shopPhones)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">
              {isAr ? 'العنوان' : 'Address'}
            </label>
            <input
              type="text"
              value={textDrafts.shopAddress}
              onChange={(e) => handleDraftFieldChange('shopAddress', e.target.value)}
              onBlur={() => commitDraftField('shopAddress', textDrafts.shopAddress)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">
              {isAr ? 'شروط الإيصال والضمان' : 'Receipt Terms'}
            </label>
            <textarea
              rows={2}
              value={textDrafts.receiptTerms}
              onChange={(e) => handleDraftFieldChange('receiptTerms', e.target.value)}
              onBlur={() => commitDraftField('receiptTerms', textDrafts.receiptTerms)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              {isAr ? 'أسطر التوقيع في الإيصال' : 'Receipt Signature Lines'}
            </label>
            <input
              type="text"
              value={textDrafts.signatureLines}
              onChange={(e) => handleDraftFieldChange('signatureLines', e.target.value)}
              onBlur={() => commitDraftField('signatureLines', textDrafts.signatureLines)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              {isAr ? 'شعار المحل (للإيصال والدرج)' : 'Shop Logo (for Receipt & Drawer)'}
            </label>
            <div className="flex items-center gap-2">
              {settings.shopLogoDataUrl && (
                <img
                  src={settings.shopLogoDataUrl}
                  alt={settings.shopName}
                  className="w-9 h-9 rounded object-cover border border-slate-300 dark:border-slate-700"
                />
              )}
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{isAr ? 'رفع شعار' : 'Upload Logo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () =>
                      updateSettings({ shopLogoDataUrl: String(reader.result) });
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
              {settings.shopLogoDataUrl && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await requestConfirm({
                      title: isAr ? 'تأكيد حذف الشعار' : 'Confirm Delete Logo',
                      message: isAr ? 'هل تريد حذف شعار المحل؟' : 'Remove shop logo?',
                      confirmLabel: strings.delete,
                      tone: 'danger',
                    });
                    if (!ok) return;
                    updateSettings({ shopLogoDataUrl: null });
                  }}
                  className="px-2 py-1 text-xs text-rose-600 hover:underline"
                >
                  {strings.delete}
                </button>
              )}
            </div>
          </div>
        </div>
      </Section>

      {/* 2. Regional & Theme */}
      <Section title={strings.settingsRegional}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-medium mb-1">{isAr ? 'اللغة' : 'Language'}</label>
            <select
              value={settings.language}
              onChange={(e) => updateSettings({ language: e.target.value as LanguageCode })}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ar">العربية (RTL)</option>
              <option value="en">English (LTR)</option>
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">{isAr ? 'الأرقام' : 'Numerals'}</label>
            <select
              value={settings.numerals}
              onChange={(e) => updateSettings({ numerals: e.target.value as NumeralsMode })}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="WESTERN">123 (Western)</option>
              <option value="ARABIC_INDIC">١٢٣ (Arabic-Indic)</option>
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">{isAr ? 'المظهر' : 'Theme'}</label>
            <select
              value={settings.theme}
              onChange={(e) => updateSettings({ theme: e.target.value as 'LIGHT' | 'DARK' })}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="LIGHT">{isAr ? 'فاتح' : 'Light'}</option>
              <option value="DARK">{isAr ? 'داكن' : 'Dark'}</option>
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">
              {isAr ? 'رمز العملة' : 'Currency Symbol'}
            </label>
            <input
              type="text"
              value={textDrafts.currencySymbol}
              onChange={(e) => handleDraftFieldChange('currencySymbol', e.target.value)}
              onBlur={() => commitDraftField('currencySymbol', textDrafts.currencySymbol)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">
              {isAr ? 'المنطقة الزمنية' : 'Time Zone'}
            </label>
            <input
              type="text"
              value={textDrafts.timeZone}
              onChange={(e) => handleDraftFieldChange('timeZone', e.target.value)}
              onBlur={() => commitDraftField('timeZone', textDrafts.timeZone)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">
              {isAr ? 'كود الدولة' : 'Country Code'}
            </label>
            <input
              type="text"
              value={textDrafts.defaultCountryCode}
              onChange={(e) => handleDraftFieldChange('defaultCountryCode', e.target.value)}
              onBlur={() => commitDraftField('defaultCountryCode', textDrafts.defaultCountryCode)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">
              {isAr ? 'الفرز الافتراضي' : 'Default Sort'}
            </label>
            <select
              value={settings.defaultRecordSort}
              onChange={(e) =>
                updateSettings({ defaultRecordSort: e.target.value as RecordSortOption })
              }
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="DATE_DESC">{isAr ? 'الأحدث' : 'Newest'}</option>
              <option value="DATE_ASC">{isAr ? 'الأقدم' : 'Oldest'}</option>
              <option value="CUSTOMER_ASC">{isAr ? 'العميل' : 'Customer'}</option>
              <option value="DEVICE_ASC">{isAr ? 'الجهاز' : 'Device'}</option>
            </select>
          </div>
        </div>
      </Section>

      {/* 3. Staff */}
      <Section title={strings.settingsStaff}>
        <div className="space-y-3 text-xs">
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {staff.map((m) => (
              <div key={m.uuid} className="px-3 py-2 flex items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">{m.name}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="text-slate-500">{getStaffRoleLabel(m.role, settings.language)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <CloudItemSyncButton colName="staff" uuid={m.uuid} label={m.name} compact />
                  <button
                    type="button"
                    onClick={() => {
                      const nowIso = new Date().toISOString();
                      updateState((prev) => ({
                        ...prev,
                        staff: prev.staff.map((s) =>
                          s.uuid === m.uuid
                            ? { ...s, active: !s.active, updatedAt: nowIso, revision: s.revision + 1 }
                            : s
                        ),
                      }));
                    }}
                    className={`px-2.5 py-1 rounded border ${
                      m.active ? 'border-emerald-300 text-emerald-700' : 'border-slate-300 text-slate-400'
                    }`}
                  >
                    {m.active ? (isAr ? 'نشط' : 'Active') : isAr ? 'معطّل' : 'Inactive'}
                  </button>
                </div>
              </div>
            ))}
          </div>
          <form onSubmit={handleAddStaff} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newStaffName}
              onChange={(e) => setNewStaffName(e.target.value)}
              placeholder={isAr ? 'اسم الموظف / المستلم' : 'Staff name'}
              className="flex-1 min-w-[160px] px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={newStaffRole}
              onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
              className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="OWNER">{getStaffRoleLabel('OWNER', settings.language)}</option>
              <option value="MANAGER">{getStaffRoleLabel('MANAGER', settings.language)}</option>
              <option value="STAFF">{getStaffRoleLabel('STAFF', settings.language)}</option>
            </select>
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-slate-900 dark:bg-sky-600 text-white font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{strings.add}</span>
            </button>
          </form>
        </div>
      </Section>

      {/* 4. Real-Time Cloud Sync + Drive & Backup */}
      <Section title={isAr ? `${strings.cloudSyncTitle} و${strings.settingsBackup}` : `${strings.cloudSyncTitle} & ${strings.settingsBackup}`}>
        <div className="space-y-4 text-xs">
          {/* Firebase Real-Time / Manual Multi-Device Cloud Sync */}
          {(() => {
            const isAutoLive =
              cloudSyncState === 'LIVE' && autoCloudSyncEnabled && cloudAutoSyncConfirmed;
            const isManualLive = cloudSyncState === 'LIVE' && !isAutoLive;
            return (
              <div
                className={`p-3.5 rounded-lg border space-y-2.5 ${
                  isAutoLive
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : isManualLive || cloudSyncState === 'CONNECTING' || cloudSyncState === 'SYNCING'
                    ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
                    : cloudSyncState === 'ERROR'
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">
                    {cloudUser
                      ? `${isAutoLive ? strings.cloudSyncLive : strings.cloudBadgeManual} · ${
                          cloudUser.email ?? cloudUser.uid
                        }`
                      : strings.cloudSyncTitle}
                  </p>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded border border-current/25">
                    {cloudSyncState === 'LIVE'
                      ? isAutoLive
                        ? strings.cloudSyncBadgeLive
                        : strings.cloudBadgeManual
                      : cloudSyncState === 'CONNECTING' || cloudSyncState === 'SYNCING'
                      ? strings.cloudSyncBadgeConnecting
                      : cloudSyncState === 'ERROR'
                      ? strings.cloudSyncBadgeError
                      : strings.cloudSyncBadgeDisconnected}
                  </span>
                </div>
                <p className="leading-relaxed opacity-90">
                  {cloudUser ? strings.cloudSyncDesc : strings.cloudSyncDisconnected}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-current/15 bg-white/70 dark:bg-slate-900/60 px-3 py-2">
                  <div>
                    <p className="font-semibold">{strings.cloudAutoSyncLabel}</p>
                    <p className="text-[11px] opacity-80">
                      {autoCloudSyncEnabled ? strings.cloudAutoSyncOn : strings.cloudAutoSyncOff}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoCloudSyncEnabled}
                    disabled={cloudActionBusy !== 'IDLE' || cloudSyncState === 'SYNCING'}
                    onClick={() => void setAutoCloudSyncEnabled(!autoCloudSyncEnabled)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors min-h-[34px] disabled:opacity-40 ${
                      autoCloudSyncEnabled
                        ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-900 dark:text-slate-100 hover:bg-slate-300 dark:hover:bg-slate-600'
                    }`}
                  >
                    {autoCloudSyncEnabled
                      ? strings.cloudAutoSyncToggleDisable
                      : strings.cloudAutoSyncToggleEnable}
                  </button>
                </div>
                {cloudSyncError && (
                  <p className="text-rose-700 dark:text-rose-300 font-medium break-words">
                    {cloudSyncError}
                  </p>
                )}
                <div className="pt-1">
                  {!cloudUser ? (
                    <CloudAuthPanel />
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      cloudActionBusy !== 'IDLE' ||
                      cloudSyncState === 'SYNCING' ||
                      cloudSyncState === 'CONNECTING'
                    }
                    onClick={() => void pushCloudSyncNow()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white font-semibold disabled:opacity-40"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        cloudActionBusy === 'SYNCING_TO_CLOUD' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>{strings.cloudSyncPushNowBtn}</span>
                  </button>
                  <button
                    type="button"
                    disabled={
                      cloudActionBusy !== 'IDLE' ||
                      cloudSyncState === 'SYNCING' ||
                      cloudSyncState === 'CONNECTING'
                    }
                    onClick={() => void restoreCloudStateOnly()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold disabled:opacity-40"
                  >
                    <CloudDownload className="w-3.5 h-3.5" />
                    <span>{strings.cloudSyncRestoreOnlyBtn}</span>
                  </button>
                  <button
                    type="button"
                    disabled={
                      cloudActionBusy !== 'IDLE' ||
                      cloudSyncState === 'SYNCING' ||
                      cloudSyncState === 'CONNECTING'
                    }
                    onClick={() => void backupAndShareCloud()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 font-semibold disabled:opacity-40"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{strings.cloudSyncBackupShareBtn}</span>
                  </button>
                  <button
                    type="button"
                    disabled={cloudActionBusy !== 'IDLE'}
                    onClick={() => void signOutCloudSync()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-300 text-rose-600 font-medium disabled:opacity-40"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{strings.cloudSyncDisableBtn}</span>
                  </button>
                </div>
              )}
            </div>
              </div>
            );
          })()}

          <div
            className={`p-3 rounded-lg border ${
              driveStatus.isConnected
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : driveStatus.oauthConfigured
                ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
            }`}
          >
            <p className="font-semibold">
              {driveStatus.isConnected
                ? `${strings.driveConnectedAs}: ${driveStatus.connectedEmail}`
                : driveStatus.oauthConfigured
                ? isAr
                  ? 'Google Drive جاهز للاتصال'
                  : 'Google Drive Ready'
                : isAr
                ? 'مطلوب معرّف عميل Google OAuth للربط'
                : 'Google OAuth Web Client ID Needed'}
            </p>
            <p className="mt-1 leading-relaxed">
              {isAr ? driveStatus.statusMessageAr : driveStatus.statusMessageEn}
            </p>
            {settings.lastSyncAt && (
              <p className="mt-1 text-[11px] opacity-80">
                {isAr ? 'آخر مزامنة:' : 'Last sync:'}{' '}
                <span className="ltr-run font-mono-num">
                  {formatInstantDisplay(settings.lastSyncAt, settings.timeZone, settings.numerals)}
                </span>
              </p>
            )}
            {driveProgressText && (
              <p className="mt-1.5 font-semibold animate-pulse">{driveProgressText}</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">{strings.driveClientIdLabel}</label>
              <input
                type="text"
                value={textDrafts.googleClientId}
                onChange={(e) => handleDraftFieldChange('googleClientId', e.target.value)}
                onBlur={() => commitDraftField('googleClientId', textDrafts.googleClientId)}
                placeholder="1234567890-xxxxx.apps.googleusercontent.com"
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
              />
              <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">
                {strings.driveNeedsClientIdNote}
              </p>
            </div>
            <div>
              <label className="block font-medium mb-1">
                {isAr ? 'بريد حساب المالك المسموح (اختياري للقفل)' : 'Expected Owner Google Email (optional)'}
              </label>
              <input
                type="email"
                value={textDrafts.expectedOwnerEmail}
                onChange={(e) => handleDraftFieldChange('expectedOwnerEmail', e.target.value)}
                onBlur={() => commitDraftField('expectedOwnerEmail', textDrafts.expectedOwnerEmail)}
                placeholder="owner@gmail.com"
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
              />
            </div>
          </div>

          <details className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3">
            <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
              {isAr
                ? 'إعدادات OAuth لنسخة ويندوز (localhost) والأندرويد (APK) — اختياري'
                : 'Windows Desktop (localhost) & Android APK OAuth Overrides (Optional)'}
            </summary>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
              <div>
                <label className="block font-medium mb-1">
                  {isAr ? 'معرّف عميل ويندوز (Desktop Client ID)' : 'Windows Desktop Client ID'}
                </label>
                <input
                  type="text"
                  value={platformOAuth.desktopClientId}
                  onChange={(e) =>
                    setPlatformOAuth(
                      savePlatformOAuthOverrides({ desktopClientId: e.target.value })
                    )
                  }
                  placeholder="xxxx-desktop.apps.googleusercontent.com"
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">
                  {isAr ? 'معرّف عميل أندرويد (Android Client ID)' : 'Android OAuth Client ID'}
                </label>
                <input
                  type="text"
                  value={platformOAuth.androidClientId}
                  onChange={(e) =>
                    setPlatformOAuth(
                      savePlatformOAuthOverrides({ androidClientId: e.target.value })
                    )
                  }
                  placeholder="xxxx-android.apps.googleusercontent.com"
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">
                  {isAr ? 'مخطط رابط العودة للأندرويد (Scheme)' : 'Android Redirect Scheme'}
                </label>
                <input
                  type="text"
                  value={platformOAuth.androidRedirectScheme}
                  onChange={(e) =>
                    setPlatformOAuth(
                      savePlatformOAuthOverrides({ androidRedirectScheme: e.target.value })
                    )
                  }
                  placeholder="com.repairshop.app"
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
                />
              </div>
            </div>
            <p className="mt-2 text-[11px] text-slate-500 leading-relaxed">
              {isAr
                ? 'على ويندوز يفتح التطبيق متصفح النظام وينتظر الرد على http://127.0.0.1:<port>/oauth/callback. على أندرويد يرصد التطبيق خدمات Google Play تلقائياً وإن لم تتوفر يتحول للمتصفح المخصص.'
                : 'On Windows, sign-in opens the system browser and awaits http://127.0.0.1:<port>/oauth/callback. On Android, Google Play Services is detected automatically with Custom Tabs fallback.'}
            </p>
          </details>

          <div className="flex flex-wrap items-center gap-2">
            {!driveStatus.isConnected && (
              <GoogleSignInButton
                label={strings.signInWithGoogleDrive}
                disabled={!driveStatus.oauthConfigured || driveBusy !== 'IDLE'}
                onClick={() => void connectGoogleDrive()}
              />
            )}
            <button
              type="button"
              disabled={!driveStatus.oauthConfigured || driveBusy !== 'IDLE'}
              onClick={() => void syncWithGoogleDrive()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white font-semibold disabled:opacity-40"
            >
              <UploadCloud className="w-4 h-4" />
              <span>{driveBusy === 'SYNCING' ? strings.syncingNow : strings.syncNow}</span>
            </button>
            <button
              type="button"
              disabled={!driveStatus.oauthConfigured || driveBusy !== 'IDLE'}
              onClick={() => void restoreFromGoogleDrive()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold disabled:opacity-40"
            >
              <CloudDownload className="w-4 h-4" />
              <span>
                {driveBusy === 'RESTORING' ? strings.restoringNow : strings.restoreFromGoogleDrive}
              </span>
            </button>
            {driveStatus.isConnected && (
              <button
                type="button"
                disabled={driveBusy !== 'IDLE'}
                onClick={() => void disconnectGoogleDrive(false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-300 text-rose-600 font-medium"
              >
                <LogOut className="w-4 h-4" />
                <span>{strings.signOutGoogleDrive}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => runWithPinChallenge(handleExportJson)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="w-4 h-4" />
              <span>{strings.exportJsonBackup}</span>
            </button>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
              <Upload className="w-4 h-4" />
              <span>{strings.importJsonBackup}</span>
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  if (!file) return;
                  runWithPinChallenge(() => {
                    void handleImportJson(file);
                  });
                }}
              />
            </label>
            <button
              type="button"
              disabled={!driveStatus.oauthConfigured || driveBusy !== 'IDLE'}
              onClick={() =>
                void createDriveBackup('DATA_ONLY').then((r) => {
                  if (r.ok) showToast(isAr ? 'تم إنشاء مجلد نسخ احتياطي (بيانات) على Drive' : 'Drive data backup created');
                  else if (r.error) showToast(r.error);
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium disabled:opacity-40"
            >
              <FolderPlus className="w-4 h-4" />
              <span>{strings.driveBackupFolderBtn}</span>
            </button>
            <button
              type="button"
              disabled={!driveStatus.oauthConfigured || driveBusy !== 'IDLE'}
              onClick={() =>
                void createDriveBackup('FULL').then((r) => {
                  if (r.ok) showToast(isAr ? 'تم إنشاء نسخة احتياطية كاملة (بيانات + وسائط) على Drive' : 'Full Drive backup created');
                  else if (r.error) showToast(r.error);
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 font-medium disabled:opacity-40"
            >
              <FolderPlus className="w-4 h-4" />
              <span>{isAr ? 'نسخة كاملة على Drive (+الوسائط)' : 'Full Drive Backup (+Media)'}</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(buildRedactedDiagnostics(state)).catch(() => {});
                showToast(strings.diagnosticsCopied);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium"
            >
              <ClipboardCopy className="w-4 h-4" />
              <span>{strings.copyDiagnostics}</span>
            </button>
          </div>

          {state.backups.length > 0 && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
              <p className="font-semibold text-[11px] text-slate-500">
                {isAr ? 'سجل النسخ الاحتياطية الحديثة:' : 'Recent Backups:'}
              </p>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {state.backups.slice(0, 8).map((b) => (
                  <div
                    key={b.uuid}
                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-800/50 text-[11px]"
                  >
                    <span className="font-mono-num ltr-run font-medium">{b.folderName}</span>
                    <span className="text-slate-500">
                      {b.mode} · {b.copiedItems}/{b.totalItems} · {b.status}
                    </span>
                    <span className="ltr-run font-mono-num text-slate-500">
                      {formatInstantDisplay(b.createdAt, settings.timeZone, settings.numerals)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Section>

      {/* 5. Media & 7. Accounts & 8. PDF Defaults */}
      <Section title={`${strings.settingsAccounts} & ${strings.settingsPdfDefaults}`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-medium mb-1">
              {isAr ? 'التعامل الافتراضي مع المصاريف في التوزيع' : 'Default Expense Handling'}
            </label>
            <select
              value={settings.defaultExpenseHandling}
              onChange={(e) =>
                updateSettings({
                  defaultExpenseHandling: e.target.value as ExpenseDefaultHandling,
                })
              }
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ASK_EACH_TIME">{isAr ? 'اسأل كل مرة' : 'Ask each time'}</option>
              <option value="DEDUCT">{strings.deductExpenses}</option>
              <option value="DO_NOT_DEDUCT">{strings.doNotDeductExpenses}</option>
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">
              {isAr ? 'مقاس ورق PDF' : 'PDF Paper Size'}
            </label>
            <select
              value={settings.pdfPaperSize}
              onChange={(e) => updateSettings({ pdfPaperSize: e.target.value as PdfPaperSize })}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="A4">A4</option>
              <option value="A5">A5</option>
              <option value="ROLL_80">80mm Roll</option>
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">
              {isAr ? 'لغة PDF الافتراضية' : 'PDF Language'}
            </label>
            <select
              value={settings.pdfLanguage}
              onChange={(e) => updateSettings({ pdfLanguage: e.target.value as PdfLanguage })}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="BILINGUAL">ثنائي اللغة / Bilingual</option>
              <option value="AR">العربية</option>
              <option value="EN">English</option>
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">
              {isAr ? 'أقصى طول لصورة الضغط' : 'Photo Long Edge (px)'}
            </label>
            <select
              value={settings.photoLongEdgePx}
              onChange={(e) =>
                updateSettings({ photoLongEdgePx: Number(e.target.value) as 1280 | 1600 | 2048 })
              }
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value={1280}>1280 px</option>
              <option value={1600}>1600 px</option>
              <option value={2048}>2048 px</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="button"
              disabled={cleanableCacheBytes === 0}
              onClick={() => {
                void prunePreviewCache().then(({ freedBytes }) => {
                  showToast(
                    isAr
                      ? `تم تنظيف ${(freedBytes / 1024).toFixed(1)} KB من الملفات المرفوعة لـ Drive فقط (بقيت الملفات غير المرفوعة آمنة)`
                      : `Freed ${(freedBytes / 1024).toFixed(1)} KB of Drive-backed cache (un-uploaded files kept safe)`
                  );
                });
              }}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium disabled:opacity-50"
            >
              {isAr
                ? `تنظيف الكاش المرفوع لـ Drive (${(cleanableCacheBytes / 1024).toFixed(1)} / ${(mediaBytes / 1024).toFixed(1)} KB)`
                : `Clean Drive-backed cache (${(cleanableCacheBytes / 1024).toFixed(1)} / ${(mediaBytes / 1024).toFixed(1)} KB)`}
            </button>
          </div>
        </div>
      </Section>

      {/* 9. Trash & Restore */}
      <Section title={strings.settingsTrash}>
        <div className="space-y-3 text-xs">
          {deletedRecords.length === 0 &&
          deletedExpenses.length === 0 &&
          deletedLists.length === 0 &&
          deletedListItems.length === 0 ? (
            <p className="text-slate-500">{isAr ? 'سلة المحذوفات فارغة' : 'Trash is empty'}</p>
          ) : (
            <div className="space-y-2">
              {deletedRecords.map((r) => (
                <div key={r.uuid} className="flex items-center justify-between p-2 border rounded-lg border-slate-200 dark:border-slate-800">
                  <span>
                    <strong className="ltr-run">{r.recordId}</strong> · {r.customerName}
                  </span>
                  <button
                    type="button"
                    onClick={() => runWithPinChallenge(() => restoreRecord(r.uuid))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{strings.restore}</span>
                  </button>
                </div>
              ))}
              {deletedExpenses.map((e) => (
                <div key={e.uuid} className="flex items-center justify-between p-2 border rounded-lg border-slate-200 dark:border-slate-800">
                  <span className="inline-flex flex-wrap items-center gap-1">
                    <strong className="ltr-run">{e.expenseNo}</strong> · {e.category} (
                    <MoneyText
                      amount={e.amount}
                      currency={settings.currency}
                      numerals={settings.numerals}
                    />
                    )
                  </span>
                  <button
                    type="button"
                    onClick={() => runWithPinChallenge(() => restoreExpense(e.uuid))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{strings.restore}</span>
                  </button>
                </div>
              ))}
              {deletedLists.map((l) => (
                <div key={l.uuid} className="flex items-center justify-between p-2 border rounded-lg border-slate-200 dark:border-slate-800">
                  <span>{l.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      runWithPinChallenge(() => {
                        const nowIso = new Date().toISOString();
                        updateState((prev) => ({
                          ...prev,
                          customLists: prev.customLists.map((x) =>
                            x.uuid === l.uuid
                              ? { ...x, deletedAt: null, updatedAt: nowIso, revision: x.revision + 1 }
                              : x
                          ),
                        }));
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{strings.restore}</span>
                  </button>
                </div>
              ))}
              {deletedListItems.map((item) => {
                const parentList = customLists.find((l) => l.uuid === item.listUuid);
                return (
                  <div key={item.uuid} className="flex items-center justify-between p-2 border rounded-lg border-slate-200 dark:border-slate-800">
                    <span>
                      {parentList ? `${parentList.name}: ` : ''}
                      {item.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        runWithPinChallenge(() => {
                          const nowIso = new Date().toISOString();
                          updateState((prev) => ({
                            ...prev,
                            listItems: prev.listItems.map((x) =>
                              x.uuid === item.uuid
                                ? { ...x, deletedAt: null, updatedAt: nowIso, revision: x.revision + 1 }
                                : x
                            ),
                          }));
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{strings.restore}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Section>

      {/* 10. Security & App Lock + 11. Data Tools */}
      <Section title={`${strings.settingsSecurity} & ${strings.settingsDataTools}`}>
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <Lock className="w-4 h-4 text-slate-500" />
            <input
              type="password"
              inputMode="numeric"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              placeholder={isAr ? 'تعيين رمز PIN للقفل (مثلاً 1234)' : 'Set App Lock PIN'}
              className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
            <button
              type="button"
              onClick={() => {
                const trimmed = newPin.trim();
                if (!trimmed) return;
                runWithPinChallenge(() => {
                  void hashPinSecure(trimmed).then((pinHash) => {
                    updateSettings({
                      appLockEnabled: true,
                      appLockPinHash: pinHash,
                    });
                    setNewPin('');
                    showToast(isAr ? 'تم تفعيل قفل التطبيق (PBKDF2)' : 'App Lock enabled (PBKDF2)');
                  });
                });
              }}
              className="px-3 py-1.5 rounded bg-slate-900 dark:bg-sky-600 text-white font-medium"
            >
              {isAr ? 'تفعيل القفل' : 'Enable Lock'}
            </button>
            {settings.appLockEnabled && (
              <button
                type="button"
                onClick={() =>
                  runWithPinChallenge(() =>
                    updateSettings({ appLockEnabled: false, appLockPinHash: null })
                  )
                }
                className="px-3 py-1.5 rounded border border-rose-300 text-rose-600"
              >
                {isAr ? 'إلغاء القفل' : 'Disable Lock'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2">
              <span className="font-medium">
                {isAr ? 'مهلة القفل التلقائي' : 'Auto-lock delay'}
              </span>
              <select
                value={settings.appLockDelaySec}
                onChange={(e) =>
                  updateSettings({ appLockDelaySec: Number(e.target.value) as 0 | 30 | 60 | 300 })
                }
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value={0}>{isAr ? 'فوري عند الخروج' : 'Immediate'}</option>
                <option value={30}>{isAr ? '30 ثانية' : '30 seconds'}</option>
                <option value={60}>{isAr ? 'دقيقة واحدة' : '1 minute'}</option>
                <option value={300}>{isAr ? '5 دقائق' : '5 minutes'}</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.hideContentInRecents}
                onChange={(e) => updateSettings({ hideContentInRecents: e.target.checked })}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span className="font-medium">
                {isAr
                  ? 'إخفاء المحتوى في شاشة التطبيقات المفتوحة / عند فقدان التركيز'
                  : 'Hide screen content in app switcher / on blur'}
              </span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.sensitiveScreenLock}
                onChange={(e) => {
                  const checked = e.target.checked;
                  runWithPinChallenge(() => updateSettings({ sensitiveScreenLock: checked }));
                }}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span className="font-medium">
                {isAr
                  ? 'طلب رمز PIN قبل الإجراءات الحساسة (النسخ/المسح/الاستعادة)'
                  : 'Require PIN before sensitive actions (Backup/Wipe/Restore)'}
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIntegrityReport(runIntegrityCheck(state))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>{strings.checkIntegrity}</span>
            </button>
            <button
              type="button"
              onClick={() => exportExpensesCsv(expenses)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
            >
              CSV: {strings.expenses}
            </button>
            <button
              type="button"
              onClick={() =>
                exportAccountsCsv(state.payments, state.records, state.expenses, state.distributions)
              }
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
            >
              CSV: {strings.navAccounts}
            </button>
            <button
              type="button"
              onClick={() =>
                runWithPinChallenge(() => {
                  void requestConfirm({
                    title: strings.wipeLocalData,
                    message: isAr
                      ? 'سيتم مسح كافة السجلات والمصاريف والوسائط المحلية وإعادة التهيئة! هل أنت متأكد؟'
                      : 'Wipe all local records, expenses, and cached media and reset? Are you sure?',
                    confirmLabel: strings.wipeLocalData,
                    tone: 'danger',
                  }).then((ok) => {
                    if (!ok) return;
                    void clearLocalDataAndReset().then((res) => {
                      if (res.ok) {
                        showToast(isAr ? 'تم مسح البيانات المحلية بنجاح' : 'Local data wiped');
                      } else if (res.error) {
                        showToast(res.error);
                      }
                    });
                  });
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 font-medium ms-auto"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{strings.wipeLocalData}</span>
            </button>
          </div>

          {integrityReport && (
            <div
              className={`p-3 rounded-lg border ${
                integrityReport.passed
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 text-rose-800 dark:text-rose-200'
              }`}
            >
              <p className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {integrityReport.passed
                    ? isAr
                      ? 'اجتاز فحص السلامة بنجاح (معادلة الحفظ متوازنة = 0)'
                      : 'Integrity check passed (Conservation delta = 0)'
                    : isAr
                    ? `تم رصد ${integrityReport.issues.length} ملاحظة`
                    : `${integrityReport.issues.length} issue(s) found`}
                </span>
              </p>
              {integrityReport.issues.map((iss, idx) => (
                <p key={idx} className="mt-1">
                  [{iss.code}] {iss.message}
                </p>
              ))}
            </div>
          )}
        </div>
      </Section>

      {/* 12. About & Privacy */}
      <Section title={strings.settingsAbout}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span>
            Repair Shop Ledger v2.0 · Offline-first IndexedDB + Google Drive REST (drive.file) · Fonts: Cairo & IBM Plex Sans Arabic (OFL)
          </span>
          <button
            type="button"
            onClick={() => setShowPrivacyModal(true)}
            className="underline text-sky-600 font-medium"
          >
            {isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}
          </button>
        </div>
      </Section>

      {showPrivacyModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs leading-relaxed">
            <h3 className="text-base font-bold">{isAr ? 'الخصوصية وحماية البيانات' : 'Privacy Policy'}</h3>
            <p>
              {isAr
                ? 'تُحفظ كافة السجلات والمدفوعات والمصاريف والوسائط محلياً على جهازك (IndexedDB) وعند ربط Google Drive تُحفظ فقط في مجلد التطبيق بصلاحية drive.file. لا توجد أي تحليلات أو إعلانات أو مشاركة مع أطراف ثالثة. لا يتم تسجيل أي مكالمات أو صوتيات تلقائياً مطلقاً.'
                : 'All records, payments, expenses, and media are stored locally in IndexedDB and synced only to your own Google Drive via drive.file when connected. Zero analytics, ads, or third-party data sharing. No automatic call or audio recording.'}
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white"
              >
                {strings.close}
              </button>
            </div>
          </div>
        </div>
      )}

      <PinChallengeModal
        open={pendingPinAction !== null}
        onCancel={() => setPendingPinAction(null)}
        onSuccess={() => {
          const action = pendingPinAction;
          setPendingPinAction(null);
          action?.();
        }}
      />
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2">
      {title}
    </h2>
    {children}
  </section>
);
