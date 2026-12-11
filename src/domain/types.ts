export type LanguageCode = 'ar' | 'en';
export type NumeralsMode = 'WESTERN' | 'ARABIC_INDIC';
export type SymbolPosition = 'BEFORE' | 'AFTER';

export interface CurrencyConfig {
  label: string;
  symbol: string;
  decimals: 0 | 1 | 2 | 3;
  symbolPosition: SymbolPosition;
}

export type RecordStatus = 'RECEIVED' | 'IN_REPAIR' | 'READY' | 'DELIVERED' | 'CANCELLED';
export type PaymentType = 'PAYMENT' | 'REFUND';
export type PaymentMethod = 'CASH' | 'TRANSFER' | 'WALLET' | 'CARD' | 'OTHER';
export type PaymentState = 'UNPRICED' | 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERPAID';
export type LineItemKind = 'PART' | 'LABOR' | 'OTHER';
export type SyncState = 'SYNCED' | 'PENDING' | 'FAILED';

export type MediaOwnerType = 'RECORD' | 'EXPENSE';
export type MediaSlot =
  | 'INTAKE'
  | 'POST_REPAIR'
  | 'AUDIO_CONVERSATION'
  | 'AUDIO_HANDOVER'
  | 'PHOTO'
  | 'EXPENSE_RECEIPT';
export type MediaKind = 'IMAGE' | 'VIDEO' | 'AUDIO';
export type MediaStatus = 'COMPRESSING' | 'PENDING' | 'UPLOADING' | 'UPLOADED' | 'FAILED';
export type MediaWaitReason = 'WAIT_RECORD_SAVE' | 'WAIT_WIFI' | 'WAIT_NETWORK' | 'WAIT_AUTH' | null;
export type CompressionResult =
  | 'COMPRESSED'
  | 'SKIPPED_ALREADY_SMALL'
  | 'SKIPPED_UNSUPPORTED'
  | 'FAILED_USED_ORIGINAL';

export type AuditSubjectType = 'RECORD' | 'EXPENSE' | 'DISTRIBUTION' | 'LIST' | 'SETTINGS';
export type AuditEventType =
  | 'CREATED'
  | 'FIELD_CHANGED'
  | 'STATUS_CHANGED'
  | 'PAYMENT_ADDED'
  | 'PAYMENT_EDITED'
  | 'PAYMENT_VOIDED'
  | 'MEDIA_ADDED'
  | 'MEDIA_REMOVED'
  | 'MEDIA_UPLOADED'
  | 'MEDIA_FAILED'
  | 'CONSENT_GIVEN'
  | 'PDF_EXPORTED'
  | 'ARCHIVED'
  | 'RESTORED'
  | 'SYNC_CONFLICT'
  | 'EXPENSE_ADDED'
  | 'EXPENSE_EDITED'
  | 'EXPENSE_DELETED'
  | 'EXPENSE_RESTORED'
  | 'DISTRIBUTION_CONFIRMED'
  | 'DISTRIBUTION_VOIDED'
  | 'DISTRIBUTION_ADJUSTED'
  | 'HANDOVER_MARKED'
  | 'HANDOVER_REVERTED';

export type CustomListRole = 'INFO' | 'PARTS' | 'LABOR' | 'MIXED' | 'EXPENSES';
export type ListFieldType = 'TEXT' | 'NUMBER' | 'PRICE' | 'DATE' | 'SELECT';
export type StaffRole = 'OWNER' | 'MANAGER' | 'STAFF';
export type PaidByKind = 'STAFF' | 'MANAGER' | 'OWNER' | 'THIRD_PARTY';
export type DeductionPolicy = 'OFFER' | 'HANDLED_SEPARATELY';
export type DistributionExpenseMode = 'DEDUCTED' | 'NOT_DEDUCTED';
export type ExpenseDefaultHandling = 'ASK_EACH_TIME' | 'DEDUCT' | 'DO_NOT_DEDUCT';
export type PeriodPreset = 'TODAY' | 'CURRENT_MONTH' | 'LAST_X_DAYS' | 'LAST_X_MONTHS' | 'CUSTOM';

export interface BaseEntity {
  uuid: string;
  createdAt: string; // ISO Instant
  updatedAt: string; // ISO Instant
  revision: number;
  deletedAt: string | null;
}

export interface LineItem extends BaseEntity {
  recordUuid: string;
  kind: LineItemKind;
  name: string;
  quantity: string; // decimal string e.g. "1", "2.5"
  unitPrice: number; // integer minor units
  sourceListUuid: string | null;
  sourceItemUuid: string | null;
  sourceListName: string | null;
  attributesSnapshotJson: string;
  sortOrder: number;
}

export interface CustomListPickSnapshot {
  uuid: string;
  recordUuid: string;
  listUuid: string;
  listName: string;
  listRole: CustomListRole;
  itemUuid: string | null;
  itemName: string;
  attributesSnapshot: Record<string, string>;
  adHoc: boolean;
}

export interface PaymentEntry extends BaseEntity {
  recordUuid: string;
  type: PaymentType;
  amount: number; // positive integer minor units
  method: PaymentMethod;
  reference: string;
  paidAt: string; // ISO Instant
  paidLocalDate: number; // epoch-day in shop zone
  receivedByStaffUuid: string | null;
  receivedByName: string;
  note: string;
  voidedAt: string | null;
  voidReason: string | null;
  handoverUuid: string | null;
}

export interface CommunicationNote extends BaseEntity {
  recordUuid: string;
  kind: 'CALL' | 'VISIT' | 'OTHER';
  text: string;
}

export interface MediaAttachment extends BaseEntity {
  ownerType: MediaOwnerType;
  ownerUuid: string | null;
  draftUuid: string | null;
  slot: MediaSlot;
  kind: MediaKind;
  label: string;
  originalName: string;
  mimeType: string;
  originalSize: number;
  processedSize: number | null;
  compressionResult: CompressionResult;
  compressionNote: string;
  localDataUrl: string | null; // persisted compressed image or audio/video object metadata
  thumbnailDataUrl: string | null;
  md5: string;
  sha256: string;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  status: MediaStatus;
  waitReason: MediaWaitReason;
  driveFileId: string | null;
  bytesUploaded: number;
  attempts: number;
  lastError: string | null;
  audioConsentGiven: boolean;
  audioConsentAt: string | null;
  uploadedAt: string | null;
}

export interface ServiceRecord extends BaseEntity {
  seq: number;
  recordId: string; // REC-0001
  draftUuid: string | null;
  customerName: string;
  customerNameNormalized: string;
  phone1: string;
  phone1Normalized: string;
  phone2: string;
  phone2Normalized: string;
  deviceType: string;
  deviceBrand: string;
  deviceModel: string;
  deviceSerial: string;
  deviceSerialNormalized: string;
  accessories: string;
  externalRef: string;
  receivedAt: string; // ISO Instant
  intakeCondition: string;
  agreedPickupDate: number | null; // epoch-day
  initialEstimate: number | null; // minor units
  adjustment: number; // signed minor units
  adjustmentNote: string;
  hasExplicitPrice: boolean;
  finalRequiredPrice: number | null; // cached minor units
  paidTotal: number; // cached minor units
  status: RecordStatus;
  inspectionStartedAt: string | null;
  repairCompletedAt: string | null;
  deliveredAt: string | null;
  deliveredLocalDate: number | null; // epoch-day
  faultType: string;
  repairDescription: string;
  technicianNotes: string;
  customerConfirmed: boolean;
  customerConfirmedAt: string | null;
  varianceNote: string;
  isWarranty: boolean;
  linkedRecordUuid: string | null;
  warrantyDays: number | null;
  warrantyNote: string;
  lineItems: LineItem[];
  listPicks: CustomListPickSnapshot[];
  notes: CommunicationNote[];
  driveFolderId: string | null;
  searchText: string;
  syncState: SyncState;
}

export interface CustomList extends BaseEntity {
  name: string;
  role: CustomListRole;
  sortOrder: number;
}

export interface ListField extends BaseEntity {
  listUuid: string;
  type: ListFieldType;
  label: string;
  required: boolean;
  options: string[]; // for SELECT
  isPrimaryPrice: boolean;
  sortOrder: number;
  archivedAt: string | null;
}

export interface ListItem extends BaseEntity {
  listUuid: string;
  name: string;
  sortOrder: number;
  values: Record<string, string>; // keyed by ListField.uuid; PRICE stored as minor units string
}

export interface StaffMember extends BaseEntity {
  name: string;
  role: StaffRole;
  active: boolean;
  sortOrder: number;
}

export interface Partner extends BaseEntity {
  name: string;
  percentBp: number; // 10000 = 100.00%
  sortOrder: number;
}

export interface Expense extends BaseEntity {
  seq: number;
  expenseNo: string; // EXP-0001
  draftUuid: string | null;
  amount: number; // positive minor units
  expenseLocalDate: number; // epoch-day
  expenseAt: string; // ISO Instant
  category: string;
  categorySourceListUuid: string | null;
  categorySourceItemUuid: string | null;
  categorySourceListName: string | null;
  categoryAttributesSnapshotJson: string;
  payee: string;
  payeeStaffUuid: string | null;
  note: string;
  reference: string;
  paidByKind: PaidByKind;
  paidByStaffUuid: string | null;
  paidByName: string;
  deductionPolicy: DeductionPolicy;
  relatedRecordUuid: string | null;
  deleteReason: string | null;
  searchText: string;
  syncState: SyncState;
  driveFolderId: string | null;
}

export interface RecurringExpenseTemplate extends BaseEntity {
  title: string;
  amount: number;
  category: string;
  payee: string;
  paidByKind: PaidByKind;
  paidByStaffUuid: string | null;
  paidByName: string;
  deductionPolicy: DeductionPolicy;
  dayOfMonth: number; // 1..28
  lastPostedYearMonth: string | null; // YYYY-MM
}

export interface PaymentAllocation {
  uuid: string;
  distributionUuid: string;
  paymentUuid: string;
  amount: number; // signed minor units matching payment sign
}

export interface ExpenseAllocation {
  uuid: string;
  distributionUuid: string;
  expenseUuid: string;
  amount: number; // signed minor units: positive deduction, negative credit
}

export interface DistributionPartnerLine {
  partnerUuid: string;
  partnerName: string;
  percentBp: number;
  amount: number;
  sortOrder: number;
}

export interface Distribution extends BaseEntity {
  confirmedAt: string;
  startLocalDate: number;
  endLocalDate: number;
  expenseMode: DistributionExpenseMode;
  grossIncluded: number;
  expensesDeducted: number;
  netBase: number;
  isManualOverride: boolean;
  overrideNote: string;
  statementAr: string;
  statementEn: string;
  partnerLines: DistributionPartnerLine[];
  paymentAllocations: PaymentAllocation[];
  expenseAllocations: ExpenseAllocation[];
  status: 'ACTIVE' | 'VOIDED';
  voidedAt: string | null;
  voidReason: string | null;
  adjustedDeltaNote: string | null;
  adjustedDeltaAmount: number;
}

export interface Handover extends BaseEntity {
  collectorKey: string;
  collectorName: string;
  startLocalDate: number;
  endLocalDate: number;
  amount: number;
  paymentUuids: string[];
  note: string;
  revertedAt: string | null;
}

export interface AuditEvent {
  uuid: string;
  timestamp: string;
  actingStaffUuid: string | null;
  actingStaffName: string;
  subjectType: AuditSubjectType;
  subjectUuid: string;
  type: AuditEventType;
  detailsJson: string;
}

export interface OutboxOp {
  uuid: string;
  entityType: 'RECORD' | 'EXPENSE' | 'META' | 'DISTRIBUTION' | 'ARCHIVE_MOVE' | 'MEDIA';
  entityUuid: string;
  label: string;
  status: 'PENDING' | 'RUNNING' | 'FAILED';
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Counters {
  lastIssuedSeq: number;
  lastIssuedExpenseSeq: number;
  deviceId: string;
  driveRootId: string | null;
  ownerPermissionId: string | null;
}

export type RecordSortOption = 'DATE_DESC' | 'DATE_ASC' | 'CUSTOMER_ASC' | 'DEVICE_ASC';
export type PdfPaperSize = 'A4' | 'A5' | 'ROLL_80';
export type PdfType = 'INTAKE' | 'FINAL';
export type PdfLanguage = 'AR' | 'EN' | 'BILINGUAL';

export interface ShopSettings {
  schemaVersion: number;
  wizardCompleted: boolean;
  shopName: string;
  shopLogoDataUrl: string | null;
  shopAddress: string;
  shopPhones: string;
  receiptTerms: string;
  signatureLines: string;
  language: LanguageCode;
  numerals: NumeralsMode;
  theme: 'LIGHT' | 'DARK';
  currency: CurrencyConfig;
  timeZone: string;
  defaultCountryCode: string;
  defaultRecordSort: RecordSortOption;
  expectedOwnerEmail: string;
  linkedOwnerEmail: string | null;
  googleClientId: string;
  lastSyncAt: string | null;
  driveLastSyncAt?: string | null;
  firebaseLastSyncAt?: string | null;
  wifiOnlyThresholdMb: number;
  videoMaxHeight: 360 | 480;
  removeAudioFromVideos: boolean;
  audioProfileKbps: 24 | 32 | 48;
  photoLongEdgePx: 1280 | 1600 | 2048;
  mediaSoftLimitPerSlot: number;
  previewCacheCapMb: number;
  defaultExpenseHandling: ExpenseDefaultHandling;
  earlierItemsToggleDefault: boolean;
  pdfPaperSize: PdfPaperSize;
  pdfType: PdfType;
  pdfLanguage: PdfLanguage;
  pdfIncludeTechNotes: boolean;
  appLockEnabled: boolean;
  appLockPinHash: string | null;
  appLockDelaySec: number;
  hideContentInRecents: boolean;
  sensitiveScreenLock: boolean;
}

export interface DriveConflictItem {
  uuid: string;
  entityType: 'RECORD' | 'EXPENSE' | 'DISTRIBUTION';
  code: string;
  resolution: 'REASSIGNED_CODE' | 'KEEP_NEWER';
  localRevision: number;
  remoteRevision: number;
  detectedAt: string;
}

export interface BackupEntry {
  uuid: string;
  folderName: string;
  mode: 'DATA_ONLY' | 'FULL';
  createdAt: string;
  status: 'COMPLETE' | 'PARTIAL';
  totalItems: number;
  copiedItems: number;
  errors: string[];
}

export interface IntegrityIssue {
  code: string;
  severity: 'ERROR' | 'WARNING';
  message: string;
}

export interface IntegrityReport {
  checkedAt: string;
  passed: boolean;
  conservationDelta: number;
  issues: IntegrityIssue[];
}

export interface AppDatabaseState {
  schemaVersion: number;
  counters: Counters;
  settings: ShopSettings;
  records: ServiceRecord[];
  payments: PaymentEntry[];
  expenses: Expense[];
  recurringTemplates: RecurringExpenseTemplate[];
  media: MediaAttachment[];
  customLists: CustomList[];
  listFields: ListField[];
  listItems: ListItem[];
  staff: StaffMember[];
  partners: Partner[];
  distributions: Distribution[];
  handovers: Handover[];
  auditEvents: AuditEvent[];
  outbox: OutboxOp[];
  backups: BackupEntry[];
}
