import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  clearLocalDatabaseState,
  formatExpenseNo,
  formatRecordId,
  loadAppState,
  pruneMediaCacheToCap,
  runIntegrityCheck,
  saveAppState,
  saveMediaBlob,
} from '../data/db';
import {
  blobToDataUrl,
  createDriveBackupFolder,
  downloadDriveMediaBlob,
  fetchDriveAbout,
  getEffectiveGoogleClientId,
  getEffectiveWebGoogleClientId,
  isValidGoogleClientId,
  requestDriveAccessToken,
  revokeDriveAccessToken,
  runDriveRefresh,
  runDriveRestore,
  runDriveSync,
  uploadPdfBlobToDrive,
} from '../data/driveClient';
import { auth, testConnection } from '../data/firebaseClient';
import {
  buildAppStateFromCloudSnapshot,
  computeStateChangesToSync,
  extractCloudFingerprintsFromSnapshot,
  getSingleEntityFingerprint,
  hasCloudSubcollectionItems,
  isDefaultSeedState,
  mergeCloudSnapshotIntoState,
  planCloudReconcileState,
  sanitizeFirestoreId,
  stripSeedCollections,
  type CloudShopSnapshot,
  type SyncableCollectionName,
} from '../data/firebasePayload';
import {
  deleteSingleEntityFromFirestore,
  fetchFullCloudSnapshot,
  pushStateDiffToFirestore,
  registerWithFirebaseEmail,
  reloadFirebaseCurrentUser,
  resendFirebaseVerificationEmail,
  resolvePendingFirebaseRedirect,
  sendFirebasePasswordReset,
  signInWithFirebaseEmail,
  signInWithFirebaseGoogle,
  signOutFirebase,
  subscribeToShopRealtime,
  uploadSingleEntityToFirestore,
} from '../data/firebaseSync';
import {
  detectPlatformAuthCapabilities,
  type PlatformAuthCapabilities,
} from '../data/platformAuth';
import { getStrings, type Strings } from '../domain/i18n';
import { computePaidTotal, computeRecordPricing } from '../domain/money';
import {
  buildExpenseSearchText,
  buildRecordSearchText,
  normalizeArabicText,
  normalizePhone,
  normalizeSerial,
} from '../domain/normalizers';
import {
  detectAffectedDistributionsForExpenseEdit,
  detectAffectedDistributionsForPaymentEdit,
} from '../domain/settlement';
import { toLocalDateDay } from '../domain/time';
import type {
  AppDatabaseState,
  AuditEvent,
  AuditEventType,
  AuditSubjectType,
  CustomList,
  Distribution,
  DriveConflictItem,
  Expense,
  Handover,
  ListField,
  ListItem,
  MediaAttachment,
  OutboxOp,
  Partner,
  PaymentEntry,
  RecurringExpenseTemplate,
  ServiceRecord,
  ShopSettings,
  StaffMember,
} from '../domain/types';

export type NavSection = 'HOME' | 'RECORDS' | 'LISTS' | 'EXPENSES' | 'ACCOUNTS' | 'SETTINGS';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}

interface ShopContextValue {
  state: AppDatabaseState | null;
  strings: Strings;
  loading: boolean;
  activeNav: NavSection;
  setActiveNav: (nav: NavSection) => void;
  toast: string | null;
  showToast: (msg: string) => void;
  requestConfirm: (options: ConfirmOptions) => Promise<boolean>;
  updateState: (updater: (prev: AppDatabaseState) => AppDatabaseState) => void;
  hasUnsavedDrafts: boolean;
  setHasUnsavedDrafts: (dirty: boolean) => void;
  syncCenterOpen: boolean;
  setSyncCenterOpen: (open: boolean) => void;

  // High-level transactional helpers
  saveRecordTransactional: (params: {
    draftUuid: string;
    existingUuid?: string | null;
    fields: Omit<
      ServiceRecord,
      | 'uuid'
      | 'seq'
      | 'recordId'
      | 'draftUuid'
      | 'customerNameNormalized'
      | 'phone1Normalized'
      | 'phone2Normalized'
      | 'deviceSerialNormalized'
      | 'finalRequiredPrice'
      | 'paidTotal'
      | 'searchText'
      | 'syncState'
      | 'createdAt'
      | 'updatedAt'
      | 'revision'
      | 'deletedAt'
      | 'driveFolderId'
    >;
    pendingPayments: PaymentEntry[];
    pendingMedia: MediaAttachment[];
    actingStaff?: StaffMember | null;
  }) => ServiceRecord;

  softDeleteRecord: (recordUuid: string, actingStaff?: StaffMember | null) => void;
  restoreRecord: (recordUuid: string, actingStaff?: StaffMember | null) => void;

  savePaymentEntry: (
    payment: PaymentEntry,
    isEdit: boolean,
    actingStaff?: StaffMember | null
  ) => void;
  voidPaymentEntry: (
    paymentUuid: string,
    reason: string,
    actingStaff?: StaffMember | null
  ) => void;

  saveExpenseTransactional: (params: {
    draftUuid: string;
    existingUuid?: string | null;
    fields: Omit<
      Expense,
      | 'uuid'
      | 'seq'
      | 'expenseNo'
      | 'draftUuid'
      | 'searchText'
      | 'syncState'
      | 'driveFolderId'
      | 'createdAt'
      | 'updatedAt'
      | 'revision'
      | 'deletedAt'
    >;
    pendingMedia: MediaAttachment[];
    postingTemplateUuid?: string | null;
    actingStaff?: StaffMember | null;
  }) => Expense;

  softDeleteExpense: (expenseUuid: string, reason: string, actingStaff?: StaffMember | null) => void;
  restoreExpense: (expenseUuid: string, actingStaff?: StaffMember | null) => void;

  confirmDistribution: (dist: Distribution, actingStaff?: StaffMember | null) => { ok: boolean; error?: string };
  voidDistribution: (distUuid: string, reason: string, actingStaff?: StaffMember | null) => void;

  markHandover: (handover: Handover, actingStaff?: StaffMember | null) => void;
  revertHandover: (handoverUuid: string, actingStaff?: StaffMember | null) => void;

  updateSettings: (patch: Partial<ShopSettings>, actingStaff?: StaffMember | null) => void;
  appendAudit: (
    prev: AppDatabaseState,
    subjectType: AuditSubjectType,
    subjectUuid: string,
    type: AuditEventType,
    details: Record<string, unknown>,
    actingStaff?: StaffMember | null
  ) => AuditEvent[];

  // Google Drive OAuth (RAM token only), Sync, Restore & Lazy On-Demand Media Download
  driveHasActiveSession: boolean;
  driveBusy: 'IDLE' | 'SIGNING_IN' | 'SYNCING' | 'RESTORING';
  driveProgressText: string | null;
  driveConflicts: DriveConflictItem[];
  clearDriveConflicts: () => void;
  downloadingMediaUuids: string[];
  connectGoogleDrive: () => Promise<boolean>;
  disconnectGoogleDrive: (forgetEmail?: boolean) => Promise<void>;
  syncWithGoogleDrive: () => Promise<boolean>;
  refreshFromGoogleDrive: () => Promise<{ ok: boolean; error?: string }>;
  restoreFromGoogleDrive: () => Promise<{ ok: boolean; error?: string }>;
  createDriveBackup: (mode: 'DATA_ONLY' | 'FULL') => Promise<{ ok: boolean; error?: string }>;
  saveGeneratedPdfToDrive: (record: ServiceRecord, fileName: string, pdfBlob: Blob) => Promise<boolean>;
  downloadMediaOnDemand: (mediaUuid: string, attachmentHint?: MediaAttachment) => Promise<string | null>;
  retryAllFailedMedia: () => Promise<void>;
  prunePreviewCache: () => Promise<{ freedBytes: number }>;
  clearLocalDataAndReset: () => Promise<{ ok: boolean; error?: string }>;

  // Firebase Real-Time / Manual Multi-Device Sync & Per-Item Cloud Controls
  platformCapabilities: PlatformAuthCapabilities | null;
  cloudAuthReady: boolean;
  cloudUser: { uid: string; email: string | null; displayName: string | null } | null;
  unverifiedCloudUser: { uid: string; email: string | null } | null;
  cloudSyncState: 'DISCONNECTED' | 'CONNECTING' | 'LIVE' | 'SYNCING' | 'ERROR';
  cloudSyncError: string | null;
  cloudActionBusy: 'IDLE' | 'SYNCING_TO_CLOUD' | 'RESTORING_FROM_CLOUD' | 'BACKING_UP_CLOUD';
  autoCloudSyncEnabled: boolean;
  cloudAutoSyncConfirmed: boolean;
  setAutoCloudSyncEnabled: (enabled: boolean) => Promise<void>;
  cloudFingerprints: Record<string, string>;
  itemSyncProgress: Record<string, { status: 'UPLOADING' | 'DELETING'; percent: number }>;
  getItemCloudStatus: (
    colName: SyncableCollectionName,
    uuid: string
  ) => 'SIGNED_OUT' | 'UPLOADING' | 'DELETING' | 'SYNCED' | 'MODIFIED' | 'NOT_UPLOADED';
  uploadCloudEntity: (colName: SyncableCollectionName, uuid: string) => Promise<boolean>;
  deleteCloudEntity: (colName: SyncableCollectionName, uuid: string) => Promise<boolean>;
  signInCloudSync: (options?: { preferRedirect?: boolean }) => Promise<boolean>;
  signInCloudEmail: (email: string, password: string) => Promise<boolean>;
  registerCloudEmail: (email: string, password: string) => Promise<boolean>;
  resendCloudVerification: () => Promise<boolean>;
  refreshCloudAuthUser: () => Promise<boolean>;
  sendCloudPasswordReset: (email: string) => Promise<boolean>;
  signOutCloudSync: () => Promise<void>;
  pushCloudSyncNow: () => Promise<boolean>;
  restoreCloudStateOnly: () => Promise<{ ok: boolean; error?: string }>;
  backupAndShareCloud: () => Promise<{ ok: boolean; method?: 'SHARE' | 'DOWNLOAD'; error?: string }>;
}

const ShopContext = createContext<ShopContextValue | null>(null);

const AUTO_CLOUD_SYNC_KEY = 'repairshop_auto_cloud_sync_v1';

function readAutoCloudSyncPref(): boolean {
  try {
    return window.localStorage.getItem(AUTO_CLOUD_SYNC_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeAutoCloudSyncPref(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTO_CLOUD_SYNC_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage restriction
  }
}

function queueOutboxOp(
  outbox: OutboxOp[],
  entityType: OutboxOp['entityType'],
  entityUuid: string,
  label: string,
  nowIso: string
): OutboxOp[] {
  const existingIdx = outbox.findIndex(
    (o) => o.entityType === entityType && o.entityUuid === entityUuid
  );
  if (existingIdx !== -1) {
    const updated = [...outbox];
    updated[existingIdx] = {
      ...updated[existingIdx],
      label,
      status: 'PENDING',
      updatedAt: nowIso,
    };
    return updated;
  }
  return [
    ...outbox,
    {
      uuid: 'op-' + crypto.randomUUID(),
      entityType,
      entityUuid,
      label,
      status: 'PENDING',
      attempts: 0,
      lastError: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

export const ShopProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<AppDatabaseState | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeNav, setActiveNav] = useState<NavSection>('HOME');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  // Volatile RAM-only Google Drive session state (never written to IndexedDB / localStorage)
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [driveTokenExpiresAt, setDriveTokenExpiresAt] = useState<number>(0);
  const [driveBusy, setDriveBusy] = useState<'IDLE' | 'SIGNING_IN' | 'SYNCING' | 'RESTORING'>('IDLE');
  const [driveProgressText, setDriveProgressText] = useState<string | null>(null);
  const [driveConflicts, setDriveConflicts] = useState<DriveConflictItem[]>([]);
  const [downloadingMediaUuids, setDownloadingMediaUuids] = useState<string[]>([]);
  const [hasUnsavedDrafts, setHasUnsavedDrafts] = useState(false);
  const [syncCenterOpen, setSyncCenterOpen] = useState(false);

  // Firebase Real-Time Cloud Sync state & refs
  const [platformCapabilities, setPlatformCapabilities] =
    useState<PlatformAuthCapabilities | null>(null);
  const [cloudAuthReady, setCloudAuthReady] = useState(false);
  const [cloudUser, setCloudUser] = useState<{
    uid: string;
    email: string | null;
    displayName: string | null;
  } | null>(null);
  const [unverifiedCloudUser, setUnverifiedCloudUser] = useState<{
    uid: string;
    email: string | null;
  } | null>(null);
  const [cloudSyncState, setCloudSyncState] = useState<
    'DISCONNECTED' | 'CONNECTING' | 'LIVE' | 'SYNCING' | 'ERROR'
  >('DISCONNECTED');
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [cloudActionBusy, setCloudActionBusy] = useState<
    'IDLE' | 'SYNCING_TO_CLOUD' | 'RESTORING_FROM_CLOUD' | 'BACKING_UP_CLOUD'
  >('IDLE');
  const [autoCloudSyncEnabled, setAutoCloudSyncEnabledState] = useState<boolean>(() =>
    readAutoCloudSyncPref()
  );
  const [cloudAutoSyncConfirmed, setCloudAutoSyncConfirmed] = useState<boolean>(false);
  const [cloudFingerprints, setCloudFingerprints] = useState<Record<string, string>>({});
  const [itemSyncProgress, setItemSyncProgress] = useState<
    Record<string, { status: 'UPLOADING' | 'DELETING'; percent: number }>
  >({});

  const stateRef = useRef<AppDatabaseState | null>(null);
  const lastSyncedStateRef = useRef<AppDatabaseState | null>(null);
  const knownCloudDocsRef = useRef<Set<string>>(new Set());
  const cloudServerSnapshotRef = useRef<CloudShopSnapshot>({});
  const pushTimerRef = useRef<number | null>(null);
  const pushInFlightRef = useRef(false);
  const pushQueuedUidRef = useRef<string | null>(null);
  const cloudReadyForWritesRef = useRef(false);
  const autoCloudSyncRef = useRef<boolean>(autoCloudSyncEnabled);

  useEffect(() => {
    autoCloudSyncRef.current = autoCloudSyncEnabled;
  }, [autoCloudSyncEnabled]);

  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null);
  const confirmResolverRef = useRef<((accepted: boolean) => void) | null>(null);

  const requestConfirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    if (confirmResolverRef.current) {
      confirmResolverRef.current(false);
      confirmResolverRef.current = null;
    }
    setConfirmState(options);
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
    });
  }, []);

  const resolveConfirm = useCallback((accepted: boolean) => {
    const resolver = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmState(null);
    resolver?.(accepted);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    let mounted = true;
    void testConnection();
    loadAppState().then((loaded) => {
      if (!mounted) return;
      // Support ?autostart=1 to skip onboarding wizard for automated testing
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1' && !loaded.settings.wizardCompleted) {
        const patched: AppDatabaseState = {
          ...loaded,
          settings: { ...loaded.settings, wizardCompleted: true },
        };
        stateRef.current = patched;
        setState(patched);
        void saveAppState(patched);
      } else {
        stateRef.current = loaded;
        setState(loaded);
      }
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Detect platform auth capabilities (Web / Windows Loopback / Android GMS vs Custom Tabs)
  useEffect(() => {
    let active = true;
    void detectPlatformAuthCapabilities().then((caps) => {
      if (active) setPlatformCapabilities(caps);
    });
    return () => {
      active = false;
    };
  }, []);

  // Firebase Auth listener + Web redirect completion
  useEffect(() => {
    void resolvePendingFirebaseRedirect();
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user && user.emailVerified) {
        setUnverifiedCloudUser(null);
        setCloudUser({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
        });
      } else if (user && !user.emailVerified) {
        setCloudUser(null);
        setUnverifiedCloudUser({ uid: user.uid, email: user.email });
        setCloudSyncState('DISCONNECTED');
        cloudReadyForWritesRef.current = false;
      } else {
        setCloudUser(null);
        setUnverifiedCloudUser(null);
        setCloudSyncState('DISCONNECTED');
        cloudReadyForWritesRef.current = false;
      }
      setCloudAuthReady(true);
    });
    return unsub;
  }, []);

  // Sync HTML dir, lang, and .dark class whenever settings change
  useEffect(() => {
    if (!state) return;
    const { language, theme } = state.settings;
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    if (theme === 'DARK') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [state?.settings.language, state?.settings.theme]);

  const flushCloudPush = useCallback(async (uid: string) => {
    if (pushInFlightRef.current) {
      pushQueuedUidRef.current = uid;
      return;
    }
    pushInFlightRef.current = true;
    try {
      let targetUid: string | null = uid;
      while (targetUid) {
        const current = stateRef.current;
        if (!current) break;
        const runUid = targetUid;
        pushQueuedUidRef.current = null;
        setCloudSyncState('SYNCING');
        await pushStateDiffToFirestore({
          uid: runUid,
          prevState: lastSyncedStateRef.current,
          nextState: current,
          knownCloudDocs: knownCloudDocsRef.current,
        });
        lastSyncedStateRef.current = current;
        setCloudSyncError(null);
        setCloudSyncState('LIVE');
        targetUid = pushQueuedUidRef.current;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud sync error';
      setCloudSyncError(msg);
      setCloudSyncState('ERROR');
    } finally {
      pushInFlightRef.current = false;
    }
  }, []);

  const cloudUserUid = cloudUser?.uid ?? null;
  const cloudUserEmail = cloudUser?.email ?? null;

  // Attach cloud listener + sign-in sync confirmation flow (never silently overwrites server data!)
  useEffect(() => {
    if (loading || !cloudAuthReady || !cloudUserUid) return;
    const currentLocal = stateRef.current;
    if (!currentLocal) return;

    const expectedEmail = currentLocal.settings.expectedOwnerEmail.trim().toLowerCase();
    if (expectedEmail && cloudUserEmail && cloudUserEmail.toLowerCase() !== expectedEmail) {
      void signOutFirebase();
      showToast(
        currentLocal.settings.language === 'ar'
          ? `الحساب المسجل (${cloudUserEmail}) لا يطابق بريد المالك المتوقع`
          : `Signed-in account (${cloudUserEmail}) mismatches expected owner email`
      );
      return;
    }

    let cancelled = false;
    let unsubRealtime: (() => void) | null = null;

    knownCloudDocsRef.current = new Set();
    cloudServerSnapshotRef.current = {};
    setCloudFingerprints({});
    cloudReadyForWritesRef.current = false;
    setCloudAutoSyncConfirmed(false);
    setCloudSyncState('CONNECTING');
    setCloudSyncError(null);

    const start = async () => {
      try {
        // Fetch initial cloud state read-only first so we know exact server data without mutating anything
        const fetched = await fetchFullCloudSnapshot({
          uid: cloudUserUid,
          getLocalMedia: () => stateRef.current?.media ?? [],
          getLocalSettings: () => stateRef.current?.settings ?? currentLocal.settings,
        });
        if (cancelled) return;

        knownCloudDocsRef.current = new Set(fetched.docKeys);
        cloudServerSnapshotRef.current = fetched.snapshot;
        setCloudFingerprints(extractCloudFingerprintsFromSnapshot(fetched.snapshot));

        // Attach real-time read listener so per-item indicators remain live even when auto-sync is OFF
        unsubRealtime = subscribeToShopRealtime({
          uid: cloudUserUid,
          knownCloudDocs: knownCloudDocsRef.current,
          getLocalMedia: () => stateRef.current?.media ?? [],
          getLocalSettings: () =>
            stateRef.current?.settings ?? currentLocal.settings,
          onCloudSlice: (slice: CloudShopSnapshot, meta) => {
            if (cancelled || meta.hasPendingWrites) return;
            cloudServerSnapshotRef.current = {
              ...cloudServerSnapshotRef.current,
              ...slice,
            };
            setCloudFingerprints(extractCloudFingerprintsFromSnapshot(cloudServerSnapshotRef.current));
            // Only auto-merge remote slices into local state when auto-sync is enabled AND confirmed
            if (!autoCloudSyncRef.current || !cloudReadyForWritesRef.current) return;

            const prev = stateRef.current;
            if (!prev) return;
            const merged = mergeCloudSnapshotIntoState(prev, slice, {
              isInitialCloudLoad: false,
            });
            stateRef.current = merged;
            if (!meta.fromCache && pushTimerRef.current === null && !pushInFlightRef.current) {
              lastSyncedStateRef.current = merged;
            }
            setState(merged);
            void saveAppState(merged);
          },
          onError: (err) => {
            if (cancelled) return;
            setCloudSyncError(err.message);
            setCloudSyncState('ERROR');
          },
        });

        if (!autoCloudSyncRef.current) {
          // Auto-sync is OFF: connect cleanly in manual mode without prompt or auto-push
          setCloudSyncState('LIVE');
          return;
        }

        // Auto-sync is ON: explicitly ask user to confirm before syncing on sign-in
        const latestLocal = stateRef.current ?? currentLocal;
        const isAr = latestLocal.settings.language === 'ar';
        const cloudRecCount = (fetched.snapshot.records ?? []).filter((r) => !r.deletedAt).length;
        const localRecCount = latestLocal.records.filter((r) => !r.deletedAt).length;
        const msg = isAr
          ? [
              'تم تسجيل الدخول والمزامنة التلقائية مفعّلة على هذا الجهاز.',
              fetched.exists
                ? `• السجلات على السيرفر: ${cloudRecCount} · السجلات المحلية: ${localRecCount}`
                : `• لا توجد بيانات محفوظة على السيرفر بعد · السجلات المحلية: ${localRecCount}`,
              'هل تريد تأكيد عمل مزامنة تلقائية الآن؟ (إلغاء يبقي الاتصال في الوضع اليدوي بدون تعديل بيانات السيرفر)',
            ].join('\n')
          : [
              'You signed in with Automatic Sync enabled on this device.',
              fetched.exists
                ? `• Server records: ${cloudRecCount} · Local records: ${localRecCount}`
                : `• No data on server yet · Local records: ${localRecCount}`,
              'Confirm starting cloud sync now? (Cancel keeps connection in manual mode without modifying server data)',
            ].join('\n');

        const confirmed = await requestConfirm({
          title: isAr ? 'تأكيد المزامنة عند تسجيل الدخول' : 'Confirm Cloud Sync on Sign-In',
          message: msg,
          confirmLabel: isAr ? 'تأكيد المزامنة الآن' : 'Confirm Sync Now',
          cancelLabel: isAr ? 'البقاء بالوضع اليدوي' : 'Stay Manual',
          tone: 'primary',
        });

        if (cancelled) return;

        if (!confirmed) {
          cloudReadyForWritesRef.current = false;
          setCloudAutoSyncConfirmed(false);
          setCloudSyncState('LIVE');
          showToast(
            isAr
              ? 'تم الاتصال بالوضع اليدوي — لن يتم رفع أو تعديل بيانات السيرفر تلقائياً'
              : 'Connected in manual mode — server data will not be modified automatically'
          );
          return;
        }

        setCloudSyncState('SYNCING');
        const currentBeforeMerge = stateRef.current ?? latestLocal;
        let finalState: AppDatabaseState = currentBeforeMerge;

        if (!fetched.exists) {
          await pushStateDiffToFirestore({
            uid: cloudUserUid,
            prevState: null,
            nextState: currentBeforeMerge,
            knownCloudDocs: knownCloudDocsRef.current,
          });
          cloudServerSnapshotRef.current = {
            shopRoot: {
              ownerUid: sanitizeFirestoreId(cloudUserUid),
              schemaVersion: currentBeforeMerge.schemaVersion,
              lastIssuedSeq: currentBeforeMerge.counters.lastIssuedSeq,
              lastIssuedExpenseSeq: currentBeforeMerge.counters.lastIssuedExpenseSeq,
              driveRootId: currentBeforeMerge.counters.driveRootId,
              ownerPermissionId: currentBeforeMerge.counters.ownerPermissionId,
              settings: currentBeforeMerge.settings,
              clientUpdatedAt: new Date().toISOString(),
            },
            records: currentBeforeMerge.records,
            payments: currentBeforeMerge.payments,
            expenses: currentBeforeMerge.expenses,
            media: currentBeforeMerge.media,
            customLists: currentBeforeMerge.customLists,
            listFields: currentBeforeMerge.listFields,
            listItems: currentBeforeMerge.listItems,
            staff: currentBeforeMerge.staff,
            partners: currentBeforeMerge.partners,
            recurringTemplates: currentBeforeMerge.recurringTemplates,
            distributions: currentBeforeMerge.distributions,
            handovers: currentBeforeMerge.handovers,
          };
          setCloudFingerprints(extractCloudFingerprintsFromSnapshot(cloudServerSnapshotRef.current));
        } else {
          const dropSeedOnFreshDevice =
            isDefaultSeedState(currentBeforeMerge) && hasCloudSubcollectionItems(fetched.snapshot);
          finalState = mergeCloudSnapshotIntoState(currentBeforeMerge, fetched.snapshot, {
            isInitialCloudLoad: dropSeedOnFreshDevice,
          });
          const cloudBaseline = buildAppStateFromCloudSnapshot(fetched.snapshot, finalState);
          const diffCheck = computeStateChangesToSync(cloudBaseline, finalState);
          const hasAnyDiff =
            diffCheck.rootChanged ||
            diffCheck.records.length > 0 ||
            diffCheck.payments.length > 0 ||
            diffCheck.expenses.length > 0 ||
            diffCheck.media.length > 0 ||
            diffCheck.customLists.length > 0 ||
            diffCheck.listFields.length > 0 ||
            diffCheck.listItems.length > 0 ||
            diffCheck.staff.length > 0 ||
            diffCheck.partners.length > 0 ||
            diffCheck.recurringTemplates.length > 0 ||
            diffCheck.distributions.length > 0 ||
            diffCheck.handovers.length > 0;

          if (hasAnyDiff) {
            await pushStateDiffToFirestore({
              uid: cloudUserUid,
              prevState: cloudBaseline,
              nextState: finalState,
              knownCloudDocs: knownCloudDocsRef.current,
            });
          }
          stateRef.current = finalState;
          setState(finalState);
          void saveAppState(finalState);
          cloudServerSnapshotRef.current = {
            ...fetched.snapshot,
            shopRoot: {
              ownerUid: sanitizeFirestoreId(cloudUserUid),
              schemaVersion: finalState.schemaVersion,
              lastIssuedSeq: finalState.counters.lastIssuedSeq,
              lastIssuedExpenseSeq: finalState.counters.lastIssuedExpenseSeq,
              driveRootId: finalState.counters.driveRootId,
              ownerPermissionId: finalState.counters.ownerPermissionId,
              settings: finalState.settings,
              clientUpdatedAt: new Date().toISOString(),
            },
            records: finalState.records,
            payments: finalState.payments,
            expenses: finalState.expenses,
            media: finalState.media,
            customLists: finalState.customLists,
            listFields: finalState.listFields,
            listItems: finalState.listItems,
            staff: finalState.staff,
            partners: finalState.partners,
            recurringTemplates: finalState.recurringTemplates,
            distributions: finalState.distributions,
            handovers: finalState.handovers,
          };
          setCloudFingerprints(extractCloudFingerprintsFromSnapshot(cloudServerSnapshotRef.current));
        }

        if (cancelled) return;
        lastSyncedStateRef.current = finalState;
        cloudReadyForWritesRef.current = true;
        setCloudAutoSyncConfirmed(true);
        setCloudSyncError(null);
        setCloudSyncState('LIVE');
      } catch (err) {
        if (cancelled) return;
        setCloudSyncError(err instanceof Error ? err.message : 'Failed to connect cloud sync');
        setCloudSyncState('ERROR');
      }
    };

    void start();

    return () => {
      cancelled = true;
      if (pushTimerRef.current) {
        window.clearTimeout(pushTimerRef.current);
        pushTimerRef.current = null;
      }
      cloudReadyForWritesRef.current = false;
      setCloudAutoSyncConfirmed(false);
      if (unsubRealtime) unsubRealtime();
    };
  }, [cloudAuthReady, cloudUserEmail, cloudUserUid, loading, requestConfirm, showToast]);

  const updateState = useCallback(
    (updater: (prev: AppDatabaseState) => AppDatabaseState) => {
      const prev = stateRef.current;
      if (!prev) return;
      const next = updater(prev);
      if (next === prev) return;
      stateRef.current = next;
      setState(next);
      void saveAppState(next);

      if (cloudUser && autoCloudSyncRef.current && cloudReadyForWritesRef.current) {
        if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current);
        pushTimerRef.current = window.setTimeout(() => {
          void flushCloudPush(cloudUser.uid);
        }, 1200);
      }
    },
    [cloudUser, flushCloudPush]
  );

  const appendAudit = useCallback(
    (
      prev: AppDatabaseState,
      subjectType: AuditSubjectType,
      subjectUuid: string,
      type: AuditEventType,
      details: Record<string, unknown>,
      actingStaff?: StaffMember | null
    ): AuditEvent[] => {
      const event: AuditEvent = {
        uuid: 'aud-' + crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        actingStaffUuid: actingStaff?.uuid ?? prev.staff[0]?.uuid ?? null,
        actingStaffName: actingStaff?.name ?? prev.staff[0]?.name ?? 'Owner',
        subjectType,
        subjectUuid,
        type,
        detailsJson: JSON.stringify(details),
      };
      return [event, ...prev.auditEvents];
    },
    []
  );

  const saveRecordTransactional = useCallback<ShopContextValue['saveRecordTransactional']>(
    ({ draftUuid, existingUuid, fields, pendingPayments, pendingMedia, actingStaff }) => {
      let savedRecord!: ServiceRecord;

      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const existing = existingUuid
          ? prev.records.find((r) => r.uuid === existingUuid)
          : prev.records.find((r) => r.draftUuid === draftUuid);

        let nextCounters = { ...prev.counters };
        let seq: number;
        let recordId: string;
        let uuid: string;
        let createdAt: string;
        let revision: number;

        if (existing) {
          seq = existing.seq;
          recordId = existing.recordId;
          uuid = existing.uuid;
          createdAt = existing.createdAt;
          revision = existing.revision + 1;
        } else {
          seq = prev.counters.lastIssuedSeq + 1;
          nextCounters.lastIssuedSeq = seq;
          recordId = formatRecordId(seq);
          uuid = 'rec-' + crypto.randomUUID();
          createdAt = nowIso;
          revision = 1;
        }

        const p1Norm = normalizePhone(fields.phone1, prev.settings.defaultCountryCode).normalized;
        const p2Norm = normalizePhone(fields.phone2, prev.settings.defaultCountryCode).normalized;
        const pricing = computeRecordPricing(
          fields.lineItems,
          fields.adjustment,
          fields.hasExplicitPrice
        );

        // Merge payments for this record (protect against overwriting higher-revision edits/voids made outside draft)
        const otherPayments = prev.payments.filter((p) => p.recordUuid !== uuid);
        const existingRecPayMap = new Map(
          prev.payments.filter((p) => p.recordUuid === uuid).map((p) => [p.uuid, p])
        );
        const normalizedPayments = pendingPayments.map((p) => {
          const prevPay = existingRecPayMap.get(p.uuid);
          if (prevPay && prevPay.revision > p.revision) {
            return prevPay;
          }
          return {
            ...p,
            recordUuid: uuid,
          };
        });
        const allPayments = [...otherPayments, ...normalizedPayments];
        const paidTotal = computePaidTotal(allPayments, uuid);

        const recDraft: ServiceRecord = {
          ...fields,
          uuid,
          seq,
          recordId,
          draftUuid: existing ? existing.draftUuid : draftUuid,
          customerNameNormalized: normalizeArabicText(fields.customerName),
          phone1Normalized: p1Norm,
          phone2Normalized: p2Norm,
          deviceSerialNormalized: normalizeSerial(fields.deviceSerial),
          finalRequiredPrice: pricing.finalRequiredPrice,
          paidTotal,
          lineItems: fields.lineItems.map((li, idx) => ({
            ...li,
            recordUuid: uuid,
            sortOrder: idx,
          })),
          notes: fields.notes.map((n) => ({ ...n, recordUuid: uuid })),
          driveFolderId: existing?.driveFolderId ?? null,
          searchText: '',
          syncState: 'PENDING',
          createdAt,
          updatedAt: nowIso,
          revision,
          deletedAt: existing?.deletedAt ?? null,
        };
        recDraft.searchText = buildRecordSearchText(recDraft, normalizedPayments);
        savedRecord = recDraft;

        // Bind draft media & soft-delete removed media while logging audit events
        const pendingMap = new Map(pendingMedia.map((pm) => [pm.uuid, pm]));
        const removedUuids: string[] = [];
        const updatedMedia = prev.media.map((m) => {
          const belongsToRecord = m.ownerUuid === uuid || (m.draftUuid && m.draftUuid === draftUuid);
          if (!belongsToRecord) return m;
          const matchingDraft = pendingMap.get(m.uuid);
          if (!matchingDraft && !m.deletedAt) {
            removedUuids.push(m.uuid);
            return { ...m, ownerUuid: uuid, deletedAt: nowIso, updatedAt: nowIso, revision: m.revision + 1 };
          }
          if (matchingDraft?.deletedAt && !m.deletedAt) {
            removedUuids.push(m.uuid);
            return {
              ...m,
              ownerUuid: uuid,
              deletedAt: matchingDraft.deletedAt,
              updatedAt: nowIso,
              revision: m.revision + 1,
            };
          }
          const nextWaitReason = m.waitReason === 'WAIT_RECORD_SAVE' ? ('WAIT_AUTH' as const) : m.waitReason;
          if (m.ownerUuid === uuid && m.waitReason === nextWaitReason) {
            return m;
          }
          return {
            ...m,
            ownerUuid: uuid,
            waitReason: nextWaitReason,
            updatedAt: nowIso,
            revision: m.revision + 1,
          };
        });

        const newMediaToAdd = pendingMedia
          .filter((pm) => !pm.deletedAt && !updatedMedia.some((m) => m.uuid === pm.uuid))
          .map((pm) => ({
            ...pm,
            ownerUuid: uuid,
            waitReason: 'WAIT_AUTH' as const,
            updatedAt: nowIso,
          }));

        let nextAudit = prev.auditEvents;
        if (!existing) {
          nextAudit = appendAudit(
            prev,
            'RECORD',
            uuid,
            'CREATED',
            { recordId },
            actingStaff
          );
        } else {
          if (existing.status !== recDraft.status) {
            nextAudit = appendAudit(
              { ...prev, auditEvents: nextAudit },
              'RECORD',
              uuid,
              'STATUS_CHANGED',
              { from: existing.status, to: recDraft.status },
              actingStaff
            );
          }
          nextAudit = appendAudit(
            { ...prev, auditEvents: nextAudit },
            'RECORD',
            uuid,
            'FIELD_CHANGED',
            { revision },
            actingStaff
          );
        }

        for (const addedMed of newMediaToAdd) {
          nextAudit = appendAudit(
            { ...prev, auditEvents: nextAudit },
            'RECORD',
            uuid,
            'MEDIA_ADDED',
            { slot: addedMed.slot, kind: addedMed.kind, mediaUuid: addedMed.uuid },
            actingStaff
          );
          if (addedMed.audioConsentGiven) {
            nextAudit = appendAudit(
              { ...prev, auditEvents: nextAudit },
              'RECORD',
              uuid,
              'CONSENT_GIVEN',
              { slot: addedMed.slot, mediaUuid: addedMed.uuid },
              actingStaff
            );
          }
        }
        for (const remUuid of removedUuids) {
          nextAudit = appendAudit(
            { ...prev, auditEvents: nextAudit },
            'RECORD',
            uuid,
            'MEDIA_REMOVED',
            { mediaUuid: remUuid },
            actingStaff
          );
        }

        const nextRecords = existing
          ? prev.records.map((r) => (r.uuid === uuid ? recDraft : r))
          : [recDraft, ...prev.records];

        return {
          ...prev,
          counters: nextCounters,
          records: nextRecords,
          payments: allPayments,
          media: [...newMediaToAdd, ...updatedMedia],
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'RECORD', uuid, recordId, nowIso),
        };
      });

      return savedRecord;
    },
    [appendAudit, updateState]
  );

  const softDeleteRecord = useCallback<ShopContextValue['softDeleteRecord']>(
    (recordUuid, actingStaff) => {
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const target = prev.records.find((r) => r.uuid === recordUuid);
        if (!target) return prev;

        const recPaymentUuids = prev.payments
          .filter((p) => p.recordUuid === recordUuid && !p.deletedAt && !p.voidedAt)
          .map((p) => p.uuid);
        const affected = detectAffectedDistributionsForPaymentEdit(
          recPaymentUuids,
          prev.distributions
        );

        let nextDists = prev.distributions;
        let nextAudit = appendAudit(
          prev,
          'RECORD',
          recordUuid,
          'ARCHIVED',
          { recordId: target.recordId },
          actingStaff
        );

        for (const aff of affected) {
          nextDists = nextDists.map((d) =>
            d.uuid === aff.distribution.uuid
              ? {
                  ...d,
                  adjustedDeltaAmount: d.adjustedDeltaAmount - aff.allocatedAmount,
                  adjustedDeltaNote: `تم حذف السجل ${target.recordId}`,
                  updatedAt: nowIso,
                  revision: d.revision + 1,
                }
              : d
          );
          nextAudit = appendAudit(
            { ...prev, auditEvents: nextAudit },
            'DISTRIBUTION',
            aff.distribution.uuid,
            'DISTRIBUTION_ADJUSTED',
            { recordId: target.recordId, delta: -aff.allocatedAmount },
            actingStaff
          );
        }

        return {
          ...prev,
          records: prev.records.map((r) =>
            r.uuid === recordUuid
              ? { ...r, deletedAt: nowIso, updatedAt: nowIso, revision: r.revision + 1 }
              : r
          ),
          distributions: nextDists,
          auditEvents: nextAudit,
          outbox: queueOutboxOp(
            prev.outbox,
            'ARCHIVE_MOVE',
            recordUuid,
            `Archive ${target.recordId}`,
            nowIso
          ),
        };
      });
    },
    [appendAudit, updateState]
  );

  const restoreRecord = useCallback<ShopContextValue['restoreRecord']>(
    (recordUuid, actingStaff) => {
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const target = prev.records.find((r) => r.uuid === recordUuid);
        if (!target) return prev;
        const nextAudit = appendAudit(
          prev,
          'RECORD',
          recordUuid,
          'RESTORED',
          { recordId: target.recordId },
          actingStaff
        );
        return {
          ...prev,
          records: prev.records.map((r) =>
            r.uuid === recordUuid
              ? { ...r, deletedAt: null, updatedAt: nowIso, revision: r.revision + 1 }
              : r
          ),
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'RECORD', recordUuid, target.recordId, nowIso),
        };
      });
    },
    [appendAudit, updateState]
  );

  const savePaymentEntry = useCallback<ShopContextValue['savePaymentEntry']>(
    (payment, isEdit, actingStaff) => {
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const oldPayment = isEdit ? prev.payments.find((p) => p.uuid === payment.uuid) : null;
        const nextPayments = isEdit
          ? prev.payments.map((p) => (p.uuid === payment.uuid ? { ...payment, updatedAt: nowIso, revision: p.revision + 1 } : p))
          : [payment, ...prev.payments];

        const recPayments = nextPayments.filter((p) => p.recordUuid === payment.recordUuid);
        const newPaidTotal = computePaidTotal(nextPayments, payment.recordUuid);

        let nextDists = prev.distributions;
        let nextAudit = appendAudit(
          prev,
          'RECORD',
          payment.recordUuid,
          isEdit ? 'PAYMENT_EDITED' : 'PAYMENT_ADDED',
          { paymentUuid: payment.uuid, amount: payment.amount, method: payment.method },
          actingStaff
        );

        if (isEdit && oldPayment) {
          const affected = detectAffectedDistributionsForPaymentEdit([payment.uuid], prev.distributions);
          const oldSigned = oldPayment.type === 'PAYMENT' ? oldPayment.amount : -oldPayment.amount;
          const newSigned = payment.type === 'PAYMENT' ? payment.amount : -payment.amount;
          const delta = newSigned - oldSigned;
          if (delta !== 0) {
            for (const aff of affected) {
              nextDists = nextDists.map((d) =>
                d.uuid === aff.distribution.uuid
                  ? {
                      ...d,
                      adjustedDeltaAmount: d.adjustedDeltaAmount + delta,
                      adjustedDeltaNote: 'تعديل دفعة بعد التوزيع',
                      updatedAt: nowIso,
                      revision: d.revision + 1,
                    }
                  : d
              );
              nextAudit = appendAudit(
                { ...prev, auditEvents: nextAudit },
                'DISTRIBUTION',
                aff.distribution.uuid,
                'DISTRIBUTION_ADJUSTED',
                { paymentUuid: payment.uuid, delta },
                actingStaff
              );
            }
          }
        }

        const nextRecords = prev.records.map((r) => {
          if (r.uuid !== payment.recordUuid) return r;
          const updated = {
            ...r,
            paidTotal: newPaidTotal,
            updatedAt: nowIso,
            revision: r.revision + 1,
          };
          updated.searchText = buildRecordSearchText(updated, recPayments);
          return updated;
        });

        return {
          ...prev,
          records: nextRecords,
          payments: nextPayments,
          distributions: nextDists,
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'RECORD', payment.recordUuid, 'Payment update', nowIso),
        };
      });
    },
    [appendAudit, updateState]
  );

  const voidPaymentEntry = useCallback<ShopContextValue['voidPaymentEntry']>(
    (paymentUuid, reason, actingStaff) => {
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const target = prev.payments.find((p) => p.uuid === paymentUuid);
        if (!target) return prev;

        const nextPayments = prev.payments.map((p) =>
          p.uuid === paymentUuid
            ? { ...p, voidedAt: nowIso, voidReason: reason, updatedAt: nowIso, revision: p.revision + 1 }
            : p
        );
        const recPayments = nextPayments.filter((p) => p.recordUuid === target.recordUuid);
        const newPaidTotal = computePaidTotal(nextPayments, target.recordUuid);

        const affected = detectAffectedDistributionsForPaymentEdit([paymentUuid], prev.distributions);
        let nextDists = prev.distributions;
        let nextAudit = appendAudit(
          prev,
          'RECORD',
          target.recordUuid,
          'PAYMENT_VOIDED',
          { paymentUuid, reason },
          actingStaff
        );

        for (const aff of affected) {
          nextDists = nextDists.map((d) =>
            d.uuid === aff.distribution.uuid
              ? {
                  ...d,
                  adjustedDeltaAmount: d.adjustedDeltaAmount - aff.allocatedAmount,
                  adjustedDeltaNote: `إبطال دفعة: ${reason}`,
                  updatedAt: nowIso,
                  revision: d.revision + 1,
                }
              : d
          );
          nextAudit = appendAudit(
            { ...prev, auditEvents: nextAudit },
            'DISTRIBUTION',
            aff.distribution.uuid,
            'DISTRIBUTION_ADJUSTED',
            { paymentUuid, delta: -aff.allocatedAmount },
            actingStaff
          );
        }

        const nextRecords = prev.records.map((r) => {
          if (r.uuid !== target.recordUuid) return r;
          const updated = { ...r, paidTotal: newPaidTotal, updatedAt: nowIso, revision: r.revision + 1 };
          updated.searchText = buildRecordSearchText(updated, recPayments);
          return updated;
        });

        return {
          ...prev,
          records: nextRecords,
          payments: nextPayments,
          distributions: nextDists,
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'RECORD', target.recordUuid, 'Payment voided', nowIso),
        };
      });
    },
    [appendAudit, updateState]
  );

  const saveExpenseTransactional = useCallback<ShopContextValue['saveExpenseTransactional']>(
    ({ draftUuid, existingUuid, fields, pendingMedia, postingTemplateUuid, actingStaff }) => {
      let savedExpense!: Expense;
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const existing = existingUuid
          ? prev.expenses.find((e) => e.uuid === existingUuid)
          : prev.expenses.find((e) => e.draftUuid === draftUuid);

        let nextCounters = { ...prev.counters };
        const seq = existing ? existing.seq : prev.counters.lastIssuedExpenseSeq + 1;
        if (!existing) nextCounters.lastIssuedExpenseSeq = seq;
        const expenseNo = existing ? existing.expenseNo : formatExpenseNo(seq);
        const uuid = existing ? existing.uuid : 'exp-' + crypto.randomUUID();
        const createdAt = existing ? existing.createdAt : nowIso;
        const revision = existing ? existing.revision + 1 : 1;

        const expObj: Expense = {
          ...fields,
          uuid,
          seq,
          expenseNo,
          draftUuid: existing ? existing.draftUuid : draftUuid,
          searchText: '',
          syncState: 'PENDING',
          driveFolderId: existing?.driveFolderId ?? null,
          createdAt,
          updatedAt: nowIso,
          revision,
          deletedAt: existing?.deletedAt ?? null,
        };
        expObj.searchText = buildExpenseSearchText(expObj);
        savedExpense = expObj;

        const pendingMap = new Map(pendingMedia.map((pm) => [pm.uuid, pm]));
        const updatedMedia = prev.media.map((m) => {
          const belongs = m.ownerUuid === uuid || (m.draftUuid && m.draftUuid === draftUuid);
          if (!belongs) return m;
          const matched = pendingMap.get(m.uuid);
          if (!matched && !m.deletedAt) {
            return { ...m, ownerUuid: uuid, deletedAt: nowIso, updatedAt: nowIso, revision: m.revision + 1 };
          }
          const nextWaitReason = m.waitReason === 'WAIT_RECORD_SAVE' ? ('WAIT_AUTH' as const) : m.waitReason;
          if (m.ownerUuid === uuid && m.waitReason === nextWaitReason) {
            return m;
          }
          return {
            ...m,
            ownerUuid: uuid,
            waitReason: nextWaitReason,
            updatedAt: nowIso,
            revision: m.revision + 1,
          };
        });
        const newMedia = pendingMedia
          .filter((pm) => !pm.deletedAt && !updatedMedia.some((m) => m.uuid === pm.uuid))
          .map((pm) => ({
            ...pm,
            ownerUuid: uuid,
            waitReason: 'WAIT_AUTH' as const,
            updatedAt: nowIso,
          }));

        let nextDists = prev.distributions;
        let nextAudit = appendAudit(
          prev,
          'EXPENSE',
          uuid,
          existing ? 'EXPENSE_EDITED' : 'EXPENSE_ADDED',
          existing
            ? { expenseNo, oldAmount: existing.amount, newAmount: expObj.amount }
            : { expenseNo, amount: expObj.amount },
          actingStaff
        );

        if (existing) {
          const affected = detectAffectedDistributionsForExpenseEdit(uuid, prev.distributions);
          const delta = existing.amount - expObj.amount; // reducing expense adds back cash (+)
          if (delta !== 0) {
            for (const aff of affected) {
              nextDists = nextDists.map((d) =>
                d.uuid === aff.distribution.uuid
                  ? {
                      ...d,
                      adjustedDeltaAmount: d.adjustedDeltaAmount + delta,
                      adjustedDeltaNote: `تعديل المصروف ${expenseNo}`,
                      updatedAt: nowIso,
                      revision: d.revision + 1,
                    }
                  : d
              );
              nextAudit = appendAudit(
                { ...prev, auditEvents: nextAudit },
                'DISTRIBUTION',
                aff.distribution.uuid,
                'DISTRIBUTION_ADJUSTED',
                { expenseNo, delta },
                actingStaff
              );
            }
          }
        }

        const nextExpenses = existing
          ? prev.expenses.map((e) => (e.uuid === uuid ? expObj : e))
          : [expObj, ...prev.expenses];

        // Mark recurring template as posted for the expense's year-month if created from one
        const postedYearMonth = expObj.expenseAt.slice(0, 7);
        const nextTemplates = postingTemplateUuid
          ? prev.recurringTemplates.map((t) =>
              t.uuid === postingTemplateUuid
                ? { ...t, lastPostedYearMonth: postedYearMonth, updatedAt: nowIso, revision: t.revision + 1 }
                : t
            )
          : prev.recurringTemplates;

        return {
          ...prev,
          counters: nextCounters,
          expenses: nextExpenses,
          recurringTemplates: nextTemplates,
          media: [...newMedia, ...updatedMedia],
          distributions: nextDists,
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'EXPENSE', uuid, expenseNo, nowIso),
        };
      });
      return savedExpense;
    },
    [appendAudit, updateState]
  );

  const softDeleteExpense = useCallback<ShopContextValue['softDeleteExpense']>(
    (expenseUuid, reason, actingStaff) => {
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const target = prev.expenses.find((e) => e.uuid === expenseUuid);
        if (!target) return prev;

        const affected = detectAffectedDistributionsForExpenseEdit(expenseUuid, prev.distributions);
        let nextDists = prev.distributions;
        let nextAudit = appendAudit(
          prev,
          'EXPENSE',
          expenseUuid,
          'EXPENSE_DELETED',
          { expenseNo: target.expenseNo, reason },
          actingStaff
        );

        for (const aff of affected) {
          nextDists = nextDists.map((d) =>
            d.uuid === aff.distribution.uuid
              ? {
                  ...d,
                  adjustedDeltaAmount: d.adjustedDeltaAmount + aff.allocatedAmount,
                  adjustedDeltaNote: `حذف المصروف ${target.expenseNo}`,
                  updatedAt: nowIso,
                  revision: d.revision + 1,
                }
              : d
          );
          nextAudit = appendAudit(
            { ...prev, auditEvents: nextAudit },
            'DISTRIBUTION',
            aff.distribution.uuid,
            'DISTRIBUTION_ADJUSTED',
            { expenseNo: target.expenseNo, delta: aff.allocatedAmount },
            actingStaff
          );
        }

        return {
          ...prev,
          expenses: prev.expenses.map((e) =>
            e.uuid === expenseUuid
              ? { ...e, deletedAt: nowIso, deleteReason: reason, updatedAt: nowIso, revision: e.revision + 1 }
              : e
          ),
          distributions: nextDists,
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'EXPENSE', expenseUuid, target.expenseNo, nowIso),
        };
      });
    },
    [appendAudit, updateState]
  );

  const restoreExpense = useCallback<ShopContextValue['restoreExpense']>(
    (expenseUuid, actingStaff) => {
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const target = prev.expenses.find((e) => e.uuid === expenseUuid);
        if (!target) return prev;
        const nextAudit = appendAudit(
          prev,
          'EXPENSE',
          expenseUuid,
          'EXPENSE_RESTORED',
          { expenseNo: target.expenseNo },
          actingStaff
        );
        return {
          ...prev,
          expenses: prev.expenses.map((e) =>
            e.uuid === expenseUuid
              ? { ...e, deletedAt: null, deleteReason: null, updatedAt: nowIso, revision: e.revision + 1 }
              : e
          ),
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'EXPENSE', expenseUuid, target.expenseNo, nowIso),
        };
      });
    },
    [appendAudit, updateState]
  );

  const confirmDistribution = useCallback<ShopContextValue['confirmDistribution']>(
    (dist, actingStaff) => {
      let result: { ok: boolean; error?: string } = { ok: true };
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        // Idempotent duplicate check
        if (prev.distributions.some((d) => d.uuid === dist.uuid)) {
          return prev;
        }
        // Stale-screen validation inside atomic commit
        if (!dist.isManualOverride) {
          const liveRecUuids = new Set(prev.records.filter((r) => !r.deletedAt).map((r) => r.uuid));
          for (const pa of dist.paymentAllocations) {
            const pay = prev.payments.find((p) => p.uuid === pa.paymentUuid);
            const eff =
              !pay || pay.deletedAt || pay.voidedAt || !liveRecUuids.has(pay.recordUuid)
                ? 0
                : pay.type === 'PAYMENT'
                ? pay.amount
                : -pay.amount;
            const used = prev.distributions
              .filter((d) => d.status === 'ACTIVE' && !d.deletedAt && !d.isManualOverride)
              .flatMap((d) => d.paymentAllocations)
              .filter((a) => a.paymentUuid === pa.paymentUuid)
              .reduce((s, a) => s + a.amount, 0);
            if (eff - used !== pa.amount) {
              result = { ok: false, error: 'تغيّرت بيانات المدفوعات، يرجى المراجعة مجدداً.' };
              return prev;
            }
          }
          for (const ea of dist.expenseAllocations) {
            const exp = prev.expenses.find((e) => e.uuid === ea.expenseUuid);
            const eff = !exp || exp.deletedAt ? 0 : exp.amount;
            const used = prev.distributions
              .filter((d) => d.status === 'ACTIVE' && !d.deletedAt && !d.isManualOverride)
              .flatMap((d) => d.expenseAllocations)
              .filter((a) => a.expenseUuid === ea.expenseUuid)
              .reduce((s, a) => s + a.amount, 0);
            const rem = eff - used;
            if ((rem < 0 && ea.amount !== rem) || (rem >= 0 && (ea.amount <= 0 || ea.amount > rem))) {
              result = { ok: false, error: 'تغيّرت بيانات المصاريف، يرجى المراجعة مجدداً.' };
              return prev;
            }
          }
        }

        const nextAudit = appendAudit(
          prev,
          'DISTRIBUTION',
          dist.uuid,
          'DISTRIBUTION_CONFIRMED',
          { netBase: dist.netBase, expenseMode: dist.expenseMode },
          actingStaff
        );
        return {
          ...prev,
          distributions: [dist, ...prev.distributions],
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'DISTRIBUTION', dist.uuid, 'Distribution', nowIso),
        };
      });
      return result;
    },
    [appendAudit, updateState]
  );

  const voidDistribution = useCallback<ShopContextValue['voidDistribution']>(
    (distUuid, reason, actingStaff) => {
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const nextAudit = appendAudit(
          prev,
          'DISTRIBUTION',
          distUuid,
          'DISTRIBUTION_VOIDED',
          { reason },
          actingStaff
        );
        return {
          ...prev,
          distributions: prev.distributions.map((d) =>
            d.uuid === distUuid
              ? {
                  ...d,
                  status: 'VOIDED',
                  voidedAt: nowIso,
                  voidReason: reason,
                  updatedAt: nowIso,
                  revision: d.revision + 1,
                }
              : d
          ),
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'DISTRIBUTION', distUuid, 'Distribution voided', nowIso),
        };
      });
    },
    [appendAudit, updateState]
  );

  const markHandover = useCallback<ShopContextValue['markHandover']>(
    (handover, actingStaff) => {
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const pSet = new Set(handover.paymentUuids);
        const nextAudit = appendAudit(
          prev,
          'DISTRIBUTION',
          handover.uuid,
          'HANDOVER_MARKED',
          { collector: handover.collectorName, amount: handover.amount },
          actingStaff
        );
        return {
          ...prev,
          handovers: [handover, ...prev.handovers],
          payments: prev.payments.map((p) =>
            pSet.has(p.uuid)
              ? { ...p, handoverUuid: handover.uuid, updatedAt: nowIso, revision: p.revision + 1 }
              : p
          ),
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'META', 'handovers', 'Handover', nowIso),
        };
      });
    },
    [appendAudit, updateState]
  );

  const revertHandover = useCallback<ShopContextValue['revertHandover']>(
    (handoverUuid, actingStaff) => {
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const nextAudit = appendAudit(
          prev,
          'DISTRIBUTION',
          handoverUuid,
          'HANDOVER_REVERTED',
          {},
          actingStaff
        );
        return {
          ...prev,
          handovers: prev.handovers.map((h) =>
            h.uuid === handoverUuid
              ? { ...h, revertedAt: nowIso, updatedAt: nowIso, revision: h.revision + 1 }
              : h
          ),
          payments: prev.payments.map((p) =>
            p.handoverUuid === handoverUuid
              ? { ...p, handoverUuid: null, updatedAt: nowIso, revision: p.revision + 1 }
              : p
          ),
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'META', 'handovers', 'Handover reverted', nowIso),
        };
      });
    },
    [appendAudit, updateState]
  );

  const updateSettings = useCallback<ShopContextValue['updateSettings']>(
    (patch, actingStaff) => {
      updateState((prev) => {
        const nowIso = new Date().toISOString();
        const nextAudit = appendAudit(
          prev,
          'SETTINGS',
          'shop_settings',
          'FIELD_CHANGED',
          { keys: Object.keys(patch) },
          actingStaff
        );
        return {
          ...prev,
          settings: { ...prev.settings, ...patch },
          auditEvents: nextAudit,
          outbox: queueOutboxOp(prev.outbox, 'META', 'settings', 'Settings update', nowIso),
        };
      });
    },
    [appendAudit, updateState]
  );

  const strings = useMemo(
    () => getStrings(state?.settings.language ?? 'ar'),
    [state?.settings.language]
  );

  const obtainValidToken = useCallback(async (): Promise<string | null> => {
    if (!state) return null;
    if (driveToken && Date.now() < driveTokenExpiresAt - 60_000) {
      return driveToken;
    }
    const clientId = getEffectiveGoogleClientId(state);
    if (!isValidGoogleClientId(clientId)) {
      showToast(
        state.settings.language === 'ar'
          ? 'أدخل معرّف عميل Google OAuth أولاً في الإعدادات'
          : 'Enter a Google OAuth Web Client ID in Settings first'
      );
      return null;
    }
    const res = await requestDriveAccessToken(
      clientId,
      state.settings.linkedOwnerEmail || undefined,
      { androidWebClientId: getEffectiveWebGoogleClientId(state) }
    );
    setDriveToken(res.accessToken);
    setDriveTokenExpiresAt(Date.now() + res.expiresInSec * 1000);
    return res.accessToken;
  }, [driveToken, driveTokenExpiresAt, showToast, state]);

  const connectGoogleDrive = useCallback(async (): Promise<boolean> => {
    if (!state) return false;
    setDriveBusy('SIGNING_IN');
    setDriveProgressText(
      state.settings.language === 'ar' ? 'جاري تسجيل الدخول لـ Google...' : 'Signing in with Google...'
    );
    try {
      const clientId = getEffectiveGoogleClientId(state);
      if (!isValidGoogleClientId(clientId)) {
        showToast(
          state.settings.language === 'ar'
            ? 'أدخل معرّف عميل Google OAuth (*.apps.googleusercontent.com) في الإعدادات أولاً'
            : 'Enter Google OAuth Web Client ID (*.apps.googleusercontent.com) in Settings first'
        );
        return false;
      }
      const { accessToken, expiresInSec } = await requestDriveAccessToken(
        clientId,
        state.settings.expectedOwnerEmail || undefined,
        { androidWebClientId: getEffectiveWebGoogleClientId(state) }
      );
      const about = await fetchDriveAbout(accessToken);

      if (
        state.settings.expectedOwnerEmail.trim() &&
        about.emailAddress &&
        state.settings.expectedOwnerEmail.trim().toLowerCase() !== about.emailAddress.toLowerCase()
      ) {
        await revokeDriveAccessToken(accessToken);
        showToast(
          state.settings.language === 'ar'
            ? `الحساب المسجل (${about.emailAddress}) لا يطابق بريد المالك المتوقع`
            : `Signed-in account (${about.emailAddress}) mismatches expected owner email`
        );
        return false;
      }

      setDriveToken(accessToken);
      setDriveTokenExpiresAt(Date.now() + expiresInSec * 1000);
      updateState((prev) => ({
        ...prev,
        counters: {
          ...prev.counters,
          ownerPermissionId: about.permissionId || prev.counters.ownerPermissionId,
        },
        settings: {
          ...prev.settings,
          linkedOwnerEmail: about.emailAddress || prev.settings.linkedOwnerEmail,
        },
      }));
      showToast(
        state.settings.language === 'ar'
          ? `تم الاتصال بحساب ${about.emailAddress}`
          : `Connected as ${about.emailAddress}`
      );
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google Sign-In failed');
      return false;
    } finally {
      setDriveBusy('IDLE');
      setDriveProgressText(null);
    }
  }, [showToast, state, updateState]);

  const disconnectGoogleDrive = useCallback(
    async (forgetEmail = false) => {
      await revokeDriveAccessToken(driveToken);
      setDriveToken(null);
      setDriveTokenExpiresAt(0);
      if (forgetEmail) {
        updateSettings({ linkedOwnerEmail: null });
      }
      showToast(
        state?.settings.language === 'ar' ? 'تم فصل جلسة Google Drive' : 'Disconnected Google Drive session'
      );
    },
    [driveToken, showToast, state?.settings.language, updateSettings]
  );

  const syncWithGoogleDrive = useCallback(async (): Promise<boolean> => {
    if (!state) return false;
    setDriveBusy('SYNCING');
    try {
      const token = await obtainValidToken();
      if (!token) return false;
      const summary = await runDriveSync({
        accessToken: token,
        state,
        onProgress: (txt) => setDriveProgressText(txt),
      });
      stateRef.current = summary.updatedState;
      setState(summary.updatedState);
      void saveAppState(summary.updatedState);
      if (cloudUser && cloudReadyForWritesRef.current) {
        void flushCloudPush(cloudUser.uid);
      }
      showToast(
        state.settings.language === 'ar'
          ? `تمت المزامنة: ${summary.uploadedRecords} سجل، ${summary.uploadedExpenses} مصروف، ${summary.uploadedMedia} ملف وسائط`
          : `Synced ${summary.uploadedRecords} records, ${summary.uploadedExpenses} expenses, ${summary.uploadedMedia} media files`
      );
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Drive sync failed');
      return false;
    } finally {
      setDriveBusy('IDLE');
      setDriveProgressText(null);
    }
  }, [cloudUser, flushCloudPush, obtainValidToken, showToast, state]);

  const restoreFromGoogleDrive = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!state) return { ok: false, error: 'State not loaded' };
    setDriveBusy('RESTORING');
    try {
      const token = await obtainValidToken();
      if (!token) return { ok: false, error: 'Auth required' };
      const clientId = getEffectiveWebGoogleClientId(state);
      const result = await runDriveRestore({
        accessToken: token,
        currentClientId: clientId,
        onProgress: (txt) => setDriveProgressText(txt),
      });

      const isAr = state.settings.language === 'ar';
      const confirmed = await requestConfirm({
        title: isAr ? 'تأكيد استعادة البيانات' : 'Confirm Restore',
        message: isAr
          ? `تم العثور على نسخة (${result.ownerEmail}): ${result.state.records.length} سجل، ${result.state.expenses.length} مصروف، ${result.state.media.length} ملف وسائط على Drive (لن يتم تنزيل الوسائط للهاتف إلا عند الضغط عليها). استبدال البيانات الحالية؟`
          : `Found backup from ${result.ownerEmail}: ${result.state.records.length} records, ${result.state.expenses.length} expenses, ${result.state.media.length} cloud media items (media stay on Drive until tapped). Replace local data?`,
        confirmLabel: isAr ? 'استبدال واستعادة' : 'Replace & Restore',
        tone: 'danger',
      });
      if (!confirmed) {
        return { ok: false, error: isAr ? 'تم إلغاء الاستعادة' : 'Restore cancelled' };
      }

      stateRef.current = result.state;
      setState(result.state);
      void saveAppState(result.state);
      if (cloudUser && cloudReadyForWritesRef.current) {
        void flushCloudPush(cloudUser.uid);
      }
      showToast(
        result.integrity.passed
          ? isAr
            ? 'تمت استعادة البيانات كاملة والوسائط مرتبطة على Google Drive بنجاح'
            : 'Full data & cloud media links restored from Google Drive'
          : isAr
          ? 'تمت الاستعادة مع تنبيهات في فحص السلامة'
          : 'Restored with integrity warnings'
      );
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Restore failed';
      showToast(msg);
      return { ok: false, error: msg };
    } finally {
      setDriveBusy('IDLE');
      setDriveProgressText(null);
    }
  }, [cloudUser, flushCloudPush, obtainValidToken, requestConfirm, showToast, state]);

  const clearDriveConflicts = useCallback(() => {
    setDriveConflicts([]);
  }, []);

  const refreshFromGoogleDrive = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!state) return { ok: false, error: 'State not loaded' };
    setDriveBusy('RESTORING');
    try {
      const token = await obtainValidToken();
      if (!token) return { ok: false, error: 'Auth required' };
      const clientId = getEffectiveWebGoogleClientId(state);
      const res = await runDriveRefresh({
        accessToken: token,
        state,
        currentClientId: clientId,
        onProgress: (txt) => setDriveProgressText(txt),
      });
      stateRef.current = res.updatedState;
      setState(res.updatedState);
      void saveAppState(res.updatedState);
      if (res.conflicts.length > 0) {
        setDriveConflicts((prev) => [...res.conflicts, ...prev].slice(0, 30));
      }
      if (cloudUser && cloudReadyForWritesRef.current) {
        void flushCloudPush(cloudUser.uid);
      }
      const isAr = state.settings.language === 'ar';
      showToast(
        res.conflicts.length > 0
          ? isAr
            ? `تم التحديث من Drive مع معالجة ${res.conflicts.length} تعارض في الأرقام`
            : `Refreshed from Drive and resolved ${res.conflicts.length} code conflicts`
          : isAr
          ? 'تم تحديث وجلب البيانات من Google Drive بنجاح'
          : 'Refreshed data from Google Drive successfully'
      );
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Drive refresh failed';
      showToast(msg);
      return { ok: false, error: msg };
    } finally {
      setDriveBusy('IDLE');
      setDriveProgressText(null);
    }
  }, [cloudUser, flushCloudPush, obtainValidToken, showToast, state]);

  const createDriveBackup = useCallback(
    async (mode: 'DATA_ONLY' | 'FULL'): Promise<{ ok: boolean; error?: string }> => {
      if (!state) return { ok: false, error: 'State not loaded' };
      setDriveBusy('SYNCING');
      try {
        const token = await obtainValidToken();
        if (!token) return { ok: false, error: 'Auth required' };
        const res = await createDriveBackupFolder({
          accessToken: token,
          state,
          mode,
          onProgress: (txt) => setDriveProgressText(txt),
        });
        stateRef.current = res.updatedState;
        setState(res.updatedState);
        void saveAppState(res.updatedState);
        const isAr = state.settings.language === 'ar';
        showToast(
          isAr
            ? `تم إنشاء مجلد النسخ الاحتياطي (${res.backupEntry.folderName})`
            : `Created backup folder (${res.backupEntry.folderName})`
        );
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Drive backup failed';
        showToast(msg);
        return { ok: false, error: msg };
      } finally {
        setDriveBusy('IDLE');
        setDriveProgressText(null);
      }
    },
    [obtainValidToken, showToast, state]
  );

  const saveGeneratedPdfToDrive = useCallback(
    async (record: ServiceRecord, fileName: string, pdfBlob: Blob): Promise<boolean> => {
      if (!state) return false;
      setDriveBusy('SYNCING');
      try {
        const token = await obtainValidToken();
        if (!token) return false;
        setDriveProgressText(
          state.settings.language === 'ar'
            ? `حفظ ${fileName} في مجلد Receipts على Drive...`
            : `Saving ${fileName} to Drive Receipts/...`
        );
        const res = await uploadPdfBlobToDrive(
          token,
          record,
          state.counters.driveRootId,
          fileName,
          pdfBlob
        );
        updateState((prev) => ({
          ...prev,
          records: prev.records.map((r) =>
            r.uuid === record.uuid && !r.driveFolderId
              ? { ...r, driveFolderId: res.folderId }
              : r
          ),
          auditEvents: appendAudit(prev, 'RECORD', record.uuid, 'PDF_EXPORTED', {
            fileName,
            driveFileId: res.fileId,
          }),
        }));
        showToast(
          state.settings.language === 'ar'
            ? `تم حفظ PDF داخل مجلد Receipts على Google Drive`
            : `PDF saved to Drive Receipts/ folder`
        );
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'PDF upload to Drive failed');
        return false;
      } finally {
        setDriveBusy('IDLE');
        setDriveProgressText(null);
      }
    },
    [appendAudit, obtainValidToken, showToast, state, updateState]
  );

  const prunePreviewCache = useCallback(async (): Promise<{ freedBytes: number }> => {
    if (!state) return { freedBytes: 0 };
    const res = pruneMediaCacheToCap(state, state.settings.previewCacheCapMb);
    if (res.prunedUuids.length > 0) {
      stateRef.current = res.nextState;
      setState(res.nextState);
      await saveAppState(res.nextState);
    }
    return { freedBytes: res.freedBytes };
  }, [state]);

  const clearLocalDataAndReset = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!state) return { ok: false, error: 'State not loaded' };
    const isAr = state.settings.language === 'ar';
    const pendingUploads = state.outbox.length + state.media.filter((m) => !m.deletedAt && !m.driveFileId && m.localDataUrl).length;
    if (pendingUploads > 0) {
      const msg = isAr
        ? `يوجد ${pendingUploads} عنصر/ملف بانتظار المزامنة أو الرفع على هذا الجهاز. نفّذ المزامنة أولاً لتجنب فقدانها قبل المسح المحلي.`
        : `${pendingUploads} items or media files are still pending sync/upload. Sync first so you don't lose local work before wiping.`;
      showToast(msg);
      return { ok: false, error: msg };
    }
    const confirmed = await requestConfirm({
      title: isAr ? 'مسح جميع البيانات المحلية' : 'Wipe All Local Data',
      message: isAr
        ? 'سيتم مسح قاعدة البيانات المحلية والذاكرة المؤقتة من هذا الجهاز وإعادة تشغيل التطبيق بحالة نظيفة. لن يتم حذف بيانات السحابة أو Google Drive.'
        : 'This clears local IndexedDB data and media cache on this device and resets the app cleanly. Cloud & Google Drive copies are untouched.',
      confirmLabel: isAr ? 'مسح محلي نهائي' : 'Wipe Local Data',
      tone: 'danger',
    });
    if (!confirmed) return { ok: false, error: 'Cancelled' };
    const fresh = await clearLocalDatabaseState();
    stateRef.current = fresh;
    setState(fresh);
    setDriveConflicts([]);
    showToast(isAr ? 'تم مسح البيانات المحلية بنجاح' : 'Local data wiped cleanly');
    return { ok: true };
  }, [requestConfirm, showToast, state]);

  const downloadMediaOnDemand = useCallback(
    async (mediaUuid: string, attachmentHint?: MediaAttachment): Promise<string | null> => {
      if (!state) return null;
      const target =
        state.media.find((m) => m.uuid === mediaUuid) ?? attachmentHint ?? null;
      if (!target) return null;
      if (target.localDataUrl && !target.localDataUrl.startsWith('idb-blob://')) {
        return target.localDataUrl;
      }
      if (target.localDataUrl?.startsWith('idb-blob://')) {
        const blob = await import('../data/db').then((m) => m.loadMediaBlob(mediaUuid));
        if (blob) {
          return URL.createObjectURL(blob);
        }
      }
      if (!target.driveFileId) {
        showToast(
          state.settings.language === 'ar'
            ? 'هذا الملف غير مرفوع على Google Drive ولا توجد نسخة محلية'
            : 'File is not on Google Drive and has no local copy'
        );
        return null;
      }

      try {
        const token = await obtainValidToken();
        if (!token) return null;
        setDownloadingMediaUuids((prev) => (prev.includes(mediaUuid) ? prev : [...prev, mediaUuid]));
        const blob = await downloadDriveMediaBlob(token, target.driveFileId);
        await saveMediaBlob(mediaUuid, blob);
        const dataUrl =
          blob.size <= 8 * 1024 * 1024 ? await blobToDataUrl(blob) : `idb-blob://${mediaUuid}`;
        const nowIso = new Date().toISOString();
        updateState((prev) => {
          const updated: AppDatabaseState = {
            ...prev,
            media: prev.media.map((m) =>
              m.uuid === mediaUuid
                ? { ...m, localDataUrl: dataUrl, status: 'UPLOADED', waitReason: null, updatedAt: nowIso }
                : m
            ),
          };
          return pruneMediaCacheToCap(updated, prev.settings.previewCacheCapMb).nextState;
        });
        return blob.size <= 8 * 1024 * 1024 ? dataUrl : URL.createObjectURL(blob);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to download media from Drive');
        return null;
      } finally {
        setDownloadingMediaUuids((prev) => prev.filter((id) => id !== mediaUuid));
      }
    },
    [obtainValidToken, showToast, state, updateState]
  );

  const retryAllFailedMedia = useCallback(async () => {
    updateState((prev) => ({
      ...prev,
      media: prev.media.map((m) =>
        m.status === 'FAILED' ? { ...m, status: 'PENDING', lastError: null, attempts: 0 } : m
      ),
    }));
    await syncWithGoogleDrive();
  }, [syncWithGoogleDrive, updateState]);

  const signInCloudSync = useCallback(
    async (options?: { preferRedirect?: boolean }): Promise<boolean> => {
      try {
        setCloudSyncError(null);
        setCloudSyncState('CONNECTING');
        const { user, redirected } = await signInWithFirebaseGoogle({
          preferRedirect: options?.preferRedirect,
          customGoogleClientId: state?.settings.googleClientId,
          loginHint: state?.settings.expectedOwnerEmail || undefined,
        });
        if (redirected) {
          return true;
        }
        showToast(
          state?.settings.language === 'ar'
            ? `تم تسجيل الدخول لحساب ${user?.email ?? ''}`
            : `Signed in to cloud account ${user?.email ?? ''}`
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Cloud sign-in failed';
        setCloudSyncError(msg);
        setCloudSyncState('DISCONNECTED');
        showToast(msg);
        return false;
      }
    },
    [showToast, state?.settings.expectedOwnerEmail, state?.settings.googleClientId, state?.settings.language]
  );

  const signInCloudEmail = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      try {
        setCloudSyncError(null);
        setCloudSyncState('CONNECTING');
        const user = await signInWithFirebaseEmail(email, password);
        if (!user.emailVerified) {
          setUnverifiedCloudUser({ uid: user.uid, email: user.email });
          setCloudSyncState('DISCONNECTED');
          showToast(
            state?.settings.language === 'ar'
              ? 'يرجى تأكيد بريدك الإلكتروني عبر الرابط المرسل لتفعيل المزامنة'
              : 'Please verify your email via the link sent to enable sync'
          );
          return false;
        }
        showToast(
          state?.settings.language === 'ar'
            ? `تم تسجيل الدخول لحساب ${user.email ?? ''}`
            : `Signed in to cloud account ${user.email ?? ''}`
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Email sign-in failed';
        setCloudSyncError(msg);
        setCloudSyncState('DISCONNECTED');
        showToast(msg);
        return false;
      }
    },
    [showToast, state?.settings.language]
  );

  const registerCloudEmail = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      try {
        setCloudSyncError(null);
        setCloudSyncState('CONNECTING');
        const user = await registerWithFirebaseEmail(email, password);
        setUnverifiedCloudUser({ uid: user.uid, email: user.email });
        setCloudSyncState('DISCONNECTED');
        showToast(
          state?.settings.language === 'ar'
            ? `تم إنشاء الحساب وإرسال رابط التفعيل إلى ${user.email ?? email}`
            : `Account created and verification email sent to ${user.email ?? email}`
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Registration failed';
        setCloudSyncError(msg);
        setCloudSyncState('DISCONNECTED');
        showToast(msg);
        return false;
      }
    },
    [showToast, state?.settings.language]
  );

  const resendCloudVerification = useCallback(async (): Promise<boolean> => {
    try {
      await resendFirebaseVerificationEmail();
      showToast(
        state?.settings.language === 'ar'
          ? 'تمت إعادة إرسال رابط تفعيل البريد الإلكتروني'
          : 'Verification email resent'
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to resend verification';
      showToast(msg);
      return false;
    }
  }, [showToast, state?.settings.language]);

  const refreshCloudAuthUser = useCallback(async (): Promise<boolean> => {
    try {
      const user = await reloadFirebaseCurrentUser();
      if (user && user.emailVerified) {
        setUnverifiedCloudUser(null);
        setCloudUser({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
        });
        showToast(
          state?.settings.language === 'ar'
            ? 'تم التحقق من البريد وتفعيل المزامنة السحابية!'
            : 'Email verified — cloud sync is now active!'
        );
        return true;
      }
      showToast(
        state?.settings.language === 'ar'
          ? 'لم يتم تأكيد البريد الإلكتروني بعد، افتح رابط التفعيل أولاً'
          : 'Email is not verified yet — open the verification link first'
      );
      return false;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Refresh failed';
      showToast(msg);
      return false;
    }
  }, [showToast, state?.settings.language]);

  const sendCloudPasswordReset = useCallback(
    async (email: string): Promise<boolean> => {
      try {
        await sendFirebasePasswordReset(email);
        showToast(
          state?.settings.language === 'ar'
            ? 'تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك'
            : 'Password reset link sent to your email'
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Reset failed';
        showToast(msg);
        return false;
      }
    },
    [showToast, state?.settings.language]
  );

  const signOutCloudSync = useCallback(async (): Promise<void> => {
    await signOutFirebase();
    setUnverifiedCloudUser(null);
    setCloudSyncState('DISCONNECTED');
    setCloudSyncError(null);
    setCloudAutoSyncConfirmed(false);
    cloudServerSnapshotRef.current = {};
    setCloudFingerprints({});
    showToast(
      state?.settings.language === 'ar'
        ? 'تم تسجيل الخروج من حساب السحابة'
        : 'Signed out of cloud account'
    );
  }, [showToast, state?.settings.language]);

  const setAutoCloudSyncEnabled = useCallback(
    async (enabled: boolean): Promise<void> => {
      const currentLocal = stateRef.current;
      const isAr = currentLocal?.settings.language !== 'en';
      if (!enabled) {
        writeAutoCloudSyncPref(false);
        autoCloudSyncRef.current = false;
        setAutoCloudSyncEnabledState(false);
        setCloudAutoSyncConfirmed(false);
        cloudReadyForWritesRef.current = false;
        if (pushTimerRef.current) {
          window.clearTimeout(pushTimerRef.current);
          pushTimerRef.current = null;
        }
        showToast(
          isAr
            ? 'تم إيقاف المزامنة التلقائية — التعديلات تُحفظ محلياً ويمكنك المزامنة يدوياً'
            : 'Automatic sync disabled — changes stay local until manual sync'
        );
        return;
      }

      if (!cloudUser) {
        writeAutoCloudSyncPref(true);
        autoCloudSyncRef.current = true;
        setAutoCloudSyncEnabledState(true);
        showToast(
          isAr
            ? 'تم تفعيل خيار المزامنة التلقائية (سيُطلب منك التأكيد عند تسجيل الدخول)'
            : 'Auto-sync preference enabled (confirmation will appear on sign-in)'
        );
        return;
      }

      const ok = await requestConfirm({
        title: isAr ? 'تفعيل المزامنة التلقائية الحية' : 'Enable Live Auto-Sync',
        message: isAr
          ? 'سيتم تفعيل المزامنة التلقائية الحية وإبقاء بياناتك متزامنة مع السحابة أولاً بأول. متابعة؟'
          : 'Enable live automatic sync to keep local and cloud changes synchronized continuously?',
        confirmLabel: isAr ? 'تفعيل الآن' : 'Enable Now',
        tone: 'primary',
      });
      if (!ok) return;

      writeAutoCloudSyncPref(true);
      autoCloudSyncRef.current = true;
      setAutoCloudSyncEnabledState(true);
      lastSyncedStateRef.current = stateRef.current;
      cloudReadyForWritesRef.current = true;
      setCloudAutoSyncConfirmed(true);
      if (currentLocal) {
        setCloudSyncState('SYNCING');
        try {
          const fetched = await fetchFullCloudSnapshot({
            uid: cloudUser.uid,
            getLocalMedia: () => stateRef.current?.media ?? [],
            getLocalSettings: () => stateRef.current?.settings ?? currentLocal.settings,
          });
          knownCloudDocsRef.current = new Set(fetched.docKeys);
          const merged = fetched.exists
            ? mergeCloudSnapshotIntoState(stateRef.current ?? currentLocal, fetched.snapshot, {
                isInitialCloudLoad:
                  isDefaultSeedState(stateRef.current ?? currentLocal) &&
                  hasCloudSubcollectionItems(fetched.snapshot),
              })
            : (stateRef.current ?? currentLocal);
          const baseline = fetched.exists
            ? buildAppStateFromCloudSnapshot(fetched.snapshot, merged)
            : null;
          await pushStateDiffToFirestore({
            uid: cloudUser.uid,
            prevState: baseline,
            nextState: merged,
            knownCloudDocs: knownCloudDocsRef.current,
          });
          stateRef.current = merged;
          lastSyncedStateRef.current = merged;
          setState(merged);
          void saveAppState(merged);
          cloudServerSnapshotRef.current = {
            ...fetched.snapshot,
            shopRoot: {
              ownerUid: sanitizeFirestoreId(cloudUser.uid),
              schemaVersion: merged.schemaVersion,
              lastIssuedSeq: merged.counters.lastIssuedSeq,
              lastIssuedExpenseSeq: merged.counters.lastIssuedExpenseSeq,
              driveRootId: merged.counters.driveRootId,
              ownerPermissionId: merged.counters.ownerPermissionId,
              settings: merged.settings,
              clientUpdatedAt: new Date().toISOString(),
            },
            records: merged.records,
            payments: merged.payments,
            expenses: merged.expenses,
            media: merged.media,
            customLists: merged.customLists,
            listFields: merged.listFields,
            listItems: merged.listItems,
            staff: merged.staff,
            partners: merged.partners,
            recurringTemplates: merged.recurringTemplates,
            distributions: merged.distributions,
            handovers: merged.handovers,
          };
          setCloudFingerprints(extractCloudFingerprintsFromSnapshot(cloudServerSnapshotRef.current));
          setCloudSyncState('LIVE');
        } catch (err) {
          setCloudSyncError(err instanceof Error ? err.message : 'Auto-sync enable failed');
          setCloudSyncState('ERROR');
        }
      }
      showToast(isAr ? 'تم تفعيل المزامنة التلقائية الحية' : 'Live auto-sync enabled');
    },
    [cloudUser, requestConfirm, showToast]
  );

  const getItemCloudStatus = useCallback(
    (
      colName: SyncableCollectionName,
      uuid: string
    ): 'SIGNED_OUT' | 'UPLOADING' | 'DELETING' | 'SYNCED' | 'MODIFIED' | 'NOT_UPLOADED' => {
      const key = `${colName}:${sanitizeFirestoreId(uuid)}`;
      const progress = itemSyncProgress[key];
      if (progress?.status === 'UPLOADING') return 'UPLOADING';
      if (progress?.status === 'DELETING') return 'DELETING';
      if (!cloudUser) return 'SIGNED_OUT';
      const cloudFp = cloudFingerprints[key];
      if (!cloudFp) return 'NOT_UPLOADED';
      const localFp = state ? getSingleEntityFingerprint(colName, uuid, state) : null;
      if (localFp && localFp === cloudFp) return 'SYNCED';
      return 'MODIFIED';
    },
    [cloudFingerprints, cloudUser, itemSyncProgress, state]
  );

  const uploadCloudEntity = useCallback(
    async (colName: SyncableCollectionName, uuid: string): Promise<boolean> => {
      const currentLocal = stateRef.current;
      if (!cloudUser || !currentLocal) return false;
      const isAr = currentLocal.settings.language !== 'en';
      const key = `${colName}:${sanitizeFirestoreId(uuid)}`;
      setItemSyncProgress((prev) => ({ ...prev, [key]: { status: 'UPLOADING', percent: 5 } }));
      try {
        await uploadSingleEntityToFirestore({
          uid: cloudUser.uid,
          colName,
          uuid,
          state: currentLocal,
          knownCloudDocs: knownCloudDocsRef.current,
          onProgress: (percent) => {
            setItemSyncProgress((prev) => ({
              ...prev,
              [key]: { status: 'UPLOADING', percent },
            }));
          },
        });

        // Update local server snapshot cache immediately for instant accurate fingerprint
        const nextSnap: CloudShopSnapshot = { ...cloudServerSnapshotRef.current };
        const upsertInSnap = <T extends { uuid: string }>(arr: T[] | undefined, item: T): T[] => {
          const base = [...(arr ?? [])];
          const idx = base.findIndex((x) => x.uuid === item.uuid);
          if (idx >= 0) base[idx] = item;
          else base.push(item);
          return base;
        };

        if (colName === 'records') {
          const rec = currentLocal.records.find((r) => r.uuid === uuid);
          if (rec) nextSnap.records = upsertInSnap(nextSnap.records, rec);
          for (const p of currentLocal.payments.filter((x) => x.recordUuid === uuid)) {
            nextSnap.payments = upsertInSnap(nextSnap.payments, p);
          }
          for (const m of currentLocal.media.filter(
            (x) => x.ownerType === 'RECORD' && x.ownerUuid === uuid
          )) {
            nextSnap.media = upsertInSnap(nextSnap.media, m);
          }
        } else if (colName === 'expenses') {
          const exp = currentLocal.expenses.find((e) => e.uuid === uuid);
          if (exp) nextSnap.expenses = upsertInSnap(nextSnap.expenses, exp);
          for (const m of currentLocal.media.filter(
            (x) => x.ownerType === 'EXPENSE' && x.ownerUuid === uuid
          )) {
            nextSnap.media = upsertInSnap(nextSnap.media, m);
          }
        } else if (colName === 'customLists') {
          const list = currentLocal.customLists.find((l) => l.uuid === uuid);
          if (list) nextSnap.customLists = upsertInSnap(nextSnap.customLists, list);
          for (const f of currentLocal.listFields.filter((x) => x.listUuid === uuid)) {
            nextSnap.listFields = upsertInSnap(nextSnap.listFields, f);
          }
        } else if (colName === 'listItems') {
          const it = currentLocal.listItems.find((x) => x.uuid === uuid);
          if (it) {
            nextSnap.listItems = upsertInSnap(nextSnap.listItems, it);
            const parentList = currentLocal.customLists.find((l) => l.uuid === it.listUuid);
            if (parentList) {
              nextSnap.customLists = upsertInSnap(nextSnap.customLists, parentList);
              for (const f of currentLocal.listFields.filter((x) => x.listUuid === parentList.uuid)) {
                nextSnap.listFields = upsertInSnap(nextSnap.listFields, f);
              }
            }
          }
        } else if (colName === 'recurringTemplates') {
          const tpl = currentLocal.recurringTemplates.find((t) => t.uuid === uuid);
          if (tpl) nextSnap.recurringTemplates = upsertInSnap(nextSnap.recurringTemplates, tpl);
        } else if (colName === 'distributions') {
          const dist = currentLocal.distributions.find((d) => d.uuid === uuid);
          if (dist) nextSnap.distributions = upsertInSnap(nextSnap.distributions, dist);
        } else if (colName === 'handovers') {
          const hnd = currentLocal.handovers.find((h) => h.uuid === uuid);
          if (hnd) nextSnap.handovers = upsertInSnap(nextSnap.handovers, hnd);
        } else if (colName === 'staff') {
          const member = currentLocal.staff.find((s) => s.uuid === uuid);
          if (member) nextSnap.staff = upsertInSnap(nextSnap.staff, member);
        } else if (colName === 'partners') {
          const partner = currentLocal.partners.find((p) => p.uuid === uuid);
          if (partner) nextSnap.partners = upsertInSnap(nextSnap.partners, partner);
        } else if (colName === 'media') {
          const med = currentLocal.media.find((m) => m.uuid === uuid);
          if (med) nextSnap.media = upsertInSnap(nextSnap.media, med);
        }

        cloudServerSnapshotRef.current = nextSnap;
        if (lastSyncedStateRef.current) {
          lastSyncedStateRef.current = {
            ...lastSyncedStateRef.current,
            records: nextSnap.records ?? lastSyncedStateRef.current.records,
            payments: nextSnap.payments ?? lastSyncedStateRef.current.payments,
            expenses: nextSnap.expenses ?? lastSyncedStateRef.current.expenses,
            media: nextSnap.media ?? lastSyncedStateRef.current.media,
            customLists: nextSnap.customLists ?? lastSyncedStateRef.current.customLists,
            listFields: nextSnap.listFields ?? lastSyncedStateRef.current.listFields,
            listItems: nextSnap.listItems ?? lastSyncedStateRef.current.listItems,
            staff: nextSnap.staff ?? lastSyncedStateRef.current.staff,
            partners: nextSnap.partners ?? lastSyncedStateRef.current.partners,
            recurringTemplates:
              nextSnap.recurringTemplates ?? lastSyncedStateRef.current.recurringTemplates,
            distributions: nextSnap.distributions ?? lastSyncedStateRef.current.distributions,
            handovers: nextSnap.handovers ?? lastSyncedStateRef.current.handovers,
          };
        }
        setCloudFingerprints(extractCloudFingerprintsFromSnapshot(nextSnap));
        showToast(isAr ? 'تم الرفع والتحديث على السيرفر بنجاح' : 'Uploaded to server successfully');
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upload failed';
        setCloudSyncError(msg);
        showToast(msg);
        return false;
      } finally {
        setItemSyncProgress((prev) => {
          const copy = { ...prev };
          delete copy[key];
          return copy;
        });
      }
    },
    [cloudUser, showToast]
  );

  const deleteCloudEntity = useCallback(
    async (colName: SyncableCollectionName, uuid: string): Promise<boolean> => {
      const currentLocal = stateRef.current;
      if (!cloudUser || !currentLocal) return false;
      const isAr = currentLocal.settings.language !== 'en';
      const key = `${colName}:${sanitizeFirestoreId(uuid)}`;
      setItemSyncProgress((prev) => ({ ...prev, [key]: { status: 'DELETING', percent: 10 } }));
      try {
        await deleteSingleEntityFromFirestore({
          uid: cloudUser.uid,
          colName,
          uuid,
          state: currentLocal,
          knownCloudDocs: knownCloudDocsRef.current,
          onProgress: (percent) => {
            setItemSyncProgress((prev) => ({
              ...prev,
              [key]: { status: 'DELETING', percent },
            }));
          },
        });

        const nextSnap: CloudShopSnapshot = { ...cloudServerSnapshotRef.current };
        if (colName === 'records') {
          nextSnap.records = (nextSnap.records ?? []).filter((r) => r.uuid !== uuid);
          nextSnap.payments = (nextSnap.payments ?? []).filter((p) => p.recordUuid !== uuid);
          nextSnap.media = (nextSnap.media ?? []).filter(
            (m) => !(m.ownerType === 'RECORD' && m.ownerUuid === uuid)
          );
        } else if (colName === 'expenses') {
          nextSnap.expenses = (nextSnap.expenses ?? []).filter((e) => e.uuid !== uuid);
          nextSnap.media = (nextSnap.media ?? []).filter(
            (m) => !(m.ownerType === 'EXPENSE' && m.ownerUuid === uuid)
          );
        } else if (colName === 'customLists') {
          nextSnap.customLists = (nextSnap.customLists ?? []).filter((l) => l.uuid !== uuid);
          nextSnap.listFields = (nextSnap.listFields ?? []).filter((f) => f.listUuid !== uuid);
          nextSnap.listItems = (nextSnap.listItems ?? []).filter((it) => it.listUuid !== uuid);
        } else if (colName === 'listItems') {
          nextSnap.listItems = (nextSnap.listItems ?? []).filter((it) => it.uuid !== uuid);
        } else if (colName === 'recurringTemplates') {
          nextSnap.recurringTemplates = (nextSnap.recurringTemplates ?? []).filter(
            (t) => t.uuid !== uuid
          );
        } else if (colName === 'distributions') {
          nextSnap.distributions = (nextSnap.distributions ?? []).filter((d) => d.uuid !== uuid);
        } else if (colName === 'handovers') {
          nextSnap.handovers = (nextSnap.handovers ?? []).filter((h) => h.uuid !== uuid);
        } else if (colName === 'staff') {
          nextSnap.staff = (nextSnap.staff ?? []).filter((s) => s.uuid !== uuid);
        } else if (colName === 'partners') {
          nextSnap.partners = (nextSnap.partners ?? []).filter((p) => p.uuid !== uuid);
        } else if (colName === 'media') {
          nextSnap.media = (nextSnap.media ?? []).filter((m) => m.uuid !== uuid);
        }

        cloudServerSnapshotRef.current = nextSnap;
        if (lastSyncedStateRef.current) {
          lastSyncedStateRef.current = {
            ...lastSyncedStateRef.current,
            records: nextSnap.records ?? lastSyncedStateRef.current.records,
            payments: nextSnap.payments ?? lastSyncedStateRef.current.payments,
            expenses: nextSnap.expenses ?? lastSyncedStateRef.current.expenses,
            media: nextSnap.media ?? lastSyncedStateRef.current.media,
            customLists: nextSnap.customLists ?? lastSyncedStateRef.current.customLists,
            listFields: nextSnap.listFields ?? lastSyncedStateRef.current.listFields,
            listItems: nextSnap.listItems ?? lastSyncedStateRef.current.listItems,
            staff: nextSnap.staff ?? lastSyncedStateRef.current.staff,
            partners: nextSnap.partners ?? lastSyncedStateRef.current.partners,
            recurringTemplates:
              nextSnap.recurringTemplates ?? lastSyncedStateRef.current.recurringTemplates,
            distributions: nextSnap.distributions ?? lastSyncedStateRef.current.distributions,
            handovers: nextSnap.handovers ?? lastSyncedStateRef.current.handovers,
          };
        }
        setCloudFingerprints(extractCloudFingerprintsFromSnapshot(nextSnap));
        showToast(
          isAr
            ? 'تم الحذف من السيرفر تماماً (بقيت النسخة المحلية في التطبيق)'
            : 'Deleted from server (local copy kept in app)'
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Server delete failed';
        setCloudSyncError(msg);
        showToast(msg);
        return false;
      } finally {
        setItemSyncProgress((prev) => {
          const copy = { ...prev };
          delete copy[key];
          return copy;
        });
      }
    },
    [cloudUser, showToast]
  );

  const pushCloudSyncNow = useCallback(async (): Promise<boolean> => {
    const currentLocal = stateRef.current;
    if (!cloudUser || !currentLocal || cloudActionBusy !== 'IDLE') return false;
    const isAr = currentLocal.settings.language === 'ar';
    setCloudActionBusy('SYNCING_TO_CLOUD');
    setCloudSyncError(null);
    try {
      const fetched = await fetchFullCloudSnapshot({
        uid: cloudUser.uid,
        getLocalMedia: () => stateRef.current?.media ?? [],
        getLocalSettings: () => stateRef.current?.settings ?? currentLocal.settings,
      });
      knownCloudDocsRef.current = new Set(fetched.docKeys);

      const plan = planCloudReconcileState(currentLocal, fetched.snapshot, fetched.exists);
      const rootDiff = computeStateChangesToSync(plan.cloudBaselineState, plan.targetCloudState);

      if (
        !rootDiff.rootChanged &&
        plan.uploadOrUpdateCount === 0 &&
        plan.markDeletedOnCloudCount === 0
      ) {
        lastSyncedStateRef.current = stateRef.current;
        cloudServerSnapshotRef.current = fetched.snapshot;
        setCloudFingerprints(extractCloudFingerprintsFromSnapshot(fetched.snapshot));
        setCloudSyncState('LIVE');
        showToast(isAr ? 'بيانات التطبيق متطابقة بالفعل مع السحابة' : 'App state already matches cloud');
        return true;
      }

      const lines: string[] = [];
      if (isAr) {
        lines.push('سيتم نقل حالة التطبيق الحالية إلى السحابة وضبط أي بيانات ناقصة أو إضافية:');
        if (plan.uploadOrUpdateCount > 0 || rootDiff.rootChanged) {
          lines.push(
            `• عناصر سيتم رفعها أو تحديثها: ${Math.max(plan.uploadOrUpdateCount, rootDiff.rootChanged ? 1 : 0)}`
          );
        }
        if (plan.markDeletedOnCloudCount > 0) {
          lines.push(`• عناصر زائدة على السحابة سيتم أرشفتها: ${plan.markDeletedOnCloudCount}`);
        }
        lines.push('هل تريد تنفيذ المزامنة وتحديث السحابة لتطابق التطبيق؟');
      } else {
        lines.push('This will push your current local app state to the cloud and reconcile differences:');
        if (plan.uploadOrUpdateCount > 0 || rootDiff.rootChanged) {
          lines.push(
            `• Items to upload or update: ${Math.max(plan.uploadOrUpdateCount, rootDiff.rootChanged ? 1 : 0)}`
          );
        }
        if (plan.markDeletedOnCloudCount > 0) {
          lines.push(`• Extra cloud items to archive: ${plan.markDeletedOnCloudCount}`);
        }
        lines.push('Continue syncing local state to cloud?');
      }

      const ok = await requestConfirm({
        title: isAr ? 'مزامنة الحالة الحالية للسحابة' : 'Sync App State to Cloud',
        message: lines.join('\n'),
        confirmLabel: isAr ? 'مزامنة الآن' : 'Sync Now',
        tone: 'primary',
      });
      if (!ok) return false;

      if (pushTimerRef.current) {
        window.clearTimeout(pushTimerRef.current);
        pushTimerRef.current = null;
      }

      setCloudSyncState('SYNCING');
      await pushStateDiffToFirestore({
        uid: cloudUser.uid,
        prevState: plan.cloudBaselineState,
        nextState: plan.targetCloudState,
        knownCloudDocs: knownCloudDocsRef.current,
        forceOverwrite: true,
      });

      stateRef.current = plan.targetCloudState;
      lastSyncedStateRef.current = plan.targetCloudState;
      cloudReadyForWritesRef.current = autoCloudSyncRef.current;
      setState(plan.targetCloudState);
      void saveAppState(plan.targetCloudState);
      cloudServerSnapshotRef.current = {
        ...fetched.snapshot,
        records: plan.targetCloudState.records,
        payments: plan.targetCloudState.payments,
        expenses: plan.targetCloudState.expenses,
        media: plan.targetCloudState.media,
        customLists: plan.targetCloudState.customLists,
        listFields: plan.targetCloudState.listFields,
        listItems: plan.targetCloudState.listItems,
        staff: plan.targetCloudState.staff,
        partners: plan.targetCloudState.partners,
        recurringTemplates: plan.targetCloudState.recurringTemplates,
        distributions: plan.targetCloudState.distributions,
        handovers: plan.targetCloudState.handovers,
      };
      setCloudFingerprints(extractCloudFingerprintsFromSnapshot(cloudServerSnapshotRef.current));
      setCloudSyncState('LIVE');
      showToast(
        isAr
          ? 'تمت مزامنة حالة التطبيق الحالية إلى السحابة بنجاح'
          : 'Current app state synced to cloud successfully'
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud sync error';
      setCloudSyncError(msg);
      setCloudSyncState('ERROR');
      showToast(msg);
      return false;
    } finally {
      setCloudActionBusy('IDLE');
    }
  }, [cloudActionBusy, cloudUser, requestConfirm, showToast]);

  const restoreCloudStateOnly = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const currentLocal = stateRef.current;
    if (!cloudUser || !currentLocal) return { ok: false, error: 'Sign-in required' };
    if (cloudActionBusy !== 'IDLE') return { ok: false, error: 'Busy' };

    const isAr = currentLocal.settings.language === 'ar';
    setCloudActionBusy('RESTORING_FROM_CLOUD');
    setCloudSyncError(null);
    try {
      const fetched = await fetchFullCloudSnapshot({
        uid: cloudUser.uid,
        getLocalMedia: () => stateRef.current?.media ?? [],
        getLocalSettings: () => stateRef.current?.settings ?? currentLocal.settings,
      });

      if (!fetched.exists) {
        const msg = isAr
          ? 'لا توجد بيانات محفوظة على السحابة لهذا الحساب حتى الآن'
          : 'No cloud data found for this account yet';
        showToast(msg);
        return { ok: false, error: msg };
      }

      const cloudRecs = fetched.snapshot.records ?? [];
      const activeRecs = cloudRecs.filter((r) => !r.deletedAt).length;
      const trashedRecs = cloudRecs.filter((r) => Boolean(r.deletedAt)).length;
      const activeExps = (fetched.snapshot.expenses ?? []).filter((e) => !e.deletedAt).length;
      const activeLists = (fetched.snapshot.customLists ?? []).filter((l) => !l.deletedAt).length;

      const msg = isAr
        ? [
            'تم العثور على بيانات في السحابة (لن يتم تعديل أو حذف أي بيانات في السحابة نهائياً):',
            `• سجلات نشطة: ${activeRecs}${trashedRecs > 0 ? ` (+ ${trashedRecs} في سلة المحذوفات)` : ''}`,
            `• مصاريف نشطة: ${activeExps}`,
            `• قوائم مخصصة: ${activeLists}`,
            'سيتم استبدال البيانات المحلية في التطبيق بنسخة السحابة. متابعة؟',
          ].join('\n')
        : [
            'Cloud snapshot found (zero modifications will be made to the cloud):',
            `• Active records: ${activeRecs}${trashedRecs > 0 ? ` (+ ${trashedRecs} in Trash)` : ''}`,
            `• Active expenses: ${activeExps}`,
            `• Custom lists: ${activeLists}`,
            'Replace local app data with the cloud snapshot?',
          ].join('\n');

      const ok = await requestConfirm({
        title: isAr ? 'استعادة البيانات من السحابة' : 'Restore from Cloud (Read-Only)',
        message: msg,
        confirmLabel: isAr ? 'استعادة للتطبيق' : 'Restore to App',
        tone: 'primary',
      });
      if (!ok) {
        return { ok: false, error: isAr ? 'تم إلغاء الاستعادة' : 'Restore cancelled' };
      }

      if (pushTimerRef.current) {
        window.clearTimeout(pushTimerRef.current);
        pushTimerRef.current = null;
      }

      knownCloudDocsRef.current = new Set(fetched.docKeys);
      cloudServerSnapshotRef.current = fetched.snapshot;
      setCloudFingerprints(extractCloudFingerprintsFromSnapshot(fetched.snapshot));
      const restored = buildAppStateFromCloudSnapshot(fetched.snapshot, currentLocal);
      stateRef.current = restored;
      lastSyncedStateRef.current = restored;
      cloudReadyForWritesRef.current = autoCloudSyncRef.current;
      setState(restored);
      void saveAppState(restored);
      setCloudSyncState('LIVE');
      showToast(
        isAr
          ? 'تمت استعادة بيانات السحابة إلى التطبيق بنجاح دون تعديل السحابة'
          : 'Cloud data restored safely without modifying the cloud'
      );
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud restore failed';
      setCloudSyncError(msg);
      showToast(msg);
      return { ok: false, error: msg };
    } finally {
      setCloudActionBusy('IDLE');
    }
  }, [cloudActionBusy, cloudUser, requestConfirm, showToast]);

  const backupAndShareCloud = useCallback(async (): Promise<{
    ok: boolean;
    method?: 'SHARE' | 'DOWNLOAD';
    error?: string;
  }> => {
    const currentLocal = stateRef.current;
    if (!cloudUser || !currentLocal) return { ok: false, error: 'Sign-in required' };
    if (cloudActionBusy !== 'IDLE') return { ok: false, error: 'Busy' };

    const isAr = currentLocal.settings.language === 'ar';
    setCloudActionBusy('BACKING_UP_CLOUD');
    try {
      const fetched = await fetchFullCloudSnapshot({
        uid: cloudUser.uid,
        getLocalMedia: () => stateRef.current?.media ?? [],
        getLocalSettings: () => stateRef.current?.settings ?? currentLocal.settings,
      });

      if (!fetched.exists) {
        const msg = isAr
          ? 'لا توجد بيانات على السحابة لتصديرها حتى الآن'
          : 'No cloud data available to export yet';
        showToast(msg);
        return { ok: false, error: msg };
      }

      const cloudState = buildAppStateFromCloudSnapshot(fetched.snapshot, currentLocal);
      const jsonText = JSON.stringify(cloudState, null, 2);
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
      const fileName = `cloud-backup-${stamp}.json`;
      const blob = new Blob([jsonText], { type: 'application/json' });
      const file = new File([blob], fileName, { type: 'application/json' });

      const navShare = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      const canShareFile =
        typeof navShare.share === 'function' &&
        (typeof navShare.canShare !== 'function' || navShare.canShare({ files: [file] }));

      if (canShareFile) {
        try {
          await navShare.share({
            title: isAr
              ? `نسخة احتياطية للسحابة - ${cloudState.settings.shopName}`
              : `Cloud Backup - ${cloudState.settings.shopName}`,
            text: isAr
              ? `نسخة احتياطية كاملة لبيانات السحابة (${cloudState.records.filter((r) => !r.deletedAt).length} سجل)`
              : `Complete cloud database backup (${cloudState.records.filter((r) => !r.deletedAt).length} records)`,
            files: [file],
          });
          showToast(
            isAr
              ? 'تم فتح قائمة المشاركة بنجاح (يمكنك اختيار تليجرام أو الحفظ)'
              : 'Share sheet opened — send to Telegram or save safely'
          );
          return { ok: true, method: 'SHARE' };
        } catch (shareErr) {
          if (shareErr instanceof DOMException && shareErr.name === 'AbortError') {
            return { ok: false, error: isAr ? 'تم إلغاء المشاركة' : 'Share cancelled' };
          }
          // Fall through to file download if Web Share rejects inside sandboxed iframe/desktop
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      showToast(
        isAr
          ? `تم تنزيل نسخة السحابة (${fileName}) — يمكنك إرسالها لتليجرام أو الاحتفاظ بها`
          : `Cloud backup downloaded (${fileName}) — ready to send to Telegram or archive`
      );
      return { ok: true, method: 'DOWNLOAD' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud backup failed';
      showToast(msg);
      return { ok: false, error: msg };
    } finally {
      setCloudActionBusy('IDLE');
    }
  }, [cloudActionBusy, cloudUser, showToast]);

  const driveHasActiveSession = Boolean(driveToken && Date.now() < driveTokenExpiresAt);

  const value: ShopContextValue = {
    state,
    strings,
    loading,
    activeNav,
    setActiveNav,
    toast,
    showToast,
    requestConfirm,
    updateState,
    hasUnsavedDrafts,
    setHasUnsavedDrafts,
    syncCenterOpen,
    setSyncCenterOpen,
    saveRecordTransactional,
    softDeleteRecord,
    restoreRecord,
    savePaymentEntry,
    voidPaymentEntry,
    saveExpenseTransactional,
    softDeleteExpense,
    restoreExpense,
    confirmDistribution,
    voidDistribution,
    markHandover,
    revertHandover,
    updateSettings,
    appendAudit,
    driveHasActiveSession,
    driveBusy,
    driveProgressText,
    driveConflicts,
    clearDriveConflicts,
    downloadingMediaUuids,
    connectGoogleDrive,
    disconnectGoogleDrive,
    syncWithGoogleDrive,
    refreshFromGoogleDrive,
    restoreFromGoogleDrive,
    createDriveBackup,
    saveGeneratedPdfToDrive,
    downloadMediaOnDemand,
    retryAllFailedMedia,
    prunePreviewCache,
    clearLocalDataAndReset,
    platformCapabilities,
    cloudAuthReady,
    cloudUser,
    unverifiedCloudUser,
    cloudSyncState,
    cloudSyncError,
    cloudActionBusy,
    autoCloudSyncEnabled,
    cloudAutoSyncConfirmed,
    setAutoCloudSyncEnabled,
    cloudFingerprints,
    itemSyncProgress,
    getItemCloudStatus,
    uploadCloudEntity,
    deleteCloudEntity,
    signInCloudSync,
    signInCloudEmail,
    registerCloudEmail,
    resendCloudVerification,
    refreshCloudAuthUser,
    sendCloudPasswordReset,
    signOutCloudSync,
    pushCloudSyncNow,
    restoreCloudStateOnly,
    backupAndShareCloud,
  };

  const isAr = state?.settings.language !== 'en';
  const defaultConfirmTitle =
    confirmState?.tone === 'primary'
      ? isAr
        ? 'تأكيد الإجراء'
        : 'Confirm Action'
      : isAr
      ? 'تأكيد الحذف'
      : 'Confirm Delete';
  const defaultConfirmBtn =
    confirmState?.tone === 'primary'
      ? isAr
        ? 'متابعة'
        : 'Continue'
      : isAr
      ? 'تأكيد الحذف'
      : 'Confirm Delete';

  return (
    <ShopContext.Provider value={value}>
      {children}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? defaultConfirmTitle}
        message={confirmState?.message ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? defaultConfirmBtn}
        cancelLabel={confirmState?.cancelLabel ?? strings.cancel}
        tone={confirmState?.tone ?? 'danger'}
        onConfirm={() => resolveConfirm(true)}
        onCancel={() => resolveConfirm(false)}
      />
    </ShopContext.Provider>
  );
};

export function useShopStore(): ShopContextValue {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error('useShopStore must be used inside ShopProvider');
  return ctx;
}

export function useTodayLocalDate(): number {
  const { state } = useShopStore();
  return toLocalDateDay(new Date(), state?.settings.timeZone ?? 'Africa/Cairo');
}
