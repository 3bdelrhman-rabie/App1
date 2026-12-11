import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDistributionProposal,
  buildSettlementPool,
  computePeriodSummary,
  splitByLargestRemainder,
  verifyConservationInvariant,
} from './settlement';
import type {
  CurrencyConfig,
  Distribution,
  Expense,
  Partner,
  PaymentEntry,
  ServiceRecord,
} from './types';

const EGP: CurrencyConfig = {
  label: 'جنيه مصري',
  symbol: 'ج.م',
  decimals: 2,
  symbolPosition: 'AFTER',
};

function makePartner(uuid: string, name: string, percentBp: number, sortOrder: number): Partner {
  return {
    uuid,
    name,
    percentBp,
    sortOrder,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    revision: 1,
    deletedAt: null,
  };
}

function makeRecord(uuid: string, recordId: string, deletedAt: string | null = null): ServiceRecord {
  return {
    uuid,
    seq: 1,
    recordId,
    draftUuid: null,
    customerName: 'عميل',
    customerNameNormalized: 'عميل',
    phone1: '01012345678',
    phone1Normalized: '+201012345678',
    phone2: '',
    phone2Normalized: '',
    deviceType: 'موبايل',
    deviceBrand: '',
    deviceModel: '',
    deviceSerial: '',
    deviceSerialNormalized: '',
    accessories: '',
    externalRef: '',
    receivedAt: '2026-12-01T10:00:00Z',
    intakeCondition: '',
    agreedPickupDate: null,
    initialEstimate: null,
    adjustment: 0,
    adjustmentNote: '',
    hasExplicitPrice: true,
    finalRequiredPrice: 10000,
    paidTotal: 0,
    status: 'READY',
    inspectionStartedAt: null,
    repairCompletedAt: null,
    deliveredAt: null,
    deliveredLocalDate: null,
    faultType: '',
    repairDescription: '',
    technicianNotes: '',
    customerConfirmed: false,
    customerConfirmedAt: null,
    varianceNote: '',
    isWarranty: false,
    linkedRecordUuid: null,
    warrantyDays: null,
    warrantyNote: '',
    lineItems: [],
    listPicks: [],
    notes: [],
    driveFolderId: null,
    searchText: '',
    syncState: 'SYNCED',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    revision: 1,
    deletedAt,
  };
}

function makePayment(
  uuid: string,
  recordUuid: string,
  amount: number,
  paidLocalDate: number,
  type: 'PAYMENT' | 'REFUND' = 'PAYMENT',
  receivedByName = 'أحمد',
  voidedAt: string | null = null
): PaymentEntry {
  return {
    uuid,
    recordUuid,
    type,
    amount,
    method: 'CASH',
    reference: '',
    paidAt: '2026-12-05T10:00:00Z',
    paidLocalDate,
    receivedByStaffUuid: null,
    receivedByName,
    note: '',
    voidedAt,
    voidReason: null,
    handoverUuid: null,
    createdAt: '2026-12-05T10:00:00Z',
    updatedAt: '2026-12-05T10:00:00Z',
    revision: 1,
    deletedAt: null,
  };
}

function makeExpense(
  uuid: string,
  expenseNo: string,
  amount: number,
  expenseLocalDate: number,
  paidByKind: Expense['paidByKind'] = 'OWNER',
  deductionPolicy: Expense['deductionPolicy'] = 'OFFER',
  deletedAt: string | null = null
): Expense {
  return {
    uuid,
    seq: 1,
    expenseNo,
    draftUuid: null,
    amount,
    expenseLocalDate,
    expenseAt: '2026-12-05T12:00:00Z',
    category: 'إيجار',
    categorySourceListUuid: null,
    categorySourceItemUuid: null,
    categorySourceListName: null,
    categoryAttributesSnapshotJson: '{}',
    payee: 'المؤجر',
    payeeStaffUuid: null,
    note: '',
    reference: '',
    paidByKind,
    paidByStaffUuid: null,
    paidByName: 'المالك',
    deductionPolicy,
    relatedRecordUuid: null,
    deleteReason: null,
    searchText: '',
    syncState: 'SYNCED',
    driveFolderId: null,
    createdAt: '2026-12-05T12:00:00Z',
    updatedAt: '2026-12-05T12:00:00Z',
    revision: 1,
    deletedAt,
  };
}

test('splitByLargestRemainder guarantees exact sum and deterministic ties', () => {
  const partners = [
    makePartner('b', 'شريك ب', 3333, 1),
    makePartner('a', 'شريك أ', 3333, 0),
    makePartner('c', 'شريك ج', 3334, 2),
  ];
  const lines = splitByLargestRemainder(10001, partners);
  assert.equal(
    lines.reduce((s, l) => s + l.amount, 0),
    10001
  );
  // 10001 * 3333 / 10000 = 3333.3333 (rem 3333)
  // 10001 * 3334 / 10000 = 3334.3334 (rem 3334) -> c gets the +1 remainder
  assert.equal(lines.find((l) => l.partnerUuid === 'c')?.amount, 3335);
});

test('Period summary excludes THIRD_PARTY expenses from Net After Expenses and keeps collector invariant', () => {
  const records = [makeRecord('r1', 'REC-0001')];
  const payments = [
    makePayment('p1', 'r1', 50000, 20790, 'PAYMENT', 'أحمد'),
    makePayment('p2', 'r1', 10000, 20790, 'REFUND', 'أحمد'),
    makePayment('p3', 'r1', 30000, 20790, 'PAYMENT', 'سارة'),
  ];
  const expenses = [
    makeExpense('e1', 'EXP-0001', 20000, 20790, 'OWNER', 'OFFER'),
    makeExpense('e2', 'EXP-0002', 15000, 20790, 'THIRD_PARTY', 'HANDLED_SEPARATELY'),
  ];
  const summary = computePeriodSummary(20790, 20790, records, payments, expenses);
  assert.equal(summary.grossCollected, 70000);
  assert.equal(
    summary.collectors.reduce((s, c) => s + c.total, 0),
    summary.grossCollected
  );
  assert.equal(summary.totalExpenses, 35000);
  assert.equal(summary.thirdPartyExpenses, 15000);
  assert.equal(summary.netAfterExpenses, 50000); // 70000 - 20000
});

test('Deficit blocks confirm and never consumes allocations', () => {
  const records = [makeRecord('r1', 'REC-0001')];
  const payments = [makePayment('p1', 'r1', 10000, 20790)];
  const expenses = [makeExpense('e1', 'EXP-0001', 25000, 20790)];
  const partners = [makePartner('p1', 'شريك 1', 10000, 0)];
  const pool = buildSettlementPool(20790, 20790, records, payments, expenses, []);
  const proposal = buildDistributionProposal({
    includeEarlierItems: true,
    expenseMode: 'DEDUCTED',
    selectedExpenseAmounts: { e1: 25000 },
    pool,
    partners,
    currency: EGP,
  });
  assert.equal(proposal.netBase, -15000);
  assert.equal(proposal.isDeficit, true);
  assert.equal(proposal.canConfirm, false);
  assert.equal(proposal.blockReason, 'DEFICIT');
});

test('Seeded randomized sequences strictly preserve the settlement conservation invariant', () => {
  // Deterministic PRNG (Mulberry32)
  let seed = 20261209;
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randInt = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;

  const partners = [
    makePartner('part-1', 'مالك 1', 6000, 0),
    makePartner('part-2', 'مالك 2', 4000, 1),
  ];
  const records: ServiceRecord[] = [
    makeRecord('rec-1', 'REC-0001'),
    makeRecord('rec-2', 'REC-0002'),
  ];
  const payments: PaymentEntry[] = [];
  const expenses: Expense[] = [];
  const distributions: Distribution[] = [];

  for (let step = 0; step < 120; step++) {
    const day = randInt(20780, 20795);
    const action = randInt(0, 6);

    if (action === 0) {
      // Add payment or refund
      const rec = records[randInt(0, records.length - 1)];
      payments.push(
        makePayment(
          `pay-${step}`,
          rec.uuid,
          randInt(500, 25000),
          day,
          rand() < 0.85 ? 'PAYMENT' : 'REFUND'
        )
      );
    } else if (action === 1 && payments.length > 0) {
      // Edit or void a payment
      const p = payments[randInt(0, payments.length - 1)];
      if (rand() < 0.5) {
        p.amount = randInt(100, 30000);
      } else {
        p.voidedAt = p.voidedAt ? null : '2026-12-09T10:00:00Z';
      }
    } else if (action === 2) {
      // Add expense
      expenses.push(
        makeExpense(
          `exp-${step}`,
          `EXP-${String(step).padStart(4, '0')}`,
          randInt(200, 12000),
          day,
          rand() < 0.8 ? 'OWNER' : 'THIRD_PARTY',
          'OFFER'
        )
      );
    } else if (action === 3 && expenses.length > 0) {
      // Edit, delete, or restore expense
      const e = expenses[randInt(0, expenses.length - 1)];
      const op = randInt(0, 2);
      if (op === 0) e.amount = randInt(100, 15000);
      else if (op === 1) e.deletedAt = '2026-12-09T11:00:00Z';
      else e.deletedAt = null;
    } else if (action === 4 || action === 5) {
      // Attempt distribution over a random window
      const s = randInt(20780, 20790);
      const e = s + randInt(0, 6);
      const pool = buildSettlementPool(s, e, records, payments, expenses, distributions);
      const selected: Record<string, number> = {};
      for (const c of pool.expenseCandidates) {
        if (c.bucket === 'IN_RANGE' || c.bucket === 'EARLIER') {
          if (rand() < 0.7) {
            selected[c.expense.uuid] = rand() < 0.8 ? c.remaining : Math.max(1, Math.floor(c.remaining / 2));
          }
        }
      }
      const mode = rand() < 0.75 ? 'DEDUCTED' : 'NOT_DEDUCTED';
      const proposal = buildDistributionProposal({
        includeEarlierItems: rand() < 0.8,
        expenseMode: mode,
        selectedExpenseAmounts: selected,
        pool,
        partners,
        currency: EGP,
      });

      if (proposal.canConfirm) {
        const distUuid = `dist-${step}`;
        distributions.push({
          uuid: distUuid,
          confirmedAt: '2026-12-09T12:00:00Z',
          startLocalDate: s,
          endLocalDate: e,
          expenseMode: mode,
          grossIncluded: proposal.grossIncluded,
          expensesDeducted: proposal.expensesDeducted,
          netBase: proposal.netBase,
          isManualOverride: false,
          overrideNote: '',
          statementAr: proposal.statementAr,
          statementEn: proposal.statementEn,
          partnerLines: proposal.partnerLines,
          paymentAllocations: proposal.paymentAllocations.map((a) => ({
            ...a,
            distributionUuid: distUuid,
          })),
          expenseAllocations: proposal.expenseAllocations.map((a) => ({
            ...a,
            distributionUuid: distUuid,
          })),
          status: 'ACTIVE',
          voidedAt: null,
          voidReason: null,
          adjustedDeltaNote: null,
          adjustedDeltaAmount: 0,
          createdAt: '2026-12-09T12:00:00Z',
          updatedAt: '2026-12-09T12:00:00Z',
          revision: 1,
          deletedAt: null,
        });
      }
    } else if (action === 6 && distributions.length > 0) {
      // Void an active distribution
      const active = distributions.filter((d) => d.status === 'ACTIVE');
      if (active.length > 0) {
        const target = active[randInt(0, active.length - 1)];
        target.status = 'VOIDED';
        target.voidedAt = '2026-12-09T13:00:00Z';
        target.voidReason = 'Test void';
      }
    }

    const check = verifyConservationInvariant(records, payments, expenses, distributions);
    assert.equal(
      check.delta,
      0,
      `Step ${step}: conservation delta was ${check.delta} (lhs=${check.lhs}, rhs=${check.rhs})`
    );
  }
});
