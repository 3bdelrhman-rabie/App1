import { createSeedDatabaseState } from '../domain/seed';
import {
  buildExpenseSearchText,
  buildRecordSearchText,
  normalizeArabicText,
  normalizePhone,
  normalizeSerial,
} from '../domain/normalizers';
import { verifyConservationInvariant } from '../domain/settlement';
import type {
  AppDatabaseState,
  Distribution,
  Expense,
  IntegrityReport,
  PaymentEntry,
  ServiceRecord,
} from '../domain/types';

const DB_NAME = 'repairshop-v2-db';
const DB_VERSION = 2;
const STORE_NAME = 'state';
const MEDIA_BLOB_STORE = 'media_blobs';
const STATE_KEY = 'app_database_v1';
const LS_FALLBACK_KEY = 'repairshop_v2_state_fallback';
const DRAFT_RECORD_KEY = 'repairshop_v2_draft_record';
const DRAFT_EXPENSE_KEY = 'repairshop_v2_draft_expense';

export const SUPPORTED_SCHEMA_VERSION = 1;

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(MEDIA_BLOB_STORE)) {
        db.createObjectStore(MEDIA_BLOB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveMediaBlob(mediaUuid: string, blob: Blob): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_BLOB_STORE, 'readwrite');
      const store = tx.objectStore(MEDIA_BLOB_STORE);
      const req = store.put(blob, mediaUuid);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore when IndexedDB unavailable (e.g., SSR/Node test)
  }
}

export async function loadMediaBlob(mediaUuid: string): Promise<Blob | null> {
  try {
    const db = await openIdb();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(MEDIA_BLOB_STORE, 'readonly');
      const store = tx.objectStore(MEDIA_BLOB_STORE);
      const req = store.get(mediaUuid);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteMediaBlob(mediaUuid: string): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_BLOB_STORE, 'readwrite');
      const store = tx.objectStore(MEDIA_BLOB_STORE);
      const req = store.delete(mediaUuid);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}

export async function clearMediaBlobs(): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_BLOB_STORE, 'readwrite');
      const store = tx.objectStore(MEDIA_BLOB_STORE);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}

export async function clearLocalDatabaseState(): Promise<AppDatabaseState> {
  await clearMediaBlobs();
  clearDraftRecord();
  clearDraftExpense();
  try {
    localStorage.removeItem(LS_FALLBACK_KEY);
  } catch {
    // ignore
  }
  const fresh = createSeedDatabaseState();
  await saveAppState(fresh);
  return fresh;
}

function normalizeLoadedState(loaded: AppDatabaseState): AppDatabaseState {
  const defaults = createSeedDatabaseState();
  return {
    ...defaults,
    ...loaded,
    counters: {
      ...defaults.counters,
      ...(loaded.counters ?? {}),
    },
    settings: {
      ...defaults.settings,
      ...(loaded.settings ?? {}),
      currency: {
        ...defaults.settings.currency,
        ...(loaded.settings?.currency ?? {}),
      },
    },
  };
}

export async function loadAppState(): Promise<AppDatabaseState> {
  try {
    const db = await openIdb();
    const loaded = await new Promise<AppDatabaseState | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(STATE_KEY);
      req.onsuccess = () => resolve(req.result as AppDatabaseState | undefined);
      req.onerror = () => reject(req.error);
    });
    if (loaded && typeof loaded === 'object' && loaded.schemaVersion) {
      return normalizeLoadedState(loaded);
    }
  } catch {
    // Fallback to localStorage below
  }

  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppDatabaseState;
      if (parsed && parsed.schemaVersion) return normalizeLoadedState(parsed);
    }
  } catch {
    // Ignore corrupt fallback
  }

  const seed = createSeedDatabaseState();
  await saveAppState(seed);
  return seed;
}

export async function saveAppState(state: AppDatabaseState): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(state, STATE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Fallback below
  }
  try {
    const compactFallbackState: AppDatabaseState = {
      ...state,
      media: state.media.map((m) => (m.localDataUrl ? { ...m, localDataUrl: null } : m)),
    };
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(compactFallbackState));
  } catch {
    // Storage quota exceeded — IndexedDB still holds media/data
  }
}

export function saveDraftRecord(draft: unknown): void {
  try {
    localStorage.setItem(DRAFT_RECORD_KEY, JSON.stringify(draft));
  } catch {
    // ignore
  }
}

export function loadDraftRecord<T>(): T | null {
  try {
    const raw = localStorage.getItem(DRAFT_RECORD_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function clearDraftRecord(): void {
  try {
    localStorage.removeItem(DRAFT_RECORD_KEY);
  } catch {
    // ignore
  }
}

export function saveDraftExpense(draft: unknown): void {
  try {
    localStorage.setItem(DRAFT_EXPENSE_KEY, JSON.stringify(draft));
  } catch {
    // ignore
  }
}

export function loadDraftExpense<T>(): T | null {
  try {
    const raw = localStorage.getItem(DRAFT_EXPENSE_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function clearDraftExpense(): void {
  try {
    localStorage.removeItem(DRAFT_EXPENSE_KEY);
  } catch {
    // ignore
  }
}

function estimateSingleMediaBytes(m: AppDatabaseState['media'][number]): number {
  const dLen = m.localDataUrl ? m.localDataUrl.length : 0;
  const tLen = m.thumbnailDataUrl ? m.thumbnailDataUrl.length : 0;
  return Math.round(((dLen + tLen) * 3) / 4);
}

/**
 * Prunes localDataUrl caches oldest-first down to capMb, ONLY for items already uploaded to Drive.
 * Never discards localDataUrl for unsynced items!
 */
export function pruneMediaCacheToCap(
  state: AppDatabaseState,
  capMb = state.settings.previewCacheCapMb
): { nextState: AppDatabaseState; prunedUuids: string[]; freedBytes: number } {
  const capBytes = Math.max(10, Math.trunc(capMb)) * 1024 * 1024;
  let totalBytes = state.media.reduce((sum, m) => sum + estimateSingleMediaBytes(m), 0);
  if (totalBytes <= capBytes) {
    return { nextState: state, prunedUuids: [], freedBytes: 0 };
  }

  const candidates = state.media
    .filter((m) => Boolean(m.driveFileId) && Boolean(m.localDataUrl))
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));

  const pruneSet = new Set<string>();
  let freedBytes = 0;
  for (const m of candidates) {
    if (totalBytes <= capBytes) break;
    const saved = Math.round(((m.localDataUrl?.length ?? 0) * 3) / 4);
    totalBytes -= saved;
    freedBytes += saved;
    pruneSet.add(m.uuid);
  }

  if (pruneSet.size === 0) {
    return { nextState: state, prunedUuids: [], freedBytes: 0 };
  }

  return {
    nextState: {
      ...state,
      media: state.media.map((m) => (pruneSet.has(m.uuid) ? { ...m, localDataUrl: null } : m)),
    },
    prunedUuids: Array.from(pruneSet),
    freedBytes,
  };
}

export async function shareOrDownloadFile(
  blob: Blob,
  fileName: string,
  mimeType: string,
  options?: { preferShare?: boolean; title?: string; text?: string }
): Promise<'SHARED' | 'DOWNLOADED'> {
  const isNative =
    typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());

  if (isNative) {
    try {
      const [{ Filesystem, Directory }, { Share }] = await Promise.all([
        import('@capacitor/filesystem'),
        import('@capacitor/share'),
      ]);
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          const idx = dataUrl.indexOf(',');
          resolve(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl);
        };
        reader.onerror = () => reject(new Error('Failed to encode file for native share'));
        reader.readAsDataURL(blob);
      });
      const written = await Filesystem.writeFile({
        path: fileName,
        data: base64,
        directory: Directory.Cache,
      });
      await Share.share({
        title: options?.title || fileName,
        text: options?.text,
        url: written.uri,
        dialogTitle: options?.title || fileName,
      });
      return 'SHARED';
    } catch {
      // Fallback to browser methods below
    }
  }

  if (options?.preferShare && typeof navigator !== 'undefined') {
    const file = new File([blob], fileName, { type: mimeType });
    const navShare = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
    if (
      typeof navShare.share === 'function' &&
      (typeof navShare.canShare !== 'function' || navShare.canShare({ files: [file] }))
    ) {
      try {
        await navShare.share({
          title: options?.title || fileName,
          text: options?.text,
          files: [file],
        });
        return 'SHARED';
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return 'DOWNLOADED';
}

export function formatRecordId(seq: number): string {
  return `REC-${String(seq).padStart(4, '0')}`;
}

export function formatExpenseNo(seq: number): string {
  return `EXP-${String(seq).padStart(4, '0')}`;
}

export function runIntegrityCheck(state: AppDatabaseState): IntegrityReport {
  const result = verifyConservationInvariant(
    state.records,
    state.payments,
    state.expenses,
    state.distributions
  );

  // Check duplicate Record_ID or Expense_No across different uuids
  const recIdCounts = new Map<string, number>();
  for (const r of state.records) {
    recIdCounts.set(r.recordId, (recIdCounts.get(r.recordId) ?? 0) + 1);
  }
  for (const [id, count] of recIdCounts.entries()) {
    if (count > 1) {
      result.issues.push({
        code: 'DUPLICATE_RECORD_ID',
        severity: 'WARNING',
        message: `Duplicate Record_ID detected: ${id}`,
      });
    }
  }

  const expNoCounts = new Map<string, number>();
  for (const e of state.expenses) {
    expNoCounts.set(e.expenseNo, (expNoCounts.get(e.expenseNo) ?? 0) + 1);
  }
  for (const [no, count] of expNoCounts.entries()) {
    if (count > 1) {
      result.issues.push({
        code: 'DUPLICATE_EXPENSE_NO',
        severity: 'WARNING',
        message: `Duplicate Expense_No detected: ${no}`,
      });
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    passed: result.valid && result.issues.filter((i) => i.severity === 'ERROR').length === 0,
    conservationDelta: result.delta,
    issues: result.issues,
  };
}

export function parseAndValidateBackupJson(jsonText: string): {
  ok: true;
  state: AppDatabaseState;
  integrity: IntegrityReport;
} | {
  ok: false;
  error: string;
} {
  let parsed: Partial<AppDatabaseState>;
  try {
    parsed = JSON.parse(jsonText) as Partial<AppDatabaseState>;
  } catch {
    return { ok: false, error: 'ملف JSON غير صالح ولا يمكن قراءته.' };
  }

  if (typeof parsed.schemaVersion !== 'number') {
    return { ok: false, error: 'الملف يفتقد حقل schemaVersion المطلوب.' };
  }
  if (parsed.schemaVersion > SUPPORTED_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `نسخة المخطط (${parsed.schemaVersion}) أحدث من النسخة المدعومة في هذا التطبيق (${SUPPORTED_SCHEMA_VERSION}). لم يتم تعديل أي بيانات محلية.`,
    };
  }
  if (
    !Array.isArray(parsed.records) ||
    !Array.isArray(parsed.expenses) ||
    !parsed.settings ||
    typeof parsed.settings !== 'object' ||
    Array.isArray(parsed.settings)
  ) {
    return { ok: false, error: 'بنية النسخة الاحتياطية ناقصة.' };
  }

  const optionalArrayKeys: Array<keyof AppDatabaseState> = [
    'payments',
    'recurringTemplates',
    'media',
    'customLists',
    'listFields',
    'listItems',
    'staff',
    'partners',
    'distributions',
    'handovers',
    'auditEvents',
    'outbox',
    'backups',
  ];
  for (const key of optionalArrayKeys) {
    const val = parsed[key];
    if (val !== undefined && !Array.isArray(val)) {
      return { ok: false, error: `بنية النسخة الاحتياطية غير صالحة في حقل ${String(key)}.` };
    }
  }

  const base = createSeedDatabaseState();
  const maxRecSeq = parsed.records.reduce((m, r) => Math.max(m, r.seq ?? 0), 0);
  const maxExpSeq = parsed.expenses.reduce((m, e) => Math.max(m, e.seq ?? 0), 0);

  const mergedSettings = {
    ...base.settings,
    ...parsed.settings,
    currency: {
      ...base.settings.currency,
      ...(parsed.settings.currency ?? {}),
    },
  };
  const restoredPayments = parsed.payments ?? [];
  const paymentsByRecord = new Map<string, PaymentEntry[]>();
  for (const p of restoredPayments) {
    const list = paymentsByRecord.get(p.recordUuid) ?? [];
    list.push(p);
    paymentsByRecord.set(p.recordUuid, list);
  }

  const rebuiltRecords: ServiceRecord[] = parsed.records.map((r) => {
    const customerName = String(r.customerName ?? '');
    const phone1 = String(r.phone1 ?? '');
    const phone2 = String(r.phone2 ?? '');
    const deviceSerial = String(r.deviceSerial ?? '');
    const normalizedRec: ServiceRecord = {
      ...r,
      customerName,
      customerNameNormalized: normalizeArabicText(customerName),
      phone1,
      phone1Normalized: normalizePhone(phone1, mergedSettings.defaultCountryCode).normalized,
      phone2,
      phone2Normalized: normalizePhone(phone2, mergedSettings.defaultCountryCode).normalized,
      deviceSerial,
      deviceSerialNormalized: normalizeSerial(deviceSerial),
      lineItems: Array.isArray(r.lineItems) ? r.lineItems : [],
      listPicks: Array.isArray(r.listPicks) ? r.listPicks : [],
      notes: Array.isArray(r.notes) ? r.notes : [],
    };
    normalizedRec.searchText = buildRecordSearchText(
      normalizedRec,
      paymentsByRecord.get(normalizedRec.uuid) ?? []
    );
    return normalizedRec;
  });

  const rebuiltExpenses: Expense[] = parsed.expenses.map((e) => {
    const normalizedExp: Expense = {
      ...e,
      categoryAttributesSnapshotJson: e.categoryAttributesSnapshotJson || '{}',
    };
    normalizedExp.searchText = buildExpenseSearchText(normalizedExp);
    return normalizedExp;
  });

  const restored: AppDatabaseState = {
    ...base,
    ...parsed,
    schemaVersion: SUPPORTED_SCHEMA_VERSION,
    counters: {
      ...base.counters,
      ...(parsed.counters ?? {}),
      lastIssuedSeq: Math.max(parsed.counters?.lastIssuedSeq ?? 0, maxRecSeq),
      lastIssuedExpenseSeq: Math.max(parsed.counters?.lastIssuedExpenseSeq ?? 0, maxExpSeq),
    },
    settings: mergedSettings,
    records: rebuiltRecords,
    expenses: rebuiltExpenses,
    payments: restoredPayments,
    recurringTemplates: parsed.recurringTemplates ?? [],
    media: parsed.media ?? [],
    customLists: parsed.customLists ?? [],
    listFields: parsed.listFields ?? [],
    listItems: parsed.listItems ?? [],
    staff: parsed.staff ?? [],
    partners: parsed.partners ?? [],
    distributions: parsed.distributions ?? [],
    handovers: parsed.handovers ?? [],
    auditEvents: parsed.auditEvents ?? [],
    outbox: parsed.outbox ?? [],
    backups: parsed.backups ?? [],
  };

  const integrity = runIntegrityCheck(restored);
  return { ok: true, state: restored, integrity };
}

/**
 * Builds the lightweight cloud snapshot JSON uploaded to Google Drive (shop_database_v1.json).
 * For any media attachment already uploaded to Drive (driveFileId !== null), strips heavy
 * base64 `localDataUrl` so Drive JSON stays compact while keeping full metadata & thumbnails.
 */
export function buildCloudDatabaseSnapshot(state: AppDatabaseState): AppDatabaseState {
  return {
    ...state,
    media: state.media.map((m) =>
      m.driveFileId
        ? {
            ...m,
            localDataUrl: null,
          }
        : m
    ),
  };
}

/**
 * Validates and prepares a cloud snapshot retrieved from Google Drive after data loss or on a new phone.
 * Guarantees remote media files (with `driveFileId`) start with `localDataUrl: null` so photos, videos,
 * and audio stay on Google Drive without consuming device storage until the user taps to download/view them.
 */
export function prepareRestoredStateFromCloud(
  jsonText: string,
  options?: { linkedOwnerEmail?: string | null; ownerPermissionId?: string | null; googleClientId?: string }
):
  | { ok: true; state: AppDatabaseState; integrity: IntegrityReport }
  | { ok: false; error: string } {
  const parsed = parseAndValidateBackupJson(jsonText);
  if (!parsed.ok) return parsed;

  const normalizedState: AppDatabaseState = {
    ...parsed.state,
    counters: {
      ...parsed.state.counters,
      ownerPermissionId: options?.ownerPermissionId ?? parsed.state.counters.ownerPermissionId,
    },
    settings: {
      ...parsed.state.settings,
      wizardCompleted: true,
      linkedOwnerEmail: options?.linkedOwnerEmail ?? parsed.state.settings.linkedOwnerEmail,
      googleClientId:
        options?.googleClientId !== undefined
          ? options.googleClientId || parsed.state.settings.googleClientId
          : parsed.state.settings.googleClientId,
    },
    media: parsed.state.media.map((m) =>
      m.driveFileId
        ? {
            ...m,
            localDataUrl: null,
            status: 'UPLOADED',
            waitReason: null,
            lastError: null,
          }
        : m
    ),
    records: parsed.state.records.map((r) => ({ ...r, syncState: 'SYNCED' })),
    expenses: parsed.state.expenses.map((e) => ({ ...e, syncState: 'SYNCED' })),
    outbox: [],
  };

  return {
    ok: true,
    state: normalizedState,
    integrity: runIntegrityCheck(normalizedState),
  };
}

/**
 * Redacted diagnostics strictly obeying Non-negotiable 9:
 * NEVER contains customer names, phones, serials, amounts, or customer file names.
 */
export function buildRedactedDiagnostics(state: AppDatabaseState): string {
  const pendingOutbox = state.outbox.filter((o) => o.status !== 'SYNCED' as never);
  const failedMedia = state.media.filter((m) => m.status === 'FAILED');
  const integrity = runIntegrityCheck(state);

  return JSON.stringify(
    {
      appVersion: '2.0.0-web',
      schemaVersion: state.schemaVersion,
      deviceId: state.counters.deviceId,
      lastIssuedSeq: state.counters.lastIssuedSeq,
      lastIssuedExpenseSeq: state.counters.lastIssuedExpenseSeq,
      counts: {
        liveRecords: state.records.filter((r) => !r.deletedAt).length,
        archivedRecords: state.records.filter((r) => Boolean(r.deletedAt)).length,
        liveExpenses: state.expenses.filter((e) => !e.deletedAt).length,
        payments: state.payments.length,
        distributions: state.distributions.length,
        mediaTotal: state.media.length,
        mediaFailed: failedMedia.length,
        outboxQueue: pendingOutbox.length,
      },
      outboxErrors: pendingOutbox.map((o) => ({
        opUuid: o.uuid,
        entityType: o.entityType,
        status: o.status,
        attempts: o.attempts,
        errorCode: o.lastError ? 'ERR_SYNC' : null,
      })),
      mediaErrors: failedMedia.map((m) => ({
        mediaUuid: m.uuid,
        slot: m.slot,
        attempts: m.attempts,
        waitReason: m.waitReason,
        hasError: Boolean(m.lastError),
      })),
      integrity: {
        passed: integrity.passed,
        issueCodes: integrity.issues.map((i) => i.code),
      },
    },
    null,
    2
  );
}

export function downloadCsvWithBom(filename: string, headers: string[], rows: string[][]): void {
  const esc = (cell: string) => `"${String(cell ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportExpensesCsv(expenses: Expense[]): void {
  const headers = [
    'Expense_No',
    'LocalDateEpoch',
    'Category',
    'Payee',
    'PaidByKind',
    'PaidByName',
    'AmountMinorUnits',
    'DeductionPolicy',
    'Reference',
    'Note',
  ];
  const rows = expenses.map((e) => [
    e.expenseNo,
    String(e.expenseLocalDate),
    e.category,
    e.payee,
    e.paidByKind,
    e.paidByName,
    String(e.amount),
    e.deductionPolicy,
    e.reference,
    e.note,
  ]);
  downloadCsvWithBom(`expenses-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
}

export function exportAccountsCsv(
  payments: PaymentEntry[],
  records: ServiceRecord[],
  expenses: Expense[],
  distributions: Distribution[]
): void {
  const recMap = new Map(records.map((r) => [r.uuid, r.recordId]));
  const headers = ['Section', 'Code', 'DateEpoch', 'Actor', 'ModeOrMethod', 'AmountMinorUnits', 'Status'];
  const rows: string[][] = [
    ...payments.map((p) => [
      'PAYMENT',
      recMap.get(p.recordUuid) ?? p.recordUuid,
      String(p.paidLocalDate),
      p.receivedByName,
      `${p.type}/${p.method}`,
      String(p.type === 'PAYMENT' ? p.amount : -p.amount),
      p.voidedAt ? 'VOIDED' : 'LIVE',
    ]),
    ...expenses.map((e) => [
      'EXPENSE',
      e.expenseNo,
      String(e.expenseLocalDate),
      e.paidByName,
      `${e.paidByKind}/${e.deductionPolicy}`,
      String(e.amount),
      e.deletedAt ? 'DELETED' : 'LIVE',
    ]),
    ...distributions.map((d) => [
      'DISTRIBUTION',
      d.uuid.slice(0, 8),
      `${d.startLocalDate}..${d.endLocalDate}`,
      d.partnerLines.map((pl) => `${pl.partnerName}:${pl.amount}`).join('; '),
      d.expenseMode,
      String(d.netBase),
      d.status,
    ]),
  ];
  downloadCsvWithBom(`accounts-ledger-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
}
