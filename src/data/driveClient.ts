import {
  buildCloudDatabaseSnapshot,
  formatExpenseNo,
  formatRecordId,
  prepareRestoredStateFromCloud,
  SUPPORTED_SCHEMA_VERSION,
} from './db';
import { buildDriveMediaFileName, dataUrlToBlobMedia, resolveMediaBinaryBlob } from './media';
import { mergeEntityByUuid, mergeMediaMetaWithLocalBlobs } from './firebasePayload';
import {
  detectPlatformAuthCapabilities,
  getPlatformOAuthOverrides,
  runAndroidGoogleOAuth,
  runDesktopLoopbackGoogleOAuth,
} from './platformAuth';
import type {
  AppDatabaseState,
  BackupEntry,
  Distribution,
  DriveConflictItem,
  Expense,
  IntegrityReport,
  MediaAttachment,
  MediaSlot,
  PaymentEntry,
  ServiceRecord,
} from '../domain/types';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_ROOT_NAME = 'RepairShop_App_Data';
export const DRIVE_BACKUP_FILENAME = 'shop_database_v1.json';
const CHUNK_SIZE_BYTES = 8 * 1024 * 1024; // 8 MiB (multiple of 256 KiB per Drive resumable spec)

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            hint?: string;
            prompt?: string;
            callback: (resp: {
              access_token?: string;
              expires_in?: number;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => { requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void };
          revoke?: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

export interface DriveStatusSnapshot {
  oauthConfigured: boolean;
  isConnected: boolean;
  clientId: string;
  connectedEmail: string | null;
  lastSyncAt: string | null;
  statusMessageAr: string;
  statusMessageEn: string;
}

export interface MediaTypeSummary {
  photosTotal: number;
  photosLocal: number;
  photosDriveOnly: number;
  videosTotal: number;
  videosLocal: number;
  videosDriveOnly: number;
  audioTotal: number;
  audioLocal: number;
  audioDriveOnly: number;
}

export function getEffectiveWebGoogleClientId(state: AppDatabaseState): string {
  const envId =
    (typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_GOOGLE_CLIENT_ID) ||
    '';
  return (envId || state.settings.googleClientId || '').trim();
}

export function getEffectiveGoogleClientId(state: AppDatabaseState): string {
  const webId = getEffectiveWebGoogleClientId(state);
  const overrides = getPlatformOAuthOverrides();
  if (typeof window !== 'undefined') {
    if (window.repairShopDesktop?.prepareLoopbackOAuth || window.__TAURI_INTERNALS__?.invoke) {
      if (overrides.desktopClientId) return overrides.desktopClientId;
    }
    if (window.Capacitor?.getPlatform?.() === 'android' && overrides.androidClientId) {
      return overrides.androidClientId;
    }
  }
  return webId;
}

export function isValidGoogleClientId(clientId: string): boolean {
  const trimmed = clientId.trim();
  return trimmed.length > 12 && trimmed.endsWith('.apps.googleusercontent.com');
}

export function getDriveRuntimeStatus(
  state: AppDatabaseState,
  hasActiveToken: boolean
): DriveStatusSnapshot {
  const clientId = getEffectiveGoogleClientId(state);
  const oauthConfigured = isValidGoogleClientId(clientId);
  const connectedEmail = state.settings.linkedOwnerEmail;
  const lastSync = state.settings.driveLastSyncAt ?? state.settings.lastSyncAt;

  if (hasActiveToken && connectedEmail) {
    return {
      oauthConfigured,
      isConnected: true,
      clientId,
      connectedEmail,
      lastSyncAt: lastSync,
      statusMessageAr: `متصل بحساب Google Drive (${connectedEmail}) بصلاحية drive.file فقط. يتم رفع السجلات والوسائط بمجلدات منظمة وتنزيلها عند الطلب فقط.`,
      statusMessageEn: `Connected to Google Drive (${connectedEmail}) with drive.file scope only. Records and media sync cleanly and download on demand.`,
    };
  }

  if (oauthConfigured) {
    return {
      oauthConfigured: true,
      isConnected: false,
      clientId,
      connectedEmail,
      lastSyncAt: lastSync,
      statusMessageAr: connectedEmail
        ? `تم ربط الحساب (${connectedEmail}) مسبقاً — اضغط "تسجيل الدخول بـ Google Drive" لتجديد الجلسة والمزامنة أو الاستعادة.`
        : 'جاهز للربط مع Google Drive — اضغط "تسجيل الدخول بـ Google Drive" لبدء النسخ السحابي أو الاستعادة.',
      statusMessageEn: connectedEmail
        ? `Previously linked (${connectedEmail}) — tap "Sign in with Google Drive" to refresh the session and sync or restore.`
        : 'Ready for Google Drive — tap "Sign in with Google Drive" to sync or restore your shop data.',
    };
  }

  return {
    oauthConfigured: false,
    isConnected: false,
    clientId,
    connectedEmail,
    lastSyncAt: lastSync,
    statusMessageAr:
      'لتفعيل تسجيل الدخول والرفع إلى Google Drive: أضف معرّف عميل Google OAuth في الإعدادات. حتى بدون ربط Drive يعمل التطبيق محلياً بالكامل بدون إنترنت.',
    statusMessageEn:
      'To enable Google Drive sign-in and cloud sync: enter a Google OAuth Client ID in Settings. Until then, the app works 100% offline with IndexedDB and JSON Backup.',
  };
}

function sanitizeDriveName(raw: string): string {
  return raw
    .replace(/[/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

export function buildRecordFolderName(record: Pick<ServiceRecord, 'recordId' | 'customerName'>): string {
  const safeName = sanitizeDriveName(record.customerName || 'Customer');
  return `${record.recordId} — ${safeName}`;
}

export function buildExpenseFolderName(expense: Pick<Expense, 'expenseNo' | 'category'>): string {
  const safeCat = sanitizeDriveName(expense.category || 'Expense');
  return `${expense.expenseNo} — ${safeCat}`;
}

export function summarizeMediaAttachments(items: MediaAttachment[]): MediaTypeSummary {
  const live = items.filter((m) => !m.deletedAt);
  const countFor = (kind: MediaAttachment['kind']) => {
    const subset = live.filter((m) => m.kind === kind);
    const local = subset.filter((m) => Boolean(m.localDataUrl)).length;
    const driveOnly = subset.filter((m) => !m.localDataUrl && Boolean(m.driveFileId)).length;
    return { total: subset.length, local, driveOnly };
  };
  const p = countFor('IMAGE');
  const v = countFor('VIDEO');
  const a = countFor('AUDIO');
  return {
    photosTotal: p.total,
    photosLocal: p.local,
    photosDriveOnly: p.driveOnly,
    videosTotal: v.total,
    videosLocal: v.local,
    videosDriveOnly: v.driveOnly,
    audioTotal: a.total,
    audioLocal: a.local,
    audioDriveOnly: a.driveOnly,
  };
}

export function dataUrlToBlob(dataUrl: string): Blob {
  return dataUrlToBlobMedia(dataUrl);
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read downloaded media blob'));
    reader.readAsDataURL(blob);
  });
}

let gisLoadPromise: Promise<void> | null = null;

export function loadGoogleIdentityServices(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('GIS requires a browser environment'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestDriveAccessToken(
  clientId: string,
  loginHint?: string,
  options?: { androidWebClientId?: string }
): Promise<{ accessToken: string; expiresInSec: number }> {
  const caps = await detectPlatformAuthCapabilities();
  const overrides = getPlatformOAuthOverrides();

  if (caps.recommendedGoogleFlow === 'DESKTOP_LOOPBACK_BROWSER') {
    const desktopId = (overrides.desktopClientId || clientId).trim();
    if (!isValidGoogleClientId(desktopId)) {
      throw new Error('معرّف عميل Google OAuth للويندوز غير صالح');
    }
    const tokens = await runDesktopLoopbackGoogleOAuth({
      clientId: desktopId,
      scopes: [DRIVE_SCOPE, 'openid', 'email'],
      loginHint,
    });
    return {
      accessToken: tokens.accessToken,
      expiresInSec: tokens.expiresInSec,
    };
  }

  if (
    caps.recommendedGoogleFlow === 'ANDROID_GMS_NATIVE' ||
    caps.recommendedGoogleFlow === 'ANDROID_CUSTOM_TABS_PKCE'
  ) {
    const envWebId =
      (typeof import.meta !== 'undefined' &&
        (import.meta as unknown as { env?: Record<string, string | undefined> }).env
          ?.VITE_GOOGLE_CLIENT_ID) ||
      '';
    const resolvedWebClientId = (
      options?.androidWebClientId ||
      (clientId.trim() !== overrides.androidClientId.trim() ? clientId : envWebId)
    ).trim();
    const resolvedAndroidClientId = (
      overrides.androidClientId ||
      (clientId.trim() === overrides.androidClientId.trim() ? clientId : '')
    ).trim();

    const tokens = await runAndroidGoogleOAuth({
      webClientId: resolvedWebClientId,
      androidClientId: resolvedAndroidClientId,
      redirectScheme: overrides.androidRedirectScheme,
      scopes: [DRIVE_SCOPE, 'openid', 'email'],
      loginHint,
    });
    if (!tokens.accessToken) {
      throw new Error('لم يتم الحصول على صلاحية الوصول إلى Google Drive على أندرويد');
    }
    return {
      accessToken: tokens.accessToken,
      expiresInSec: tokens.expiresInSec,
    };
  }

  if (!isValidGoogleClientId(clientId)) {
    throw new Error('معرّف عميل Google OAuth غير صالح');
  }
  await loadGoogleIdentityServices();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services unavailable');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const tokenClient = oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: DRIVE_SCOPE,
      ...(loginHint ? { hint: loginHint } : {}),
      callback: (resp) => {
        if (settled) return;
        settled = true;
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Google sign-in cancelled'));
          return;
        }
        resolve({
          accessToken: resp.access_token,
          expiresInSec: Number(resp.expires_in ?? 3500),
        });
      },
      error_callback: (err) => {
        if (settled) return;
        settled = true;
        reject(new Error(err.message || err.type || 'Google OAuth popup error'));
      },
    });
    tokenClient.requestAccessToken({
      prompt: loginHint ? '' : 'consent',
      ...(loginHint ? { hint: loginHint } : {}),
    });
  });
}

export async function revokeDriveAccessToken(token: string | null): Promise<void> {
  if (!token) return;
  try {
    window.google?.accounts?.oauth2?.revoke?.(token);
  } catch {
    // Ignore revoke failure
  }
}

export async function ensureDriveFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<string> {
  const escaped = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const parentFilter = parentId ? ` and '${parentId}' in parents` : " and 'root' in parents";
  const q = `name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false${parentFilter}`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    q
  )}&fields=files(id,name)`;

  const res = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Drive folder search failed (${res.status})`);
  }
  const data = (await res.json()) as { files?: Array<{ id: string }> };
  if (data.files && data.files.length > 0) {
    return data.files[0].id;
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Drive folder create failed (${createRes.status})`);
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function fetchDriveAbout(accessToken: string): Promise<{
  emailAddress: string;
  permissionId: string;
  usageBytes: number;
  limitBytes: number;
}> {
  const res = await fetch(
    'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,permissionId),storageQuota(usage,limit)',
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    throw new Error(`Drive about.get failed (${res.status})`);
  }
  const data = (await res.json()) as {
    user?: { emailAddress?: string; permissionId?: string };
    storageQuota?: { usage?: string; limit?: string };
  };
  return {
    emailAddress: data.user?.emailAddress ?? '',
    permissionId: data.user?.permissionId ?? '',
    usageBytes: Number(data.storageQuota?.usage ?? 0),
    limitBytes: Number(data.storageQuota?.limit ?? 0),
  };
}

export interface DriveHierarchyIds {
  rootId: string;
  recordsFolderId: string;
  expensesFolderId: string;
  metaFolderId: string;
  metaDistributionsFolderId: string;
  backupsFolderId: string;
  archivedFolderId: string;
}

export async function ensureDriveHierarchy(
  accessToken: string,
  knownRootId?: string | null
): Promise<DriveHierarchyIds> {
  let rootId = knownRootId ?? null;
  if (rootId) {
    const check = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(rootId)}?fields=id,trashed`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!check.ok) {
      rootId = null;
    } else {
      const info = (await check.json()) as { id?: string; trashed?: boolean };
      if (info.trashed) rootId = null;
    }
  }
  if (!rootId) {
    rootId = await ensureDriveFolder(accessToken, DRIVE_ROOT_NAME);
  }
  const [recordsFolderId, expensesFolderId, metaFolderId, backupsFolderId, archivedFolderId] =
    await Promise.all([
      ensureDriveFolder(accessToken, 'Records', rootId),
      ensureDriveFolder(accessToken, 'Expenses', rootId),
      ensureDriveFolder(accessToken, 'Meta', rootId),
      ensureDriveFolder(accessToken, 'Backups', rootId),
      ensureDriveFolder(accessToken, 'Archive_Deleted_Records', rootId),
    ]);

  const metaDistributionsFolderId = await ensureDriveFolder(
    accessToken,
    'distributions',
    metaFolderId
  );

  return {
    rootId,
    recordsFolderId,
    expensesFolderId,
    metaFolderId,
    metaDistributionsFolderId,
    backupsFolderId,
    archivedFolderId,
  };
}

function getSlotSubfolderName(slot: MediaSlot): string {
  switch (slot) {
    case 'INTAKE':
      return 'Intake';
    case 'POST_REPAIR':
      return 'PostRepair';
    case 'AUDIO_CONVERSATION':
    case 'AUDIO_HANDOVER':
      return 'Audio';
    case 'EXPENSE_RECEIPT':
      return 'Receipts';
    default:
      return 'Photos';
  }
}

async function listDriveFilesInFolder(
  accessToken: string,
  folderId: string
): Promise<Array<{ id: string; name: string; mimeType: string; md5Checksum?: string; modifiedTime?: string }>> {
  const files: Array<{
    id: string;
    name: string;
    mimeType: string;
    md5Checksum?: string;
    modifiedTime?: string;
  }> = [];
  let pageToken = '';
  do {
    const q = `'${folderId}' in parents and trashed = false`;
    const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      q
    )}&fields=nextPageToken,files(id,name,mimeType,md5Checksum,modifiedTime)&pageSize=200${
      pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
    }`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) break;
    const data = (await res.json()) as {
      nextPageToken?: string;
      files?: Array<{
        id: string;
        name: string;
        mimeType: string;
        md5Checksum?: string;
        modifiedTime?: string;
      }>;
    };
    if (data.files) files.push(...data.files);
    pageToken = data.nextPageToken ?? '';
  } while (pageToken);
  return files;
}

async function findFileInFolder(
  accessToken: string,
  name: string,
  parentId: string
): Promise<string | null> {
  const escaped = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = `name = '${escaped}' and '${parentId}' in parents and trashed = false`;
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { files?: Array<{ id: string }> };
  return data.files?.[0]?.id ?? null;
}

async function multipartUpload(
  accessToken: string,
  metadata: Record<string, unknown>,
  blob: Blob,
  existingFileId?: string | null
): Promise<string> {
  const boundary = '-------RepairShopBoundary' + Math.random().toString(36).slice(2);
  const metaPart =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify(metadata) +
    '\r\n';
  const fileHeader = `--${boundary}\r\nContent-Type: ${
    blob.type || 'application/octet-stream'
  }\r\n\r\n`;
  const closing = `\r\n--${boundary}--`;

  const body = new Blob([metaPart, fileHeader, blob, closing]);
  const url = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existingFileId
      )}?uploadType=multipart&fields=id,md5Checksum`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,md5Checksum';

  const res = await fetch(url, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Drive upload failed (${res.status}): ${errText.slice(0, 140)}`);
  }
  const json = (await res.json()) as { id: string };
  return json.id;
}

export async function upsertJsonFileOnDrive(
  accessToken: string,
  fileName: string,
  parentId: string,
  payload: unknown
): Promise<string> {
  const existingId = await findFileInFolder(accessToken, fileName, parentId);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  return multipartUpload(
    accessToken,
    existingId ? { name: fileName } : { name: fileName, parents: [parentId] },
    blob,
    existingId
  );
}

export async function uploadPdfBlobToDrive(
  accessToken: string,
  record: Pick<ServiceRecord, 'recordId' | 'customerName' | 'driveFolderId' | 'deletedAt'>,
  knownRootId: string | null,
  fileName: string,
  pdfBlob: Blob
): Promise<{ fileId: string; folderId: string }> {
  const hierarchy = await ensureDriveHierarchy(accessToken, knownRootId);
  const targetParent = record.deletedAt ? hierarchy.archivedFolderId : hierarchy.recordsFolderId;
  const recordFolderId =
    record.driveFolderId ||
    (await ensureDriveFolder(accessToken, buildRecordFolderName(record), targetParent));
  const receiptsFolderId = await ensureDriveFolder(accessToken, 'Receipts', recordFolderId);
  const existingId = await findFileInFolder(accessToken, fileName, receiptsFolderId);
  const fileId = await multipartUpload(
    accessToken,
    existingId ? { name: fileName } : { name: fileName, parents: [receiptsFolderId] },
    pdfBlob,
    existingId
  );
  return { fileId, folderId: recordFolderId };
}

export async function moveDriveFolderToParent(
  accessToken: string,
  folderId: string,
  newParentId: string
): Promise<void> {
  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=parents`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!metaRes.ok) return;
  const meta = (await metaRes.json()) as { parents?: string[] };
  const currentParents = meta.parents ?? [];
  if (currentParents.includes(newParentId)) return;
  const removeParents = currentParents.join(',');
  await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      folderId
    )}?addParents=${encodeURIComponent(newParentId)}${
      removeParents ? `&removeParents=${encodeURIComponent(removeParents)}` : ''
    }&fields=id`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

async function uploadChunkedResumable(params: {
  accessToken: string;
  driveName: string;
  parentFolderId: string;
  description: string;
  blob: Blob;
  expectedMd5?: string;
}): Promise<string> {
  const { accessToken, driveName, parentFolderId, description, blob, expectedMd5 } = params;
  const total = blob.size;
  const initRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,md5Checksum',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': blob.type || 'application/octet-stream',
        'X-Upload-Content-Length': String(total),
      },
      body: JSON.stringify({
        name: driveName,
        parents: [parentFolderId],
        description,
      }),
    }
  );
  if (!initRes.ok) {
    throw new Error(`Drive resumable init failed (${initRes.status})`);
  }
  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Drive resumable Location header missing');
  }

  let offset = 0;
  let uploadedResult: { id: string; md5Checksum?: string } | null = null;
  while (offset < total) {
    const end = Math.min(offset + CHUNK_SIZE_BYTES, total);
    const chunk = blob.slice(offset, end);
    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': blob.type || 'application/octet-stream',
        'Content-Range': `bytes ${offset}-${end - 1}/${total}`,
      },
      body: chunk,
    });

    if (putRes.status === 308) {
      const rangeHeader = putRes.headers.get('Range');
      if (rangeHeader) {
        const m = /bytes=0-(\d+)/.exec(rangeHeader);
        offset = m ? Number(m[1]) + 1 : end;
      } else {
        offset = end;
      }
      continue;
    }

    if (!putRes.ok) {
      throw new Error(`Drive resumable PUT failed (${putRes.status})`);
    }
    uploadedResult = (await putRes.json()) as { id: string; md5Checksum?: string };
    offset = total;
  }

  if (!uploadedResult?.id) {
    throw new Error('Drive resumable upload completed without file ID');
  }
  if (
    expectedMd5 &&
    expectedMd5.length === 32 &&
    uploadedResult.md5Checksum &&
    uploadedResult.md5Checksum.toLowerCase() !== expectedMd5.toLowerCase()
  ) {
    throw new Error('MD5 verification mismatch after Google Drive upload');
  }
  return uploadedResult.id;
}

export async function uploadMediaAttachmentToDrive(
  accessToken: string,
  media: MediaAttachment,
  parentFolderId: string,
  ownerCode = media.ownerType === 'EXPENSE' ? 'EXP' : 'REC',
  seqIndex = 1
): Promise<string> {
  if (media.driveFileId) {
    return media.driveFileId;
  }
  const blob = await resolveMediaBinaryBlob(media);
  if (!blob) {
    throw new Error('لا توجد نسخة محلية للملف لرفعها');
  }
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(media.originalName);
  const ext = extMatch ? `.${extMatch[1]}` : media.kind === 'IMAGE' ? '.jpg' : '';
  const driveName = buildDriveMediaFileName({
    ownerCode,
    slot: media.slot,
    timestampIso: media.createdAt,
    seqIndex,
    ext,
  });

  if (blob.size <= 4 * 1024 * 1024) {
    return multipartUpload(
      accessToken,
      {
        name: driveName,
        parents: [parentFolderId],
        description: `slot=${media.slot};sha256=${media.sha256};md5=${media.md5}`,
      },
      blob
    );
  }

  return uploadChunkedResumable({
    accessToken,
    driveName,
    parentFolderId,
    description: `slot=${media.slot};sha256=${media.sha256};md5=${media.md5}`,
    blob,
    expectedMd5: media.md5,
  });
}

export async function downloadDriveMediaDataUrl(
  accessToken: string,
  driveFileId: string
): Promise<string> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    throw new Error(`Drive download failed (${res.status})`);
  }
  const blob = await res.blob();
  return blobToDataUrl(blob);
}

export async function downloadDriveMediaBlob(
  accessToken: string,
  driveFileId: string
): Promise<Blob> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    throw new Error(`Drive download failed (${res.status})`);
  }
  return res.blob();
}

export interface DriveSyncSummary {
  updatedState: AppDatabaseState;
  uploadedRecords: number;
  uploadedExpenses: number;
  uploadedMedia: number;
  failedMedia: number;
}

export async function runDriveSync(params: {
  accessToken: string;
  state: AppDatabaseState;
  onProgress?: (label: string) => void;
}): Promise<DriveSyncSummary> {
  const { accessToken, state, onProgress } = params;
  onProgress?.('التحقق من مجلدات Google Drive...');
  const about = await fetchDriveAbout(accessToken);

  if (
    state.settings.expectedOwnerEmail.trim() &&
    about.emailAddress &&
    state.settings.expectedOwnerEmail.trim().toLowerCase() !== about.emailAddress.toLowerCase()
  ) {
    throw new Error(
      `حساب Google المسجل (${about.emailAddress}) يختلف عن بريد المالك المتوقع (${state.settings.expectedOwnerEmail}).`
    );
  }

  const hierarchy = await ensureDriveHierarchy(accessToken, state.counters.driveRootId);
  const nowIso = new Date().toISOString();

  let uploadedRecords = 0;
  let uploadedExpenses = 0;
  let uploadedMedia = 0;
  let failedMedia = 0;

  const nextRecords = [...state.records];
  const nextExpenses = [...state.expenses];
  const nextMedia = [...state.media];
  const nextAudit = [...state.auditEvents];

  // 1. Sync Records & per-customer folders + structured media subfolders
  for (let i = 0; i < nextRecords.length; i++) {
    const rec = nextRecords[i];
    onProgress?.(`مزامنة ${rec.recordId} (${rec.customerName})...`);
    const folderName = buildRecordFolderName(rec);
    const targetParent = rec.deletedAt ? hierarchy.archivedFolderId : hierarchy.recordsFolderId;
    const folderId = rec.driveFolderId || (await ensureDriveFolder(accessToken, folderName, targetParent));

    if (rec.driveFolderId && rec.deletedAt) {
      await moveDriveFolderToParent(accessToken, folderId, hierarchy.archivedFolderId);
    } else if (rec.driveFolderId && !rec.deletedAt) {
      await moveDriveFolderToParent(accessToken, folderId, hierarchy.recordsFolderId);
    }

    const slotFolderCache: Record<string, string> = {};
    const slotCount: Record<string, number> = {};

    for (let mIdx = 0; mIdx < nextMedia.length; mIdx++) {
      const m = nextMedia[mIdx];
      if (m.ownerType !== 'RECORD' || m.ownerUuid !== rec.uuid || m.deletedAt) continue;
      const subName = getSlotSubfolderName(m.slot);
      slotCount[subName] = (slotCount[subName] ?? 0) + 1;
      if (m.driveFileId || !m.localDataUrl) continue;
      try {
        onProgress?.(`رفع ${m.label} (${rec.customerName})...`);
        const subId =
          slotFolderCache[subName] ||
          (slotFolderCache[subName] = await ensureDriveFolder(accessToken, subName, folderId));
        const driveFileId = await uploadMediaAttachmentToDrive(
          accessToken,
          m,
          subId,
          rec.recordId,
          slotCount[subName]
        );
        nextMedia[mIdx] = {
          ...m,
          driveFileId,
          status: 'UPLOADED',
          waitReason: null,
          lastError: null,
          bytesUploaded: m.processedSize ?? m.originalSize,
          uploadedAt: nowIso,
          updatedAt: nowIso,
        };
        uploadedMedia++;
        nextAudit.unshift({
          uuid: 'aud-' + crypto.randomUUID(),
          timestamp: nowIso,
          actingStaffUuid: state.staff[0]?.uuid ?? null,
          actingStaffName: state.staff[0]?.name ?? 'Owner',
          subjectType: 'RECORD',
          subjectUuid: rec.uuid,
          type: 'MEDIA_UPLOADED',
          detailsJson: JSON.stringify({ slot: m.slot, mediaUuid: m.uuid }),
        });
      } catch (err) {
        failedMedia++;
        nextMedia[mIdx] = {
          ...m,
          status: 'FAILED',
          attempts: m.attempts + 1,
          lastError: err instanceof Error ? err.message : 'Upload failed',
          updatedAt: nowIso,
        };
      }
    }

    const recPayments = state.payments.filter((p) => p.recordUuid === rec.uuid);
    const recMediaMeta = nextMedia
      .filter((m) => m.ownerType === 'RECORD' && m.ownerUuid === rec.uuid)
      .map((m) => ({ ...m, localDataUrl: null }));

    await upsertJsonFileOnDrive(accessToken, 'record.json', folderId, {
      schemaVersion: SUPPORTED_SCHEMA_VERSION,
      record: { ...rec, driveFolderId: folderId, syncState: 'SYNCED' },
      payments: recPayments,
      media: recMediaMeta,
    });

    nextRecords[i] = {
      ...rec,
      driveFolderId: folderId,
      syncState: 'SYNCED',
    };
    uploadedRecords++;
  }

  // 2. Sync Expenses inside Expenses/ ONLY (preserve soft-deleted expenses inside Expenses/ with deletedAt)
  for (let i = 0; i < nextExpenses.length; i++) {
    const exp = nextExpenses[i];
    onProgress?.(`مزامنة المصروف ${exp.expenseNo}...`);
    const folderName = buildExpenseFolderName(exp);
    const folderId =
      exp.driveFolderId ||
      (await ensureDriveFolder(accessToken, folderName, hierarchy.expensesFolderId));

    if (exp.driveFolderId) {
      await moveDriveFolderToParent(accessToken, folderId, hierarchy.expensesFolderId);
    }

    let receiptFolderId: string | null = null;
    let expReceiptSeq = 0;
    for (let mIdx = 0; mIdx < nextMedia.length; mIdx++) {
      const m = nextMedia[mIdx];
      if (m.ownerType !== 'EXPENSE' || m.ownerUuid !== exp.uuid || m.deletedAt) continue;
      expReceiptSeq++;
      if (m.driveFileId || !m.localDataUrl) continue;
      try {
        receiptFolderId =
          receiptFolderId || (await ensureDriveFolder(accessToken, 'Receipts', folderId));
        const driveFileId = await uploadMediaAttachmentToDrive(
          accessToken,
          m,
          receiptFolderId,
          exp.expenseNo,
          expReceiptSeq
        );
        nextMedia[mIdx] = {
          ...m,
          driveFileId,
          status: 'UPLOADED',
          waitReason: null,
          lastError: null,
          bytesUploaded: m.processedSize ?? m.originalSize,
          uploadedAt: nowIso,
          updatedAt: nowIso,
        };
        uploadedMedia++;
      } catch (err) {
        failedMedia++;
        nextMedia[mIdx] = {
          ...m,
          status: 'FAILED',
          attempts: m.attempts + 1,
          lastError: err instanceof Error ? err.message : 'Upload failed',
          updatedAt: nowIso,
        };
      }
    }

    const expMediaMeta = nextMedia
      .filter((m) => m.ownerType === 'EXPENSE' && m.ownerUuid === exp.uuid)
      .map((m) => ({ ...m, localDataUrl: null }));

    await upsertJsonFileOnDrive(accessToken, 'expense.json', folderId, {
      schemaVersion: SUPPORTED_SCHEMA_VERSION,
      expense: { ...exp, driveFolderId: folderId, syncState: 'SYNCED' },
      media: expMediaMeta,
    });

    nextExpenses[i] = {
      ...exp,
      driveFolderId: folderId,
      syncState: 'SYNCED',
    };
    uploadedExpenses++;
  }

  // 3. Sync Meta JSON files (lists, staff, partners, settings, counters, distributions/<uuid>.json)
  onProgress?.('مزامنة بيانات القوائم والموظفين والشركاء والضبط...');
  await Promise.all([
    upsertJsonFileOnDrive(accessToken, 'lists.json', hierarchy.metaFolderId, {
      schemaVersion: SUPPORTED_SCHEMA_VERSION,
      customLists: state.customLists,
      listFields: state.listFields,
      listItems: state.listItems,
    }),
    upsertJsonFileOnDrive(accessToken, 'staff.json', hierarchy.metaFolderId, {
      schemaVersion: SUPPORTED_SCHEMA_VERSION,
      staff: state.staff,
    }),
    upsertJsonFileOnDrive(accessToken, 'partners.json', hierarchy.metaFolderId, {
      schemaVersion: SUPPORTED_SCHEMA_VERSION,
      partners: state.partners,
    }),
    upsertJsonFileOnDrive(accessToken, 'settings.json', hierarchy.metaFolderId, {
      schemaVersion: SUPPORTED_SCHEMA_VERSION,
      settings: state.settings,
    }),
    upsertJsonFileOnDrive(accessToken, 'counters.json', hierarchy.metaFolderId, {
      schemaVersion: SUPPORTED_SCHEMA_VERSION,
      counters: {
        ...state.counters,
        driveRootId: hierarchy.rootId,
        ownerPermissionId: about.permissionId || state.counters.ownerPermissionId,
      },
    }),
  ]);

  for (const dist of state.distributions) {
    await upsertJsonFileOnDrive(
      accessToken,
      `${dist.uuid}.json`,
      hierarchy.metaDistributionsFolderId,
      dist
    );
  }

  // 4. Upload consolidated shop_database_v1.json for fast restore & refresh
  const interimState: AppDatabaseState = {
    ...state,
    counters: {
      ...state.counters,
      driveRootId: hierarchy.rootId,
      ownerPermissionId: about.permissionId || state.counters.ownerPermissionId,
    },
    settings: {
      ...state.settings,
      linkedOwnerEmail: about.emailAddress || state.settings.linkedOwnerEmail,
      driveLastSyncAt: nowIso,
      lastSyncAt: nowIso,
    },
    records: nextRecords,
    expenses: nextExpenses,
    media: nextMedia,
    auditEvents: nextAudit,
    outbox: failedMedia > 0 ? state.outbox : [],
  };

  onProgress?.('رفع قاعدة البيانات الموحدة للاستعادة السريعة...');
  const cloudSnapshot = buildCloudDatabaseSnapshot(interimState);
  await upsertJsonFileOnDrive(
    accessToken,
    DRIVE_BACKUP_FILENAME,
    hierarchy.backupsFolderId,
    cloudSnapshot
  );

  return {
    updatedState: interimState,
    uploadedRecords,
    uploadedExpenses,
    uploadedMedia,
    failedMedia,
  };
}

/**
 * Resolves duplicate sequential codes (REC-#### / EXP-####) across distinct UUIDs
 * without ever reusing an old number.
 */
export function resolveDuplicateCodesAndMergeState(
  localState: AppDatabaseState,
  remoteState: AppDatabaseState,
  nowIso: string = new Date().toISOString()
): { updatedState: AppDatabaseState; conflicts: DriveConflictItem[] } {
  const conflicts: DriveConflictItem[] = [];

  const mergedRecords = mergeEntityByUuid(localState.records, remoteState.records);
  let maxSeq = Math.max(
    localState.counters.lastIssuedSeq,
    remoteState.counters.lastIssuedSeq,
    mergedRecords.reduce((m, r) => Math.max(m, r.seq || 0), 0)
  );
  const seenRecIds = new Set<string>();
  const resolvedRecords = mergedRecords.map((r) => {
    if (!seenRecIds.has(r.recordId)) {
      seenRecIds.add(r.recordId);
      return r;
    }
    maxSeq += 1;
    const newCode = formatRecordId(maxSeq);
    conflicts.push({
      uuid: r.uuid,
      entityType: 'RECORD',
      code: `${r.recordId} -> ${newCode}`,
      resolution: 'REASSIGNED_CODE',
      localRevision: localState.records.find((lr) => lr.uuid === r.uuid)?.revision ?? r.revision,
      remoteRevision: remoteState.records.find((rr) => rr.uuid === r.uuid)?.revision ?? r.revision,
      detectedAt: nowIso,
    });
    return { ...r, seq: maxSeq, recordId: newCode, updatedAt: nowIso };
  });

  const mergedExpenses = mergeEntityByUuid(localState.expenses, remoteState.expenses);
  let maxExpSeq = Math.max(
    localState.counters.lastIssuedExpenseSeq,
    remoteState.counters.lastIssuedExpenseSeq,
    mergedExpenses.reduce((m, e) => Math.max(m, e.seq || 0), 0)
  );
  const seenExpNos = new Set<string>();
  const resolvedExpenses = mergedExpenses.map((e) => {
    if (!seenExpNos.has(e.expenseNo)) {
      seenExpNos.add(e.expenseNo);
      return e;
    }
    maxExpSeq += 1;
    const newNo = formatExpenseNo(maxExpSeq);
    conflicts.push({
      uuid: e.uuid,
      entityType: 'EXPENSE',
      code: `${e.expenseNo} -> ${newNo}`,
      resolution: 'REASSIGNED_CODE',
      localRevision: localState.expenses.find((le) => le.uuid === e.uuid)?.revision ?? e.revision,
      remoteRevision: remoteState.expenses.find((re) => re.uuid === e.uuid)?.revision ?? e.revision,
      detectedAt: nowIso,
    });
    return { ...e, seq: maxExpSeq, expenseNo: newNo, updatedAt: nowIso };
  });

  const mergedPayments = mergeEntityByUuid(localState.payments, remoteState.payments);
  const mergedMedia = mergeMediaMetaWithLocalBlobs(localState.media, remoteState.media);
  const mergedLists = mergeEntityByUuid(localState.customLists, remoteState.customLists);
  const mergedFields = mergeEntityByUuid(localState.listFields, remoteState.listFields);
  const mergedItems = mergeEntityByUuid(localState.listItems, remoteState.listItems);
  const mergedStaff = mergeEntityByUuid(localState.staff, remoteState.staff);
  const mergedPartners = mergeEntityByUuid(localState.partners, remoteState.partners);
  const mergedTemplates = mergeEntityByUuid(
    localState.recurringTemplates,
    remoteState.recurringTemplates
  );
  const mergedDistributions = mergeEntityByUuid(localState.distributions, remoteState.distributions);
  const mergedHandovers = mergeEntityByUuid(localState.handovers, remoteState.handovers);

  const auditMap = new Map(localState.auditEvents.map((a) => [a.uuid, a]));
  for (const a of remoteState.auditEvents) {
    if (!auditMap.has(a.uuid)) auditMap.set(a.uuid, a);
  }
  const mergedAudit = Array.from(auditMap.values()).sort((a, b) =>
    b.timestamp.localeCompare(a.timestamp)
  );

  const fbLast = localState.settings.firebaseLastSyncAt ?? null;
  const latestLast = fbLast && fbLast > nowIso ? fbLast : nowIso;

  return {
    conflicts,
    updatedState: {
      ...localState,
      counters: {
        ...localState.counters,
        lastIssuedSeq: maxSeq,
        lastIssuedExpenseSeq: maxExpSeq,
        driveRootId: remoteState.counters.driveRootId ?? localState.counters.driveRootId,
        ownerPermissionId:
          remoteState.counters.ownerPermissionId ?? localState.counters.ownerPermissionId,
      },
      settings: {
        ...remoteState.settings,
        ...localState.settings,
        linkedOwnerEmail:
          localState.settings.linkedOwnerEmail ?? remoteState.settings.linkedOwnerEmail,
        driveLastSyncAt: nowIso,
        firebaseLastSyncAt: fbLast,
        lastSyncAt: latestLast,
      },
      records: resolvedRecords.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      payments: mergedPayments.sort((a, b) => b.paidAt.localeCompare(a.paidAt)),
      expenses: resolvedExpenses.sort((a, b) => b.expenseAt.localeCompare(a.expenseAt)),
      media: mergedMedia,
      customLists: mergedLists.sort((a, b) => a.sortOrder - b.sortOrder),
      listFields: mergedFields.sort((a, b) => a.sortOrder - b.sortOrder),
      listItems: mergedItems.sort((a, b) => a.sortOrder - b.sortOrder),
      staff: mergedStaff.sort((a, b) => a.sortOrder - b.sortOrder),
      partners: mergedPartners.sort((a, b) => a.sortOrder - b.sortOrder),
      recurringTemplates: mergedTemplates,
      distributions: mergedDistributions.sort((a, b) =>
        b.confirmedAt.localeCompare(a.confirmedAt)
      ),
      handovers: mergedHandovers.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      auditEvents: mergedAudit,
    },
  };
}

export async function runDriveRefresh(params: {
  accessToken: string;
  state: AppDatabaseState;
  currentClientId: string;
  onProgress?: (label: string) => void;
}): Promise<{
  updatedState: AppDatabaseState;
  conflicts: DriveConflictItem[];
}> {
  const { accessToken, state, currentClientId, onProgress } = params;
  onProgress?.('جلب التحديثات من Google Drive...');
  const about = await fetchDriveAbout(accessToken);
  const hierarchy = await ensureDriveHierarchy(accessToken, state.counters.driveRootId);
  const backupFileId = await findFileInFolder(
    accessToken,
    DRIVE_BACKUP_FILENAME,
    hierarchy.backupsFolderId
  );

  if (!backupFileId) {
    throw new Error('لم يتم العثور على نسخة في Google Drive للمزامنة منها بعد');
  }

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(backupFileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    throw new Error(`فشل جلب التحديث من Google Drive (${res.status})`);
  }
  const jsonText = await res.text();
  const prepared = prepareRestoredStateFromCloud(jsonText, {
    linkedOwnerEmail: about.emailAddress,
    ownerPermissionId: about.permissionId,
    googleClientId: currentClientId,
  });
  if (!prepared.ok) {
    throw new Error(prepared.error);
  }

  prepared.state.counters.driveRootId = hierarchy.rootId;
  return resolveDuplicateCodesAndMergeState(state, prepared.state);
}

async function copyDriveFileToFolder(
  accessToken: string,
  fileId: string,
  name: string,
  parentId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/copy?fields=id`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        parents: [parentId],
      }),
    }
  );
  if (!res.ok) {
    throw new Error(`Drive copy failed (${res.status})`);
  }
}

export async function createDriveBackupFolder(params: {
  accessToken: string;
  state: AppDatabaseState;
  mode: 'DATA_ONLY' | 'FULL';
  onProgress?: (label: string) => void;
}): Promise<{ backupEntry: BackupEntry; updatedState: AppDatabaseState }> {
  const { accessToken, state, mode, onProgress } = params;
  const nowIso = new Date().toISOString();
  const stamp = nowIso.replace(/[:T]/g, '-').slice(0, 16);
  const folderName = `Backup_${stamp}_${mode}`;

  onProgress?.(`إنشاء مجلد النسخة الاحتياطية ${folderName}...`);
  const hierarchy = await ensureDriveHierarchy(accessToken, state.counters.driveRootId);
  const backupRootId = await ensureDriveFolder(accessToken, folderName, hierarchy.backupsFolderId);

  const errors: string[] = [];
  let totalItems = 1;
  let copiedItems = 0;

  // Always write consolidated snapshot
  try {
    await upsertJsonFileOnDrive(
      accessToken,
      DRIVE_BACKUP_FILENAME,
      backupRootId,
      buildCloudDatabaseSnapshot(state)
    );
    copiedItems++;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Snapshot write failed');
  }

  // Copy Meta JSONs
  const metaFiles = await listDriveFilesInFolder(accessToken, hierarchy.metaFolderId);
  const metaCopyFolder = await ensureDriveFolder(accessToken, 'Meta', backupRootId);
  for (const mf of metaFiles) {
    if (mf.mimeType === 'application/vnd.google-apps.folder') continue;
    totalItems++;
    try {
      await copyDriveFileToFolder(accessToken, mf.id, mf.name, metaCopyFolder);
      copiedItems++;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Meta copy failed');
    }
  }

  // If FULL, copy uploaded media files into Media/ subfolder inside the backup folder
  if (mode === 'FULL') {
    const mediaTargetFolder = await ensureDriveFolder(accessToken, 'Media', backupRootId);
    const uploadedMedia = state.media.filter((m) => !m.deletedAt && Boolean(m.driveFileId));
    for (const m of uploadedMedia) {
      totalItems++;
      try {
        const ext = /\.([a-zA-Z0-9]+)$/.exec(m.originalName)?.[1] ?? 'bin';
        const copyName = `${m.ownerUuid ?? m.ownerType}_${m.slot}_${m.uuid.slice(0, 8)}.${ext}`;
        await copyDriveFileToFolder(accessToken, m.driveFileId!, copyName, mediaTargetFolder);
        copiedItems++;
      } catch (err) {
        errors.push(`Media copy error (${m.uuid.slice(0, 8)}): ${err instanceof Error ? err.message : 'failed'}`);
      }
    }
  }

  const backupEntry: BackupEntry = {
    uuid: 'bak-' + crypto.randomUUID(),
    folderName,
    mode,
    createdAt: nowIso,
    status: errors.length === 0 ? 'COMPLETE' : 'PARTIAL',
    totalItems,
    copiedItems,
    errors,
  };

  const updatedState: AppDatabaseState = {
    ...state,
    backups: [backupEntry, ...state.backups],
  };
  return { backupEntry, updatedState };
}

export async function runDriveRestore(params: {
  accessToken: string;
  currentClientId: string;
  onProgress?: (label: string) => void;
}): Promise<{
  state: AppDatabaseState;
  integrity: IntegrityReport;
  ownerEmail: string;
}> {
  const { accessToken, currentClientId, onProgress } = params;
  onProgress?.('البحث عن نسخة متجر الصيانة على Google Drive...');
  const about = await fetchDriveAbout(accessToken);
  const hierarchy = await ensureDriveHierarchy(accessToken, null);
  const backupFileId = await findFileInFolder(
    accessToken,
    DRIVE_BACKUP_FILENAME,
    hierarchy.backupsFolderId
  );

  if (!backupFileId) {
    throw new Error('لم يتم العثور على ملف النسخة الاحتياطية (shop_database_v1.json) في هذا الحساب.');
  }

  onProgress?.('تنزيل السجلات والأسماء والأرقام وروابط الوسائط...');
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(backupFileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    throw new Error(`فشل تنزيل نسخة الاستعادة من Google Drive (${res.status})`);
  }
  const jsonText = await res.text();
  const prepared = prepareRestoredStateFromCloud(jsonText, {
    linkedOwnerEmail: about.emailAddress,
    ownerPermissionId: about.permissionId,
    googleClientId: currentClientId,
  });
  if (!prepared.ok) {
    throw new Error(prepared.error);
  }

  const nowIso = new Date().toISOString();
  prepared.state.counters.driveRootId = hierarchy.rootId;
  prepared.state.settings.driveLastSyncAt = nowIso;
  prepared.state.settings.lastSyncAt = nowIso;
  return {
    state: prepared.state,
    integrity: prepared.integrity,
    ownerEmail: about.emailAddress,
  };
}
