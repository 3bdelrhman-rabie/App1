import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  CloudDownload,
  CloudOff,
  Download,
  Home,
  ListChecks,
  LogOut,
  Menu,
  PieChart,
  Receipt,
  RefreshCw,
  Settings as SettingsIcon,
  Share2,
  Smartphone,
  UploadCloud,
  Wrench,
  X,
} from 'lucide-react';
import { buildRedactedDiagnostics } from '../data/db';
import { getDriveRuntimeStatus } from '../data/driveClient';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { type NavSection, useShopStore } from '../state/useShopStore';
import { CloudAuthPanel } from './CloudAuthPanel';
import { GoogleSignInButton } from './MediaGallery';

export const Layout: React.FC<{
  children: React.ReactNode;
  onQuickNewRecord: () => void;
  onQuickNewExpense: () => void;
  onSelectNav?: (nav: NavSection) => void;
}> = ({ children, onQuickNewRecord, onSelectNav }) => {
  const {
    state,
    strings,
    activeNav,
    setActiveNav,
    toast,
    showToast,
    updateState,
    syncCenterOpen,
    setSyncCenterOpen,
    driveHasActiveSession,
    driveBusy,
    driveProgressText,
    driveConflicts,
    clearDriveConflicts,
    connectGoogleDrive,
    disconnectGoogleDrive,
    syncWithGoogleDrive,
    refreshFromGoogleDrive,
    restoreFromGoogleDrive,
    retryAllFailedMedia,
    cloudUser,
    cloudSyncState,
    cloudSyncError,
    cloudActionBusy,
    autoCloudSyncEnabled,
    cloudAutoSyncConfirmed,
    setAutoCloudSyncEnabled,
    signInCloudSync,
    signOutCloudSync,
    pushCloudSyncNow,
    restoreCloudStateOnly,
    backupAndShareCloud,
  } = useShopStore();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  if (!state) return null;

  const pendingOutbox = state.outbox.length;
  const failedMedia = state.media.filter((m) => m.status === 'FAILED').length;
  const pendingMediaCount = state.media.filter(
    (m) => !m.deletedAt && !m.driveFileId && Boolean(m.localDataUrl)
  ).length;
  const driveStatus = getDriveRuntimeStatus(state, driveHasActiveSession);

  const isAutoLive = cloudSyncState === 'LIVE' && autoCloudSyncEnabled && cloudAutoSyncConfirmed;
  const isManualLive = cloudSyncState === 'LIVE' && !isAutoLive;

  const syncKind: 'SYNCED' | 'PENDING' | 'LOCAL' | 'ATTENTION' =
    cloudSyncState === 'ERROR' || failedMedia > 0
      ? 'ATTENTION'
      : cloudSyncState === 'CONNECTING' || cloudSyncState === 'SYNCING'
      ? 'PENDING'
      : isAutoLive
      ? 'SYNCED'
      : isManualLive
      ? 'PENDING'
      : driveStatus.isConnected
      ? pendingOutbox > 0 || pendingMediaCount > 0
        ? 'PENDING'
        : 'SYNCED'
      : 'LOCAL';

  const navItems: Array<{ id: NavSection; label: string; icon: React.ReactNode }> = [
    { id: 'HOME', label: strings.navHome, icon: <Home className="w-5 h-5" /> },
    { id: 'RECORDS', label: strings.navRecords, icon: <Smartphone className="w-5 h-5" /> },
    { id: 'LISTS', label: strings.navLists, icon: <ListChecks className="w-5 h-5" /> },
    { id: 'EXPENSES', label: strings.navExpenses, icon: <Receipt className="w-5 h-5" /> },
    { id: 'ACCOUNTS', label: strings.navAccounts, icon: <PieChart className="w-5 h-5" /> },
    { id: 'SETTINGS', label: strings.navSettings, icon: <SettingsIcon className="w-5 h-5" /> },
  ];

  const handleCopyDiagnostics = async () => {
    const diag = buildRedactedDiagnostics(state);
    try {
      await navigator.clipboard.writeText(diag);
      showToast(strings.diagnosticsCopied);
    } catch {
      showToast(strings.diagnosticsCopied);
    }
  };

  const handleClearFailedMedia = (mediaUuid: string) => {
    updateState((prev) => ({
      ...prev,
      media: prev.media.map((m) =>
        m.uuid === mediaUuid ? { ...m, status: 'PENDING', lastError: null, attempts: 0 } : m
      ),
    }));
  };

  const renderSyncBadge = () => {
    const label =
      cloudSyncState === 'LIVE'
        ? isAutoLive
          ? strings.cloudSyncBadgeLive
          : strings.cloudBadgeManual
        : cloudSyncState === 'CONNECTING' || cloudSyncState === 'SYNCING'
        ? strings.cloudSyncBadgeConnecting
        : syncKind === 'SYNCED'
        ? strings.syncSynced
        : syncKind === 'PENDING'
        ? strings.syncPending
        : syncKind === 'LOCAL'
        ? strings.syncLocalMode
        : strings.syncNeedsAttention;
    const tone =
      syncKind === 'SYNCED'
        ? 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/50 dark:border-emerald-800'
        : syncKind === 'PENDING'
        ? 'text-sky-700 bg-sky-50 border-sky-200 dark:text-sky-300 dark:bg-sky-950/50 dark:border-sky-800'
        : syncKind === 'LOCAL'
        ? 'text-slate-700 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-slate-800 dark:border-slate-700'
        : 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/50 dark:border-amber-800';

    return (
      <button
        type="button"
        onClick={() => setSyncCenterOpen(true)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${tone}`}
        aria-label={strings.syncCenterTitle}
      >
        {syncKind === 'SYNCED' ? (
          <CheckCircle2 className="w-3.5 h-3.5" />
        ) : syncKind === 'PENDING' ? (
          <RefreshCw className="w-3.5 h-3.5" />
        ) : syncKind === 'LOCAL' ? (
          <UploadCloud className="w-3.5 h-3.5" />
        ) : (
          <AlertTriangle className="w-3.5 h-3.5" />
        )}
        <span>{label}</span>
      </button>
    );
  };

  const navContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-e border-slate-200 dark:border-slate-800">
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          {state.settings.shopLogoDataUrl ? (
            <img
              src={state.settings.shopLogoDataUrl}
              alt={state.settings.shopName}
              className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-slate-900 dark:bg-sky-600 text-white flex items-center justify-center shrink-0">
              <Wrench className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {state.settings.shopName}
            </p>
            <div className="mt-1">{renderSyncBadge()}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label={strings.closeMenu}
          className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px] min-w-[44px] flex items-center justify-center"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {navItems.map((item) => {
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (onSelectNav) onSelectNav(item.id);
                else setActiveNav(item.id);
                setDrawerOpen(false);
              }}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors min-h-[44px] ${
                active
                  ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
        {!isInstalled && isInstallable && (
          <button
            type="button"
            onClick={() => void install()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-sky-600 text-white text-xs font-medium hover:bg-sky-700 min-h-[40px]"
          >
            <Download className="w-4 h-4" />
            <span>{strings.installApp}</span>
          </button>
        )}
        {!isInstalled && !isInstallable && isIOS && (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px]"
          >
            <Download className="w-4 h-4" />
            <span>{strings.installApp} (iOS)</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop persistent drawer (260px) */}
      <aside className="hidden lg:block w-64 shrink-0 no-print sticky top-0 h-screen">
        {navContent}
      </aside>

      {/* Mobile slide-over modal drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print" role="dialog" aria-modal="true">
          <div className="w-72 max-w-[85vw] h-full shadow-xl">{navContent}</div>
          <div
            className="flex-1 bg-black/50 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean 3-zone Top Bar Contract */}
        <header className="no-print sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 py-3 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={strings.openMenu}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base lg:text-lg font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
              {navItems.find((n) => n.id === activeNav)?.label ?? strings.appName}
            </h1>
          </div>

          <div className="hidden md:flex items-center gap-5 text-sm font-medium text-slate-600 dark:text-slate-300">
            {navItems.slice(0, 5).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (onSelectNav) onSelectNav(item.id);
                  else setActiveNav(item.id);
                }}
                className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
                  activeNav === item.id
                    ? 'text-slate-900 dark:text-white border-b-2 border-slate-900 dark:border-sky-400'
                    : 'hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onQuickNewRecord}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 dark:hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              {strings.newRecord}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>

      {/* Offline Banner */}
      {!isOnline && (
        <div className="no-print fixed bottom-4 end-4 z-40 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white shadow-lg">
          <CloudOff className="w-4 h-4" />
          <span>{strings.offlineBanner}</span>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className="no-print fixed bottom-4 start-4 z-50 rounded-lg bg-slate-900 dark:bg-slate-800 text-white px-4 py-2.5 text-sm shadow-lg border border-slate-700"
        >
          {toast}
        </div>
      )}

      {/* Sync & Upload Center Modal */}
      {syncCenterOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 no-print" role="dialog" aria-modal="true">
          <div className="w-full max-w-xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-bold">{strings.syncCenterTitle}</h2>
              <button
                type="button"
                onClick={() => setSyncCenterOpen(false)}
                aria-label={strings.close}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto text-sm">
              {/* 1. Real-Time Multi-Device Auto-Sync (Firebase) */}
              <div
                className={`p-3.5 rounded-lg border space-y-2.5 ${
                  cloudSyncState === 'LIVE'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : cloudSyncState === 'ERROR'
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                    : cloudSyncState === 'CONNECTING' || cloudSyncState === 'SYNCING'
                    ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">{strings.cloudSyncTitle}</p>
                    <p className="text-xs mt-0.5 opacity-90">
                      {cloudUser
                        ? `${strings.driveConnectedAs}: ${cloudUser.email ?? cloudUser.uid}`
                        : strings.cloudSyncDisconnected}
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded border border-current/25 shrink-0">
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
                <p className="text-xs leading-relaxed opacity-85">{strings.cloudSyncDesc}</p>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-current/15 bg-white/70 dark:bg-slate-900/60 px-3 py-2">
                  <div>
                    <p className="text-xs font-semibold">{strings.cloudAutoSyncLabel}</p>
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
                  <p className="text-xs text-rose-700 dark:text-rose-300 font-medium break-words">
                    {cloudSyncError}
                  </p>
                )}
                <div className="pt-1">
                  {!cloudUser ? (
                    <CloudAuthPanel compact />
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
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold disabled:opacity-40 min-h-[38px]"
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
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs font-semibold disabled:opacity-40 min-h-[38px]"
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
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 text-xs font-semibold disabled:opacity-40 min-h-[38px]"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>{strings.cloudSyncBackupShareBtn}</span>
                      </button>
                      <button
                        type="button"
                        disabled={cloudActionBusy !== 'IDLE'}
                        onClick={() => void signOutCloudSync()}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 text-xs font-medium disabled:opacity-40 min-h-[38px]"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>{strings.cloudSyncDisableBtn}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* 2. Google Drive Media Backup */}
              <div
                className={`p-3.5 rounded-lg border ${
                  driveStatus.isConnected
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : driveStatus.oauthConfigured
                    ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                }`}
              >
                <p className="font-semibold mb-1">
                  {driveStatus.isConnected
                    ? `${strings.driveConnectedAs}: ${driveStatus.connectedEmail}`
                    : strings.settingsDriveSync}
                </p>
                <p className="text-xs leading-relaxed">
                  {state.settings.language === 'ar'
                    ? driveStatus.statusMessageAr
                    : driveStatus.statusMessageEn}
                </p>
                {driveProgressText && (
                  <p className="mt-2 text-xs font-semibold animate-pulse">{driveProgressText}</p>
                )}
              </div>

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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold disabled:opacity-40 min-h-[40px]"
                >
                  <UploadCloud className="w-4 h-4" />
                  <span>{driveBusy === 'SYNCING' ? strings.syncingNow : strings.syncNow}</span>
                </button>
                <button
                  type="button"
                  disabled={!driveStatus.oauthConfigured || driveBusy !== 'IDLE'}
                  onClick={() => void refreshFromGoogleDrive()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 text-xs font-semibold disabled:opacity-40 min-h-[40px]"
                >
                  <RefreshCw className={`w-4 h-4 ${driveBusy === 'RESTORING' ? 'animate-spin' : ''}`} />
                  <span>{driveBusy === 'RESTORING' ? strings.refreshingNow : strings.driveRefresh}</span>
                </button>
                <button
                  type="button"
                  disabled={!driveStatus.oauthConfigured || driveBusy !== 'IDLE'}
                  onClick={() => void restoreFromGoogleDrive()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold disabled:opacity-40 min-h-[40px]"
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
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 text-xs"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{strings.signOutGoogleDrive}</span>
                  </button>
                )}
              </div>

              {driveConflicts.length > 0 && (
                <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-800 dark:text-amber-300">
                      {strings.driveConflictsTitle} ({driveConflicts.length})
                    </span>
                    <button
                      type="button"
                      onClick={clearDriveConflicts}
                      className="text-amber-700 underline"
                    >
                      {strings.clear}
                    </button>
                  </div>
                  <ul className="space-y-1">
                    {driveConflicts.slice(0, 8).map((c, idx) => (
                      <li key={`${c.uuid}-${idx}`} className="flex items-center justify-between gap-2">
                        <span>{c.entityType}</span>
                        <span className="ltr-run font-mono-num">{c.code}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <h3 className="font-semibold mb-2">
                  {state.settings.language === 'ar' ? 'قائمة انتظار المزامنة' : 'Pending Outbox'} (
                  <span className="tabular-nums">{state.outbox.length}</span>)
                </h3>
                {state.outbox.length === 0 ? (
                  <p className="text-xs text-slate-500">{strings.noResults}</p>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {state.outbox.slice(0, 15).map((op) => (
                      <li key={op.uuid} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-semibold">{op.entityType}</span>
                          <span className="mx-1.5 text-slate-400">·</span>
                          <span className="ltr-run font-mono-num">{op.label}</span>
                        </div>
                        <span className="text-slate-500">{op.status}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {state.media.filter((m) => m.status === 'FAILED').length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="font-semibold">
                      {state.settings.language === 'ar' ? 'ملفات وسائط متعثرة' : 'Failed Media Uploads'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => void retryAllFailedMedia()}
                      className="text-xs text-sky-600 underline font-medium"
                    >
                      {strings.retryAll}
                    </button>
                  </div>
                  <ul className="space-y-2">
                    {state.media
                      .filter((m) => m.status === 'FAILED')
                      .map((m) => (
                        <li
                          key={m.uuid}
                          className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-800 flex items-center justify-between gap-2 text-xs"
                        >
                          <span>
                            {m.slot} · {m.lastError ?? 'Failed'}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleClearFailedMedia(m.uuid)}
                            className="px-2.5 py-1 rounded bg-slate-900 text-white"
                          >
                            {strings.retry}
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900/60">
              <button
                type="button"
                onClick={handleCopyDiagnostics}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ClipboardCopy className="w-4 h-4" />
                <span>{strings.copyDiagnostics}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSyncCenterOpen(false);
                  setActiveNav('SETTINGS');
                }}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold"
              >
                {strings.navSettings}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* iOS Install Guide */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 no-print" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 p-6 border border-slate-200 dark:border-slate-800 shadow-xl">
            <h3 className="text-base font-bold mb-2">{strings.installApp} (iOS Safari)</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {state.settings.language === 'ar'
                ? '1. اضغط على زر المشاركة (Share) في شريط Safari.\n2. اختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen).'
                : '1. Tap the Share button in Safari.\n2. Tap Add to Home Screen.'}
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full py-2.5 rounded-lg bg-slate-900 text-white text-sm font-medium"
            >
              {strings.close}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
