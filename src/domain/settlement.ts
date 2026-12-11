import { formatMoney } from './money';
import type {
  CurrencyConfig,
  Distribution,
  DistributionExpenseMode,
  DistributionPartnerLine,
  Expense,
  ExpenseAllocation,
  IntegrityIssue,
  Partner,
  PaymentAllocation,
  PaymentEntry,
  ServiceRecord,
} from './types';

/**
 * Deterministic largest-remainder split over basis points (sum should be 10000).
 * Ties break by sortOrder asc, then uuid asc.
 */
export function splitByLargestRemainder(
  netBase: number,
  partners: Partner[]
): DistributionPartnerLine[] {
  const livePartners = [...partners]
    .filter((p) => p.deletedAt === null)
    .sort((a, b) => (a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.uuid.localeCompare(b.uuid)));

  if (livePartners.length === 0) return [];
  const totalBp = livePartners.reduce((s, p) => s + p.percentBp, 0);
  if (netBase <= 0 || totalBp <= 0) {
    return livePartners.map((p) => ({
      partnerUuid: p.uuid,
      partnerName: p.name,
      percentBp: p.percentBp,
      amount: 0,
      sortOrder: p.sortOrder,
    }));
  }

  const baseBig = BigInt(netBase);
  const denom = BigInt(totalBp);
  const rows = livePartners.map((p) => {
    const num = baseBig * BigInt(p.percentBp);
    const floorVal = Number(num / denom);
    const rem = num % denom;
    return {
      partner: p,
      floorVal,
      rem,
    };
  });

  const allocatedSum = rows.reduce((s, r) => s + r.floorVal, 0);
  let leftover = netBase - allocatedSum;

  const byRemainder = [...rows].sort((a, b) => {
    if (a.rem !== b.rem) return b.rem > a.rem ? 1 : -1;
    if (a.partner.sortOrder !== b.partner.sortOrder) {
      return a.partner.sortOrder - b.partner.sortOrder;
    }
    return a.partner.uuid.localeCompare(b.partner.uuid);
  });

  const bonusMap = new Map<string, number>();
  for (const row of byRemainder) {
    if (leftover <= 0) break;
    bonusMap.set(row.partner.uuid, (bonusMap.get(row.partner.uuid) ?? 0) + 1);
    leftover -= 1;
  }

  return rows.map((r) => ({
    partnerUuid: r.partner.uuid,
    partnerName: r.partner.name,
    percentBp: r.partner.percentBp,
    amount: r.floorVal + (bonusMap.get(r.partner.uuid) ?? 0),
    sortOrder: r.partner.sortOrder,
  }));
}

export function effectivePaymentAmount(
  payment: PaymentEntry,
  liveRecordUuids: Set<string>
): number {
  if (
    payment.deletedAt !== null ||
    payment.voidedAt !== null ||
    !liveRecordUuids.has(payment.recordUuid)
  ) {
    return 0;
  }
  return payment.type === 'PAYMENT' ? payment.amount : -payment.amount;
}

export function activePaymentAllocationsMap(
  distributions: Distribution[]
): Map<string, number> {
  const map = new Map<string, number>();
  for (const dist of distributions) {
    if (dist.deletedAt !== null || dist.status === 'VOIDED' || dist.isManualOverride) continue;
    for (const alloc of dist.paymentAllocations) {
      map.set(alloc.paymentUuid, (map.get(alloc.paymentUuid) ?? 0) + alloc.amount);
    }
  }
  return map;
}

export function undistributedPaymentAmount(
  payment: PaymentEntry,
  liveRecordUuids: Set<string>,
  allocationsSum: number
): number {
  return effectivePaymentAmount(payment, liveRecordUuids) - allocationsSum;
}

export function effectiveExpenseAmount(expense: Expense): number {
  if (expense.deletedAt !== null) return 0;
  return expense.amount;
}

export function activeExpenseAllocationsMap(
  distributions: Distribution[]
): Map<string, number> {
  const map = new Map<string, number>();
  for (const dist of distributions) {
    if (dist.deletedAt !== null || dist.status === 'VOIDED' || dist.isManualOverride) continue;
    for (const alloc of dist.expenseAllocations) {
      map.set(alloc.expenseUuid, (map.get(alloc.expenseUuid) ?? 0) + alloc.amount);
    }
  }
  return map;
}

export function unsettledExpenseAmount(
  expense: Expense,
  allocationsSum: number
): number {
  return effectiveExpenseAmount(expense) - allocationsSum;
}

export interface CollectorSummary {
  key: string;
  name: string;
  total: number;
  heldTotal: number;
  handedOverTotal: number;
  payments: Array<{
    payment: PaymentEntry;
    recordId: string;
    customerName: string;
  }>;
}

export interface PeriodSummary {
  grossCollected: number;
  collectors: CollectorSummary[];
  totalExpenses: number;
  thirdPartyExpenses: number;
  deductibleExpensesTotal: number;
  netAfterExpenses: number;
  expensesByCategory: Array<{ category: string; total: number; count: number }>;
  expensesByPaidByKind: Array<{ kind: Expense['paidByKind']; total: number; count: number }>;
  periodExpenses: Expense[];
}

export function computePeriodSummary(
  startLocalDate: number,
  endLocalDate: number,
  records: ServiceRecord[],
  payments: PaymentEntry[],
  expenses: Expense[]
): PeriodSummary {
  const recordByUuid = new Map<string, ServiceRecord>();
  for (const r of records) {
    if (r.deletedAt === null) {
      recordByUuid.set(r.uuid, r);
    }
  }

  let grossCollected = 0;
  const collectorMap = new Map<string, CollectorSummary>();

  for (const p of payments) {
    if (p.deletedAt !== null || p.voidedAt !== null) continue;
    const rec = recordByUuid.get(p.recordUuid);
    if (!rec) continue;
    if (p.paidLocalDate < startLocalDate || p.paidLocalDate > endLocalDate) continue;

    const signed = p.type === 'PAYMENT' ? p.amount : -p.amount;
    grossCollected += signed;

    const trimmedName = p.receivedByName.trim();
    const key = p.receivedByStaffUuid
      ? `staff:${p.receivedByStaffUuid}`
      : trimmedName
      ? `name:${trimmedName.toLowerCase()}`
      : 'unspecified';
    const displayName = trimmedName || 'غير محدد';

    let entry = collectorMap.get(key);
    if (!entry) {
      entry = {
        key,
        name: displayName,
        total: 0,
        heldTotal: 0,
        handedOverTotal: 0,
        payments: [],
      };
      collectorMap.set(key, entry);
    }
    entry.total += signed;
    if (p.handoverUuid) {
      entry.handedOverTotal += signed;
    } else {
      entry.heldTotal += signed;
    }
    entry.payments.push({
      payment: p,
      recordId: rec.recordId,
      customerName: rec.customerName,
    });
  }

  const collectors = [...collectorMap.values()].sort((a, b) => b.total - a.total);

  const periodExpenses = expenses.filter(
    (e) =>
      e.deletedAt === null &&
      e.expenseLocalDate >= startLocalDate &&
      e.expenseLocalDate <= endLocalDate
  );

  let totalExpenses = 0;
  let thirdPartyExpenses = 0;
  let deductibleExpensesTotal = 0;
  const catMap = new Map<string, { category: string; total: number; count: number }>();
  const kindMap = new Map<Expense['paidByKind'], { kind: Expense['paidByKind']; total: number; count: number }>();

  for (const e of periodExpenses) {
    totalExpenses += e.amount;
    if (e.paidByKind === 'THIRD_PARTY') {
      thirdPartyExpenses += e.amount;
    } else {
      deductibleExpensesTotal += e.amount;
    }

    const cat = e.category.trim() || 'أخرى';
    const catItem = catMap.get(cat) ?? { category: cat, total: 0, count: 0 };
    catItem.total += e.amount;
    catItem.count += 1;
    catMap.set(cat, catItem);

    const kindItem = kindMap.get(e.paidByKind) ?? { kind: e.paidByKind, total: 0, count: 0 };
    kindItem.total += e.amount;
    kindItem.count += 1;
    kindMap.set(e.paidByKind, kindItem);
  }

  return {
    grossCollected,
    collectors,
    totalExpenses,
    thirdPartyExpenses,
    deductibleExpensesTotal,
    netAfterExpenses: grossCollected - deductibleExpensesTotal,
    expensesByCategory: [...catMap.values()].sort((a, b) => b.total - a.total),
    expensesByPaidByKind: [...kindMap.values()].sort((a, b) => b.total - a.total),
    periodExpenses,
  };
}

export interface AvailableExpenseCandidate {
  expense: Expense;
  remaining: number; // unsettled amount
  bucket: 'IN_RANGE' | 'EARLIER' | 'CREDIT' | 'SEPARATE_OR_THIRD_PARTY';
  isThirdParty: boolean;
  isHandledSeparately: boolean;
}

export interface SettlementPool {
  inRangePayments: Array<{ payment: PaymentEntry; remainder: number }>;
  earlierPayments: Array<{ payment: PaymentEntry; remainder: number }>;
  expenseCandidates: AvailableExpenseCandidate[];
  overlappingDistributions: Array<{
    distribution: Distribution;
    amountInRange: number;
  }>;
}

export function buildSettlementPool(
  startLocalDate: number,
  endLocalDate: number,
  records: ServiceRecord[],
  payments: PaymentEntry[],
  expenses: Expense[],
  distributions: Distribution[]
): SettlementPool {
  const liveRecordUuids = new Set(
    records.filter((r) => r.deletedAt === null).map((r) => r.uuid)
  );
  const payAllocMap = activePaymentAllocationsMap(distributions);
  const expAllocMap = activeExpenseAllocationsMap(distributions);

  const inRangePayments: Array<{ payment: PaymentEntry; remainder: number }> = [];
  const earlierPayments: Array<{ payment: PaymentEntry; remainder: number }> = [];

  for (const p of payments) {
    const rem = undistributedPaymentAmount(p, liveRecordUuids, payAllocMap.get(p.uuid) ?? 0);
    if (rem === 0) continue;
    if (p.paidLocalDate >= startLocalDate && p.paidLocalDate <= endLocalDate) {
      inRangePayments.push({ payment: p, remainder: rem });
    } else if (p.paidLocalDate < startLocalDate) {
      earlierPayments.push({ payment: p, remainder: rem });
    }
  }

  const expenseCandidates: AvailableExpenseCandidate[] = [];
  for (const e of expenses) {
    const rem = unsettledExpenseAmount(e, expAllocMap.get(e.uuid) ?? 0);
    if (rem === 0) continue;
    if (rem < 0) {
      // Credit returning money to the pool: auto-included if in range or earlier
      if (e.expenseLocalDate <= endLocalDate) {
        expenseCandidates.push({
          expense: e,
          remaining: rem,
          bucket: 'CREDIT',
          isThirdParty: e.paidByKind === 'THIRD_PARTY',
          isHandledSeparately: e.deductionPolicy === 'HANDLED_SEPARATELY',
        });
      }
      continue;
    }
    if (e.expenseLocalDate > endLocalDate) continue;
    const isThirdParty = e.paidByKind === 'THIRD_PARTY';
    const isHandledSeparately = e.deductionPolicy === 'HANDLED_SEPARATELY';
    let bucket: AvailableExpenseCandidate['bucket'];
    if (isThirdParty || isHandledSeparately) {
      bucket = 'SEPARATE_OR_THIRD_PARTY';
    } else if (e.expenseLocalDate >= startLocalDate) {
      bucket = 'IN_RANGE';
    } else {
      bucket = 'EARLIER';
    }
    expenseCandidates.push({
      expense: e,
      remaining: rem,
      bucket,
      isThirdParty,
      isHandledSeparately,
    });
  }

  const paymentByUuid = new Map(payments.map((p) => [p.uuid, p]));
  const overlappingDistributions: SettlementPool['overlappingDistributions'] = [];
  for (const dist of distributions) {
    if (dist.deletedAt !== null || dist.status === 'VOIDED') continue;
    const spansOverlap = dist.startLocalDate <= endLocalDate && dist.endLocalDate >= startLocalDate;
    let amountInRange = 0;
    if (!dist.isManualOverride) {
      for (const alloc of dist.paymentAllocations) {
        const pay = paymentByUuid.get(alloc.paymentUuid);
        if (pay && pay.paidLocalDate >= startLocalDate && pay.paidLocalDate <= endLocalDate) {
          amountInRange += alloc.amount;
        }
      }
    } else if (spansOverlap) {
      amountInRange = dist.netBase;
    }
    if (spansOverlap || amountInRange !== 0) {
      overlappingDistributions.push({ distribution: dist, amountInRange });
    }
  }

  return {
    inRangePayments,
    earlierPayments,
    expenseCandidates,
    overlappingDistributions,
  };
}

export interface BuiltDistributionProposal {
  grossIncluded: number;
  expensesDeducted: number;
  netBase: number;
  paymentAllocations: Omit<PaymentAllocation, 'distributionUuid'>[];
  expenseAllocations: Omit<ExpenseAllocation, 'distributionUuid'>[];
  partnerLines: DistributionPartnerLine[];
  statementAr: string;
  statementEn: string;
  isDeficit: boolean;
  canConfirm: boolean;
  blockReason: string | null;
}

export function buildDistributionProposal(params: {
  includeEarlierItems: boolean;
  expenseMode: DistributionExpenseMode | null;
  selectedExpenseAmounts: Record<string, number>; // positive amount per expenseUuid
  pool: SettlementPool;
  partners: Partner[];
  currency: CurrencyConfig;
  manualOverrideAmount?: number | null;
  overrideNote?: string;
}): BuiltDistributionProposal {
  const {
    includeEarlierItems,
    expenseMode,
    selectedExpenseAmounts,
    pool,
    partners,
    currency,
    manualOverrideAmount,
    overrideNote,
  } = params;

  const isManualOverride =
    manualOverrideAmount !== undefined && manualOverrideAmount !== null;

  const paymentRows = includeEarlierItems
    ? [...pool.inRangePayments, ...pool.earlierPayments]
    : [...pool.inRangePayments];

  const grossIncluded = isManualOverride
    ? manualOverrideAmount
    : paymentRows.reduce((s, r) => s + r.remainder, 0);

  const paymentAllocations: Omit<PaymentAllocation, 'distributionUuid'>[] = isManualOverride
    ? []
    : paymentRows.map((r, idx) => ({
        uuid: `palloc-${idx}-${r.payment.uuid}`,
        paymentUuid: r.payment.uuid,
        amount: r.remainder,
      }));

  let expensesDeducted = 0;
  const expenseAllocations: Omit<ExpenseAllocation, 'distributionUuid'>[] = [];

  if (!isManualOverride && expenseMode === 'DEDUCTED') {
    for (let i = 0; i < pool.expenseCandidates.length; i++) {
      const c = pool.expenseCandidates[i];
      if (c.bucket === 'EARLIER' && !includeEarlierItems) continue;

      if (c.bucket === 'CREDIT') {
        // Negative remainder returns money to pool: amount = remaining (< 0)
        expensesDeducted += c.remaining;
        expenseAllocations.push({
          uuid: `ealloc-${i}-${c.expense.uuid}`,
          expenseUuid: c.expense.uuid,
          amount: c.remaining,
        });
      } else {
        const chosen = selectedExpenseAmounts[c.expense.uuid] ?? 0;
        if (chosen > 0) {
          const clamped = Math.min(chosen, c.remaining);
          expensesDeducted += clamped;
          expenseAllocations.push({
            uuid: `ealloc-${i}-${c.expense.uuid}`,
            expenseUuid: c.expense.uuid,
            amount: clamped,
          });
        }
      }
    }
  }

  const netBase = isManualOverride ? manualOverrideAmount : grossIncluded - expensesDeducted;
  const isDeficit = netBase <= 0;

  const livePartners = partners.filter((p) => p.deletedAt === null);
  const totalBp = livePartners.reduce((s, p) => s + p.percentBp, 0);

  let blockReason: string | null = null;
  if (!isManualOverride && expenseMode === null) {
    blockReason = 'EXPENSE_CHOICE_REQUIRED';
  } else if (isDeficit) {
    blockReason = netBase < 0 ? 'DEFICIT' : 'NOTHING_TO_DISTRIBUTE';
  } else if (totalBp !== 10000) {
    blockReason = 'PARTNER_PERCENT_NOT_100';
  } else if (isManualOverride && !(overrideNote ?? '').trim()) {
    blockReason = 'OVERRIDE_NOTE_REQUIRED';
  }

  const partnerLines = isDeficit
    ? livePartners.map((p) => ({
        partnerUuid: p.uuid,
        partnerName: p.name,
        percentBp: p.percentBp,
        amount: 0,
        sortOrder: p.sortOrder,
      }))
    : splitByLargestRemainder(netBase, livePartners);

  const grossStrAr = formatMoney(grossIncluded, currency, 'WESTERN', true);
  const expStrAr = formatMoney(expensesDeducted, currency, 'WESTERN', true);

  const statementAr =
    expenseMode === 'DEDUCTED'
      ? `تم التوزيع من إجمالي المحصّل (${grossStrAr}) بعد خصم مصاريف بقيمة (${expStrAr})`
      : `تم التوزيع من إجمالي المحصّل (${grossStrAr}) بدون خصم مصاريف`;

  const statementEn =
    expenseMode === 'DEDUCTED'
      ? `Distributed from total collected (${grossStrAr}) after deducting expenses of (${expStrAr})`
      : `Distributed from total collected (${grossStrAr}) without deducting expenses`;

  return {
    grossIncluded,
    expensesDeducted,
    netBase,
    paymentAllocations,
    expenseAllocations,
    partnerLines,
    statementAr,
    statementEn,
    isDeficit,
    canConfirm: blockReason === null,
    blockReason,
  };
}

/**
 * Conservation invariant (Section 11):
 * sum(netBase of active non-override distributions) + sum(undistributed(payments)) - sum(unsettled(expenses))
 * === sum(effective(payments)) - sum(effective(expenses))
 */
export function verifyConservationInvariant(
  records: ServiceRecord[],
  payments: PaymentEntry[],
  expenses: Expense[],
  distributions: Distribution[]
): {
  valid: boolean;
  lhs: number;
  rhs: number;
  delta: number;
  issues: IntegrityIssue[];
} {
  const liveRecordUuids = new Set(records.filter((r) => r.deletedAt === null).map((r) => r.uuid));
  const paymentByUuid = new Map(payments.map((p) => [p.uuid, p]));
  const expenseByUuid = new Map(expenses.map((e) => [e.uuid, e]));

  const payAllocMap = activePaymentAllocationsMap(distributions);
  const expAllocMap = activeExpenseAllocationsMap(distributions);
  const issues: IntegrityIssue[] = [];

  // Check referential & sign / over-allocation integrity
  for (const dist of distributions) {
    if (dist.deletedAt !== null || dist.status === 'VOIDED' || dist.isManualOverride) continue;
    const sumPay = dist.paymentAllocations.reduce((s, a) => s + a.amount, 0);
    const sumExp = dist.expenseAllocations.reduce((s, a) => s + a.amount, 0);
    if (sumPay - sumExp !== dist.netBase) {
      issues.push({
        code: 'DIST_NET_MISMATCH',
        severity: 'ERROR',
        message: `Distribution ${dist.uuid} netBase mismatch`,
      });
    }
    for (const a of dist.paymentAllocations) {
      if (!paymentByUuid.has(a.paymentUuid)) {
        issues.push({
          code: 'ORPHAN_PAYMENT_ALLOC',
          severity: 'ERROR',
          message: `PaymentAllocation references missing payment ${a.paymentUuid}`,
        });
      }
    }
    for (const a of dist.expenseAllocations) {
      if (!expenseByUuid.has(a.expenseUuid)) {
        issues.push({
          code: 'ORPHAN_EXPENSE_ALLOC',
          severity: 'ERROR',
          message: `ExpenseAllocation references missing expense ${a.expenseUuid}`,
        });
      }
    }
  }

  let sumDistNet = 0;
  for (const dist of distributions) {
    if (dist.deletedAt !== null || dist.status === 'VOIDED' || dist.isManualOverride) continue;
    sumDistNet += dist.netBase;
  }

  let sumEffectivePay = 0;
  let sumUndistPay = 0;
  for (const p of payments) {
    const eff = effectivePaymentAmount(p, liveRecordUuids);
    const alloc = payAllocMap.get(p.uuid) ?? 0;
    const undist = eff - alloc;
    sumEffectivePay += eff;
    sumUndistPay += undist;

    if (eff > 0 && alloc > eff) {
      issues.push({
        code: 'PAYMENT_OVER_ALLOCATED',
        severity: 'WARNING',
        message: `Payment ${p.uuid} has allocations exceeding current effective amount (delta ${undist})`,
      });
    }
  }

  let sumEffectiveExp = 0;
  let sumUnsettledExp = 0;
  for (const e of expenses) {
    const eff = effectiveExpenseAmount(e);
    const alloc = expAllocMap.get(e.uuid) ?? 0;
    const unset = eff - alloc;
    sumEffectiveExp += eff;
    sumUnsettledExp += unset;

    if (eff > 0 && alloc > eff) {
      issues.push({
        code: 'EXPENSE_OVER_ALLOCATED',
        severity: 'WARNING',
        message: `Expense ${e.expenseNo} has deductions exceeding current effective amount (credit ${unset})`,
      });
    }
  }

  const lhs = sumDistNet + sumUndistPay - sumUnsettledExp;
  const rhs = sumEffectivePay - sumEffectiveExp;
  const delta = lhs - rhs;
  if (delta !== 0) {
    issues.push({
      code: 'CONSERVATION_VIOLATED',
      severity: 'ERROR',
      message: `Conservation invariant violated by ${delta}`,
    });
  }

  return {
    valid: delta === 0 && issues.filter((i) => i.severity === 'ERROR').length === 0,
    lhs,
    rhs,
    delta,
    issues,
  };
}

export function detectAffectedDistributionsForPaymentEdit(
  paymentUuids: string[],
  distributions: Distribution[]
): Array<{ distribution: Distribution; allocatedAmount: number }> {
  const targetSet = new Set(paymentUuids);
  const affected: Array<{ distribution: Distribution; allocatedAmount: number }> = [];
  for (const dist of distributions) {
    if (dist.deletedAt !== null || dist.status === 'VOIDED' || dist.isManualOverride) continue;
    const allocatedAmount = dist.paymentAllocations
      .filter((a) => targetSet.has(a.paymentUuid))
      .reduce((s, a) => s + a.amount, 0);
    if (allocatedAmount !== 0) {
      affected.push({ distribution: dist, allocatedAmount });
    }
  }
  return affected;
}

export function detectAffectedDistributionsForExpenseEdit(
  expenseUuid: string,
  distributions: Distribution[]
): Array<{ distribution: Distribution; allocatedAmount: number }> {
  const affected: Array<{ distribution: Distribution; allocatedAmount: number }> = [];
  for (const dist of distributions) {
    if (dist.deletedAt !== null || dist.status === 'VOIDED' || dist.isManualOverride) continue;
    const allocatedAmount = dist.expenseAllocations
      .filter((a) => a.expenseUuid === expenseUuid)
      .reduce((s, a) => s + a.amount, 0);
    if (allocatedAmount !== 0) {
      affected.push({ distribution: dist, allocatedAmount });
    }
  }
  return affected;
}
