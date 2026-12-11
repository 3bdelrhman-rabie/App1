import { buildRecordSearchText, matchesSearchQuery } from './normalizers';
import type { PaymentEntry, ServiceRecord } from './types';

export type RecordsListSortOption =
  | 'DATE_DESC'
  | 'DATE_ASC'
  | 'CUSTOMER_ASC'
  | 'CUSTOMER_DESC'
  | 'DEVICE_ASC'
  | 'DEVICE_DESC'
  | 'RECORD_ID_DESC'
  | 'RECORD_ID_ASC'
  | 'PRICE_DESC'
  | 'PRICE_ASC';

export function buildLiveRecordSearchHaystack(
  record: ServiceRecord,
  payments: PaymentEntry[]
): string {
  const recPayments = payments.filter((p) => p.recordUuid === record.uuid);
  const dynamicText = buildRecordSearchText(record, recPayments);
  return record.searchText ? `${dynamicText} ${record.searchText}` : dynamicText;
}

export function recordMatchesSearch(
  record: ServiceRecord,
  payments: PaymentEntry[],
  query: string
): boolean {
  if (!query.trim()) return true;
  return matchesSearchQuery(buildLiveRecordSearchHaystack(record, payments), query);
}

export function sortRecordsList(
  records: ServiceRecord[],
  sortBy: RecordsListSortOption,
  lang: string
): ServiceRecord[] {
  return [...records].sort((a, b) => {
    switch (sortBy) {
      case 'DATE_ASC':
        return a.receivedAt.localeCompare(b.receivedAt) || a.seq - b.seq;
      case 'DATE_DESC':
        return b.receivedAt.localeCompare(a.receivedAt) || b.seq - a.seq;
      case 'CUSTOMER_ASC':
        return (
          a.customerName.localeCompare(b.customerName, lang) ||
          b.receivedAt.localeCompare(a.receivedAt)
        );
      case 'CUSTOMER_DESC':
        return (
          b.customerName.localeCompare(a.customerName, lang) ||
          b.receivedAt.localeCompare(a.receivedAt)
        );
      case 'DEVICE_ASC':
        return (
          `${a.deviceType} ${a.deviceBrand} ${a.deviceModel}`.localeCompare(
            `${b.deviceType} ${b.deviceBrand} ${b.deviceModel}`,
            lang
          ) || b.receivedAt.localeCompare(a.receivedAt)
        );
      case 'DEVICE_DESC':
        return (
          `${b.deviceType} ${b.deviceBrand} ${b.deviceModel}`.localeCompare(
            `${a.deviceType} ${a.deviceBrand} ${a.deviceModel}`,
            lang
          ) || b.receivedAt.localeCompare(a.receivedAt)
        );
      case 'RECORD_ID_ASC':
        return a.seq - b.seq || a.recordId.localeCompare(b.recordId, lang);
      case 'RECORD_ID_DESC':
        return b.seq - a.seq || b.recordId.localeCompare(a.recordId, lang);
      case 'PRICE_ASC': {
        const ap = a.finalRequiredPrice ?? Number.POSITIVE_INFINITY;
        const bp = b.finalRequiredPrice ?? Number.POSITIVE_INFINITY;
        return ap - bp || b.receivedAt.localeCompare(a.receivedAt);
      }
      case 'PRICE_DESC': {
        const ap = a.finalRequiredPrice ?? -1;
        const bp = b.finalRequiredPrice ?? -1;
        return bp - ap || b.receivedAt.localeCompare(a.receivedAt);
      }
      default:
        return b.receivedAt.localeCompare(a.receivedAt);
    }
  });
}
