import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  FIREBASE_CONFIG,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './firebaseClient';
import {
  detectPlatformAuthCapabilities,
  getPlatformOAuthOverrides,
  runAndroidGoogleOAuth,
  runDesktopLoopbackGoogleOAuth,
} from './platformAuth';
import { GOOGLE_AUTH_FALLBACK_SCOPE } from './platformScopes';
import {
  computeStateChangesToSync,
  fromAuditEventDoc,
  fromCustomListDoc,
  fromDistributionDoc,
  fromExpenseDoc,
  fromHandoverDoc,
  fromListFieldDoc,
  fromListItemDoc,
  fromMediaMetaDoc,
  fromPartnerDoc,
  fromPaymentDoc,
  fromRecordDoc,
  fromRecurringTemplateDoc,
  fromShopSettingsPayload,
  fromStaffDoc,
  getServerDocSchemaIssues,
  pickChangedUpdateFields,
  sanitizeFirestoreId,
  toAuditEventPayload,
  toCustomListPayload,
  toDistributionPayload,
  toExpensePayload,
  toHandoverPayload,
  toListFieldPayload,
  toListItemPayload,
  toMediaMetaPayload,
  toPartnerPayload,
  toPaymentPayload,
  toRecordPayload,
  toRecurringTemplatePayload,
  toShopRootPayload,
  toStaffPayload,
  type CloudShopSnapshot,
  type FirestoreShopSettingsPayload,
  type SyncableCollectionName,
} from './firebasePayload';
import type { AppDatabaseState, MediaAttachment } from '../domain/types';

export interface FirebaseSignInOptions {
  preferRedirect?: boolean;
  customGoogleClientId?: string;
  loginHint?: string;
}

export async function signInWithFirebaseGoogle(
  options?: FirebaseSignInOptions
): Promise<{ user: User | null; redirected?: boolean }> {
  const caps = await detectPlatformAuthCapabilities();
  const overrides = getPlatformOAuthOverrides();
  const fallbackWebClientId = (
    options?.customGoogleClientId ||
    FIREBASE_CONFIG.oAuthClientId ||
    ''
  ).trim();

  if (caps.recommendedGoogleFlow === 'DESKTOP_LOOPBACK_BROWSER') {
    const clientId = (overrides.desktopClientId || fallbackWebClientId).trim();
    if (!clientId) {
      throw new Error(
        'مطلوب معرّف عميل Google OAuth (Desktop Client ID) في إعدادات المنصة لتسجيل الدخول عبر المتصفح'
      );
    }
    const tokens = await runDesktopLoopbackGoogleOAuth({
      clientId,
      scopes: [...GOOGLE_AUTH_FALLBACK_SCOPE],
      loginHint: options?.loginHint,
    });
    if (!tokens.idToken) {
      throw new Error('لم يرسل Google رمز الهوية (id_token) بعد إعادة التوجيه إلى localhost');
    }
    const cred = GoogleAuthProvider.credential(tokens.idToken, tokens.accessToken || undefined);
    const result = await signInWithCredential(auth, cred);
    return { user: result.user };
  }

  if (
    caps.recommendedGoogleFlow === 'ANDROID_GMS_NATIVE' ||
    caps.recommendedGoogleFlow === 'ANDROID_CUSTOM_TABS_PKCE'
  ) {
    const tokens = await runAndroidGoogleOAuth({
      webClientId: fallbackWebClientId,
      androidClientId: overrides.androidClientId,
      redirectScheme: overrides.androidRedirectScheme,
      scopes: [...GOOGLE_AUTH_FALLBACK_SCOPE],
      loginHint: options?.loginHint,
    });
    if (!tokens.idToken && !tokens.accessToken) {
      throw new Error('تعذر الحصول على بيانات اعتماد Google على أندرويد');
    }
    const cred = GoogleAuthProvider.credential(
      tokens.idToken ?? null,
      tokens.accessToken || undefined
    );
    const result = await signInWithCredential(auth, cred);
    return { user: result.user };
  }

  if (options?.preferRedirect || overrides.preferWebRedirect) {
    await signInWithRedirect(auth, googleProvider);
    return { user: null, redirected: true };
  }

  const result = await signInWithPopup(auth, googleProvider);
  return { user: result.user };
}

export async function resolvePendingFirebaseRedirect(): Promise<User | null> {
  try {
    const result = await getRedirectResult(auth);
    return result?.user ?? null;
  } catch {
    return null;
  }
}

export async function signInWithFirebaseEmail(email: string, password: string): Promise<User> {
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return result.user;
}

export async function registerWithFirebaseEmail(email: string, password: string): Promise<User> {
  const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (!result.user.emailVerified) {
    await sendEmailVerification(result.user);
  }
  return result.user;
}

export async function resendFirebaseVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('لا يوجد حساب مسجل حالياً');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function reloadFirebaseCurrentUser(): Promise<User | null> {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  try {
    await auth.currentUser.getIdToken(true);
  } catch {
    // Keep reloaded user even if token refresh fails temporarily offline
  }
  return auth.currentUser;
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

interface PendingWriteOp {
  key: string;
  colName: string;
  mode: 'set' | 'update';
  path: string;
  ref: ReturnType<typeof doc>;
  data: Record<string, unknown>;
  fullPayload?: Record<string, unknown>;
}

const SHOP_ROOT_UPDATE_KEYS = [
  'lastIssuedSeq',
  'lastIssuedExpenseSeq',
  'driveRootId',
  'ownerPermissionId',
  'settings',
  'clientUpdatedAt',
] as const;

function isOfflineReadError(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? '';
  const msg = err instanceof Error ? err.message : String(err);
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    msg.includes('offline') ||
    msg.includes('Failed to get document because the client is offline')
  );
}

function isRetryableWriteMismatch(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? '';
  const msg = err instanceof Error ? err.message : String(err);
  return (
    code === 'permission-denied' ||
    code === 'not-found' ||
    code === 'already-exists' ||
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('No document to update') ||
    msg.includes('Document already exists')
  );
}

interface NonPiiDiagOp {
  mode: 'set' | 'update';
  colName: string;
  path: string;
  data: Record<string, unknown>;
  fullPayload?: Record<string, unknown>;
}

function canRecreateSubcollectionDoc(
  colName: string,
  serverData: Record<string, unknown> | null | undefined
): boolean {
  if (colName === 'shops' || colName === 'auditEvents') return false;
  if (colName === 'distributions' && serverData?.status === 'VOIDED') return false;
  if (colName === 'handovers' && serverData?.revertedAt != null) return false;
  return true;
}

function buildNonPiiWriteDiagnostics(
  err: unknown,
  safeUid: string,
  op: NonPiiDiagOp | undefined,
  meta: { serverExists: boolean | null; getError?: string; serverIssues?: string[] }
): Error {
  const baseMsg = err instanceof Error ? err.message : String(err);
  if (!op) return new Error(baseMsg);
  const docId = op.path.split('/').pop() ?? '';
  const identitySource = op.fullPayload ?? op.data;
  const listLens =
    op.colName === 'records'
      ? `${Array.isArray(identitySource.lineItems) ? identitySource.lineItems.length : 'na'}/${Array.isArray(identitySource.listPicks) ? identitySource.listPicks.length : 'na'}/${Array.isArray(identitySource.notes) ? identitySource.notes.length : 'na'}`
      : 'na';
  const uidVal = typeof identitySource.ownerUid === 'string' ? identitySource.ownerUid : 'omit';
  const sentKeys = Object.keys(op.data).sort().slice(0, 12).join(',');
  const srvIssues = meta.serverIssues?.length
    ? meta.serverIssues.slice(0, 6).join(',')
    : 'none';
  const diag = [
    `mode=${op.mode}`,
    `col=${op.colName}`,
    `serverExists=${String(meta.serverExists)}`,
    `getErr=${meta.getError ? meta.getError.slice(0, 80) : 'none'}`,
    `srvIssues=${srvIssues}`,
    `keys=${Object.keys(op.data).length}`,
    `sentKeys=${sentKeys}`,
    `uidMatch=${uidVal === 'omit' ? 'omit' : String(uidVal === safeUid)}`,
    `idEqUuid=${op.colName === 'shops' ? 'na' : String(identitySource.uuid === docId)}`,
    `seq=${typeof identitySource.seq === 'number' ? identitySource.seq : 'na'}`,
    `rev=${typeof op.data.revision === 'number' ? op.data.revision : typeof identitySource.revision === 'number' ? identitySource.revision : 'na'}`,
    `lists=${listLens}`,
    `recIdLen=${typeof identitySource.recordId === 'string' ? identitySource.recordId.length : 'na'}`,
    `searchLen=${typeof identitySource.searchText === 'string' ? identitySource.searchText.length : 'na'}`,
  ].join(' ');
  return new Error(`${baseMsg} [diag ${diag}]`);
}

const RECORD_UPDATE_KEYS = [
  'customerName',
  'customerNameNormalized',
  'phone1',
  'phone1Normalized',
  'phone2',
  'phone2Normalized',
  'deviceType',
  'deviceBrand',
  'deviceModel',
  'deviceSerial',
  'deviceSerialNormalized',
  'accessories',
  'externalRef',
  'receivedAt',
  'intakeCondition',
  'agreedPickupDate',
  'initialEstimate',
  'adjustment',
  'adjustmentNote',
  'hasExplicitPrice',
  'finalRequiredPrice',
  'paidTotal',
  'status',
  'inspectionStartedAt',
  'repairCompletedAt',
  'deliveredAt',
  'deliveredLocalDate',
  'faultType',
  'repairDescription',
  'technicianNotes',
  'customerConfirmed',
  'customerConfirmedAt',
  'varianceNote',
  'isWarranty',
  'linkedRecordUuid',
  'warrantyDays',
  'warrantyNote',
  'lineItems',
  'listPicks',
  'notes',
  'driveFolderId',
  'searchText',
  'revision',
  'clientUpdatedAt',
  'deletedAt',
] as const;

const PAYMENT_UPDATE_KEYS = [
  'type',
  'amount',
  'method',
  'reference',
  'paidAt',
  'paidLocalDate',
  'receivedByStaffUuid',
  'receivedByName',
  'note',
  'voidedAt',
  'voidReason',
  'handoverUuid',
  'revision',
  'clientUpdatedAt',
  'deletedAt',
] as const;

const EXPENSE_UPDATE_KEYS = [
  'amount',
  'expenseLocalDate',
  'expenseAt',
  'category',
  'categorySourceListUuid',
  'categorySourceItemUuid',
  'categorySourceListName',
  'categoryAttributesSnapshotJson',
  'payee',
  'payeeStaffUuid',
  'note',
  'reference',
  'paidByKind',
  'paidByStaffUuid',
  'paidByName',
  'deductionPolicy',
  'relatedRecordUuid',
  'deleteReason',
  'searchText',
  'driveFolderId',
  'revision',
  'clientUpdatedAt',
  'deletedAt',
] as const;

const MEDIA_UPDATE_KEYS = [
  'ownerUuid',
  'status',
  'waitReason',
  'driveFileId',
  'bytesUploaded',
  'attempts',
  'lastError',
  'uploadedAt',
  'revision',
  'clientUpdatedAt',
  'deletedAt',
] as const;

const CUSTOM_LIST_UPDATE_KEYS = [
  'name',
  'role',
  'sortOrder',
  'revision',
  'clientUpdatedAt',
  'deletedAt',
] as const;

const LIST_FIELD_UPDATE_KEYS = [
  'type',
  'label',
  'required',
  'options',
  'isPrimaryPrice',
  'sortOrder',
  'archivedAt',
  'revision',
  'clientUpdatedAt',
  'deletedAt',
] as const;

const LIST_ITEM_UPDATE_KEYS = [
  'name',
  'sortOrder',
  'values',
  'revision',
  'clientUpdatedAt',
  'deletedAt',
] as const;

const STAFF_UPDATE_KEYS = [
  'name',
  'role',
  'active',
  'sortOrder',
  'revision',
  'clientUpdatedAt',
  'deletedAt',
] as const;

const PARTNER_UPDATE_KEYS = [
  'name',
  'percentBp',
  'sortOrder',
  'revision',
  'clientUpdatedAt',
  'deletedAt',
] as const;

const TEMPLATE_UPDATE_KEYS = [
  'title',
  'amount',
  'category',
  'payee',
  'paidByKind',
  'paidByStaffUuid',
  'paidByName',
  'deductionPolicy',
  'dayOfMonth',
  'lastPostedYearMonth',
  'revision',
  'clientUpdatedAt',
  'deletedAt',
] as const;

function getUpdateKeysForCollection(
  colName: string,
  payload: Record<string, unknown>
): readonly string[] | null {
  switch (colName) {
    case 'shops':
      return SHOP_ROOT_UPDATE_KEYS;
    case 'records':
      return RECORD_UPDATE_KEYS;
    case 'payments':
      return PAYMENT_UPDATE_KEYS;
    case 'expenses':
      return EXPENSE_UPDATE_KEYS;
    case 'media':
      return MEDIA_UPDATE_KEYS;
    case 'customLists':
      return CUSTOM_LIST_UPDATE_KEYS;
    case 'listFields':
      return LIST_FIELD_UPDATE_KEYS;
    case 'listItems':
      return LIST_ITEM_UPDATE_KEYS;
    case 'staff':
      return STAFF_UPDATE_KEYS;
    case 'partners':
      return PARTNER_UPDATE_KEYS;
    case 'recurringTemplates':
      return TEMPLATE_UPDATE_KEYS;
    case 'distributions':
      return payload.status === 'VOIDED'
        ? (['status', 'voidedAt', 'voidReason', 'revision', 'clientUpdatedAt'] as const)
        : (['adjustedDeltaNote', 'adjustedDeltaAmount', 'revision', 'clientUpdatedAt'] as const);
    case 'handovers':
      return ['revertedAt', 'revision', 'clientUpdatedAt'] as const;
    default:
      return null;
  }
}

export async function checkShopExistsOnCloud(uid: string): Promise<boolean> {
  const safeUid = sanitizeFirestoreId(uid);
  const path = `shops/${safeUid}`;
  const ref = doc(db, 'shops', safeUid);
  try {
    const snap = await getDocFromServer(ref);
    return snap.exists();
  } catch (error) {
    if (isOfflineReadError(error)) {
      try {
        const cachedSnap = await getDoc(ref);
        return cachedSnap.exists();
      } catch (cacheErr) {
        handleFirestoreError(cacheErr, OperationType.GET, path);
      }
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchFullCloudSnapshot(params: {
  uid: string;
  getLocalMedia: () => MediaAttachment[];
  getLocalSettings: () => AppDatabaseState['settings'];
}): Promise<{ exists: boolean; snapshot: CloudShopSnapshot; docKeys: Set<string> }> {
  const { uid, getLocalMedia, getLocalSettings } = params;
  const safeUid = sanitizeFirestoreId(uid);
  const docKeys = new Set<string>();
  const shopPath = `shops/${safeUid}`;
  const shopRef = doc(db, 'shops', safeUid);

  let shopSnap;
  try {
    shopSnap = await getDocFromServer(shopRef);
  } catch (error) {
    if (isOfflineReadError(error)) {
      try {
        shopSnap = await getDoc(shopRef);
      } catch (cacheErr) {
        handleFirestoreError(cacheErr, OperationType.GET, shopPath);
      }
    } else {
      handleFirestoreError(error, OperationType.GET, shopPath);
    }
  }

  if (!shopSnap.exists()) {
    return { exists: false, snapshot: {}, docKeys };
  }

  docKeys.add('shop:root');
  const rootData = shopSnap.data() as Record<string, unknown>;
  const localSettings = getLocalSettings();
  const settingsPayload = (rootData.settings ?? {}) as FirestoreShopSettingsPayload;

  const snapshot: CloudShopSnapshot = {
    shopRoot: {
      ownerUid: String(rootData.ownerUid ?? safeUid),
      schemaVersion: Number(rootData.schemaVersion ?? 1),
      lastIssuedSeq: Number(rootData.lastIssuedSeq ?? 0),
      lastIssuedExpenseSeq: Number(rootData.lastIssuedExpenseSeq ?? 0),
      driveRootId: (rootData.driveRootId as string | null) ?? null,
      ownerPermissionId: (rootData.ownerPermissionId as string | null) ?? null,
      settings: fromShopSettingsPayload(settingsPayload, localSettings),
      clientUpdatedAt: String(rootData.clientUpdatedAt ?? new Date().toISOString()),
    },
  };

  const fetchSubCol = async <T>(
    colName: string,
    pageLimit: number,
    decode: (data: Record<string, unknown>) => T,
    capTotal?: number
  ): Promise<T[]> => {
    const colPath = `shops/${safeUid}/${colName}`;
    try {
      const out: T[] = [];
      let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
      while (true) {
        const remaining = capTotal !== undefined ? capTotal - out.length : pageLimit;
        if (remaining <= 0) break;
        const batchSize = Math.min(pageLimit, remaining);
        const q: Query<DocumentData> = cursor
          ? query(
              collection(db, 'shops', safeUid, colName),
              where('ownerUid', '==', safeUid),
              startAfter(cursor),
              limit(batchSize)
            )
          : query(
              collection(db, 'shops', safeUid, colName),
              where('ownerUid', '==', safeUid),
              limit(batchSize)
            );
        let colSnap;
        try {
          colSnap = await getDocsFromServer(q);
        } catch (serverErr) {
          if (!isOfflineReadError(serverErr)) throw serverErr;
          colSnap = await getDocs(q);
        }
        for (const d of colSnap.docs) {
          docKeys.add(`${colName}:${d.id}`);
          out.push(decode(d.data() as Record<string, unknown>));
        }
        if (colSnap.docs.length < batchSize) break;
        cursor = colSnap.docs[colSnap.docs.length - 1];
      }
      return out;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
  };

  const localMedia = getLocalMedia();
  const [
    records,
    payments,
    expenses,
    media,
    customLists,
    listFields,
    listItems,
    staff,
    partners,
    recurringTemplates,
    distributions,
    handovers,
    auditEvents,
  ] = await Promise.all([
    fetchSubCol('records', 500, fromRecordDoc),
    fetchSubCol('payments', 500, fromPaymentDoc),
    fetchSubCol('expenses', 500, fromExpenseDoc),
    fetchSubCol('media', 500, (data) => {
      const localMatch = localMedia.find((m) => m.uuid === String(data.uuid));
      return fromMediaMetaDoc(data, localMatch);
    }),
    fetchSubCol('customLists', 200, fromCustomListDoc),
    fetchSubCol('listFields', 500, fromListFieldDoc),
    fetchSubCol('listItems', 500, fromListItemDoc),
    fetchSubCol('staff', 200, fromStaffDoc),
    fetchSubCol('partners', 100, fromPartnerDoc),
    fetchSubCol('recurringTemplates', 200, fromRecurringTemplateDoc),
    fetchSubCol('distributions', 500, fromDistributionDoc),
    fetchSubCol('handovers', 500, fromHandoverDoc),
    fetchSubCol('auditEvents', 200, fromAuditEventDoc, 200),
  ]);

  snapshot.records = records;
  snapshot.payments = payments;
  snapshot.expenses = expenses;
  snapshot.media = media;
  snapshot.customLists = customLists;
  snapshot.listFields = listFields;
  snapshot.listItems = listItems;
  snapshot.staff = staff;
  snapshot.partners = partners;
  snapshot.recurringTemplates = recurringTemplates;
  snapshot.distributions = distributions;
  snapshot.handovers = handovers;
  snapshot.auditEvents = auditEvents;

  return { exists: true, snapshot, docKeys };
}

export async function pushStateDiffToFirestore(params: {
  uid: string;
  prevState: AppDatabaseState | null;
  nextState: AppDatabaseState;
  knownCloudDocs: Set<string>;
  forceOverwrite?: boolean;
}): Promise<number> {
  const { uid, prevState, nextState, knownCloudDocs, forceOverwrite = false } = params;
  const safeUid = sanitizeFirestoreId(uid);
  const diff = computeStateChangesToSync(prevState, nextState);
  const nowIso = new Date().toISOString();
  let rootOp: PendingWriteOp | null = null;
  const subOps: PendingWriteOp[] = [];

  if (diff.rootChanged || !knownCloudDocs.has('shop:root')) {
    const rootPayload = toShopRootPayload(nextState, safeUid, nowIso);
    const prevRootPayload = prevState ? toShopRootPayload(prevState, safeUid, nowIso) : null;
    const isExisting = knownCloudDocs.has('shop:root');
    const rootPath = `shops/${safeUid}`;
    const ref = doc(db, 'shops', safeUid);
    if (isExisting) {
      const changedRootFields = pickChangedUpdateFields(
        prevRootPayload as unknown as Record<string, unknown> | null,
        rootPayload as unknown as Record<string, unknown>,
        SHOP_ROOT_UPDATE_KEYS
      );
      rootOp = {
        key: 'shop:root',
        colName: 'shops',
        mode: 'update',
        path: rootPath,
        ref,
        data: {
          ...changedRootFields,
          clientUpdatedAt: rootPayload.clientUpdatedAt,
          updatedAt: serverTimestamp(),
        },
        fullPayload: rootPayload as unknown as Record<string, unknown>,
      };
    } else {
      rootOp = {
        key: 'shop:root',
        colName: 'shops',
        mode: 'set',
        path: rootPath,
        ref,
        data: {
          ...rootPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        fullPayload: rootPayload as unknown as Record<string, unknown>,
      };
    }
  }

  const enqueue = (
    colName: string,
    docId: string,
    payload: Record<string, unknown>,
    updateKeys: readonly string[],
    prevPayload?: Record<string, unknown> | null
  ) => {
    const safeId = sanitizeFirestoreId(docId);
    const key = `${colName}:${safeId}`;
    const isExisting = knownCloudDocs.has(key);
    const path = `shops/${safeUid}/${colName}/${safeId}`;
    const ref = doc(db, 'shops', safeUid, colName, safeId);
    if (isExisting) {
      const changedFields = pickChangedUpdateFields(prevPayload, payload, updateKeys);
      subOps.push({
        key,
        colName,
        mode: 'update',
        path,
        ref,
        data: {
          ...changedFields,
          clientUpdatedAt: String(payload.clientUpdatedAt || nowIso),
          updatedAt: serverTimestamp(),
        },
        fullPayload: payload,
      });
    } else {
      subOps.push({
        key,
        colName,
        mode: 'set',
        path,
        ref,
        data: {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        fullPayload: payload,
      });
    }
  };

  const prevRecordsMap = new Map((prevState?.records ?? []).map((x) => [x.uuid, x]));
  const prevPaymentsMap = new Map((prevState?.payments ?? []).map((x) => [x.uuid, x]));
  const prevExpensesMap = new Map((prevState?.expenses ?? []).map((x) => [x.uuid, x]));
  const prevMediaMap = new Map((prevState?.media ?? []).map((x) => [x.uuid, x]));
  const prevListsMap = new Map((prevState?.customLists ?? []).map((x) => [x.uuid, x]));
  const prevFieldsMap = new Map((prevState?.listFields ?? []).map((x) => [x.uuid, x]));
  const prevItemsMap = new Map((prevState?.listItems ?? []).map((x) => [x.uuid, x]));
  const prevStaffMap = new Map((prevState?.staff ?? []).map((x) => [x.uuid, x]));
  const prevPartnersMap = new Map((prevState?.partners ?? []).map((x) => [x.uuid, x]));
  const prevTemplatesMap = new Map((prevState?.recurringTemplates ?? []).map((x) => [x.uuid, x]));
  const prevDistributionsMap = new Map((prevState?.distributions ?? []).map((x) => [x.uuid, x]));
  const prevHandoversMap = new Map((prevState?.handovers ?? []).map((x) => [x.uuid, x]));

  for (const r of diff.records) {
    const prevR = prevRecordsMap.get(r.uuid);
    enqueue(
      'records',
      r.uuid,
      toRecordPayload(r, safeUid),
      RECORD_UPDATE_KEYS,
      prevR ? toRecordPayload(prevR, safeUid) : null
    );
  }
  for (const p of diff.payments) {
    const prevP = prevPaymentsMap.get(p.uuid);
    enqueue(
      'payments',
      p.uuid,
      toPaymentPayload(p, safeUid),
      PAYMENT_UPDATE_KEYS,
      prevP ? toPaymentPayload(prevP, safeUid) : null
    );
  }
  for (const e of diff.expenses) {
    const prevE = prevExpensesMap.get(e.uuid);
    enqueue(
      'expenses',
      e.uuid,
      toExpensePayload(e, safeUid),
      EXPENSE_UPDATE_KEYS,
      prevE ? toExpensePayload(prevE, safeUid) : null
    );
  }
  for (const m of diff.media) {
    const prevM = prevMediaMap.get(m.uuid);
    enqueue(
      'media',
      m.uuid,
      toMediaMetaPayload(m, safeUid),
      MEDIA_UPDATE_KEYS,
      prevM ? toMediaMetaPayload(prevM, safeUid) : null
    );
  }
  for (const l of diff.customLists) {
    const prevL = prevListsMap.get(l.uuid);
    enqueue(
      'customLists',
      l.uuid,
      toCustomListPayload(l, safeUid),
      CUSTOM_LIST_UPDATE_KEYS,
      prevL ? toCustomListPayload(prevL, safeUid) : null
    );
  }
  for (const f of diff.listFields) {
    const prevF = prevFieldsMap.get(f.uuid);
    enqueue(
      'listFields',
      f.uuid,
      toListFieldPayload(f, safeUid),
      LIST_FIELD_UPDATE_KEYS,
      prevF ? toListFieldPayload(prevF, safeUid) : null
    );
  }
  for (const it of diff.listItems) {
    const prevIt = prevItemsMap.get(it.uuid);
    enqueue(
      'listItems',
      it.uuid,
      toListItemPayload(it, safeUid),
      LIST_ITEM_UPDATE_KEYS,
      prevIt ? toListItemPayload(prevIt, safeUid) : null
    );
  }
  for (const s of diff.staff) {
    const prevS = prevStaffMap.get(s.uuid);
    enqueue(
      'staff',
      s.uuid,
      toStaffPayload(s, safeUid),
      STAFF_UPDATE_KEYS,
      prevS ? toStaffPayload(prevS, safeUid) : null
    );
  }
  for (const p of diff.partners) {
    const prevP = prevPartnersMap.get(p.uuid);
    enqueue(
      'partners',
      p.uuid,
      toPartnerPayload(p, safeUid),
      PARTNER_UPDATE_KEYS,
      prevP ? toPartnerPayload(prevP, safeUid) : null
    );
  }
  for (const t of diff.recurringTemplates) {
    const prevT = prevTemplatesMap.get(t.uuid);
    enqueue(
      'recurringTemplates',
      t.uuid,
      toRecurringTemplatePayload(t, safeUid),
      TEMPLATE_UPDATE_KEYS,
      prevT ? toRecurringTemplatePayload(prevT, safeUid) : null
    );
  }
  for (const d of diff.distributions) {
    const prevD = prevDistributionsMap.get(d.uuid);
    const payload = toDistributionPayload(d, safeUid);
    const updateKeys =
      d.status === 'VOIDED'
        ? (['status', 'voidedAt', 'voidReason', 'revision', 'clientUpdatedAt'] as const)
        : (['adjustedDeltaNote', 'adjustedDeltaAmount', 'revision', 'clientUpdatedAt'] as const);
    enqueue(
      'distributions',
      d.uuid,
      payload,
      updateKeys,
      prevD ? toDistributionPayload(prevD, safeUid) : null
    );
  }
  for (const h of diff.handovers) {
    const prevH = prevHandoversMap.get(h.uuid);
    enqueue(
      'handovers',
      h.uuid,
      toHandoverPayload(h, safeUid),
      ['revertedAt', 'revision', 'clientUpdatedAt'] as const,
      prevH ? toHandoverPayload(prevH, safeUid) : null
    );
  }
  for (const a of diff.auditEvents) {
    const safeId = sanitizeFirestoreId(a.uuid);
    const key = `auditEvents:${safeId}`;
    if (!knownCloudDocs.has(key)) {
      subOps.push({
        key,
        colName: 'auditEvents',
        mode: 'set',
        path: `shops/${safeUid}/auditEvents/${safeId}`,
        ref: doc(db, 'shops', safeUid, 'auditEvents', safeId),
        data: {
          ...toAuditEventPayload(a, safeUid),
          createdAt: serverTimestamp(),
        },
      });
    }
  }

  if (!rootOp && subOps.length === 0) return 0;

  let committed = 0;

  const reconcileOpAgainstServer = async (
    op: PendingWriteOp
  ): Promise<{
    action: 'SKIP' | 'RETRY' | 'UNCHANGED';
    op: PendingWriteOp;
    serverExists: boolean | null;
    serverData?: Record<string, unknown>;
    serverIssues?: string[];
    getError?: string;
  }> => {
    try {
      const serverSnap = await getDocFromServer(op.ref);
      const serverExists = serverSnap.exists();
      const docId = op.path.split('/').pop() ?? '';

      if (op.mode === 'update' && !serverExists && op.fullPayload) {
        knownCloudDocs.delete(op.key);
        return {
          action: 'RETRY',
          serverExists: false,
          op: {
            ...op,
            mode: 'set',
            data: {
              ...op.fullPayload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          },
        };
      }

      if (serverExists) {
        knownCloudDocs.add(op.key);
        const serverData = (serverSnap.data() ?? {}) as Record<string, unknown>;

        if (op.colName === 'auditEvents') {
          return { action: 'SKIP', op, serverExists: true, serverData };
        }
        if (op.colName === 'distributions' && serverData.status === 'VOIDED') {
          return { action: 'SKIP', op, serverExists: true, serverData };
        }
        if (op.colName === 'handovers' && serverData.revertedAt != null) {
          return { action: 'SKIP', op, serverExists: true, serverData };
        }

        const basePayload = op.fullPayload ?? op.data;
        const serverIssues = getServerDocSchemaIssues(op.colName, docId, safeUid, serverData);
        if (
          serverIssues.length > 0 &&
          op.fullPayload &&
          canRecreateSubcollectionDoc(op.colName, serverData)
        ) {
          await deleteDoc(op.ref);
          knownCloudDocs.delete(op.key);
          const serverRev = Number(serverData.revision ?? 0);
          const localRev = Number(basePayload.revision ?? 1);
          const nextRev = Math.max(1, Math.trunc(Math.max(localRev, serverRev)));
          return {
            action: 'RETRY',
            serverExists: false,
            serverIssues,
            op: {
              ...op,
              mode: 'set',
              data: {
                ...op.fullPayload,
                revision: nextRev,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
            },
          };
        }

        const serverRev = Number(serverData.revision ?? 0);
        const localRev = Number(basePayload.revision ?? 0);
        if (!forceOverwrite && op.colName !== 'shops' && serverRev > localRev) {
          return { action: 'SKIP', op, serverExists: true, serverData, serverIssues };
        }

        const updateKeys = getUpdateKeysForCollection(op.colName, basePayload);
        if (!updateKeys) {
          return { action: 'SKIP', op, serverExists: true, serverData, serverIssues };
        }

        const changedFields = pickChangedUpdateFields(serverData, basePayload, updateKeys);
        const nonMetaKeys = Object.keys(changedFields).filter(
          (k) => k !== 'revision' && k !== 'clientUpdatedAt'
        );
        if (!forceOverwrite && nonMetaKeys.length === 0) {
          return { action: 'SKIP', op, serverExists: true, serverData, serverIssues };
        }

        const nextRevision =
          op.colName !== 'shops' && serverRev >= localRev ? serverRev + 1 : basePayload.revision;
        const updateData: Record<string, unknown> = {
          ...changedFields,
          clientUpdatedAt: String(basePayload.clientUpdatedAt || nowIso),
          updatedAt: serverTimestamp(),
        };
        if (op.colName !== 'shops' && typeof nextRevision === 'number') {
          updateData.revision = nextRevision;
        }

        return {
          action: 'RETRY',
          serverExists: true,
          serverData,
          serverIssues,
          op: {
            ...op,
            mode: 'update',
            data: updateData,
            fullPayload: basePayload,
          },
        };
      }

      return { action: 'UNCHANGED', op, serverExists };
    } catch (err) {
      return {
        action: 'UNCHANGED',
        op,
        serverExists: null,
        getError: err instanceof Error ? err.message : String(err),
      };
    }
  };

  const commitSingleOp = async (op: PendingWriteOp) => {
    try {
      if (op.mode === 'set') {
        await setDoc(op.ref, op.data);
      } else {
        await updateDoc(op.ref, op.data);
      }
      knownCloudDocs.add(op.key);
      committed += 1;
    } catch (singleErr) {
      let resolvedOp = op;
      let reportedType = op.mode === 'set' ? OperationType.CREATE : OperationType.UPDATE;
      let diagMeta: {
        serverExists: boolean | null;
        serverData?: Record<string, unknown>;
        getError?: string;
        serverIssues?: string[];
      } = {
        serverExists: null,
      };

      if (isRetryableWriteMismatch(singleErr)) {
        const res = await reconcileOpAgainstServer(op);
        diagMeta = {
          serverExists: res.serverExists,
          serverData: res.serverData,
          getError: res.getError,
          serverIssues: res.serverIssues,
        };
        if (res.serverExists === true) {
          reportedType = OperationType.UPDATE;
        } else if (res.serverExists === false) {
          reportedType = OperationType.CREATE;
        }
        if (res.action === 'SKIP') {
          knownCloudDocs.add(op.key);
          committed += 1;
          return;
        }
        if (res.action === 'RETRY') {
          resolvedOp = res.op;
          reportedType = resolvedOp.mode === 'set' ? OperationType.CREATE : OperationType.UPDATE;
          try {
            if (resolvedOp.mode === 'set') {
              await setDoc(resolvedOp.ref, resolvedOp.data);
            } else {
              await updateDoc(resolvedOp.ref, resolvedOp.data);
            }
            knownCloudDocs.add(resolvedOp.key);
            committed += 1;
            return;
          } catch (retryErr) {
            // If updateDoc still fails against an existing subcollection doc (e.g. legacy immutable field),
            // safely migrate via deleteDoc + setDoc for the exact same document ID.
            if (
              isRetryableWriteMismatch(retryErr) &&
              resolvedOp.mode === 'update' &&
              resolvedOp.fullPayload &&
              canRecreateSubcollectionDoc(resolvedOp.colName, diagMeta.serverData)
            ) {
              try {
                await deleteDoc(resolvedOp.ref);
                knownCloudDocs.delete(resolvedOp.key);
                const recreateData: Record<string, unknown> = {
                  ...resolvedOp.fullPayload,
                  revision:
                    typeof resolvedOp.data.revision === 'number'
                      ? resolvedOp.data.revision
                      : resolvedOp.fullPayload.revision ?? 1,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                };
                await setDoc(resolvedOp.ref, recreateData);
                knownCloudDocs.add(resolvedOp.key);
                committed += 1;
                return;
              } catch (recreateErr) {
                handleFirestoreError(
                  buildNonPiiWriteDiagnostics(recreateErr, safeUid, {
                    ...resolvedOp,
                    mode: 'set',
                  }, diagMeta),
                  OperationType.CREATE,
                  resolvedOp.path
                );
              }
            }
            handleFirestoreError(
              buildNonPiiWriteDiagnostics(retryErr, safeUid, resolvedOp, diagMeta),
              reportedType,
              resolvedOp.path
            );
          }
        }
      }

      handleFirestoreError(
        buildNonPiiWriteDiagnostics(singleErr, safeUid, resolvedOp, diagMeta),
        reportedType,
        resolvedOp.path
      );
    }
  };

  const commitChunk = async (chunk: PendingWriteOp[]) => {
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.mode === 'set') {
        batch.set(op.ref, op.data);
      } else {
        batch.update(op.ref, op.data);
      }
    }
    try {
      await batch.commit();
      for (const op of chunk) {
        knownCloudDocs.add(op.key);
      }
      committed += chunk.length;
    } catch (error) {
      let activeChunk = chunk;

      if (isRetryableWriteMismatch(error)) {
        let changedAny = false;
        const resolvedList = await Promise.all(chunk.map((op) => reconcileOpAgainstServer(op)));
        const nextOps: PendingWriteOp[] = [];
        let skippedCount = 0;

        for (const r of resolvedList) {
          if (r.action === 'SKIP') {
            changedAny = true;
            skippedCount += 1;
            knownCloudDocs.add(r.op.key);
            continue;
          }
          if (r.action === 'RETRY') {
            changedAny = true;
          }
          nextOps.push(r.op);
        }

        if (changedAny) {
          if (nextOps.length === 0) {
            committed += skippedCount;
            return;
          }
          const retryBatch = writeBatch(db);
          for (const op of nextOps) {
            if (op.mode === 'set') {
              retryBatch.set(op.ref, op.data);
            } else {
              retryBatch.update(op.ref, op.data);
            }
          }
          try {
            await retryBatch.commit();
            for (const op of nextOps) {
              knownCloudDocs.add(op.key);
            }
            committed += nextOps.length + skippedCount;
            return;
          } catch {
            activeChunk = nextOps;
          }
        }
      }

      const nonAuditOps = activeChunk.filter((o) => o.colName !== 'auditEvents');
      const auditOps = activeChunk.filter((o) => o.colName === 'auditEvents');
      for (const op of [...nonAuditOps, ...auditOps]) {
        await commitSingleOp(op);
      }
    }
  };

  // Combine rootOp + subOps into batches so shop root and initial subcollection docs commit together.
  const remainingOps = rootOp ? [rootOp, ...subOps] : subOps;

  const SUB_BATCH_LIMIT = 10;
  for (let i = 0; i < remainingOps.length; i += SUB_BATCH_LIMIT) {
    await commitChunk(remainingOps.slice(i, i + SUB_BATCH_LIMIT));
  }

  return committed;
}

export function subscribeToShopRealtime(params: {
  uid: string;
  knownCloudDocs: Set<string>;
  getLocalMedia: () => MediaAttachment[];
  getLocalSettings: () => AppDatabaseState['settings'];
  onCloudSlice: (
    slice: CloudShopSnapshot,
    meta: { fromCache: boolean; hasPendingWrites: boolean; colName?: string }
  ) => void;
  onInitialSyncComplete?: () => void;
  onError: (err: Error) => void;
}): () => void {
  const { uid, knownCloudDocs, getLocalMedia, getLocalSettings, onCloudSlice, onInitialSyncComplete, onError } = params;
  const safeUid = sanitizeFirestoreId(uid);
  const unsubs: Unsubscribe[] = [];
  const readySet = new Set<string>();
  let initialNotified = false;
  const markListenerReady = (name: string) => {
    if (initialNotified) return;
    readySet.add(name);
    if (readySet.size >= 14) {
      initialNotified = true;
      onInitialSyncComplete?.();
    }
  };

  void testConnection();

  const reportError = (err: unknown, op: OperationType, path: string) => {
    try {
      handleFirestoreError(err, op, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  // 1. Shop root doc
  const shopPath = `shops/${safeUid}`;
  unsubs.push(
    onSnapshot(
      doc(db, 'shops', safeUid),
      (snap) => {
        const confirmedOnServer = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
        if (snap.exists()) {
          if (confirmedOnServer) {
            knownCloudDocs.add('shop:root');
          }
          const data = snap.data() as Record<string, unknown>;
          const localSettings = getLocalSettings();
          const settingsPayload = (data.settings ?? {}) as FirestoreShopSettingsPayload;
          onCloudSlice(
            {
              shopRoot: {
                ownerUid: String(data.ownerUid ?? safeUid),
                schemaVersion: Number(data.schemaVersion ?? 1),
                lastIssuedSeq: Number(data.lastIssuedSeq ?? 0),
                lastIssuedExpenseSeq: Number(data.lastIssuedExpenseSeq ?? 0),
                driveRootId: (data.driveRootId as string | null) ?? null,
                ownerPermissionId: (data.ownerPermissionId as string | null) ?? null,
                settings: fromShopSettingsPayload(settingsPayload, localSettings),
                clientUpdatedAt: String(data.clientUpdatedAt ?? new Date().toISOString()),
              },
            },
            {
              fromCache: snap.metadata.fromCache,
              hasPendingWrites: snap.metadata.hasPendingWrites,
            }
          );
        }
        if (!snap.metadata.fromCache || (typeof navigator !== 'undefined' && !navigator.onLine)) {
          markListenerReady('shop:root');
        }
      },
      (err) => reportError(err, OperationType.GET, shopPath)
    )
  );

  const subCol = <K extends keyof CloudShopSnapshot>(
    colName: string,
    sliceKey: K,
    maxLimit: number,
    decode: (data: Record<string, unknown>) => NonNullable<CloudShopSnapshot[K]> extends Array<infer T> ? T : never
  ) => {
    const colPath = `shops/${safeUid}/${colName}`;
    const q = query(
      collection(db, 'shops', safeUid, colName),
      where('ownerUid', '==', safeUid),
      limit(maxLimit)
    );
    unsubs.push(
      onSnapshot(
        q,
        (snap) => {
          const confirmedOnServer = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
          const items: unknown[] = [];
          const presentKeys = new Set<string>();
          for (const d of snap.docs) {
            const docKey = `${colName}:${d.id}`;
            presentKeys.add(docKey);
            if (confirmedOnServer) {
              knownCloudDocs.add(docKey);
            }
            items.push(decode(d.data() as Record<string, unknown>));
          }
          if (confirmedOnServer && snap.docs.length < maxLimit) {
            const prefix = `${colName}:`;
            for (const existingKey of Array.from(knownCloudDocs)) {
              if (existingKey.startsWith(prefix) && !presentKeys.has(existingKey)) {
                knownCloudDocs.delete(existingKey);
              }
            }
          }
          onCloudSlice(
            { [sliceKey]: items } as CloudShopSnapshot,
            {
              fromCache: snap.metadata.fromCache,
              hasPendingWrites: snap.metadata.hasPendingWrites,
              colName,
            }
          );
          if (!snap.metadata.fromCache || (typeof navigator !== 'undefined' && !navigator.onLine)) {
            markListenerReady(colName);
          }
        },
        (err) => reportError(err, OperationType.LIST, colPath)
      )
    );
  };

  subCol('records', 'records', 1000, fromRecordDoc);
  subCol('payments', 'payments', 1000, fromPaymentDoc);
  subCol('expenses', 'expenses', 1000, fromExpenseDoc);
  subCol('media', 'media', 1000, (data) => {
    const localMatch = getLocalMedia().find((m) => m.uuid === String(data.uuid));
    return fromMediaMetaDoc(data, localMatch);
  });
  subCol('customLists', 'customLists', 200, fromCustomListDoc);
  subCol('listFields', 'listFields', 500, fromListFieldDoc);
  subCol('listItems', 'listItems', 1000, fromListItemDoc);
  subCol('staff', 'staff', 200, fromStaffDoc);
  subCol('partners', 'partners', 100, fromPartnerDoc);
  subCol('recurringTemplates', 'recurringTemplates', 200, fromRecurringTemplateDoc);
  subCol('distributions', 'distributions', 500, fromDistributionDoc);
  subCol('handovers', 'handovers', 500, fromHandoverDoc);
  subCol('auditEvents', 'auditEvents', 200, fromAuditEventDoc);

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

interface SingleEntityDocTask {
  colName: SyncableCollectionName;
  docId: string;
  payload: Record<string, unknown>;
}

export async function uploadSingleEntityToFirestore(params: {
  uid: string;
  colName: SyncableCollectionName;
  uuid: string;
  state: AppDatabaseState;
  knownCloudDocs: Set<string>;
  onProgress?: (percent: number) => void;
}): Promise<{ uploadedKeys: string[] }> {
  const { uid, colName, uuid, state, knownCloudDocs, onProgress } = params;
  const safeUid = sanitizeFirestoreId(uid);
  const safeUuid = sanitizeFirestoreId(uuid);
  const nowIso = new Date().toISOString();

  onProgress?.(8);

  // Ensure shop root doc exists before creating subcollection docs
  const shopRef = doc(db, 'shops', safeUid);
  if (!knownCloudDocs.has('shop:root')) {
    let shopExists = false;
    try {
      const snap = await getDocFromServer(shopRef);
      shopExists = snap.exists();
    } catch (err) {
      if (isOfflineReadError(err)) {
        const cached = await getDoc(shopRef);
        shopExists = cached.exists();
      } else {
        handleFirestoreError(err, OperationType.GET, `shops/${safeUid}`);
      }
    }
    if (!shopExists) {
      try {
        await setDoc(shopRef, {
          ...toShopRootPayload(state, safeUid, nowIso),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `shops/${safeUid}`);
      }
    }
    knownCloudDocs.add('shop:root');
  }

  onProgress?.(20);

  const tasks: SingleEntityDocTask[] = [];
  const pushTask = (c: SyncableCollectionName, id: string, payload: Record<string, unknown>) => {
    tasks.push({ colName: c, docId: sanitizeFirestoreId(id), payload });
  };

  if (colName === 'records') {
    const rec = state.records.find((r) => r.uuid === uuid);
    if (!rec) throw new Error(`Record not found locally: ${uuid}`);
    pushTask('records', rec.uuid, toRecordPayload(rec, safeUid) as unknown as Record<string, unknown>);
    for (const p of state.payments.filter((x) => x.recordUuid === rec.uuid)) {
      pushTask('payments', p.uuid, toPaymentPayload(p, safeUid) as unknown as Record<string, unknown>);
    }
    for (const m of state.media.filter((x) => x.ownerType === 'RECORD' && x.ownerUuid === rec.uuid)) {
      pushTask('media', m.uuid, toMediaMetaPayload(m, safeUid) as unknown as Record<string, unknown>);
    }
  } else if (colName === 'expenses') {
    const exp = state.expenses.find((e) => e.uuid === uuid);
    if (!exp) throw new Error(`Expense not found locally: ${uuid}`);
    pushTask('expenses', exp.uuid, toExpensePayload(exp, safeUid) as unknown as Record<string, unknown>);
    for (const m of state.media.filter((x) => x.ownerType === 'EXPENSE' && x.ownerUuid === exp.uuid)) {
      pushTask('media', m.uuid, toMediaMetaPayload(m, safeUid) as unknown as Record<string, unknown>);
    }
  } else if (colName === 'customLists') {
    const list = state.customLists.find((l) => l.uuid === uuid);
    if (!list) throw new Error(`Custom list not found locally: ${uuid}`);
    pushTask(
      'customLists',
      list.uuid,
      toCustomListPayload(list, safeUid) as unknown as Record<string, unknown>
    );
    for (const f of state.listFields.filter((x) => x.listUuid === list.uuid)) {
      pushTask('listFields', f.uuid, toListFieldPayload(f, safeUid) as unknown as Record<string, unknown>);
    }
  } else if (colName === 'listItems') {
    const it = state.listItems.find((x) => x.uuid === uuid);
    if (!it) throw new Error(`List item not found locally: ${uuid}`);
    const parentList = state.customLists.find((l) => l.uuid === it.listUuid);
    if (parentList && !knownCloudDocs.has(`customLists:${sanitizeFirestoreId(parentList.uuid)}`)) {
      pushTask(
        'customLists',
        parentList.uuid,
        toCustomListPayload(parentList, safeUid) as unknown as Record<string, unknown>
      );
      for (const f of state.listFields.filter((x) => x.listUuid === parentList.uuid)) {
        pushTask('listFields', f.uuid, toListFieldPayload(f, safeUid) as unknown as Record<string, unknown>);
      }
    }
    pushTask('listItems', it.uuid, toListItemPayload(it, safeUid) as unknown as Record<string, unknown>);
  } else if (colName === 'recurringTemplates') {
    const tpl = state.recurringTemplates.find((t) => t.uuid === uuid);
    if (!tpl) throw new Error(`Template not found locally: ${uuid}`);
    pushTask(
      'recurringTemplates',
      tpl.uuid,
      toRecurringTemplatePayload(tpl, safeUid) as unknown as Record<string, unknown>
    );
  } else if (colName === 'distributions') {
    const dist = state.distributions.find((d) => d.uuid === uuid);
    if (!dist) throw new Error(`Distribution not found locally: ${uuid}`);
    pushTask(
      'distributions',
      dist.uuid,
      toDistributionPayload(dist, safeUid) as unknown as Record<string, unknown>
    );
  } else if (colName === 'handovers') {
    const hnd = state.handovers.find((h) => h.uuid === uuid);
    if (!hnd) throw new Error(`Handover not found locally: ${uuid}`);
    pushTask('handovers', hnd.uuid, toHandoverPayload(hnd, safeUid) as unknown as Record<string, unknown>);
  } else if (colName === 'staff') {
    const member = state.staff.find((s) => s.uuid === uuid);
    if (!member) throw new Error(`Staff member not found locally: ${uuid}`);
    pushTask('staff', member.uuid, toStaffPayload(member, safeUid) as unknown as Record<string, unknown>);
  } else if (colName === 'partners') {
    const partner = state.partners.find((p) => p.uuid === uuid);
    if (!partner) throw new Error(`Partner not found locally: ${uuid}`);
    pushTask('partners', partner.uuid, toPartnerPayload(partner, safeUid) as unknown as Record<string, unknown>);
  } else if (colName === 'media') {
    const med = state.media.find((m) => m.uuid === uuid);
    if (!med) throw new Error(`Media not found locally: ${uuid}`);
    pushTask('media', med.uuid, toMediaMetaPayload(med, safeUid) as unknown as Record<string, unknown>);
  } else {
    throw new Error(`Unsupported single-entity upload collection: ${colName}`);
  }

  const uploadedKeys: string[] = [];
  const total = Math.max(1, tasks.length);

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    const key = `${task.colName}:${task.docId}`;
    const docPath = `shops/${safeUid}/${task.colName}/${task.docId}`;
    const docRef = doc(db, 'shops', safeUid, task.colName, task.docId);

    onProgress?.(22 + Math.round(((i + 0.25) / total) * 70));

    let serverSnap;
    try {
      serverSnap = await getDocFromServer(docRef);
    } catch (readErr) {
      if (isOfflineReadError(readErr)) {
        serverSnap = await getDoc(docRef);
      } else {
        handleFirestoreError(readErr, OperationType.GET, docPath);
      }
    }

    onProgress?.(22 + Math.round(((i + 0.55) / total) * 70));

    if (serverSnap.exists()) {
      const serverData = (serverSnap.data() ?? {}) as Record<string, unknown>;
      const skipImmutable = !canRecreateSubcollectionDoc(task.colName, serverData);

      if (!skipImmutable) {
        const serverIssues = getServerDocSchemaIssues(task.colName, task.docId, safeUid, serverData);
        const serverRev = Number(serverData.revision ?? 0);
        const localRev = Number(task.payload.revision ?? 1);
        const nextRev = Math.max(1, Math.trunc(Math.max(localRev, serverRev + 1)));

        const recreateWithFullPayload = async (rev: number) => {
          try {
            await deleteDoc(docRef);
          } catch (delErr) {
            handleFirestoreError(
              buildNonPiiWriteDiagnostics(
                delErr,
                safeUid,
                {
                  mode: 'update',
                  colName: task.colName,
                  path: docPath,
                  data: task.payload,
                  fullPayload: task.payload,
                },
                { serverExists: true, serverIssues }
              ),
              OperationType.DELETE,
              docPath
            );
          }
          const createData: Record<string, unknown> = {
            ...task.payload,
            revision: rev,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          try {
            await setDoc(docRef, createData);
          } catch (createErr) {
            handleFirestoreError(
              buildNonPiiWriteDiagnostics(
                createErr,
                safeUid,
                {
                  mode: 'set',
                  colName: task.colName,
                  path: docPath,
                  data: createData,
                  fullPayload: task.payload,
                },
                { serverExists: false, serverIssues }
              ),
              OperationType.CREATE,
              docPath
            );
          }
        };

        if (serverIssues.length > 0) {
          await recreateWithFullPayload(Math.max(1, Math.trunc(Math.max(localRev, serverRev))));
        } else {
          const updateKeys = getUpdateKeysForCollection(task.colName, task.payload);
          if (updateKeys) {
            const changed = pickChangedUpdateFields(serverData, task.payload, updateKeys);
            const nonMetaKeys = Object.keys(changed).filter(
              (k) => k !== 'revision' && k !== 'clientUpdatedAt'
            );
            if (nonMetaKeys.length > 0) {
              const updateData: Record<string, unknown> = {
                ...changed,
                revision: nextRev,
                clientUpdatedAt: String(task.payload.clientUpdatedAt || nowIso),
                updatedAt: serverTimestamp(),
              };
              try {
                await updateDoc(docRef, updateData);
              } catch (err) {
                if (isRetryableWriteMismatch(err)) {
                  await recreateWithFullPayload(nextRev);
                } else {
                  handleFirestoreError(
                    buildNonPiiWriteDiagnostics(
                      err,
                      safeUid,
                      {
                        mode: 'update',
                        colName: task.colName,
                        path: docPath,
                        data: updateData,
                        fullPayload: task.payload,
                      },
                      { serverExists: true, serverIssues }
                    ),
                    OperationType.UPDATE,
                    docPath
                  );
                }
              }
            }
          }
        }
      }
    } else {
      const createData: Record<string, unknown> = {
        ...task.payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(docRef, createData);
      } catch (err) {
        handleFirestoreError(
          buildNonPiiWriteDiagnostics(
            err,
            safeUid,
            {
              mode: 'set',
              colName: task.colName,
              path: docPath,
              data: createData,
              fullPayload: task.payload,
            },
            { serverExists: false }
          ),
          OperationType.CREATE,
          docPath
        );
      }
    }

    knownCloudDocs.add(key);
    uploadedKeys.push(key);
    onProgress?.(22 + Math.round(((i + 1) / total) * 73));
  }

  onProgress?.(100);
  // Keep reference to safeUuid cleanly used
  void safeUuid;
  return { uploadedKeys };
}

export async function deleteSingleEntityFromFirestore(params: {
  uid: string;
  colName: SyncableCollectionName;
  uuid: string;
  state: AppDatabaseState;
  knownCloudDocs: Set<string>;
  onProgress?: (percent: number) => void;
}): Promise<{ deletedKeys: string[] }> {
  const { uid, colName, uuid, state, knownCloudDocs, onProgress } = params;
  const safeUid = sanitizeFirestoreId(uid);
  const safeUuid = sanitizeFirestoreId(uuid);

  onProgress?.(12);

  const targetKeys = new Set<string>();
  targetKeys.add(`${colName}:${safeUuid}`);

  const findCloudDocsByFilter = async (
    subCol: SyncableCollectionName,
    predicate: (data: Record<string, unknown>) => boolean
  ): Promise<string[]> => {
    const ids: string[] = [];
    const pageLimit = 500;
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
    while (true) {
      const q: Query<DocumentData> = cursor
        ? query(
            collection(db, 'shops', safeUid, subCol),
            where('ownerUid', '==', safeUid),
            startAfter(cursor),
            limit(pageLimit)
          )
        : query(
            collection(db, 'shops', safeUid, subCol),
            where('ownerUid', '==', safeUid),
            limit(pageLimit)
          );
      let snap;
      try {
        snap = await getDocsFromServer(q);
      } catch (err) {
        if (!isOfflineReadError(err)) throw err;
        snap = await getDocs(q);
      }
      for (const d of snap.docs) {
        if (predicate(d.data() as Record<string, unknown>)) {
          ids.push(d.id);
        }
      }
      if (snap.docs.length < pageLimit) break;
      cursor = snap.docs[snap.docs.length - 1];
    }
    return ids;
  };

  if (colName === 'records') {
    for (const p of state.payments.filter((x) => x.recordUuid === uuid)) {
      targetKeys.add(`payments:${sanitizeFirestoreId(p.uuid)}`);
    }
    for (const m of state.media.filter((x) => x.ownerType === 'RECORD' && x.ownerUuid === uuid)) {
      targetKeys.add(`media:${sanitizeFirestoreId(m.uuid)}`);
    }
    const [cloudPayIds, cloudMedIds] = await Promise.all([
      findCloudDocsByFilter('payments', (d) => String(d.recordUuid ?? '') === safeUuid),
      findCloudDocsByFilter('media', (d) => String(d.ownerUuid ?? '') === safeUuid),
    ]);
    cloudPayIds.forEach((id) => targetKeys.add(`payments:${id}`));
    cloudMedIds.forEach((id) => targetKeys.add(`media:${id}`));
  } else if (colName === 'expenses') {
    for (const m of state.media.filter((x) => x.ownerType === 'EXPENSE' && x.ownerUuid === uuid)) {
      targetKeys.add(`media:${sanitizeFirestoreId(m.uuid)}`);
    }
    const cloudMedIds = await findCloudDocsByFilter(
      'media',
      (d) => String(d.ownerUuid ?? '') === safeUuid
    );
    cloudMedIds.forEach((id) => targetKeys.add(`media:${id}`));
  } else if (colName === 'customLists') {
    for (const f of state.listFields.filter((x) => x.listUuid === uuid)) {
      targetKeys.add(`listFields:${sanitizeFirestoreId(f.uuid)}`);
    }
    for (const it of state.listItems.filter((x) => x.listUuid === uuid)) {
      targetKeys.add(`listItems:${sanitizeFirestoreId(it.uuid)}`);
    }
    const [cloudFieldIds, cloudItemIds] = await Promise.all([
      findCloudDocsByFilter('listFields', (d) => String(d.listUuid ?? '') === safeUuid),
      findCloudDocsByFilter('listItems', (d) => String(d.listUuid ?? '') === safeUuid),
    ]);
    cloudFieldIds.forEach((id) => targetKeys.add(`listFields:${id}`));
    cloudItemIds.forEach((id) => targetKeys.add(`listItems:${id}`));
  }

  onProgress?.(35);

  const keyList = Array.from(targetKeys);
  const total = Math.max(1, keyList.length);
  const deletedKeys: string[] = [];

  for (let i = 0; i < keyList.length; i++) {
    const key = keyList[i];
    const sepIdx = key.indexOf(':');
    const subCol = key.slice(0, sepIdx);
    const docId = key.slice(sepIdx + 1);
    const docPath = `shops/${safeUid}/${subCol}/${docId}`;
    const docRef = doc(db, 'shops', safeUid, subCol, docId);
    try {
      await deleteDoc(docRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, docPath);
    }
    knownCloudDocs.delete(key);
    deletedKeys.push(key);
    onProgress?.(35 + Math.round(((i + 1) / total) * 60));
  }

  onProgress?.(100);
  return { deletedKeys };
}

