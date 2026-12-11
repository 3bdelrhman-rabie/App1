import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedDatabaseState } from './seed';
import { buildLiveRecordSearchHaystack, recordMatchesSearch, sortRecordsList } from './recordsQuery';
import type { CustomListPickSnapshot, PaymentEntry } from './types';

test('recordMatchesSearch finds records by customer, phone, ID, device, parts, list picks, accessories, and payment details', () => {
  const base = createSeedDatabaseState(new Date('2026-01-10T10:00:00.000Z'));
  const pick: CustomListPickSnapshot = {
    uuid: 'pk-1',
    recordUuid: base.records[3].uuid,
    listUuid: 'list-faults',
    listName: 'الأعطال الشائعة',
    listRole: 'INFO',
    itemUuid: 'item-fault-1',
    itemName: 'بوردة فرعية',
    attributesSnapshot: { priority: 'عاجل جداً' },
    adHoc: false,
  };
  const recs = base.records.map((r, idx) =>
    idx === 3
      ? {
          ...r,
          accessories: 'جراب جلدي وكرتونة أصلية',
          listPicks: [pick],
          searchText: '', // simulate legacy record with empty searchText
        }
      : { ...r, searchText: '' }
  );
  const extraPayment: PaymentEntry = {
    uuid: 'pay-extra',
    recordUuid: recs[1].uuid,
    type: 'PAYMENT',
    amount: 5000,
    method: 'TRANSFER',
    reference: 'INSTAPAY-7788',
    paidAt: '2026-01-10T12:00:00.000Z',
    paidLocalDate: 20463,
    receivedByStaffUuid: null,
    receivedByName: 'سامي المحاسب',
    note: 'عربون تحويل',
    voidedAt: null,
    voidReason: null,
    handoverUuid: null,
    createdAt: '2026-01-10T12:00:00.000Z',
    updatedAt: '2026-01-10T12:00:00.000Z',
    revision: 1,
    deletedAt: null,
  };
  const payments = [...base.payments, extraPayment];

  // Match by customer name
  assert.equal(recordMatchesSearch(recs[0], payments, 'محمد حسن'), true);
  // Match by phone with Arabic-Indic digits
  assert.equal(recordMatchesSearch(recs[1], payments, '٠١١٥٥٤٤٣٣٢٢'), true);
  // Match by compact record ID without dash
  assert.equal(recordMatchesSearch(recs[2], payments, 'REC0003'), true);
  // Match by line item / part name even when legacy searchText is empty
  assert.equal(recordMatchesSearch(recs[0], payments, 'شاشة اصلية OLED'), true);
  assert.equal(recordMatchesSearch(recs[0], payments, 'مقاومة الماء'), true);
  // Match by custom list pick + accessories
  assert.equal(recordMatchesSearch(recs[3], payments, 'جراب جلدي'), true);
  assert.equal(recordMatchesSearch(recs[3], payments, 'بوردة فرعية'), true);
  assert.equal(recordMatchesSearch(recs[3], payments, 'عاجل جدا'), true);
  // Match by payment reference and collector
  assert.equal(recordMatchesSearch(recs[1], payments, 'INSTAPAY-7788'), true);
  assert.equal(recordMatchesSearch(recs[1], payments, 'سامي'), true);
  // Non-match check
  assert.equal(recordMatchesSearch(recs[0], payments, 'غير موجود إطلاقاً'), false);
  assert.ok(buildLiveRecordSearchHaystack(recs[0], payments).includes('oled'));
});

test('sortRecordsList sorts accurately across date, customer, device, recordId, and price asc/desc', () => {
  const base = createSeedDatabaseState(new Date('2026-01-10T10:00:00.000Z'));
  const records = base.records.map((r, i) => ({
    ...r,
    receivedAt: [
      '2026-01-01T10:00:00.000Z',
      '2026-01-04T10:00:00.000Z',
      '2026-01-02T10:00:00.000Z',
      '2026-01-03T10:00:00.000Z',
    ][i],
  }));

  assert.deepEqual(
    sortRecordsList(records, 'DATE_DESC', 'ar').map((r) => r.recordId),
    ['REC-0002', 'REC-0004', 'REC-0003', 'REC-0001']
  );
  assert.deepEqual(
    sortRecordsList(records, 'DATE_ASC', 'ar').map((r) => r.recordId),
    ['REC-0001', 'REC-0003', 'REC-0004', 'REC-0002']
  );
  assert.deepEqual(
    sortRecordsList(records, 'RECORD_ID_ASC', 'ar').map((r) => r.recordId),
    ['REC-0001', 'REC-0002', 'REC-0003', 'REC-0004']
  );
  assert.deepEqual(
    sortRecordsList(records, 'RECORD_ID_DESC', 'ar').map((r) => r.recordId),
    ['REC-0004', 'REC-0003', 'REC-0002', 'REC-0001']
  );

  const custAsc = sortRecordsList(records, 'CUSTOMER_ASC', 'ar').map((r) => r.customerName);
  const custDesc = sortRecordsList(records, 'CUSTOMER_DESC', 'ar').map((r) => r.customerName);
  assert.deepEqual(custDesc, [...custAsc].reverse());

  // PRICE_DESC puts highest priced first and null last; PRICE_ASC puts lowest priced first and null last
  assert.equal(sortRecordsList(records, 'PRICE_DESC', 'ar')[0].recordId, 'REC-0001');
  assert.equal(sortRecordsList(records, 'PRICE_DESC', 'ar')[3].recordId, 'REC-0004');
  assert.equal(sortRecordsList(records, 'PRICE_ASC', 'ar')[0].recordId, 'REC-0003');
  assert.equal(sortRecordsList(records, 'PRICE_ASC', 'ar')[3].recordId, 'REC-0004');
});
