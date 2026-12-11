import { normalizeDigitsToAscii } from './money';
import type { Expense, PaymentEntry, ServiceRecord } from './types';

const DIACRITICS_AND_TATWEEL = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

/**
 * Arabic text normalizer:
 * - strip diacritics and tatweel
 * - أ إ آ ٱ -> ا
 * - ى -> ي
 * - ة -> ه
 * - digits -> ASCII
 * - case-fold Latin
 * - collapse spaces
 */
export function normalizeArabicText(input: string): string {
  if (!input) return '';
  let out = normalizeDigitsToAscii(input);
  out = out.replace(DIACRITICS_AND_TATWEEL, '');
  out = out
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
  out = out.toLowerCase();
  out = out.replace(/\s+/g, ' ').trim();
  return out;
}

/**
 * Serial normalizer: uppercase, strip spaces and dashes
 */
export function normalizeSerial(input: string): string {
  if (!input) return '';
  return normalizeDigitsToAscii(input).toUpperCase().replace(/[\s-]+/g, '').trim();
}

/**
 * Phone normalizer:
 * - digits only (preserving leading +)
 * - 00 -> +
 * - leading 0 -> defaultCountryCode when configured (e.g. "+20")
 * - valid length 7..15 digits
 */
export function normalizePhone(
  input: string,
  defaultCountryCode = '+20'
): { normalized: string; valid: boolean } {
  if (!input) return { normalized: '', valid: false };
  let ascii = normalizeDigitsToAscii(input).trim();
  const hasPlus = ascii.startsWith('+');
  let digits = ascii.replace(/\D/g, '');
  if (!digits) return { normalized: '', valid: false };

  let result: string;
  if (hasPlus) {
    result = `+${digits}`;
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2);
    result = `+${digits}`;
  } else if (digits.startsWith('0') && defaultCountryCode) {
    const cleanCode = defaultCountryCode.startsWith('+')
      ? defaultCountryCode
      : `+${defaultCountryCode.replace(/\D/g, '')}`;
    const national = digits.replace(/^0+/, '');
    result = `${cleanCode}${national}`;
  } else {
    result = digits;
  }

  const finalDigits = result.replace(/\D/g, '');
  const valid = finalDigits.length >= 7 && finalDigits.length <= 15;
  return { normalized: result, valid };
}

const STATUS_LABELS: Record<ServiceRecord['status'], string> = {
  RECEIVED: 'received تم الاستلام',
  IN_REPAIR: 'in repair قيد الإصلاح',
  READY: 'ready جاهز للاستلام',
  DELIVERED: 'delivered تم التسليم',
  CANCELLED: 'cancelled ملغي غير قابل للإصلاح',
};

const PAID_BY_LABELS: Record<Expense['paidByKind'], string> = {
  STAFF: 'staff موظف',
  MANAGER: 'manager مدير',
  OWNER: 'owner المالك',
  THIRD_PARTY: 'third party طرف ثالث',
};

const LINE_ITEM_KIND_LABELS: Record<'PART' | 'LABOR' | 'OTHER', string> = {
  PART: 'part قطعه غيار قطع غيار',
  LABOR: 'labor مصنعيه صيانه',
  OTHER: 'other اخري',
};

const PAYMENT_METHOD_LABELS: Record<PaymentEntry['method'], string> = {
  CASH: 'cash نقدي كاش',
  TRANSFER: 'transfer تحويل بنكي',
  WALLET: 'wallet محفظه الكترونيه فودافون انستاباي',
  CARD: 'card بطاقه فيزا',
  OTHER: 'other اخري',
};

export function buildRecordSearchText(
  record: Pick<
    ServiceRecord,
    | 'recordId'
    | 'customerName'
    | 'phone1'
    | 'phone1Normalized'
    | 'phone2'
    | 'phone2Normalized'
    | 'deviceType'
    | 'deviceBrand'
    | 'deviceModel'
    | 'deviceSerial'
    | 'deviceSerialNormalized'
    | 'accessories'
    | 'externalRef'
    | 'intakeCondition'
    | 'adjustmentNote'
    | 'faultType'
    | 'repairDescription'
    | 'technicianNotes'
    | 'varianceNote'
    | 'warrantyNote'
    | 'status'
    | 'lineItems'
    | 'listPicks'
    | 'notes'
  >,
  payments: Pick<
    PaymentEntry,
    'receivedByName' | 'reference' | 'note' | 'method' | 'deletedAt' | 'voidedAt'
  >[]
): string {
  const livePayments = payments.filter((p) => !p.deletedAt && !p.voidedAt);
  const collectorsAndPayments = livePayments
    .map((p) =>
      [
        p.receivedByName,
        p.reference ?? '',
        p.note ?? '',
        p.method ? PAYMENT_METHOD_LABELS[p.method] ?? p.method : '',
      ].join(' ')
    )
    .join(' ');
  const notesText = (record.notes ?? [])
    .filter((n) => !n.deletedAt)
    .map((n) => n.text)
    .join(' ');
  const lineItemsText = (record.lineItems ?? [])
    .filter((li) => !li.deletedAt)
    .map((li) =>
      [
        li.name,
        li.sourceListName ?? '',
        LINE_ITEM_KIND_LABELS[li.kind] ?? '',
        li.attributesSnapshotJson && li.attributesSnapshotJson !== '{}'
          ? li.attributesSnapshotJson
          : '',
      ].join(' ')
    )
    .join(' ');
  const listPicksText = (record.listPicks ?? [])
    .map((pk) =>
      [
        pk.listName,
        pk.itemName,
        ...Object.values(pk.attributesSnapshot ?? {}),
      ].join(' ')
    )
    .join(' ');
  const compactRecordId = (record.recordId ?? '').replace(/[-\s]+/g, '');

  const raw = [
    record.recordId,
    compactRecordId,
    record.customerName,
    record.phone1,
    record.phone1Normalized,
    record.phone2,
    record.phone2Normalized,
    record.deviceType,
    record.deviceBrand,
    record.deviceModel,
    record.deviceSerial,
    record.deviceSerialNormalized,
    record.accessories,
    record.externalRef,
    record.intakeCondition,
    record.adjustmentNote,
    record.faultType,
    record.repairDescription,
    record.technicianNotes,
    record.varianceNote,
    record.warrantyNote,
    lineItemsText,
    listPicksText,
    collectorsAndPayments,
    notesText,
    STATUS_LABELS[record.status],
  ].join(' ');

  return normalizeArabicText(raw);
}

export function buildExpenseSearchText(
  expense: Pick<
    Expense,
    'expenseNo' | 'category' | 'payee' | 'note' | 'reference' | 'paidByName' | 'paidByKind'
  >
): string {
  const raw = [
    expense.expenseNo,
    expense.category,
    expense.payee,
    expense.note,
    expense.reference,
    expense.paidByName,
    PAID_BY_LABELS[expense.paidByKind],
  ].join(' ');
  return normalizeArabicText(raw);
}

export function matchesSearchQuery(searchText: string, query: string): boolean {
  const normQuery = normalizeArabicText(query);
  if (!normQuery) return true;
  const tokens = normQuery.split(' ').filter(Boolean);
  const normTarget = normalizeArabicText(searchText);
  return tokens.every((token) => normTarget.includes(token));
}
