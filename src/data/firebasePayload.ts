import type {
  AppDatabaseState,
  AuditEvent,
  CustomList,
  Distribution,
  Expense,
  Handover,
  ListField,
  ListItem,
  MediaAttachment,
  Partner,
  PaymentEntry,
  RecurringExpenseTemplate,
  ServiceRecord,
  ShopSettings,
  StaffMember,
} from '../domain/types';

export interface FirestoreShopSettingsPayload {
  schemaVersion: number;
  wizardCompleted: boolean;
  shopName: string;
  shopAddress: string;
  shopPhones: string;
  receiptTerms: string;
  signatureLines: string;
  language: 'ar' | 'en';
  numerals: 'WESTERN' | 'ARABIC_INDIC';
  theme: 'LIGHT' | 'DARK';
  currencyLabel: string;
  currencySymbol: string;
  currencyDecimals: 0 | 1 | 2 | 3;
  currencySymbolPosition: 'BEFORE' | 'AFTER';
  timeZone: string;
  defaultCountryCode: string;
  defaultRecordSort: 'DATE_DESC' | 'DATE_ASC' | 'CUSTOMER_ASC' | 'DEVICE_ASC';
  expectedOwnerEmail: string;
  linkedOwnerEmail: string | null;
  googleClientId: string;
  wifiOnlyThresholdMb: number;
  videoMaxHeight: 360 | 480;
  removeAudioFromVideos: boolean;
  audioProfileKbps: 24 | 32 | 48;
  photoLongEdgePx: 1280 | 1600 | 2048;
  mediaSoftLimitPerSlot: number;
  previewCacheCapMb: number;
  defaultExpenseHandling: 'ASK_EACH_TIME' | 'DEDUCT' | 'DO_NOT_DEDUCT';
  earlierItemsToggleDefault: boolean;
  pdfPaperSize: 'A4' | 'A5' | 'ROLL_80';
  pdfType: 'INTAKE' | 'FINAL';
  pdfLanguage: 'AR' | 'EN' | 'BILINGUAL';
  pdfIncludeTechNotes: boolean;
}

export interface CloudShopSnapshot {
  shopRoot?: {
    ownerUid: string;
    schemaVersion: number;
    lastIssuedSeq: number;
    lastIssuedExpenseSeq: number;
    driveRootId: string | null;
    ownerPermissionId: string | null;
    settings: ShopSettings;
    clientUpdatedAt: string;
  };
  records?: ServiceRecord[];
  payments?: PaymentEntry[];
  expenses?: Expense[];
  media?: MediaAttachment[];
  customLists?: CustomList[];
  listFields?: ListField[];
  listItems?: ListItem[];
  staff?: StaffMember[];
  partners?: Partner[];
  recurringTemplates?: RecurringExpenseTemplate[];
  distributions?: Distribution[];
  handovers?: Handover[];
  auditEvents?: AuditEvent[];
}

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || 'id-' + Math.random().toString(36).slice(2, 10);
}

export function truncateStr(val: unknown, maxLen: number): string {
  const s = typeof val === 'string' ? val : val == null ? '' : String(val);
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export function truncateReqStr(val: unknown, maxLen: number, fallback = '-'): string {
  const s = truncateStr(val, maxLen).trim();
  return s.length > 0 ? s : fallback.slice(0, maxLen);
}

export function optStr(val: unknown, maxLen: number): string | null {
  if (val == null || val === '') return null;
  return truncateStr(val, maxLen);
}

export function toIsoOrNow(val: unknown, fallback: string): string {
  if (typeof val === 'string' && val.trim()) {
    return truncateStr(val, 64);
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback;
}

function safeInt(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  const truncated = Math.trunc(n);
  return Object.is(truncated, -0) ? 0 : truncated;
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Object.is(n, -0) ? 0 : n;
}

function stripUndefinedDeep<T>(val: T): T {
  if (val === undefined) return null as unknown as T;
  if (val === null) return val;
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || Object.is(val, -0)) return 0 as unknown as T;
    return val;
  }
  if (val instanceof Date) {
    return val.toISOString() as unknown as T;
  }
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = stripUndefinedDeep(v);
    }
  }
  return out as T;
}

function sanitizeMapList<T>(items: T[] | null | undefined, maxLen: number): T[] {
  if (!Array.isArray(items)) return [];
  return stripUndefinedDeep(
    items
      .filter((item): item is T => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
      .slice(0, maxLen)
  );
}

export function toShopSettingsPayload(s: ShopSettings): FirestoreShopSettingsPayload {
  return {
    schemaVersion: safeInt(s.schemaVersion, 1) || 1,
    wizardCompleted: Boolean(s.wizardCompleted),
    shopName: truncateStr(s.shopName, 160),
    shopAddress: truncateStr(s.shopAddress, 300),
    shopPhones: truncateStr(s.shopPhones, 160),
    receiptTerms: truncateStr(s.receiptTerms, 1000),
    signatureLines: truncateStr(s.signatureLines, 200),
    language: s.language === 'en' ? 'en' : 'ar',
    numerals: s.numerals === 'ARABIC_INDIC' ? 'ARABIC_INDIC' : 'WESTERN',
    theme: s.theme === 'DARK' ? 'DARK' : 'LIGHT',
    currencyLabel: truncateStr(s.currency?.label ?? 'جنيه مصري', 64),
    currencySymbol: truncateStr(s.currency?.symbol ?? 'ج.م', 16),
    currencyDecimals: ([0, 1, 2, 3].includes(Number(s.currency?.decimals)) ? Number(s.currency.decimals) : 2) as 0 | 1 | 2 | 3,
    currencySymbolPosition: s.currency?.symbolPosition === 'BEFORE' ? 'BEFORE' : 'AFTER',
    timeZone: truncateStr(s.timeZone || 'Africa/Cairo', 80),
    defaultCountryCode: truncateStr(s.defaultCountryCode || '+20', 16),
    defaultRecordSort: ['DATE_DESC', 'DATE_ASC', 'CUSTOMER_ASC', 'DEVICE_ASC'].includes(s.defaultRecordSort)
      ? s.defaultRecordSort
      : 'DATE_DESC',
    expectedOwnerEmail: truncateStr(s.expectedOwnerEmail, 200),
    linkedOwnerEmail: optStr(s.linkedOwnerEmail, 200),
    googleClientId: truncateStr(s.googleClientId, 200),
    wifiOnlyThresholdMb: safeNum(s.wifiOnlyThresholdMb, 5),
    videoMaxHeight: s.videoMaxHeight === 360 ? 360 : 480,
    removeAudioFromVideos: Boolean(s.removeAudioFromVideos),
    audioProfileKbps: [24, 32, 48].includes(Number(s.audioProfileKbps)) ? (Number(s.audioProfileKbps) as 24 | 32 | 48) : 32,
    photoLongEdgePx: [1280, 1600, 2048].includes(Number(s.photoLongEdgePx)) ? (Number(s.photoLongEdgePx) as 1280 | 1600 | 2048) : 1600,
    mediaSoftLimitPerSlot: safeInt(s.mediaSoftLimitPerSlot, 10),
    previewCacheCapMb: safeInt(s.previewCacheCapMb, 300),
    defaultExpenseHandling: ['ASK_EACH_TIME', 'DEDUCT', 'DO_NOT_DEDUCT'].includes(s.defaultExpenseHandling)
      ? s.defaultExpenseHandling
      : 'ASK_EACH_TIME',
    earlierItemsToggleDefault: Boolean(s.earlierItemsToggleDefault),
    pdfPaperSize: ['A4', 'A5', 'ROLL_80'].includes(s.pdfPaperSize) ? s.pdfPaperSize : 'A4',
    pdfType: s.pdfType === 'INTAKE' ? 'INTAKE' : 'FINAL',
    pdfLanguage: ['AR', 'EN', 'BILINGUAL'].includes(s.pdfLanguage) ? s.pdfLanguage : 'BILINGUAL',
    pdfIncludeTechNotes: Boolean(s.pdfIncludeTechNotes),
  };
}

export function fromShopSettingsPayload(
  payload: FirestoreShopSettingsPayload,
  localSettings: ShopSettings
): ShopSettings {
  return {
    ...localSettings,
    schemaVersion: payload.schemaVersion ?? localSettings.schemaVersion,
    wizardCompleted: Boolean(payload.wizardCompleted),
    shopName: payload.shopName ?? localSettings.shopName,
    shopAddress: payload.shopAddress ?? localSettings.shopAddress,
    shopPhones: payload.shopPhones ?? localSettings.shopPhones,
    receiptTerms: payload.receiptTerms ?? localSettings.receiptTerms,
    signatureLines: payload.signatureLines ?? localSettings.signatureLines,
    language: payload.language === 'en' ? 'en' : 'ar',
    numerals: payload.numerals === 'ARABIC_INDIC' ? 'ARABIC_INDIC' : 'WESTERN',
    theme: payload.theme === 'DARK' ? 'DARK' : 'LIGHT',
    currency: {
      label: payload.currencyLabel ?? localSettings.currency.label,
      symbol: payload.currencySymbol ?? localSettings.currency.symbol,
      decimals: ([0, 1, 2, 3].includes(Number(payload.currencyDecimals))
        ? Number(payload.currencyDecimals)
        : localSettings.currency.decimals) as 0 | 1 | 2 | 3,
      symbolPosition: payload.currencySymbolPosition === 'BEFORE' ? 'BEFORE' : 'AFTER',
    },
    timeZone: payload.timeZone || localSettings.timeZone,
    defaultCountryCode: payload.defaultCountryCode || localSettings.defaultCountryCode,
    defaultRecordSort: payload.defaultRecordSort || localSettings.defaultRecordSort,
    expectedOwnerEmail: payload.expectedOwnerEmail ?? localSettings.expectedOwnerEmail,
    linkedOwnerEmail: payload.linkedOwnerEmail ?? localSettings.linkedOwnerEmail,
    googleClientId: payload.googleClientId || localSettings.googleClientId,
    wifiOnlyThresholdMb: payload.wifiOnlyThresholdMb ?? localSettings.wifiOnlyThresholdMb,
    videoMaxHeight: payload.videoMaxHeight === 360 ? 360 : 480,
    removeAudioFromVideos: Boolean(payload.removeAudioFromVideos),
    audioProfileKbps: ([24, 32, 48].includes(Number(payload.audioProfileKbps))
      ? Number(payload.audioProfileKbps)
      : localSettings.audioProfileKbps) as 24 | 32 | 48,
    photoLongEdgePx: ([1280, 1600, 2048].includes(Number(payload.photoLongEdgePx))
      ? Number(payload.photoLongEdgePx)
      : localSettings.photoLongEdgePx) as 1280 | 1600 | 2048,
    mediaSoftLimitPerSlot: payload.mediaSoftLimitPerSlot ?? localSettings.mediaSoftLimitPerSlot,
    previewCacheCapMb: payload.previewCacheCapMb ?? localSettings.previewCacheCapMb,
    defaultExpenseHandling: payload.defaultExpenseHandling || localSettings.defaultExpenseHandling,
    earlierItemsToggleDefault: Boolean(payload.earlierItemsToggleDefault),
    pdfPaperSize: payload.pdfPaperSize || localSettings.pdfPaperSize,
    pdfType: payload.pdfType || localSettings.pdfType,
    pdfLanguage: payload.pdfLanguage || localSettings.pdfLanguage,
    pdfIncludeTechNotes: Boolean(payload.pdfIncludeTechNotes),
  };
}

export function toShopRootPayload(state: AppDatabaseState, ownerUid: string, nowIso: string) {
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    schemaVersion: safeInt(state.schemaVersion, 1) || 1,
    lastIssuedSeq: Math.max(0, safeInt(state.counters.lastIssuedSeq, 0)),
    lastIssuedExpenseSeq: Math.max(0, safeInt(state.counters.lastIssuedExpenseSeq, 0)),
    driveRootId: optStr(state.counters.driveRootId, 200),
    ownerPermissionId: optStr(state.counters.ownerPermissionId, 128),
    settings: toShopSettingsPayload(state.settings),
    clientUpdatedAt: truncateReqStr(nowIso, 64, new Date().toISOString()),
  };
}

export function toRecordPayload(r: ServiceRecord, ownerUid: string) {
  const nowIso = new Date().toISOString();
  const seq = Math.max(0, safeInt(r.seq, 0));
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(r.uuid),
    seq,
    recordId: truncateReqStr(r.recordId, 32, `REC-${String(seq).padStart(4, '0')}`),
    draftUuid: optStr(r.draftUuid, 128),
    customerName: truncateStr(r.customerName, 200),
    customerNameNormalized: truncateStr(r.customerNameNormalized, 200),
    phone1: truncateStr(r.phone1, 40),
    phone1Normalized: truncateStr(r.phone1Normalized, 40),
    phone2: truncateStr(r.phone2, 40),
    phone2Normalized: truncateStr(r.phone2Normalized, 40),
    deviceType: truncateStr(r.deviceType, 100),
    deviceBrand: truncateStr(r.deviceBrand, 100),
    deviceModel: truncateStr(r.deviceModel, 120),
    deviceSerial: truncateStr(r.deviceSerial, 120),
    deviceSerialNormalized: truncateStr(r.deviceSerialNormalized, 120),
    accessories: truncateStr(r.accessories, 500),
    externalRef: truncateStr(r.externalRef, 100),
    receivedAt: truncateReqStr(r.receivedAt, 64, nowIso),
    intakeCondition: truncateStr(r.intakeCondition, 1000),
    agreedPickupDate: r.agreedPickupDate == null ? null : safeInt(r.agreedPickupDate, 0),
    initialEstimate: r.initialEstimate == null ? null : safeNum(r.initialEstimate, 0),
    adjustment: safeNum(r.adjustment, 0),
    adjustmentNote: truncateStr(r.adjustmentNote, 500),
    hasExplicitPrice: Boolean(r.hasExplicitPrice),
    finalRequiredPrice: r.finalRequiredPrice == null ? null : safeNum(r.finalRequiredPrice, 0),
    paidTotal: safeNum(r.paidTotal, 0),
    status: ['RECEIVED', 'IN_REPAIR', 'READY', 'DELIVERED', 'CANCELLED'].includes(r.status)
      ? r.status
      : 'RECEIVED',
    inspectionStartedAt: optStr(r.inspectionStartedAt, 64),
    repairCompletedAt: optStr(r.repairCompletedAt, 64),
    deliveredAt: optStr(r.deliveredAt, 64),
    deliveredLocalDate: r.deliveredLocalDate == null ? null : safeInt(r.deliveredLocalDate, 0),
    faultType: truncateStr(r.faultType, 200),
    repairDescription: truncateStr(r.repairDescription, 2000),
    technicianNotes: truncateStr(r.technicianNotes, 2000),
    customerConfirmed: Boolean(r.customerConfirmed),
    customerConfirmedAt: optStr(r.customerConfirmedAt, 64),
    varianceNote: truncateStr(r.varianceNote, 500),
    isWarranty: Boolean(r.isWarranty),
    linkedRecordUuid: optStr(r.linkedRecordUuid, 128),
    warrantyDays: r.warrantyDays == null ? null : safeInt(r.warrantyDays, 0),
    warrantyNote: truncateStr(r.warrantyNote, 500),
    lineItems: sanitizeMapList(r.lineItems, 50),
    listPicks: sanitizeMapList(r.listPicks, 30),
    notes: sanitizeMapList(r.notes, 50),
    driveFolderId: optStr(r.driveFolderId, 200),
    searchText: truncateStr(r.searchText, 4000),
    revision: Math.max(1, safeInt(r.revision, 1)),
    clientCreatedAt: truncateReqStr(r.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(r.updatedAt, 64, nowIso),
    deletedAt: optStr(r.deletedAt, 64),
  };
}

export function fromRecordDoc(data: Record<string, unknown>): ServiceRecord {
  const nowIso = new Date().toISOString();
  const createdAt = toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso);
  const updatedAt = toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso);
  return {
    uuid: String(data.uuid),
    seq: Number(data.seq ?? 0),
    recordId: String(data.recordId ?? ''),
    draftUuid: (data.draftUuid as string | null) ?? null,
    customerName: String(data.customerName ?? ''),
    customerNameNormalized: String(data.customerNameNormalized ?? ''),
    phone1: String(data.phone1 ?? ''),
    phone1Normalized: String(data.phone1Normalized ?? ''),
    phone2: String(data.phone2 ?? ''),
    phone2Normalized: String(data.phone2Normalized ?? ''),
    deviceType: String(data.deviceType ?? ''),
    deviceBrand: String(data.deviceBrand ?? ''),
    deviceModel: String(data.deviceModel ?? ''),
    deviceSerial: String(data.deviceSerial ?? ''),
    deviceSerialNormalized: String(data.deviceSerialNormalized ?? ''),
    accessories: String(data.accessories ?? ''),
    externalRef: String(data.externalRef ?? ''),
    receivedAt: String(data.receivedAt ?? createdAt),
    intakeCondition: String(data.intakeCondition ?? ''),
    agreedPickupDate: (data.agreedPickupDate as number | null) ?? null,
    initialEstimate: (data.initialEstimate as number | null) ?? null,
    adjustment: Number(data.adjustment ?? 0),
    adjustmentNote: String(data.adjustmentNote ?? ''),
    hasExplicitPrice: Boolean(data.hasExplicitPrice),
    finalRequiredPrice: (data.finalRequiredPrice as number | null) ?? null,
    paidTotal: Number(data.paidTotal ?? 0),
    status: (data.status as ServiceRecord['status']) ?? 'RECEIVED',
    inspectionStartedAt: (data.inspectionStartedAt as string | null) ?? null,
    repairCompletedAt: (data.repairCompletedAt as string | null) ?? null,
    deliveredAt: (data.deliveredAt as string | null) ?? null,
    deliveredLocalDate: (data.deliveredLocalDate as number | null) ?? null,
    faultType: String(data.faultType ?? ''),
    repairDescription: String(data.repairDescription ?? ''),
    technicianNotes: String(data.technicianNotes ?? ''),
    customerConfirmed: Boolean(data.customerConfirmed),
    customerConfirmedAt: (data.customerConfirmedAt as string | null) ?? null,
    varianceNote: String(data.varianceNote ?? ''),
    isWarranty: Boolean(data.isWarranty),
    linkedRecordUuid: (data.linkedRecordUuid as string | null) ?? null,
    warrantyDays: (data.warrantyDays as number | null) ?? null,
    warrantyNote: String(data.warrantyNote ?? ''),
    lineItems: Array.isArray(data.lineItems) ? (data.lineItems as ServiceRecord['lineItems']) : [],
    listPicks: Array.isArray(data.listPicks) ? (data.listPicks as ServiceRecord['listPicks']) : [],
    notes: Array.isArray(data.notes) ? (data.notes as ServiceRecord['notes']) : [],
    driveFolderId: (data.driveFolderId as string | null) ?? null,
    searchText: String(data.searchText ?? ''),
    syncState: 'SYNCED',
    createdAt,
    updatedAt,
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toPaymentPayload(p: PaymentEntry, ownerUid: string) {
  const nowIso = new Date().toISOString();
  const rawAmt = safeNum(p.amount, 1);
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(p.uuid),
    recordUuid: sanitizeFirestoreId(p.recordUuid),
    type: p.type === 'REFUND' ? 'REFUND' : 'PAYMENT',
    amount: rawAmt > 0 ? rawAmt : 1,
    method: ['CASH', 'TRANSFER', 'WALLET', 'CARD', 'OTHER'].includes(p.method) ? p.method : 'CASH',
    reference: truncateStr(p.reference, 120),
    paidAt: truncateReqStr(p.paidAt, 64, nowIso),
    paidLocalDate: safeInt(p.paidLocalDate, 0),
    receivedByStaffUuid: optStr(p.receivedByStaffUuid, 128),
    receivedByName: truncateStr(p.receivedByName, 120),
    note: truncateStr(p.note, 500),
    voidedAt: optStr(p.voidedAt, 64),
    voidReason: optStr(p.voidReason, 500),
    handoverUuid: optStr(p.handoverUuid, 128),
    revision: Math.max(1, safeInt(p.revision, 1)),
    clientCreatedAt: truncateReqStr(p.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(p.updatedAt, 64, nowIso),
    deletedAt: optStr(p.deletedAt, 64),
  };
}

export function fromPaymentDoc(data: Record<string, unknown>): PaymentEntry {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    recordUuid: String(data.recordUuid),
    type: (data.type as PaymentEntry['type']) ?? 'PAYMENT',
    amount: Number(data.amount ?? 0),
    method: (data.method as PaymentEntry['method']) ?? 'CASH',
    reference: String(data.reference ?? ''),
    paidAt: String(data.paidAt ?? nowIso),
    paidLocalDate: Number(data.paidLocalDate ?? 0),
    receivedByStaffUuid: (data.receivedByStaffUuid as string | null) ?? null,
    receivedByName: String(data.receivedByName ?? ''),
    note: String(data.note ?? ''),
    voidedAt: (data.voidedAt as string | null) ?? null,
    voidReason: (data.voidReason as string | null) ?? null,
    handoverUuid: (data.handoverUuid as string | null) ?? null,
    createdAt: toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso),
    updatedAt: toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso),
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toExpensePayload(e: Expense, ownerUid: string) {
  const nowIso = new Date().toISOString();
  const seq = Math.max(0, safeInt(e.seq, 0));
  const rawAmt = safeNum(e.amount, 1);
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(e.uuid),
    seq,
    expenseNo: truncateReqStr(e.expenseNo, 32, `EXP-${String(seq).padStart(4, '0')}`),
    draftUuid: optStr(e.draftUuid, 128),
    amount: rawAmt > 0 ? rawAmt : 1,
    expenseLocalDate: safeInt(e.expenseLocalDate, 0),
    expenseAt: truncateReqStr(e.expenseAt, 64, nowIso),
    category: truncateReqStr(e.category, 160, 'أخرى'),
    categorySourceListUuid: optStr(e.categorySourceListUuid, 128),
    categorySourceItemUuid: optStr(e.categorySourceItemUuid, 128),
    categorySourceListName: optStr(e.categorySourceListName, 160),
    categoryAttributesSnapshotJson: truncateStr(e.categoryAttributesSnapshotJson || '{}', 2000),
    payee: truncateStr(e.payee, 160),
    payeeStaffUuid: optStr(e.payeeStaffUuid, 128),
    note: truncateStr(e.note, 1000),
    reference: truncateStr(e.reference, 120),
    paidByKind: ['STAFF', 'MANAGER', 'OWNER', 'THIRD_PARTY'].includes(e.paidByKind) ? e.paidByKind : 'OWNER',
    paidByStaffUuid: optStr(e.paidByStaffUuid, 128),
    paidByName: truncateStr(e.paidByName, 120),
    deductionPolicy: e.deductionPolicy === 'HANDLED_SEPARATELY' ? 'HANDLED_SEPARATELY' : 'OFFER',
    relatedRecordUuid: optStr(e.relatedRecordUuid, 128),
    deleteReason: optStr(e.deleteReason, 500),
    searchText: truncateStr(e.searchText, 3000),
    driveFolderId: optStr(e.driveFolderId, 200),
    revision: Math.max(1, safeInt(e.revision, 1)),
    clientCreatedAt: truncateReqStr(e.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(e.updatedAt, 64, nowIso),
    deletedAt: optStr(e.deletedAt, 64),
  };
}

export function fromExpenseDoc(data: Record<string, unknown>): Expense {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    seq: Number(data.seq ?? 0),
    expenseNo: String(data.expenseNo ?? ''),
    draftUuid: (data.draftUuid as string | null) ?? null,
    amount: Number(data.amount ?? 0),
    expenseLocalDate: Number(data.expenseLocalDate ?? 0),
    expenseAt: String(data.expenseAt ?? nowIso),
    category: String(data.category ?? ''),
    categorySourceListUuid: (data.categorySourceListUuid as string | null) ?? null,
    categorySourceItemUuid: (data.categorySourceItemUuid as string | null) ?? null,
    categorySourceListName: (data.categorySourceListName as string | null) ?? null,
    categoryAttributesSnapshotJson: String(data.categoryAttributesSnapshotJson ?? '{}'),
    payee: String(data.payee ?? ''),
    payeeStaffUuid: (data.payeeStaffUuid as string | null) ?? null,
    note: String(data.note ?? ''),
    reference: String(data.reference ?? ''),
    paidByKind: (data.paidByKind as Expense['paidByKind']) ?? 'OWNER',
    paidByStaffUuid: (data.paidByStaffUuid as string | null) ?? null,
    paidByName: String(data.paidByName ?? ''),
    deductionPolicy: (data.deductionPolicy as Expense['deductionPolicy']) ?? 'OFFER',
    relatedRecordUuid: (data.relatedRecordUuid as string | null) ?? null,
    deleteReason: (data.deleteReason as string | null) ?? null,
    searchText: String(data.searchText ?? ''),
    syncState: 'SYNCED',
    driveFolderId: (data.driveFolderId as string | null) ?? null,
    createdAt: toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso),
    updatedAt: toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso),
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toMediaMetaPayload(m: MediaAttachment, ownerUid: string) {
  const nowIso = new Date().toISOString();
  // CRITICAL: Never send localDataUrl or thumbnailDataUrl blobs to Firestore.
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(m.uuid),
    ownerType: m.ownerType === 'EXPENSE' ? 'EXPENSE' : 'RECORD',
    ownerUuid: optStr(m.ownerUuid, 128),
    draftUuid: optStr(m.draftUuid, 128),
    slot: truncateReqStr(m.slot, 32, 'PHOTO'),
    kind: ['IMAGE', 'VIDEO', 'AUDIO'].includes(m.kind) ? m.kind : 'IMAGE',
    label: truncateStr(m.label, 200),
    originalName: truncateReqStr(m.originalName, 260, 'attachment'),
    mimeType: truncateReqStr(m.mimeType, 120, 'application/octet-stream'),
    originalSize: Math.max(0, safeNum(m.originalSize, 0)),
    processedSize: m.processedSize == null ? null : safeNum(m.processedSize, 0),
    compressionResult: truncateReqStr(m.compressionResult, 40, 'SKIPPED_ALREADY_SMALL'),
    compressionNote: truncateStr(m.compressionNote, 300),
    md5: truncateStr(m.md5, 128),
    sha256: truncateStr(m.sha256, 128),
    durationSec: m.durationSec == null ? null : safeNum(m.durationSec, 0),
    width: m.width == null ? null : safeNum(m.width, 0),
    height: m.height == null ? null : safeNum(m.height, 0),
    status: ['COMPRESSING', 'PENDING', 'UPLOADING', 'UPLOADED', 'FAILED'].includes(m.status) ? m.status : 'PENDING',
    waitReason: optStr(m.waitReason, 64),
    driveFileId: optStr(m.driveFileId, 200),
    bytesUploaded: Math.max(0, safeNum(m.bytesUploaded, 0)),
    attempts: Math.max(0, safeInt(m.attempts, 0)),
    lastError: optStr(m.lastError, 500),
    audioConsentGiven: Boolean(m.audioConsentGiven),
    audioConsentAt: optStr(m.audioConsentAt, 64),
    uploadedAt: optStr(m.uploadedAt, 64),
    revision: Math.max(1, safeInt(m.revision, 1)),
    clientCreatedAt: truncateReqStr(m.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(m.updatedAt, 64, nowIso),
    deletedAt: optStr(m.deletedAt, 64),
  };
}

export function fromMediaMetaDoc(
  data: Record<string, unknown>,
  localExisting?: MediaAttachment
): MediaAttachment {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    ownerType: (data.ownerType as MediaAttachment['ownerType']) ?? 'RECORD',
    ownerUuid: (data.ownerUuid as string | null) ?? null,
    draftUuid: (data.draftUuid as string | null) ?? null,
    slot: (data.slot as MediaAttachment['slot']) ?? 'PHOTO',
    kind: (data.kind as MediaAttachment['kind']) ?? 'IMAGE',
    label: String(data.label ?? ''),
    originalName: String(data.originalName ?? 'attachment'),
    mimeType: String(data.mimeType ?? 'application/octet-stream'),
    originalSize: Number(data.originalSize ?? 0),
    processedSize: (data.processedSize as number | null) ?? null,
    compressionResult: (data.compressionResult as MediaAttachment['compressionResult']) ?? 'SKIPPED_ALREADY_SMALL',
    compressionNote: String(data.compressionNote ?? ''),
    localDataUrl: localExisting?.localDataUrl ?? null,
    thumbnailDataUrl: localExisting?.thumbnailDataUrl ?? null,
    md5: String(data.md5 ?? ''),
    sha256: String(data.sha256 ?? ''),
    durationSec: (data.durationSec as number | null) ?? null,
    width: (data.width as number | null) ?? null,
    height: (data.height as number | null) ?? null,
    status: (data.status as MediaAttachment['status']) ?? 'PENDING',
    waitReason: (data.waitReason as MediaAttachment['waitReason']) ?? null,
    driveFileId: (data.driveFileId as string | null) ?? null,
    bytesUploaded: Number(data.bytesUploaded ?? 0),
    attempts: Number(data.attempts ?? 0),
    lastError: (data.lastError as string | null) ?? null,
    audioConsentGiven: Boolean(data.audioConsentGiven),
    audioConsentAt: (data.audioConsentAt as string | null) ?? null,
    uploadedAt: (data.uploadedAt as string | null) ?? null,
    createdAt: toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso),
    updatedAt: toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso),
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toCustomListPayload(l: CustomList, ownerUid: string) {
  const nowIso = new Date().toISOString();
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(l.uuid),
    name: truncateReqStr(l.name, 160, 'List'),
    role: ['INFO', 'PARTS', 'LABOR', 'MIXED', 'EXPENSES'].includes(l.role) ? l.role : 'INFO',
    sortOrder: safeInt(l.sortOrder, 0),
    revision: Math.max(1, safeInt(l.revision, 1)),
    clientCreatedAt: truncateReqStr(l.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(l.updatedAt, 64, nowIso),
    deletedAt: optStr(l.deletedAt, 64),
  };
}

export function fromCustomListDoc(data: Record<string, unknown>): CustomList {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    name: String(data.name ?? ''),
    role: (data.role as CustomList['role']) ?? 'INFO',
    sortOrder: Number(data.sortOrder ?? 0),
    createdAt: toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso),
    updatedAt: toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso),
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toListFieldPayload(f: ListField, ownerUid: string) {
  const nowIso = new Date().toISOString();
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(f.uuid),
    listUuid: sanitizeFirestoreId(f.listUuid),
    type: ['TEXT', 'NUMBER', 'PRICE', 'DATE', 'SELECT'].includes(f.type) ? f.type : 'TEXT',
    label: truncateReqStr(f.label, 160, 'Field'),
    required: Boolean(f.required),
    options: (f.options ?? []).slice(0, 50).map((o) => truncateStr(o, 120)),
    isPrimaryPrice: Boolean(f.isPrimaryPrice),
    sortOrder: safeInt(f.sortOrder, 0),
    archivedAt: optStr(f.archivedAt, 64),
    revision: Math.max(1, safeInt(f.revision, 1)),
    clientCreatedAt: truncateReqStr(f.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(f.updatedAt, 64, nowIso),
    deletedAt: optStr(f.deletedAt, 64),
  };
}

export function fromListFieldDoc(data: Record<string, unknown>): ListField {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    listUuid: String(data.listUuid),
    type: (data.type as ListField['type']) ?? 'TEXT',
    label: String(data.label ?? ''),
    required: Boolean(data.required),
    options: Array.isArray(data.options) ? data.options.map(String) : [],
    isPrimaryPrice: Boolean(data.isPrimaryPrice),
    sortOrder: Number(data.sortOrder ?? 0),
    archivedAt: (data.archivedAt as string | null) ?? null,
    createdAt: toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso),
    updatedAt: toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso),
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toListItemPayload(it: ListItem, ownerUid: string) {
  const nowIso = new Date().toISOString();
  const safeValues: Record<string, string> = {};
  for (const [k, v] of Object.entries(it.values ?? {}).slice(0, 50)) {
    safeValues[truncateStr(k, 128)] = truncateStr(v, 500);
  }
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(it.uuid),
    listUuid: sanitizeFirestoreId(it.listUuid),
    name: truncateReqStr(it.name, 200, 'Item'),
    sortOrder: safeInt(it.sortOrder, 0),
    values: safeValues,
    revision: Math.max(1, safeInt(it.revision, 1)),
    clientCreatedAt: truncateReqStr(it.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(it.updatedAt, 64, nowIso),
    deletedAt: optStr(it.deletedAt, 64),
  };
}

export function fromListItemDoc(data: Record<string, unknown>): ListItem {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    listUuid: String(data.listUuid),
    name: String(data.name ?? ''),
    sortOrder: Number(data.sortOrder ?? 0),
    values: (data.values && typeof data.values === 'object' ? data.values : {}) as Record<string, string>,
    createdAt: toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso),
    updatedAt: toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso),
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toStaffPayload(s: StaffMember, ownerUid: string) {
  const nowIso = new Date().toISOString();
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(s.uuid),
    name: truncateReqStr(s.name, 120, 'Staff'),
    role: ['OWNER', 'MANAGER', 'STAFF'].includes(s.role) ? s.role : 'STAFF',
    active: Boolean(s.active),
    sortOrder: safeInt(s.sortOrder, 0),
    revision: Math.max(1, safeInt(s.revision, 1)),
    clientCreatedAt: truncateReqStr(s.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(s.updatedAt, 64, nowIso),
    deletedAt: optStr(s.deletedAt, 64),
  };
}

export function fromStaffDoc(data: Record<string, unknown>): StaffMember {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    name: String(data.name ?? ''),
    role: (data.role as StaffMember['role']) ?? 'STAFF',
    active: Boolean(data.active),
    sortOrder: Number(data.sortOrder ?? 0),
    createdAt: toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso),
    updatedAt: toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso),
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toPartnerPayload(p: Partner, ownerUid: string) {
  const nowIso = new Date().toISOString();
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(p.uuid),
    name: truncateReqStr(p.name, 120, 'Partner'),
    percentBp: Math.min(10000, Math.max(0, safeInt(p.percentBp, 0))),
    sortOrder: safeInt(p.sortOrder, 0),
    revision: Math.max(1, safeInt(p.revision, 1)),
    clientCreatedAt: truncateReqStr(p.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(p.updatedAt, 64, nowIso),
    deletedAt: optStr(p.deletedAt, 64),
  };
}

export function fromPartnerDoc(data: Record<string, unknown>): Partner {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    name: String(data.name ?? ''),
    percentBp: Number(data.percentBp ?? 0),
    sortOrder: Number(data.sortOrder ?? 0),
    createdAt: toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso),
    updatedAt: toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso),
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toRecurringTemplatePayload(t: RecurringExpenseTemplate, ownerUid: string) {
  const nowIso = new Date().toISOString();
  const rawAmt = safeNum(t.amount, 1);
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(t.uuid),
    title: truncateReqStr(t.title, 200, 'Expense'),
    amount: rawAmt > 0 ? rawAmt : 1,
    category: truncateReqStr(t.category, 160, 'أخرى'),
    payee: truncateStr(t.payee, 160),
    paidByKind: ['STAFF', 'MANAGER', 'OWNER', 'THIRD_PARTY'].includes(t.paidByKind) ? t.paidByKind : 'OWNER',
    paidByStaffUuid: optStr(t.paidByStaffUuid, 128),
    paidByName: truncateStr(t.paidByName, 120),
    deductionPolicy: t.deductionPolicy === 'HANDLED_SEPARATELY' ? 'HANDLED_SEPARATELY' : 'OFFER',
    dayOfMonth: Math.min(28, Math.max(1, safeInt(t.dayOfMonth, 1))),
    lastPostedYearMonth: optStr(t.lastPostedYearMonth, 16),
    revision: Math.max(1, safeInt(t.revision, 1)),
    clientCreatedAt: truncateReqStr(t.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(t.updatedAt, 64, nowIso),
    deletedAt: optStr(t.deletedAt, 64),
  };
}

export function fromRecurringTemplateDoc(data: Record<string, unknown>): RecurringExpenseTemplate {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    title: String(data.title ?? ''),
    amount: Number(data.amount ?? 0),
    category: String(data.category ?? ''),
    payee: String(data.payee ?? ''),
    paidByKind: (data.paidByKind as RecurringExpenseTemplate['paidByKind']) ?? 'OWNER',
    paidByStaffUuid: (data.paidByStaffUuid as string | null) ?? null,
    paidByName: String(data.paidByName ?? ''),
    deductionPolicy: (data.deductionPolicy as RecurringExpenseTemplate['deductionPolicy']) ?? 'OFFER',
    dayOfMonth: Number(data.dayOfMonth ?? 1),
    lastPostedYearMonth: (data.lastPostedYearMonth as string | null) ?? null,
    createdAt: toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso),
    updatedAt: toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso),
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toDistributionPayload(d: Distribution, ownerUid: string) {
  const nowIso = new Date().toISOString();
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(d.uuid),
    confirmedAt: truncateReqStr(d.confirmedAt, 64, nowIso),
    startLocalDate: safeInt(d.startLocalDate, 0),
    endLocalDate: safeInt(d.endLocalDate, 0),
    expenseMode: d.expenseMode === 'NOT_DEDUCTED' ? 'NOT_DEDUCTED' : 'DEDUCTED',
    grossIncluded: safeNum(d.grossIncluded, 0),
    expensesDeducted: safeNum(d.expensesDeducted, 0),
    netBase: safeNum(d.netBase, 0),
    isManualOverride: Boolean(d.isManualOverride),
    overrideNote: truncateStr(d.overrideNote, 500),
    statementAr: truncateStr(d.statementAr, 2000),
    statementEn: truncateStr(d.statementEn, 2000),
    partnerLines: sanitizeMapList(d.partnerLines, 20),
    paymentAllocations: sanitizeMapList(d.paymentAllocations, 500),
    expenseAllocations: sanitizeMapList(d.expenseAllocations, 500),
    status: d.status === 'VOIDED' ? 'VOIDED' : 'ACTIVE',
    voidedAt: optStr(d.voidedAt, 64),
    voidReason: optStr(d.voidReason, 500),
    adjustedDeltaNote: optStr(d.adjustedDeltaNote, 500),
    adjustedDeltaAmount: safeNum(d.adjustedDeltaAmount, 0),
    revision: Math.max(1, safeInt(d.revision, 1)),
    clientCreatedAt: truncateReqStr(d.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(d.updatedAt, 64, nowIso),
    deletedAt: optStr(d.deletedAt, 64),
  };
}

export function fromDistributionDoc(data: Record<string, unknown>): Distribution {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    confirmedAt: String(data.confirmedAt ?? nowIso),
    startLocalDate: Number(data.startLocalDate ?? 0),
    endLocalDate: Number(data.endLocalDate ?? 0),
    expenseMode: (data.expenseMode as Distribution['expenseMode']) ?? 'DEDUCTED',
    grossIncluded: Number(data.grossIncluded ?? 0),
    expensesDeducted: Number(data.expensesDeducted ?? 0),
    netBase: Number(data.netBase ?? 0),
    isManualOverride: Boolean(data.isManualOverride),
    overrideNote: String(data.overrideNote ?? ''),
    statementAr: String(data.statementAr ?? ''),
    statementEn: String(data.statementEn ?? ''),
    partnerLines: Array.isArray(data.partnerLines) ? (data.partnerLines as Distribution['partnerLines']) : [],
    paymentAllocations: Array.isArray(data.paymentAllocations)
      ? (data.paymentAllocations as Distribution['paymentAllocations'])
      : [],
    expenseAllocations: Array.isArray(data.expenseAllocations)
      ? (data.expenseAllocations as Distribution['expenseAllocations'])
      : [],
    status: (data.status as Distribution['status']) ?? 'ACTIVE',
    voidedAt: (data.voidedAt as string | null) ?? null,
    voidReason: (data.voidReason as string | null) ?? null,
    adjustedDeltaNote: (data.adjustedDeltaNote as string | null) ?? null,
    adjustedDeltaAmount: Number(data.adjustedDeltaAmount ?? 0),
    createdAt: toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso),
    updatedAt: toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso),
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toHandoverPayload(h: Handover, ownerUid: string) {
  const nowIso = new Date().toISOString();
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(h.uuid),
    collectorKey: truncateReqStr(h.collectorKey, 128, 'owner'),
    collectorName: truncateReqStr(h.collectorName, 120, 'Owner'),
    startLocalDate: safeInt(h.startLocalDate, 0),
    endLocalDate: safeInt(h.endLocalDate, 0),
    amount: safeNum(h.amount, 0),
    paymentUuids: (h.paymentUuids ?? []).slice(0, 500).map(sanitizeFirestoreId),
    note: truncateStr(h.note, 500),
    revertedAt: optStr(h.revertedAt, 64),
    revision: Math.max(1, safeInt(h.revision, 1)),
    clientCreatedAt: truncateReqStr(h.createdAt, 64, nowIso),
    clientUpdatedAt: truncateReqStr(h.updatedAt, 64, nowIso),
    deletedAt: optStr(h.deletedAt, 64),
  };
}

export function fromHandoverDoc(data: Record<string, unknown>): Handover {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    collectorKey: String(data.collectorKey ?? ''),
    collectorName: String(data.collectorName ?? ''),
    startLocalDate: Number(data.startLocalDate ?? 0),
    endLocalDate: Number(data.endLocalDate ?? 0),
    amount: Number(data.amount ?? 0),
    paymentUuids: Array.isArray(data.paymentUuids) ? data.paymentUuids.map(String) : [],
    note: String(data.note ?? ''),
    revertedAt: (data.revertedAt as string | null) ?? null,
    createdAt: toIsoOrNow(data.clientCreatedAt ?? data.createdAt, nowIso),
    updatedAt: toIsoOrNow(data.clientUpdatedAt ?? data.updatedAt, nowIso),
    revision: Number(data.revision ?? 1),
    deletedAt: (data.deletedAt as string | null) ?? null,
  };
}

export function toAuditEventPayload(a: AuditEvent, ownerUid: string) {
  const nowIso = new Date().toISOString();
  return {
    ownerUid: sanitizeFirestoreId(ownerUid),
    uuid: sanitizeFirestoreId(a.uuid),
    timestamp: truncateReqStr(a.timestamp, 64, nowIso),
    actingStaffUuid: optStr(a.actingStaffUuid, 128),
    actingStaffName: truncateReqStr(a.actingStaffName, 120, 'Owner'),
    subjectType: truncateReqStr(a.subjectType, 32, 'SETTINGS'),
    subjectUuid: truncateReqStr(a.subjectUuid, 128, 'unknown'),
    type: truncateReqStr(a.type, 64, 'CREATED'),
    detailsJson: truncateStr(a.detailsJson || '{}', 2000),
  };
}

export function fromAuditEventDoc(data: Record<string, unknown>): AuditEvent {
  const nowIso = new Date().toISOString();
  return {
    uuid: String(data.uuid),
    timestamp: String(data.timestamp ?? nowIso),
    actingStaffUuid: (data.actingStaffUuid as string | null) ?? null,
    actingStaffName: String(data.actingStaffName ?? 'Owner'),
    subjectType: (data.subjectType as AuditEvent['subjectType']) ?? 'SETTINGS',
    subjectUuid: String(data.subjectUuid ?? ''),
    type: (data.type as AuditEvent['type']) ?? 'CREATED',
    detailsJson: String(data.detailsJson ?? '{}'),
  };
}

function isNewerEntity(
  candidate: { revision: number; updatedAt: string },
  current: { revision: number; updatedAt: string }
): boolean {
  if (candidate.revision !== current.revision) {
    return candidate.revision > current.revision;
  }
  return candidate.updatedAt > current.updatedAt;
}

export function mergeEntityByUuid<
  T extends { uuid: string; revision: number; updatedAt: string },
>(localItems: T[], cloudItems: T[], pendingLocalUuids?: Set<string>): T[] {
  const map = new Map<string, T>();
  for (const item of localItems) {
    map.set(item.uuid, item);
  }
  for (const cloud of cloudItems) {
    const local = map.get(cloud.uuid);
    if (!local) {
      map.set(cloud.uuid, cloud);
      continue;
    }
    if (pendingLocalUuids?.has(cloud.uuid)) {
      if (isNewerEntity(cloud, local)) {
        map.set(cloud.uuid, cloud);
      }
      continue;
    }
    if (isNewerEntity(cloud, local) || cloud.updatedAt === local.updatedAt) {
      map.set(cloud.uuid, cloud);
    }
  }
  return Array.from(map.values());
}

export function mergeMediaMetaWithLocalBlobs(
  localMedia: MediaAttachment[],
  cloudMedia: MediaAttachment[],
  pendingLocalUuids?: Set<string>
): MediaAttachment[] {
  const map = new Map<string, MediaAttachment>();
  for (const m of localMedia) {
    map.set(m.uuid, m);
  }
  for (const cloud of cloudMedia) {
    const local = map.get(cloud.uuid);
    if (!local) {
      map.set(cloud.uuid, cloud);
      continue;
    }
    const useCloud = pendingLocalUuids?.has(cloud.uuid)
      ? isNewerEntity(cloud, local)
      : isNewerEntity(cloud, local) || cloud.updatedAt === local.updatedAt;
    const base = useCloud ? cloud : local;
    map.set(cloud.uuid, {
      ...base,
      localDataUrl: local.localDataUrl ?? cloud.localDataUrl ?? null,
      thumbnailDataUrl: local.thumbnailDataUrl ?? cloud.thumbnailDataUrl ?? null,
    });
  }
  return Array.from(map.values());
}

export function isDefaultSeedState(state: AppDatabaseState): boolean {
  if (state.settings.wizardCompleted) return false;
  if (state.counters.lastIssuedSeq > 4 || state.counters.lastIssuedExpenseSeq > 2) return false;
  if (state.distributions.length > 0 || state.handovers.length > 0 || state.media.length > 0) {
    return false;
  }
  const hasNonSeedRecord = state.records.some(
    (r) => !r.uuid.startsWith('rec-seed-') || r.revision > 1 || r.deletedAt !== null
  );
  const hasNonSeedExpense = state.expenses.some(
    (e) => !e.uuid.startsWith('exp-seed-') || e.revision > 1 || e.deletedAt !== null
  );
  return !hasNonSeedRecord && !hasNonSeedExpense;
}

export function stripSeedCollections(state: AppDatabaseState): AppDatabaseState {
  return {
    ...state,
    counters: {
      ...state.counters,
      lastIssuedSeq: 0,
      lastIssuedExpenseSeq: 0,
    },
    records: [],
    payments: [],
    expenses: [],
    customLists: [],
    listFields: [],
    listItems: [],
    staff: [],
    partners: [],
    recurringTemplates: [],
    auditEvents: [],
  };
}

export function hasCloudSubcollectionItems(slice: CloudShopSnapshot): boolean {
  return Boolean(
    (slice.records && slice.records.length > 0) ||
      (slice.payments && slice.payments.length > 0) ||
      (slice.expenses && slice.expenses.length > 0) ||
      (slice.media && slice.media.length > 0) ||
      (slice.customLists && slice.customLists.length > 0) ||
      (slice.listFields && slice.listFields.length > 0) ||
      (slice.listItems && slice.listItems.length > 0) ||
      (slice.staff && slice.staff.length > 0) ||
      (slice.partners && slice.partners.length > 0) ||
      (slice.recurringTemplates && slice.recurringTemplates.length > 0) ||
      (slice.distributions && slice.distributions.length > 0) ||
      (slice.handovers && slice.handovers.length > 0) ||
      (slice.auditEvents && slice.auditEvents.length > 0)
  );
}

export function hasKnownCloudSubcollectionDocs(docKeys: Iterable<string>): boolean {
  for (const key of docKeys) {
    if (key !== 'shop:root') return true;
  }
  return false;
}

export function mergeCloudSnapshotIntoState(
  localState: AppDatabaseState,
  cloud: CloudShopSnapshot,
  options: { isInitialCloudLoad: boolean }
): AppDatabaseState {
  const baseState =
    options.isInitialCloudLoad && isDefaultSeedState(localState)
      ? stripSeedCollections(localState)
      : localState;
  const dropSeed = baseState !== localState;

  const localRecords = baseState.records;
  const localPayments = baseState.payments;
  const localExpenses = baseState.expenses;
  const localMedia = baseState.media;
  const localLists = baseState.customLists;
  const localFields = baseState.listFields;
  const localItems = baseState.listItems;
  const localStaff = baseState.staff;
  const localPartners = baseState.partners;
  const localTemplates = baseState.recurringTemplates;
  const localAudit = baseState.auditEvents;

  const records = cloud.records
    ? mergeEntityByUuid(localRecords, cloud.records).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : localState.records;

  const payments = cloud.payments
    ? mergeEntityByUuid(localPayments, cloud.payments).sort((a, b) => b.paidAt.localeCompare(a.paidAt))
    : localState.payments;

  const expenses = cloud.expenses
    ? mergeEntityByUuid(localExpenses, cloud.expenses).sort((a, b) => b.expenseAt.localeCompare(a.expenseAt))
    : localState.expenses;

  const media = cloud.media
    ? mergeMediaMetaWithLocalBlobs(localMedia, cloud.media)
    : localState.media;

  const customLists = cloud.customLists
    ? mergeEntityByUuid(localLists, cloud.customLists).sort((a, b) => a.sortOrder - b.sortOrder)
    : localState.customLists;

  const listFields = cloud.listFields
    ? mergeEntityByUuid(localFields, cloud.listFields).sort((a, b) => a.sortOrder - b.sortOrder)
    : localState.listFields;

  const listItems = cloud.listItems
    ? mergeEntityByUuid(localItems, cloud.listItems).sort((a, b) => a.sortOrder - b.sortOrder)
    : localState.listItems;

  const staff = cloud.staff
    ? mergeEntityByUuid(localStaff, cloud.staff).sort((a, b) => a.sortOrder - b.sortOrder)
    : localState.staff;

  const partners = cloud.partners
    ? mergeEntityByUuid(localPartners, cloud.partners).sort((a, b) => a.sortOrder - b.sortOrder)
    : localState.partners;

  const recurringTemplates = cloud.recurringTemplates
    ? mergeEntityByUuid(localTemplates, cloud.recurringTemplates)
    : localState.recurringTemplates;

  const distributions = cloud.distributions
    ? mergeEntityByUuid(localState.distributions, cloud.distributions).sort((a, b) =>
        b.confirmedAt.localeCompare(a.confirmedAt)
      )
    : localState.distributions;

  const handovers = cloud.handovers
    ? mergeEntityByUuid(localState.handovers, cloud.handovers).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      )
    : localState.handovers;

  let auditEvents = localAudit;
  if (cloud.auditEvents) {
    const audMap = new Map<string, AuditEvent>();
    for (const ev of localAudit) audMap.set(ev.uuid, ev);
    for (const ev of cloud.auditEvents) audMap.set(ev.uuid, ev);
    auditEvents = Array.from(audMap.values()).sort((a, b) =>
      b.timestamp.localeCompare(a.timestamp)
    );
  }

  const maxRecSeq = records.reduce((m, r) => Math.max(m, r.seq || 0), 0);
  const maxExpSeq = expenses.reduce((m, e) => Math.max(m, e.seq || 0), 0);

  const nowSyncIso = new Date().toISOString();
  const maxSyncTimestamp = (...vals: Array<string | null | undefined>): string | null => {
    let best: string | null = null;
    for (const v of vals) {
      if (v && (!best || v > best)) best = v;
    }
    return best;
  };

  const nextSettings = cloud.shopRoot
    ? {
        ...fromShopSettingsPayload(
          toShopSettingsPayload(cloud.shopRoot.settings),
          localState.settings
        ),
        firebaseLastSyncAt: nowSyncIso,
        driveLastSyncAt: localState.settings.driveLastSyncAt ?? null,
        lastSyncAt: maxSyncTimestamp(
          nowSyncIso,
          localState.settings.driveLastSyncAt,
          localState.settings.lastSyncAt
        ),
      }
    : localState.settings;

  const nextCounters = {
    ...localState.counters,
    lastIssuedSeq: Math.max(
      dropSeed ? 0 : localState.counters.lastIssuedSeq,
      cloud.shopRoot?.lastIssuedSeq ?? 0,
      maxRecSeq
    ),
    lastIssuedExpenseSeq: Math.max(
      dropSeed ? 0 : localState.counters.lastIssuedExpenseSeq,
      cloud.shopRoot?.lastIssuedExpenseSeq ?? 0,
      maxExpSeq
    ),
    driveRootId: cloud.shopRoot?.driveRootId ?? localState.counters.driveRootId,
    ownerPermissionId: cloud.shopRoot?.ownerPermissionId ?? localState.counters.ownerPermissionId,
  };

  return {
    ...localState,
    counters: nextCounters,
    settings: nextSettings,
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
  };
}

export interface StateDiffResult {
  rootChanged: boolean;
  records: ServiceRecord[];
  payments: PaymentEntry[];
  expenses: Expense[];
  media: MediaAttachment[];
  customLists: CustomList[];
  listFields: ListField[];
  listItems: ListItem[];
  staff: StaffMember[];
  partners: Partner[];
  recurringTemplates: RecurringExpenseTemplate[];
  distributions: Distribution[];
  handovers: Handover[];
  auditEvents: AuditEvent[];
}

function diffByUuid<T extends { uuid: string }>(
  prevList: T[] | undefined,
  nextList: T[],
  fingerprint: (item: T) => string
): T[] {
  if (!prevList) return nextList;
  const prevMap = new Map<string, string>();
  for (const item of prevList) {
    prevMap.set(item.uuid, fingerprint(item));
  }
  const changed: T[] = [];
  for (const item of nextList) {
    const prevFp = prevMap.get(item.uuid);
    if (prevFp === undefined || prevFp !== fingerprint(item)) {
      changed.push(item);
    }
  }
  return changed;
}

export function computeStateChangesToSync(
  prevState: AppDatabaseState | null,
  nextState: AppDatabaseState
): StateDiffResult {
  const rootChanged =
    !prevState ||
    prevState.counters.lastIssuedSeq !== nextState.counters.lastIssuedSeq ||
    prevState.counters.lastIssuedExpenseSeq !== nextState.counters.lastIssuedExpenseSeq ||
    prevState.counters.driveRootId !== nextState.counters.driveRootId ||
    prevState.counters.ownerPermissionId !== nextState.counters.ownerPermissionId ||
    canonicalStringify(toShopSettingsPayload(prevState.settings)) !==
      canonicalStringify(toShopSettingsPayload(nextState.settings));

  const recordFp = (r: ServiceRecord) => canonicalStringify({ ...r, syncState: 'IGNORED' });
  const expenseFp = (e: Expense) => canonicalStringify({ ...e, syncState: 'IGNORED' });
  const mediaFp = (m: MediaAttachment) =>
    canonicalStringify({ ...m, localDataUrl: null, thumbnailDataUrl: null });
  const genericFp = (x: unknown) => canonicalStringify(x);

  const prevAudUuids = new Set((prevState?.auditEvents ?? []).map((a) => a.uuid));
  const auditEvents = nextState.auditEvents
    .filter((a) => !prevAudUuids.has(a.uuid))
    .slice(0, 50);

  return {
    rootChanged,
    records: diffByUuid(prevState?.records, nextState.records, recordFp),
    payments: diffByUuid(prevState?.payments, nextState.payments, genericFp),
    expenses: diffByUuid(prevState?.expenses, nextState.expenses, expenseFp),
    media: diffByUuid(prevState?.media, nextState.media, mediaFp),
    customLists: diffByUuid(prevState?.customLists, nextState.customLists, genericFp),
    listFields: diffByUuid(prevState?.listFields, nextState.listFields, genericFp),
    listItems: diffByUuid(prevState?.listItems, nextState.listItems, genericFp),
    staff: diffByUuid(prevState?.staff, nextState.staff, genericFp),
    partners: diffByUuid(prevState?.partners, nextState.partners, genericFp),
    recurringTemplates: diffByUuid(
      prevState?.recurringTemplates,
      nextState.recurringTemplates,
      genericFp
    ),
    distributions: diffByUuid(prevState?.distributions, nextState.distributions, genericFp),
    handovers: diffByUuid(prevState?.handovers, nextState.handovers, genericFp),
    auditEvents,
  };
}

/**
 * Builds a complete local AppDatabaseState directly from a CloudShopSnapshot
 * WITHOUT keeping stale local deletions or extra local-only edits.
 * Preserves local media binary/thumbnail blobs where UUIDs match so cached media are not lost.
 */
export function buildAppStateFromCloudSnapshot(
  cloud: CloudShopSnapshot,
  baseLocalState: AppDatabaseState
): AppDatabaseState {
  const localMediaByUuid = new Map<string, MediaAttachment>();
  for (const m of baseLocalState.media) {
    localMediaByUuid.set(m.uuid, m);
  }

  const records = [...(cloud.records ?? [])]
    .map((r) => ({ ...r, syncState: 'SYNCED' as const }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const payments = [...(cloud.payments ?? [])].sort((a, b) =>
    b.paidAt.localeCompare(a.paidAt)
  );

  const expenses = [...(cloud.expenses ?? [])]
    .map((e) => ({ ...e, syncState: 'SYNCED' as const }))
    .sort((a, b) => b.expenseAt.localeCompare(a.expenseAt));

  const media = [...(cloud.media ?? [])].map((m) => {
    const localMatch = localMediaByUuid.get(m.uuid);
    return {
      ...m,
      localDataUrl: localMatch?.localDataUrl ?? m.localDataUrl ?? null,
      thumbnailDataUrl: localMatch?.thumbnailDataUrl ?? m.thumbnailDataUrl ?? null,
    };
  });

  const customLists = [...(cloud.customLists ?? [])].sort(
    (a, b) => a.sortOrder - b.sortOrder
  );
  const listFields = [...(cloud.listFields ?? [])].sort(
    (a, b) => a.sortOrder - b.sortOrder
  );
  const listItems = [...(cloud.listItems ?? [])].sort(
    (a, b) => a.sortOrder - b.sortOrder
  );
  const staff = [...(cloud.staff ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const partners = [...(cloud.partners ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const recurringTemplates = [...(cloud.recurringTemplates ?? [])];
  const distributions = [...(cloud.distributions ?? [])].sort((a, b) =>
    b.confirmedAt.localeCompare(a.confirmedAt)
  );
  const handovers = [...(cloud.handovers ?? [])].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  const auditEvents = [...(cloud.auditEvents ?? [])].sort((a, b) =>
    b.timestamp.localeCompare(a.timestamp)
  );

  const maxRecSeq = records.reduce((m, r) => Math.max(m, r.seq || 0), 0);
  const maxExpSeq = expenses.reduce((m, e) => Math.max(m, e.seq || 0), 0);

  const nowSyncIso = new Date().toISOString();
  const baseDriveSync = baseLocalState.settings.driveLastSyncAt ?? null;
  const maxLastSync =
    baseDriveSync && baseDriveSync > nowSyncIso ? baseDriveSync : nowSyncIso;

  const nextSettings = cloud.shopRoot
    ? {
        ...fromShopSettingsPayload(
          toShopSettingsPayload(cloud.shopRoot.settings),
          baseLocalState.settings
        ),
        wizardCompleted: true,
        firebaseLastSyncAt: nowSyncIso,
        driveLastSyncAt: baseDriveSync,
        lastSyncAt: maxLastSync,
      }
    : {
        ...baseLocalState.settings,
        firebaseLastSyncAt: nowSyncIso,
        lastSyncAt: maxLastSync,
      };

  return {
    ...baseLocalState,
    counters: {
      ...baseLocalState.counters,
      lastIssuedSeq: Math.max(cloud.shopRoot?.lastIssuedSeq ?? 0, maxRecSeq),
      lastIssuedExpenseSeq: Math.max(cloud.shopRoot?.lastIssuedExpenseSeq ?? 0, maxExpSeq),
      driveRootId: cloud.shopRoot?.driveRootId ?? baseLocalState.counters.driveRootId,
      ownerPermissionId:
        cloud.shopRoot?.ownerPermissionId ?? baseLocalState.counters.ownerPermissionId,
    },
    settings: nextSettings,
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
    outbox: [],
  };
}

export interface CloudReconcilePlan {
  /** Authoritative local state with revision bumps where local items differ from cloud. */
  nextLocalState: AppDatabaseState;
  /** Target state containing all reconciled docs + soft-deleted tombstones for extra cloud items. */
  targetCloudState: AppDatabaseState;
  /** Cloud baseline state formatted as AppDatabaseState so computeStateChangesToSync diffs accurately. */
  cloudBaselineState: AppDatabaseState | null;
  uploadOrUpdateCount: number;
  markDeletedOnCloudCount: number;
}

function reconcileCollection<
  T extends { uuid: string; revision: number; updatedAt: string; deletedAt: string | null },
>(
  localItems: T[],
  cloudItems: T[],
  fingerprint: (item: T) => string,
  nowIso: string
): {
  nextLocal: T[];
  targetCloud: T[];
  uploadedOrUpdated: number;
  markedDeleted: number;
} {
  const cloudByUuid = new Map<string, T>();
  for (const c of cloudItems) cloudByUuid.set(c.uuid, c);
  const localUuids = new Set<string>();

  const nextLocal: T[] = [];
  const targetCloud: T[] = [];
  let uploadedOrUpdated = 0;
  let markedDeleted = 0;

  for (const item of localItems) {
    localUuids.add(item.uuid);
    const cloud = cloudByUuid.get(item.uuid);
    if (!cloud) {
      nextLocal.push(item);
      targetCloud.push(item);
      uploadedOrUpdated++;
      continue;
    }
    const localFp = fingerprint(item);
    const cloudFp = fingerprint(cloud);
    if (localFp !== cloudFp) {
      const bumped: T = {
        ...item,
        revision: Math.max(item.revision, cloud.revision + 1),
        updatedAt: item.updatedAt > nowIso ? item.updatedAt : nowIso,
      };
      nextLocal.push(bumped);
      targetCloud.push(bumped);
      uploadedOrUpdated++;
    } else {
      nextLocal.push(item);
      targetCloud.push(item);
    }
  }

  // Reconcile extra active items present on cloud but missing from local state
  for (const cloud of cloudItems) {
    if (localUuids.has(cloud.uuid)) continue;
    if (cloud.deletedAt === null) {
      const tombstone: T = {
        ...cloud,
        deletedAt: nowIso,
        updatedAt: nowIso,
        revision: cloud.revision + 1,
      };
      targetCloud.push(tombstone);
      markedDeleted++;
    } else {
      targetCloud.push(cloud);
    }
  }

  return { nextLocal, targetCloud, uploadedOrUpdated, markedDeleted };
}

/**
 * Plans a full reconciliation that transfers the current local app state to the cloud
 * and aligns any missing or extra items on the cloud (using soft-delete tombstones for extra docs).
 */
export function planCloudReconcileState(
  localState: AppDatabaseState,
  cloud: CloudShopSnapshot,
  cloudExists: boolean,
  nowIso: string = new Date().toISOString()
): CloudReconcilePlan {
  if (!cloudExists) {
    const count =
      localState.records.length +
      localState.payments.length +
      localState.expenses.length +
      localState.media.length +
      localState.customLists.length +
      localState.listFields.length +
      localState.listItems.length +
      localState.staff.length +
      localState.partners.length +
      localState.recurringTemplates.length +
      localState.distributions.length +
      localState.handovers.length;
    return {
      nextLocalState: localState,
      targetCloudState: localState,
      cloudBaselineState: null,
      uploadOrUpdateCount: count,
      markDeletedOnCloudCount: 0,
    };
  }

  const cloudBaselineState = buildAppStateFromCloudSnapshot(cloud, localState);

  const ignoreFieldsFp = <T extends Record<string, unknown>>(item: T, ignore: string[]) => {
    const copy: Record<string, unknown> = { ...item };
    for (const k of ignore) delete copy[k];
    return canonicalStringify(copy);
  };

  const recRes = reconcileCollection(
    localState.records,
    cloud.records ?? [],
    (r) => ignoreFieldsFp(r as unknown as Record<string, unknown>, ['syncState', 'revision', 'updatedAt']),
    nowIso
  );
  const payRes = reconcileCollection(
    localState.payments,
    cloud.payments ?? [],
    (p) => ignoreFieldsFp(p as unknown as Record<string, unknown>, ['revision', 'updatedAt']),
    nowIso
  );
  const expRes = reconcileCollection(
    localState.expenses,
    cloud.expenses ?? [],
    (e) => ignoreFieldsFp(e as unknown as Record<string, unknown>, ['syncState', 'revision', 'updatedAt']),
    nowIso
  );
  const medRes = reconcileCollection(
    localState.media,
    cloud.media ?? [],
    (m) =>
      ignoreFieldsFp(m as unknown as Record<string, unknown>, [
        'localDataUrl',
        'thumbnailDataUrl',
        'revision',
        'updatedAt',
      ]),
    nowIso
  );
  const listRes = reconcileCollection(
    localState.customLists,
    cloud.customLists ?? [],
    (l) => ignoreFieldsFp(l as unknown as Record<string, unknown>, ['revision', 'updatedAt']),
    nowIso
  );
  const fldRes = reconcileCollection(
    localState.listFields,
    cloud.listFields ?? [],
    (f) => ignoreFieldsFp(f as unknown as Record<string, unknown>, ['revision', 'updatedAt']),
    nowIso
  );
  const itemRes = reconcileCollection(
    localState.listItems,
    cloud.listItems ?? [],
    (it) => ignoreFieldsFp(it as unknown as Record<string, unknown>, ['revision', 'updatedAt']),
    nowIso
  );
  const staffRes = reconcileCollection(
    localState.staff,
    cloud.staff ?? [],
    (s) => ignoreFieldsFp(s as unknown as Record<string, unknown>, ['revision', 'updatedAt']),
    nowIso
  );
  const partnerRes = reconcileCollection(
    localState.partners,
    cloud.partners ?? [],
    (p) => ignoreFieldsFp(p as unknown as Record<string, unknown>, ['revision', 'updatedAt']),
    nowIso
  );
  const tplRes = reconcileCollection(
    localState.recurringTemplates,
    cloud.recurringTemplates ?? [],
    (t) => ignoreFieldsFp(t as unknown as Record<string, unknown>, ['revision', 'updatedAt']),
    nowIso
  );

  // Immutable financial history (distributions & handovers) only add/update local items, never discard cloud history
  const distMerged = mergeEntityByUuid(cloud.distributions ?? [], localState.distributions);
  const handoverMerged = mergeEntityByUuid(cloud.handovers ?? [], localState.handovers);

  const cloudDistSet = new Set((cloud.distributions ?? []).map((d) => d.uuid));
  const cloudHandSet = new Set((cloud.handovers ?? []).map((h) => h.uuid));
  const extraDistCount = localState.distributions.filter((d) => !cloudDistSet.has(d.uuid)).length;
  const extraHandCount = localState.handovers.filter((h) => !cloudHandSet.has(h.uuid)).length;

  const uploadOrUpdateCount =
    recRes.uploadedOrUpdated +
    payRes.uploadedOrUpdated +
    expRes.uploadedOrUpdated +
    medRes.uploadedOrUpdated +
    listRes.uploadedOrUpdated +
    fldRes.uploadedOrUpdated +
    itemRes.uploadedOrUpdated +
    staffRes.uploadedOrUpdated +
    partnerRes.uploadedOrUpdated +
    tplRes.uploadedOrUpdated +
    extraDistCount +
    extraHandCount;

  const markDeletedOnCloudCount =
    recRes.markedDeleted +
    payRes.markedDeleted +
    expRes.markedDeleted +
    medRes.markedDeleted +
    listRes.markedDeleted +
    fldRes.markedDeleted +
    itemRes.markedDeleted +
    staffRes.markedDeleted +
    partnerRes.markedDeleted +
    tplRes.markedDeleted;

  const nextLocalState: AppDatabaseState = {
    ...localState,
    records: recRes.nextLocal,
    payments: payRes.nextLocal,
    expenses: expRes.nextLocal,
    media: medRes.nextLocal,
    customLists: listRes.nextLocal,
    listFields: fldRes.nextLocal,
    listItems: itemRes.nextLocal,
    staff: staffRes.nextLocal,
    partners: partnerRes.nextLocal,
    recurringTemplates: tplRes.nextLocal,
    distributions: distMerged,
    handovers: handoverMerged,
  };

  const targetCloudState: AppDatabaseState = {
    ...localState,
    records: recRes.targetCloud,
    payments: payRes.targetCloud,
    expenses: expRes.targetCloud,
    media: medRes.targetCloud,
    customLists: listRes.targetCloud,
    listFields: fldRes.targetCloud,
    listItems: itemRes.targetCloud,
    staff: staffRes.targetCloud,
    partners: partnerRes.targetCloud,
    recurringTemplates: tplRes.targetCloud,
    distributions: distMerged,
    handovers: handoverMerged,
  };

  return {
    nextLocalState,
    targetCloudState,
    cloudBaselineState,
    uploadOrUpdateCount,
    markDeletedOnCloudCount,
  };
}

/**
 * Picks only keys whose serialized values changed compared to prevPayload (or all allowed keys
 * when prevPayload is unavailable), always retaining revision/clientUpdatedAt when allowed.
 */
export function pickChangedUpdateFields<T extends Record<string, unknown>>(
  prevPayload: T | null | undefined,
  nextPayload: T,
  allowedKeys: readonly string[]
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of allowedKeys) {
    if (!(k in nextPayload)) continue;
    if (
      !prevPayload ||
      k === 'revision' ||
      k === 'clientUpdatedAt' ||
      canonicalStringify(prevPayload[k]) !== canonicalStringify(nextPayload[k])
    ) {
      out[k] = nextPayload[k];
    }
  }
  return out;
}

export type SyncableCollectionName =
  | 'records'
  | 'payments'
  | 'expenses'
  | 'media'
  | 'customLists'
  | 'listFields'
  | 'listItems'
  | 'staff'
  | 'partners'
  | 'recurringTemplates'
  | 'distributions'
  | 'handovers';

function stableCanonicalValue(val: unknown): unknown {
  if (val === undefined || val === null) return null;
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || Object.is(val, -0)) return 0;
    return val;
  }
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map(stableCanonicalValue);
  }
  const obj = val as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  const out: Record<string, unknown> = {};
  for (const key of sortedKeys) {
    if (obj[key] !== undefined) {
      out[key] = stableCanonicalValue(obj[key]);
    }
  }
  return out;
}

export function canonicalStringify(val: unknown): string {
  return JSON.stringify(stableCanonicalValue(val));
}

function stripVolatileSyncFields(payload: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...payload };
  delete copy.ownerUid;
  delete copy.revision;
  delete copy.clientCreatedAt;
  delete copy.clientUpdatedAt;
  delete copy.createdAt;
  delete copy.updatedAt;
  delete copy.syncState;
  return copy;
}

export function canonicalFingerprint(payload: Record<string, unknown>): string {
  return JSON.stringify(stableCanonicalValue(stripVolatileSyncFields(payload)));
}

export function getRecordBundleFingerprint(
  record: ServiceRecord,
  allPayments: PaymentEntry[],
  allMedia?: MediaAttachment[]
): string {
  const recFp = canonicalFingerprint(toRecordPayload(record, 'fp') as unknown as Record<string, unknown>);
  const linkedPayments = allPayments
    .filter((p) => p.recordUuid === record.uuid)
    .sort((a, b) => a.uuid.localeCompare(b.uuid))
    .map((p) => canonicalFingerprint(toPaymentPayload(p, 'fp') as unknown as Record<string, unknown>));
  const linkedMedia = (allMedia ?? [])
    .filter((m) => m.ownerType === 'RECORD' && m.ownerUuid === record.uuid)
    .sort((a, b) => a.uuid.localeCompare(b.uuid))
    .map((m) => canonicalFingerprint(toMediaMetaPayload(m, 'fp') as unknown as Record<string, unknown>));
  return JSON.stringify({ rec: recFp, payments: linkedPayments, media: linkedMedia });
}

export function getExpenseBundleFingerprint(
  expense: Expense,
  allMedia?: MediaAttachment[]
): string {
  const expFp = canonicalFingerprint(toExpensePayload(expense, 'fp') as unknown as Record<string, unknown>);
  const linkedMedia = (allMedia ?? [])
    .filter((m) => m.ownerType === 'EXPENSE' && m.ownerUuid === expense.uuid)
    .sort((a, b) => a.uuid.localeCompare(b.uuid))
    .map((m) => canonicalFingerprint(toMediaMetaPayload(m, 'fp') as unknown as Record<string, unknown>));
  return JSON.stringify({ exp: expFp, media: linkedMedia });
}

export function getCustomListBundleFingerprint(
  list: CustomList,
  allFields: ListField[]
): string {
  const listFp = canonicalFingerprint(toCustomListPayload(list, 'fp') as unknown as Record<string, unknown>);
  const fieldsFp = allFields
    .filter((f) => f.listUuid === list.uuid)
    .sort((a, b) => a.uuid.localeCompare(b.uuid))
    .map((f) => canonicalFingerprint(toListFieldPayload(f, 'fp') as unknown as Record<string, unknown>));
  return JSON.stringify({ list: listFp, fields: fieldsFp });
}

export function getSingleEntityFingerprint(
  colName: SyncableCollectionName,
  uuid: string,
  state: Pick<
    AppDatabaseState,
    | 'records'
    | 'payments'
    | 'expenses'
    | 'media'
    | 'customLists'
    | 'listFields'
    | 'listItems'
    | 'staff'
    | 'partners'
    | 'recurringTemplates'
    | 'distributions'
    | 'handovers'
  >
): string | null {
  switch (colName) {
    case 'records': {
      const item = state.records.find((r) => r.uuid === uuid);
      return item ? getRecordBundleFingerprint(item, state.payments, state.media) : null;
    }
    case 'payments': {
      const item = state.payments.find((p) => p.uuid === uuid);
      return item
        ? canonicalFingerprint(toPaymentPayload(item, 'fp') as unknown as Record<string, unknown>)
        : null;
    }
    case 'expenses': {
      const item = state.expenses.find((e) => e.uuid === uuid);
      return item ? getExpenseBundleFingerprint(item, state.media) : null;
    }
    case 'media': {
      const item = state.media.find((m) => m.uuid === uuid);
      return item
        ? canonicalFingerprint(toMediaMetaPayload(item, 'fp') as unknown as Record<string, unknown>)
        : null;
    }
    case 'customLists': {
      const item = state.customLists.find((l) => l.uuid === uuid);
      return item ? getCustomListBundleFingerprint(item, state.listFields) : null;
    }
    case 'listFields': {
      const item = state.listFields.find((f) => f.uuid === uuid);
      return item
        ? canonicalFingerprint(toListFieldPayload(item, 'fp') as unknown as Record<string, unknown>)
        : null;
    }
    case 'listItems': {
      const item = state.listItems.find((it) => it.uuid === uuid);
      return item
        ? canonicalFingerprint(toListItemPayload(item, 'fp') as unknown as Record<string, unknown>)
        : null;
    }
    case 'staff': {
      const item = state.staff.find((s) => s.uuid === uuid);
      return item
        ? canonicalFingerprint(toStaffPayload(item, 'fp') as unknown as Record<string, unknown>)
        : null;
    }
    case 'partners': {
      const item = state.partners.find((p) => p.uuid === uuid);
      return item
        ? canonicalFingerprint(toPartnerPayload(item, 'fp') as unknown as Record<string, unknown>)
        : null;
    }
    case 'recurringTemplates': {
      const item = state.recurringTemplates.find((t) => t.uuid === uuid);
      return item
        ? canonicalFingerprint(
            toRecurringTemplatePayload(item, 'fp') as unknown as Record<string, unknown>
          )
        : null;
    }
    case 'distributions': {
      const item = state.distributions.find((d) => d.uuid === uuid);
      return item
        ? canonicalFingerprint(toDistributionPayload(item, 'fp') as unknown as Record<string, unknown>)
        : null;
    }
    case 'handovers': {
      const item = state.handovers.find((h) => h.uuid === uuid);
      return item
        ? canonicalFingerprint(toHandoverPayload(item, 'fp') as unknown as Record<string, unknown>)
        : null;
    }
  }
}

export function extractCloudFingerprintsFromSnapshot(
  snapshot: CloudShopSnapshot
): Record<string, string> {
  const out: Record<string, string> = {};
  const payments = snapshot.payments ?? [];
  const media = snapshot.media ?? [];
  const listFields = snapshot.listFields ?? [];

  for (const r of snapshot.records ?? []) {
    out[`records:${sanitizeFirestoreId(r.uuid)}`] = getRecordBundleFingerprint(r, payments, media);
  }
  for (const p of payments) {
    out[`payments:${sanitizeFirestoreId(p.uuid)}`] = canonicalFingerprint(
      toPaymentPayload(p, 'fp') as unknown as Record<string, unknown>
    );
  }
  for (const e of snapshot.expenses ?? []) {
    out[`expenses:${sanitizeFirestoreId(e.uuid)}`] = getExpenseBundleFingerprint(e, media);
  }
  for (const m of media) {
    out[`media:${sanitizeFirestoreId(m.uuid)}`] = canonicalFingerprint(
      toMediaMetaPayload(m, 'fp') as unknown as Record<string, unknown>
    );
  }
  for (const l of snapshot.customLists ?? []) {
    out[`customLists:${sanitizeFirestoreId(l.uuid)}`] = getCustomListBundleFingerprint(l, listFields);
  }
  for (const f of listFields) {
    out[`listFields:${sanitizeFirestoreId(f.uuid)}`] = canonicalFingerprint(
      toListFieldPayload(f, 'fp') as unknown as Record<string, unknown>
    );
  }
  for (const it of snapshot.listItems ?? []) {
    out[`listItems:${sanitizeFirestoreId(it.uuid)}`] = canonicalFingerprint(
      toListItemPayload(it, 'fp') as unknown as Record<string, unknown>
    );
  }
  for (const s of snapshot.staff ?? []) {
    out[`staff:${sanitizeFirestoreId(s.uuid)}`] = canonicalFingerprint(
      toStaffPayload(s, 'fp') as unknown as Record<string, unknown>
    );
  }
  for (const p of snapshot.partners ?? []) {
    out[`partners:${sanitizeFirestoreId(p.uuid)}`] = canonicalFingerprint(
      toPartnerPayload(p, 'fp') as unknown as Record<string, unknown>
    );
  }
  for (const t of snapshot.recurringTemplates ?? []) {
    out[`recurringTemplates:${sanitizeFirestoreId(t.uuid)}`] = canonicalFingerprint(
      toRecurringTemplatePayload(t, 'fp') as unknown as Record<string, unknown>
    );
  }
  for (const d of snapshot.distributions ?? []) {
    out[`distributions:${sanitizeFirestoreId(d.uuid)}`] = canonicalFingerprint(
      toDistributionPayload(d, 'fp') as unknown as Record<string, unknown>
    );
  }
  for (const h of snapshot.handovers ?? []) {
    out[`handovers:${sanitizeFirestoreId(h.uuid)}`] = canonicalFingerprint(
      toHandoverPayload(h, 'fp') as unknown as Record<string, unknown>
    );
  }
  return out;
}

export interface CollectionRuleSpec {
  requiredKeys: readonly string[];
  allowedKeys: readonly string[];
  requiresUuid: boolean;
  requiresClientCreatedAt: boolean;
  requiresUpdatedAt: boolean;
}

export const COLLECTION_RULE_SPECS: Record<string, CollectionRuleSpec> = {
  shops: {
    requiredKeys: [
      'ownerUid', 'schemaVersion', 'lastIssuedSeq', 'lastIssuedExpenseSeq',
      'settings', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'schemaVersion', 'lastIssuedSeq', 'lastIssuedExpenseSeq',
      'driveRootId', 'ownerPermissionId', 'settings', 'clientUpdatedAt',
      'createdAt', 'updatedAt',
    ],
    requiresUuid: false,
    requiresClientCreatedAt: false,
    requiresUpdatedAt: true,
  },
  records: {
    requiredKeys: [
      'ownerUid', 'uuid', 'seq', 'recordId', 'customerName', 'customerNameNormalized',
      'phone1', 'phone1Normalized', 'phone2', 'phone2Normalized', 'deviceType',
      'deviceBrand', 'deviceModel', 'deviceSerial', 'deviceSerialNormalized',
      'accessories', 'externalRef', 'receivedAt', 'intakeCondition', 'adjustment',
      'adjustmentNote', 'hasExplicitPrice', 'paidTotal', 'status', 'faultType',
      'repairDescription', 'technicianNotes', 'customerConfirmed', 'varianceNote',
      'isWarranty', 'warrantyNote', 'lineItems', 'listPicks', 'notes', 'searchText',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'seq', 'recordId', 'draftUuid',
      'customerName', 'customerNameNormalized', 'phone1', 'phone1Normalized',
      'phone2', 'phone2Normalized', 'deviceType', 'deviceBrand', 'deviceModel',
      'deviceSerial', 'deviceSerialNormalized', 'accessories', 'externalRef',
      'receivedAt', 'intakeCondition', 'agreedPickupDate', 'initialEstimate',
      'adjustment', 'adjustmentNote', 'hasExplicitPrice', 'finalRequiredPrice',
      'paidTotal', 'status', 'inspectionStartedAt', 'repairCompletedAt',
      'deliveredAt', 'deliveredLocalDate', 'faultType', 'repairDescription',
      'technicianNotes', 'customerConfirmed', 'customerConfirmedAt', 'varianceNote',
      'isWarranty', 'linkedRecordUuid', 'warrantyDays', 'warrantyNote',
      'lineItems', 'listPicks', 'notes', 'driveFolderId', 'searchText',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'deletedAt', 'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  payments: {
    requiredKeys: [
      'ownerUid', 'uuid', 'recordUuid', 'type', 'amount', 'method',
      'reference', 'paidAt', 'paidLocalDate', 'receivedByName', 'note',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'recordUuid', 'type', 'amount', 'method',
      'reference', 'paidAt', 'paidLocalDate', 'receivedByStaffUuid', 'receivedByName',
      'note', 'voidedAt', 'voidReason', 'handoverUuid',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'deletedAt', 'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  expenses: {
    requiredKeys: [
      'ownerUid', 'uuid', 'seq', 'expenseNo', 'amount', 'expenseLocalDate',
      'expenseAt', 'category', 'categoryAttributesSnapshotJson', 'payee',
      'note', 'reference', 'paidByKind', 'paidByName', 'deductionPolicy',
      'searchText', 'revision', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'seq', 'expenseNo', 'draftUuid', 'amount',
      'expenseLocalDate', 'expenseAt', 'category', 'categorySourceListUuid',
      'categorySourceItemUuid', 'categorySourceListName', 'categoryAttributesSnapshotJson',
      'payee', 'payeeStaffUuid', 'note', 'reference', 'paidByKind', 'paidByStaffUuid',
      'paidByName', 'deductionPolicy', 'relatedRecordUuid', 'deleteReason',
      'searchText', 'driveFolderId', 'revision', 'clientCreatedAt', 'clientUpdatedAt',
      'deletedAt', 'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  media: {
    requiredKeys: [
      'ownerUid', 'uuid', 'ownerType', 'slot', 'kind', 'label',
      'originalName', 'mimeType', 'originalSize', 'compressionResult',
      'compressionNote', 'md5', 'sha256', 'status', 'bytesUploaded',
      'attempts', 'audioConsentGiven', 'revision', 'clientCreatedAt',
      'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'ownerType', 'ownerUuid', 'draftUuid', 'slot',
      'kind', 'label', 'originalName', 'mimeType', 'originalSize',
      'processedSize', 'compressionResult', 'compressionNote', 'md5', 'sha256',
      'durationSec', 'width', 'height', 'status', 'waitReason', 'driveFileId',
      'bytesUploaded', 'attempts', 'lastError', 'audioConsentGiven', 'audioConsentAt',
      'uploadedAt', 'revision', 'clientCreatedAt', 'clientUpdatedAt', 'deletedAt',
      'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  customLists: {
    requiredKeys: [
      'ownerUid', 'uuid', 'name', 'role', 'sortOrder',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'name', 'role', 'sortOrder',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'deletedAt', 'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  listFields: {
    requiredKeys: [
      'ownerUid', 'uuid', 'listUuid', 'type', 'label', 'required',
      'options', 'isPrimaryPrice', 'sortOrder',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'listUuid', 'type', 'label', 'required',
      'options', 'isPrimaryPrice', 'sortOrder', 'archivedAt',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'deletedAt', 'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  listItems: {
    requiredKeys: [
      'ownerUid', 'uuid', 'listUuid', 'name', 'sortOrder', 'values',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'listUuid', 'name', 'sortOrder', 'values',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'deletedAt', 'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  staff: {
    requiredKeys: [
      'ownerUid', 'uuid', 'name', 'role', 'active', 'sortOrder',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'name', 'role', 'active', 'sortOrder',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'deletedAt', 'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  partners: {
    requiredKeys: [
      'ownerUid', 'uuid', 'name', 'percentBp', 'sortOrder',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'name', 'percentBp', 'sortOrder',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'deletedAt', 'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  recurringTemplates: {
    requiredKeys: [
      'ownerUid', 'uuid', 'title', 'amount', 'category', 'payee',
      'paidByKind', 'paidByName', 'deductionPolicy', 'dayOfMonth',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'title', 'amount', 'category', 'payee',
      'paidByKind', 'paidByStaffUuid', 'paidByName', 'deductionPolicy',
      'dayOfMonth', 'lastPostedYearMonth',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'deletedAt', 'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  distributions: {
    requiredKeys: [
      'ownerUid', 'uuid', 'confirmedAt', 'startLocalDate', 'endLocalDate',
      'expenseMode', 'grossIncluded', 'expensesDeducted', 'netBase',
      'isManualOverride', 'overrideNote', 'statementAr', 'statementEn',
      'partnerLines', 'paymentAllocations', 'expenseAllocations',
      'status', 'adjustedDeltaAmount',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'confirmedAt', 'startLocalDate', 'endLocalDate',
      'expenseMode', 'grossIncluded', 'expensesDeducted', 'netBase',
      'isManualOverride', 'overrideNote', 'statementAr', 'statementEn',
      'partnerLines', 'paymentAllocations', 'expenseAllocations',
      'status', 'voidedAt', 'voidReason', 'adjustedDeltaNote', 'adjustedDeltaAmount',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'deletedAt', 'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  handovers: {
    requiredKeys: [
      'ownerUid', 'uuid', 'collectorKey', 'collectorName',
      'startLocalDate', 'endLocalDate', 'amount', 'paymentUuids', 'note',
      'revision', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'collectorKey', 'collectorName',
      'startLocalDate', 'endLocalDate', 'amount', 'paymentUuids', 'note',
      'revertedAt', 'revision', 'clientCreatedAt', 'clientUpdatedAt', 'deletedAt',
      'createdAt', 'updatedAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: true,
    requiresUpdatedAt: true,
  },
  auditEvents: {
    requiredKeys: [
      'ownerUid', 'uuid', 'timestamp', 'actingStaffName',
      'subjectType', 'subjectUuid', 'type', 'detailsJson', 'createdAt',
    ],
    allowedKeys: [
      'ownerUid', 'uuid', 'timestamp', 'actingStaffUuid', 'actingStaffName',
      'subjectType', 'subjectUuid', 'type', 'detailsJson', 'createdAt',
    ],
    requiresUuid: true,
    requiresClientCreatedAt: false,
    requiresUpdatedAt: false,
  },
};

export function isFirestoreTimestampLike(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  return typeof obj.toDate === 'function' || typeof obj.seconds === 'number';
}

export function getServerDocSchemaIssues(
  colName: string,
  docId: string,
  ownerUid: string,
  serverData: Record<string, unknown> | null | undefined
): string[] {
  const spec = COLLECTION_RULE_SPECS[colName];
  if (!spec || !serverData || typeof serverData !== 'object') return ['missing_spec_or_data'];

  const issues: string[] = [];
  const allowedSet = new Set(spec.allowedKeys);

  if (serverData.ownerUid !== ownerUid) {
    issues.push('ownerUid_mismatch');
  }
  if (spec.requiresUuid && serverData.uuid !== docId) {
    issues.push('uuid_mismatch');
  }
  if (!isFirestoreTimestampLike(serverData.createdAt)) {
    issues.push('createdAt_not_timestamp');
  }
  if (spec.requiresUpdatedAt && !isFirestoreTimestampLike(serverData.updatedAt)) {
    issues.push('updatedAt_not_timestamp');
  }
  if (
    spec.requiresClientCreatedAt &&
    (typeof serverData.clientCreatedAt !== 'string' ||
      serverData.clientCreatedAt.trim().length === 0 ||
      serverData.clientCreatedAt.length > 64)
  ) {
    issues.push('clientCreatedAt_invalid');
  }

  for (const k of spec.requiredKeys) {
    if (!(k in serverData) || serverData[k] === undefined) {
      issues.push(`missing:${k}`);
    }
  }
  for (const k of Object.keys(serverData)) {
    if (!allowedSet.has(k)) {
      issues.push(`extra:${k}`);
    }
  }

  const isPlainObj = (v: unknown): boolean =>
    Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  const isValidInt = (v: unknown): boolean =>
    typeof v === 'number' && Number.isInteger(v);
  const isOptIntField = (key: string): boolean =>
    !(key in serverData) || serverData[key] === null || isValidInt(serverData[key]);

  if (colName !== 'shops' && colName !== 'auditEvents') {
    if (!isValidInt(serverData.revision) || Number(serverData.revision) < 1) {
      issues.push('revision_invalid');
    }
  }

  if (colName === 'records') {
    if (!isValidInt(serverData.seq) || Number(serverData.seq) < 0) {
      issues.push('seq_invalid');
    }
    if (
      typeof serverData.recordId !== 'string' ||
      serverData.recordId.trim().length === 0 ||
      serverData.recordId.length > 32
    ) {
      issues.push('recordId_invalid');
    }
    if (
      'draftUuid' in serverData &&
      serverData.draftUuid !== null &&
      typeof serverData.draftUuid !== 'string'
    ) {
      issues.push('draftUuid_invalid');
    }
    if (!isOptIntField('agreedPickupDate')) issues.push('agreedPickupDate_invalid');
    if (!isOptIntField('deliveredLocalDate')) issues.push('deliveredLocalDate_invalid');
    if (!isOptIntField('warrantyDays')) issues.push('warrantyDays_invalid');
    if (
      !Array.isArray(serverData.lineItems) ||
      serverData.lineItems.length > 50 ||
      (serverData.lineItems.length > 0 && !isPlainObj(serverData.lineItems[0]))
    ) {
      issues.push('lineItems_invalid');
    }
    if (
      !Array.isArray(serverData.listPicks) ||
      serverData.listPicks.length > 30 ||
      (serverData.listPicks.length > 0 && !isPlainObj(serverData.listPicks[0]))
    ) {
      issues.push('listPicks_invalid');
    }
    if (
      !Array.isArray(serverData.notes) ||
      serverData.notes.length > 50 ||
      (serverData.notes.length > 0 && !isPlainObj(serverData.notes[0]))
    ) {
      issues.push('notes_invalid');
    }
  } else if (colName === 'payments') {
    if (typeof serverData.amount !== 'number' || serverData.amount <= 0) {
      issues.push('amount_invalid');
    }
    if (!isValidInt(serverData.paidLocalDate)) {
      issues.push('paidLocalDate_invalid');
    }
  } else if (colName === 'expenses') {
    if (!isValidInt(serverData.seq) || Number(serverData.seq) < 0) {
      issues.push('seq_invalid');
    }
    if (typeof serverData.amount !== 'number' || serverData.amount <= 0) {
      issues.push('amount_invalid');
    }
    if (!isValidInt(serverData.expenseLocalDate)) {
      issues.push('expenseLocalDate_invalid');
    }
  } else if (colName === 'listFields') {
    if (!isValidInt(serverData.sortOrder)) {
      issues.push('sortOrder_invalid');
    }
    if (
      !Array.isArray(serverData.options) ||
      serverData.options.length > 50 ||
      (serverData.options.length > 0 && typeof serverData.options[0] !== 'string')
    ) {
      issues.push('options_invalid');
    }
  } else if (colName === 'listItems') {
    if (!isValidInt(serverData.sortOrder)) {
      issues.push('sortOrder_invalid');
    }
    if (!isPlainObj(serverData.values)) {
      issues.push('values_invalid');
    }
  } else if (colName === 'customLists' || colName === 'staff') {
    if (!isValidInt(serverData.sortOrder)) {
      issues.push('sortOrder_invalid');
    }
  } else if (colName === 'partners') {
    if (!isValidInt(serverData.sortOrder)) {
      issues.push('sortOrder_invalid');
    }
    if (
      !isValidInt(serverData.percentBp) ||
      Number(serverData.percentBp) < 0 ||
      Number(serverData.percentBp) > 10000
    ) {
      issues.push('percentBp_invalid');
    }
  } else if (colName === 'recurringTemplates') {
    if (typeof serverData.amount !== 'number' || serverData.amount <= 0) {
      issues.push('amount_invalid');
    }
    if (
      !isValidInt(serverData.dayOfMonth) ||
      Number(serverData.dayOfMonth) < 1 ||
      Number(serverData.dayOfMonth) > 28
    ) {
      issues.push('dayOfMonth_invalid');
    }
  } else if (colName === 'distributions') {
    if (!isValidInt(serverData.startLocalDate) || !isValidInt(serverData.endLocalDate)) {
      issues.push('date_range_invalid');
    }
    if (
      !Array.isArray(serverData.partnerLines) ||
      serverData.partnerLines.length > 20 ||
      (serverData.partnerLines.length > 0 && !isPlainObj(serverData.partnerLines[0]))
    ) {
      issues.push('partnerLines_invalid');
    }
    if (
      !Array.isArray(serverData.paymentAllocations) ||
      serverData.paymentAllocations.length > 500 ||
      (serverData.paymentAllocations.length > 0 && !isPlainObj(serverData.paymentAllocations[0]))
    ) {
      issues.push('paymentAllocations_invalid');
    }
    if (
      !Array.isArray(serverData.expenseAllocations) ||
      serverData.expenseAllocations.length > 500 ||
      (serverData.expenseAllocations.length > 0 && !isPlainObj(serverData.expenseAllocations[0]))
    ) {
      issues.push('expenseAllocations_invalid');
    }
  } else if (colName === 'handovers') {
    if (!isValidInt(serverData.startLocalDate) || !isValidInt(serverData.endLocalDate)) {
      issues.push('date_range_invalid');
    }
    if (!Array.isArray(serverData.paymentUuids) || serverData.paymentUuids.length > 500) {
      issues.push('paymentUuids_invalid');
    }
  }

  return issues;
}


