import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLineItemTotal,
  computePaidTotal,
  computePaymentState,
  computeRecordPricing,
  formatBasisPoints,
  formatMoney,
  parseDecimalQuantity,
  parseMoneyInput,
  parsePercentToBasisPoints,
} from './money';
import type { CurrencyConfig, PaymentEntry } from './types';

const EGP: CurrencyConfig = {
  label: 'جنيه مصري',
  symbol: 'ج.م',
  decimals: 2,
  symbolPosition: 'AFTER',
};

test('parseMoneyInput accepts Western, Arabic-Indic, Persian digits and Arabic separators', () => {
  assert.equal(parseMoneyInput('1250.50', 2), 125050);
  assert.equal(parseMoneyInput('١٬٢٥٠٫٥٠', 2), 125050);
  assert.equal(parseMoneyInput('۱۲۵۰٫۷۵', 2), 125075);
  assert.equal(parseMoneyInput('100', 0), 100);
  assert.equal(parseMoneyInput('12.345', 3), 12345);
  assert.equal(parseMoneyInput('-50.25', 2, true), -5025);
  assert.equal(parseMoneyInput('-50.25', 2, false), null);
  assert.equal(parseMoneyInput('abc', 2), null);
  assert.equal(parseMoneyInput('', 2), null);
});

test('computeLineItemTotal uses HALF_UP rounding to minor units', () => {
  assert.equal(computeLineItemTotal(10000, '1'), 10000);
  assert.equal(computeLineItemTotal(10000, '2.5'), 25000);
  assert.equal(computeLineItemTotal(10001, '0.5'), 5001); // 5000.5 -> 5001 HALF_UP
  assert.equal(computeLineItemTotal(10001, '1.5'), 15002); // 15001.5 -> 15002 HALF_UP
  assert.equal(parseDecimalQuantity('١٫٥'), '1.5');
});

test('computeRecordPricing leaves final null until line item, adjustment or explicit price exists', () => {
  assert.deepEqual(computeRecordPricing([], 0, false), {
    linesSum: 0,
    finalRequiredPrice: null,
  });
  assert.deepEqual(computeRecordPricing([], 0, true), {
    linesSum: 0,
    finalRequiredPrice: 0,
  });
  assert.deepEqual(
    computeRecordPricing([{ unitPrice: 15000, quantity: '2' }], -2000, true),
    { linesSum: 30000, finalRequiredPrice: 28000 }
  );
});

test('computePaymentState handles unpriced, unpaid, partial, paid (including 0 warranty), overpaid', () => {
  assert.equal(computePaymentState(null, 0), 'UNPRICED');
  assert.equal(computePaymentState(0, 0), 'PAID');
  assert.equal(computePaymentState(10000, 0), 'UNPAID');
  assert.equal(computePaymentState(10000, 4000), 'PARTIAL');
  assert.equal(computePaymentState(10000, 10000), 'PAID');
  assert.equal(computePaymentState(10000, 12000), 'OVERPAID');
});

test('computePaidTotal nets payments minus refunds ignoring voided and deleted', () => {
  const base = {
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    revision: 1,
    deletedAt: null,
    recordUuid: 'rec-1',
    method: 'CASH' as const,
    reference: '',
    paidAt: '2026-12-01T10:00:00Z',
    paidLocalDate: 20788,
    receivedByStaffUuid: null,
    receivedByName: 'أحمد',
    note: '',
    voidedAt: null,
    voidReason: null,
    handoverUuid: null,
  };
  const payments: PaymentEntry[] = [
    { ...base, uuid: 'p1', type: 'PAYMENT', amount: 50000 },
    { ...base, uuid: 'p2', type: 'REFUND', amount: 10000 },
    { ...base, uuid: 'p3', type: 'PAYMENT', amount: 20000, voidedAt: '2026-12-02T10:00:00Z' },
    { ...base, uuid: 'p4', type: 'PAYMENT', amount: 90000, deletedAt: '2026-12-02T10:00:00Z' },
  ];
  assert.equal(computePaidTotal(payments, 'rec-1'), 40000);
});

test('formatMoney and basis points formatting', () => {
  assert.equal(formatMoney(12550, EGP, 'WESTERN'), '125.50 ج.م');
  assert.equal(formatMoney(-50000, EGP, 'ARABIC_INDIC'), '-٥٠٠.٠٠ ج.م');
  assert.equal(parsePercentToBasisPoints('33.33'), 3333);
  assert.equal(formatBasisPoints(3333, 'WESTERN'), '33.33%');
});
