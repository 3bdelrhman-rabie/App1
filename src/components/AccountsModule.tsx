import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Pencil,
  Plus,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { exportAccountsCsv, shareOrDownloadFile } from '../data/db';
import { generateDistributionPdfBlob } from '../data/pdfExport';
import { getPaidByKindLabel, getPaymentMethodLabel } from '../domain/i18n';
import {
  formatBasisPoints,
  formatDigitsForDisplay,
  formatMinorToInput,
  formatMoney,
  parseMoneyInput,
  parsePercentToBasisPoints,
} from '../domain/money';
import {
  buildDistributionProposal,
  buildSettlementPool,
  computePeriodSummary,
  type CollectorSummary,
} from '../domain/settlement';
import {
  computePeriodBounds,
  epochDayToIsoDate,
  formatEpochDay,
  formatInstantDisplay,
  isoDateToEpochDay,
} from '../domain/time';
import type {
  Distribution,
  DistributionExpenseMode,
  Partner,
  PeriodPreset,
} from '../domain/types';
import { useShopStore, useTodayLocalDate } from '../state/useShopStore';
import { CloudItemSyncButton } from './CloudItemSyncButton';
import { MoneyText } from './MoneyText';

export const AccountsModule: React.FC = () => {
  const {
    state,
    strings,
    showToast,
    requestConfirm,
    confirmDistribution,
    voidDistribution,
    markHandover,
    revertHandover,
    updateState,
  } = useShopStore();
  const todayDay = useTodayLocalDate();

  const [preset, setPreset] = useState<PeriodPreset>('CURRENT_MONTH');
  const [xDays, setXDays] = useState(7);
  const [xMonths, setXMonths] = useState(3);
  const [customStartStr, setCustomStartStr] = useState(epochDayToIsoDate(todayDay - 30));
  const [customEndStr, setCustomEndStr] = useState(epochDayToIsoDate(todayDay));

  const [activeTab, setActiveTab] = useState<'CALCULATOR' | 'HISTORY'>('CALCULATOR');
  const [expenseBreakdownMode, setExpenseBreakdownMode] = useState<'CATEGORY' | 'PAID_BY'>(
    'CATEGORY'
  );
  const [selectedCollector, setSelectedCollector] = useState<CollectorSummary | null>(null);
  const [handoverNote, setHandoverNote] = useState('');

  // Calculator state
  const [includeEarlier, setIncludeEarlier] = useState<boolean>(
    state?.settings.earlierItemsToggleDefault ?? true
  );
  const [expenseMode, setExpenseMode] = useState<DistributionExpenseMode | null>(null);
  const [selectedExpenseAmounts, setSelectedExpenseAmounts] = useState<Record<string, number>>({});
  const [partialExpenseInputs, setPartialExpenseInputs] = useState<Record<string, string>>({});
  const [showSeparateGroup, setShowSeparateGroup] = useState(false);

  // Manual override
  const [overrideEnabled, setOverrideEnabled] = useState(false);
  const [overrideAmountStr, setOverrideAmountStr] = useState('');
  const [overrideNote, setOverrideNote] = useState('');

  // Confirm & view modals
  const [confirmSheetOpen, setConfirmSheetOpen] = useState(false);
  const [showPeriodExpensesModal, setShowPeriodExpensesModal] = useState(false);
  const [historyExpensesTarget, setHistoryExpensesTarget] = useState<Distribution | null>(null);
  const [pdfBusyUuid, setPdfBusyUuid] = useState<string | null>(null);

  // Partner inline add/edit
  const [newPartnerName, setNewPartnerName] = useState('');
  const [newPartnerPct, setNewPartnerPct] = useState('');
  const [editingPartnerUuid, setEditingPartnerUuid] = useState<string | null>(null);
  const [editPartnerName, setEditPartnerName] = useState('');
  const [editPartnerPct, setEditPartnerPct] = useState('');

  // Void modal
  const [voidTarget, setVoidTarget] = useState<Distribution | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const bounds = useMemo(
    () =>
      computePeriodBounds(preset, todayDay, {
        xDays,
        xMonths,
        customStart: isoDateToEpochDay(customStartStr) ?? todayDay,
        customEnd: isoDateToEpochDay(customEndStr) ?? todayDay,
      }),
    [preset, todayDay, xDays, xMonths, customStartStr, customEndStr]
  );

  const records = state?.records ?? [];
  const payments = state?.payments ?? [];
  const expenses = state?.expenses ?? [];
  const partners = state?.partners ?? [];
  const distributions = state?.distributions ?? [];
  const handovers = state?.handovers ?? [];
  const settings = state?.settings;

  const summary = useMemo(
    () => computePeriodSummary(bounds.start, bounds.end, records, payments, expenses),
    [bounds.start, bounds.end, records, payments, expenses]
  );

  const expensesFingerprint = useMemo(
    () =>
      expenses
        .map(
          (e) =>
            `${e.uuid}:${e.revision}:${e.amount}:${e.expenseLocalDate}:${e.deductionPolicy}:${
              e.deletedAt ?? ''
            }`
        )
        .join('|'),
    [expenses]
  );

  const distributionsFingerprint = useMemo(
    () =>
      distributions
        .map(
          (d) =>
            `${d.uuid}:${d.revision}:${d.status}:${d.expenseAllocations.length}:${d.paymentAllocations.length}`
        )
        .join('|'),
    [distributions]
  );

  const pool = useMemo(
    () => buildSettlementPool(bounds.start, bounds.end, records, payments, expenses, distributions),
    [bounds.start, bounds.end, records, payments, expenses, distributions]
  );

  // Sync default expense mode & pre-checked expenses whenever bounds, settings, or content change
  useEffect(() => {
    if (!settings) return;
    const offerable = pool.expenseCandidates.filter(
      (c) =>
        c.bucket === 'IN_RANGE' ||
        (c.bucket === 'EARLIER' && includeEarlier) ||
        c.bucket === 'CREDIT'
    );
    if (offerable.length === 0) {
      setExpenseMode('NOT_DEDUCTED');
    } else if (settings.defaultExpenseHandling === 'DEDUCT') {
      setExpenseMode('DEDUCTED');
    } else if (settings.defaultExpenseHandling === 'DO_NOT_DEDUCT') {
      setExpenseMode('NOT_DEDUCTED');
    } else {
      setExpenseMode(null);
    }

    const defaults: Record<string, number> = {};
    for (const c of pool.expenseCandidates) {
      if (c.bucket === 'IN_RANGE' || (c.bucket === 'EARLIER' && includeEarlier)) {
        defaults[c.expense.uuid] = c.remaining;
      }
    }
    setSelectedExpenseAmounts(defaults);
    setPartialExpenseInputs({});
  }, [
    bounds.start,
    bounds.end,
    includeEarlier,
    settings?.defaultExpenseHandling,
    expensesFingerprint,
    distributionsFingerprint,
  ]);

  const overrideMinor =
    overrideEnabled && settings
      ? parseMoneyInput(overrideAmountStr, settings.currency.decimals, false)
      : null;

  const proposal = useMemo(
    () =>
      buildDistributionProposal({
        includeEarlierItems: includeEarlier,
        expenseMode,
        selectedExpenseAmounts,
        pool,
        partners,
        currency: settings?.currency ?? {
          label: 'جنيه مصري',
          symbol: 'ج.م',
          decimals: 2,
          symbolPosition: 'AFTER',
        },
        manualOverrideAmount: overrideMinor,
        overrideNote,
      }),
    [
      includeEarlier,
      expenseMode,
      selectedExpenseAmounts,
      pool,
      partners,
      settings?.currency,
      overrideMinor,
      overrideNote,
    ]
  );

  if (!state || !settings) return null;
  const isAr = settings.language === 'ar';

  const livePartners = partners
    .filter((p) => p.deletedAt === null)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const totalPartnerBp = livePartners.reduce((s, p) => s + p.percentBp, 0);

  const offerableCount = pool.expenseCandidates.filter(
    (c) => c.bucket === 'IN_RANGE' || (c.bucket === 'EARLIER' && includeEarlier) || c.bucket === 'CREDIT'
  ).length;
  const separateCandidates = pool.expenseCandidates.filter(
    (c) => c.bucket === 'SEPARATE_OR_THIRD_PARTY'
  );

  const periodExpensesList = useMemo(
    () =>
      expenses
        .filter(
          (e) =>
            e.deletedAt === null &&
            e.expenseLocalDate >= bounds.start &&
            e.expenseLocalDate <= bounds.end
        )
        .sort((a, b) => b.expenseAt.localeCompare(a.expenseAt)),
    [expenses, bounds.start, bounds.end]
  );

  const handleToggleExpense = async (uuid: string, remaining: number, isThirdParty: boolean) => {
    const currentlyChecked =
      Object.prototype.hasOwnProperty.call(selectedExpenseAmounts, uuid) &&
      ((selectedExpenseAmounts[uuid] ?? 0) > 0 || partialExpenseInputs[uuid] !== undefined);
    if (!currentlyChecked && isThirdParty) {
      const ok = await requestConfirm({
        title: isAr ? 'مصروف طرف ثالث' : 'Third-Party Expense',
        message: isAr
          ? 'مصروف طرف ثالث: خصمه يطرح مبلغاً لم يدفعه المحل فعلياً. هل تريد خصمه على أي حال؟'
          : 'Third-party expense: deducting it removes cash the shop never spent. Deduct anyway?',
        confirmLabel: isAr ? 'خصم على أي حال' : 'Deduct Anyway',
        tone: 'primary',
      });
      if (!ok) return;
    }
    setPartialExpenseInputs((prev) => {
      const next = { ...prev };
      delete next[uuid];
      return next;
    });
    setSelectedExpenseAmounts((prev) => {
      const next = { ...prev };
      if (currentlyChecked) {
        delete next[uuid];
      } else {
        next[uuid] = remaining;
      }
      return next;
    });
  };

  const handleAddPartner = (e: React.FormEvent) => {
    e.preventDefault();
    const bp = parsePercentToBasisPoints(newPartnerPct);
    if (!newPartnerName.trim() || bp === null || bp <= 0) {
      showToast(isAr ? 'أدخل اسم الشريك ونسبة صحيحة' : 'Enter partner name and valid %');
      return;
    }
    const nowIso = new Date().toISOString();
    const partner: Partner = {
      uuid: 'partner-' + crypto.randomUUID(),
      name: newPartnerName.trim(),
      percentBp: bp,
      sortOrder: livePartners.length,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    };
    updateState((prev) => ({ ...prev, partners: [...prev.partners, partner] }));
    setNewPartnerName('');
    setNewPartnerPct('');
  };

  const handleSaveEditPartner = (partnerUuid: string) => {
    const bp = parsePercentToBasisPoints(editPartnerPct);
    if (!editPartnerName.trim() || bp === null || bp <= 0) {
      showToast(isAr ? 'أدخل اسم الشريك ونسبة صحيحة' : 'Enter partner name and valid %');
      return;
    }
    const nowIso = new Date().toISOString();
    updateState((prev) => ({
      ...prev,
      partners: prev.partners.map((p) =>
        p.uuid === partnerUuid
          ? {
              ...p,
              name: editPartnerName.trim(),
              percentBp: bp,
              updatedAt: nowIso,
              revision: p.revision + 1,
            }
          : p
      ),
    }));
    setEditingPartnerUuid(null);
    showToast(isAr ? 'تم تحديث بيانات الشريك' : 'Partner updated');
  };

  const handleExportDistributionPdf = async (dist: Distribution) => {
    if (pdfBusyUuid) return;
    setPdfBusyUuid(dist.uuid);
    try {
      const blob = await generateDistributionPdfBlob({ distribution: dist, settings });
      const fileName = `Distribution_${epochDayToIsoDate(dist.startLocalDate)}_${epochDayToIsoDate(dist.endLocalDate)}.pdf`;
      const outcome = await shareOrDownloadFile(blob, fileName, 'application/pdf', {
        preferShare: false,
        title: fileName,
      });
      showToast(
        outcome === 'SHARED'
          ? isAr
            ? 'تمت مشاركة تقرير التوزيع'
            : 'Distribution report shared'
          : isAr
          ? 'تم تنزيل تقرير التوزيع (PDF)'
          : 'Distribution PDF downloaded'
      );
    } catch {
      showToast(isAr ? 'تعذّر إنشاء ملف PDF للتوزيع' : 'Failed to export distribution PDF');
    } finally {
      setPdfBusyUuid(null);
    }
  };

  const handleRescalePartners = () => {
    if (livePartners.length === 0 || totalPartnerBp <= 0) return;
    const raw = livePartners.map((p) => ({
      p,
      floorVal: Math.floor((p.percentBp * 10000) / totalPartnerBp),
      rem: (p.percentBp * 10000) % totalPartnerBp,
    }));
    let left = 10000 - raw.reduce((s, r) => s + r.floorVal, 0);
    const sorted = [...raw].sort((a, b) => b.rem - a.rem);
    const bonus = new Map<string, number>();
    for (const r of sorted) {
      if (left <= 0) break;
      bonus.set(r.p.uuid, 1);
      left -= 1;
    }
    const nowIso = new Date().toISOString();
    updateState((prev) => ({
      ...prev,
      partners: prev.partners.map((p) => {
        const found = raw.find((r) => r.p.uuid === p.uuid);
        if (!found) return p;
        const nextPercent = found.floorVal + (bonus.get(p.uuid) ?? 0);
        if (nextPercent === p.percentBp) return p;
        return {
          ...p,
          percentBp: nextPercent,
          updatedAt: nowIso,
          revision: p.revision + 1,
        };
      }),
    }));
  };

  const handleConfirmSubmit = () => {
    const nowIso = new Date().toISOString();
    const distUuid = 'dist-' + crypto.randomUUID();
    const dist: Distribution = {
      uuid: distUuid,
      confirmedAt: nowIso,
      startLocalDate: bounds.start,
      endLocalDate: bounds.end,
      expenseMode: expenseMode ?? 'NOT_DEDUCTED',
      grossIncluded: proposal.grossIncluded,
      expensesDeducted: proposal.expensesDeducted,
      netBase: proposal.netBase,
      isManualOverride: overrideEnabled,
      overrideNote: overrideEnabled ? overrideNote.trim() : '',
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
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    };

    const res = confirmDistribution(dist);
    setConfirmSheetOpen(false);
    if (!res.ok) {
      showToast(res.error ?? 'Data changed, please review again');
      return;
    }
    setOverrideEnabled(false);
    setOverrideAmountStr('');
    setOverrideNote('');
    setActiveTab('HISTORY');
    showToast(isAr ? 'تم تأكيد التوزيع بنجاح' : 'Distribution confirmed');
  };

  return (
    <div className="space-y-5">
      {/* Period Selector */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Period selector">
            {(
              [
                ['TODAY', strings.periodToday],
                ['CURRENT_MONTH', strings.periodCurrentMonth],
                ['LAST_X_DAYS', strings.periodLastXDays],
                ['LAST_X_MONTHS', strings.periodLastXMonths],
                ['CUSTOM', strings.periodCustom],
              ] as Array<[PeriodPreset, string]>
            ).map(([p, label]) => (
              <button
                key={p}
                type="button"
                onClick={() => setPreset(p)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  preset === p
                    ? 'bg-slate-900 dark:bg-sky-600 text-white border-transparent'
                    : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-mono-num ltr-run">
              {formatEpochDay(bounds.start, settings.numerals)} →{' '}
              {formatEpochDay(bounds.end, settings.numerals)}
            </span>
            <button
              type="button"
              onClick={() => exportAccountsCsv(payments, records, expenses, distributions)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{strings.exportCsv}</span>
            </button>
          </div>
        </div>

        {preset === 'LAST_X_DAYS' && (
          <div className="flex items-center gap-2 text-xs">
            <label>{isAr ? 'عدد الأيام:' : 'Days:'}</label>
            <input
              type="number"
              min={1}
              value={xDays}
              onChange={(e) => setXDays(Math.max(1, Number(e.target.value)))}
              className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
          </div>
        )}
        {preset === 'LAST_X_MONTHS' && (
          <div className="flex items-center gap-2 text-xs">
            <label>{isAr ? 'عدد الشهور:' : 'Months:'}</label>
            <input
              type="number"
              min={1}
              value={xMonths}
              onChange={(e) => setXMonths(Math.max(1, Number(e.target.value)))}
              className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
          </div>
        )}
        {preset === 'CUSTOM' && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <input
              type="date"
              value={customStartStr}
              onChange={(e) => setCustomStartStr(e.target.value)}
              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
            <span>→</span>
            <input
              type="date"
              value={customEndStr}
              onChange={(e) => setCustomEndStr(e.target.value)}
              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
          </div>
        )}
      </section>

      {/* 3 Summary Cards */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card 1: Gross Collected + Collector Breakdown */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div>
            <p className="text-xs font-medium text-slate-500">{strings.grossCollected}</p>
            <p className="text-2xl font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-1">
              <MoneyText
                amount={summary.grossCollected}
                currency={settings.currency}
                numerals={settings.numerals}
              />
            </p>
          </div>
          <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-1.5">
            <p className="text-xs font-semibold">{strings.collectorsBreakdownTitle}</p>
            {summary.collectors.length === 0 ? (
              <p className="text-xs text-slate-400">{strings.noResults}</p>
            ) : (
              summary.collectors.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setSelectedCollector(c)}
                  className="w-full flex items-center justify-between text-xs py-1 px-2 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span className="truncate font-medium">{c.name}</span>
                  <MoneyText
                    amount={c.total}
                    currency={settings.currency}
                    numerals={settings.numerals}
                    className="font-bold"
                  />
                </button>
              ))
            )}
          </div>
        </div>

        {/* Card 2: Total Expenses */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-slate-500">{strings.totalExpenses}</p>
              <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-1">
                <MoneyText
                  amount={summary.totalExpenses}
                  currency={settings.currency}
                  numerals={settings.numerals}
                />
              </p>
            </div>
            <div className="flex gap-1 text-[11px] bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => setExpenseBreakdownMode('CATEGORY')}
                className={`px-2 py-1 rounded ${
                  expenseBreakdownMode === 'CATEGORY' ? 'bg-white dark:bg-slate-900 font-semibold' : ''
                }`}
              >
                {strings.category}
              </button>
              <button
                type="button"
                onClick={() => setExpenseBreakdownMode('PAID_BY')}
                className={`px-2 py-1 rounded ${
                  expenseBreakdownMode === 'PAID_BY' ? 'bg-white dark:bg-slate-900 font-semibold' : ''
                }`}
              >
                {strings.paidBy}
              </button>
            </div>
          </div>
          {summary.thirdPartyExpenses > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1">
              <UserCheck className="w-3.5 h-3.5" />
              <span>
                {strings.thirdParty}:{' '}
                <MoneyText
                  amount={summary.thirdPartyExpenses}
                  currency={settings.currency}
                  numerals={settings.numerals}
                  className="font-bold"
                />
              </span>
            </p>
          )}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-2 space-y-1 text-xs">
            {expenseBreakdownMode === 'CATEGORY'
              ? summary.expensesByCategory.slice(0, 5).map((row) => (
                  <div key={row.category} className="flex justify-between">
                    <span>{row.category}</span>
                    <MoneyText
                      amount={row.total}
                      currency={settings.currency}
                      numerals={settings.numerals}
                    />
                  </div>
                ))
              : summary.expensesByPaidByKind.map((row) => (
                  <div key={row.kind} className="flex justify-between">
                    <span>{getPaidByKindLabel(row.kind, settings.language)}</span>
                    <MoneyText
                      amount={row.total}
                      currency={settings.currency}
                      numerals={settings.numerals}
                    />
                  </div>
                ))}
          </div>
          {periodExpensesList.length > 0 && (
            <button
              type="button"
              onClick={() => setShowPeriodExpensesModal(true)}
              className="text-xs text-sky-600 dark:text-sky-400 underline font-medium"
            >
              {strings.viewExpenses} ({periodExpensesList.length})
            </button>
          )}
        </div>

        {/* Card 3: Net After Expenses */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div>
            <p className="text-xs font-medium text-slate-500">{strings.netAfterExpenses}</p>
            <p
              className={`text-2xl font-bold font-mono-num mt-1 flex items-center gap-1.5 ${
                summary.netAfterExpenses < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {summary.netAfterExpenses < 0 && <span>{strings.deficit}</span>}
              <MoneyText
                amount={summary.netAfterExpenses}
                currency={settings.currency}
                numerals={settings.numerals}
              />
            </p>
          </div>
          <div className="text-xs text-slate-500 space-y-1 border-t border-slate-200 dark:border-slate-800 pt-2">
            <p className="flex flex-wrap items-center gap-1">
              <span>{strings.grossCollected} (</span>
              <MoneyText
                amount={summary.grossCollected}
                currency={settings.currency}
                numerals={settings.numerals}
              />
              <span>) −</span>
              <MoneyText
                amount={summary.deductibleExpensesTotal}
                currency={settings.currency}
                numerals={settings.numerals}
              />
            </p>
            {summary.thirdPartyExpenses > 0 && (
              <p className="flex flex-wrap items-center gap-1">
                <span>{isAr ? 'طرف ثالث (' : 'Third-party ('}</span>
                <MoneyText
                  amount={summary.thirdPartyExpenses}
                  currency={settings.currency}
                  numerals={settings.numerals}
                />
                <span>{isAr ? ') غير محسوب' : '), not counted'}</span>
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Calculator / History Tabs */}
      <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('CALCULATOR')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold ${
            activeTab === 'CALCULATOR'
              ? 'bg-slate-900 dark:bg-sky-600 text-white'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          {strings.calculatorTab}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('HISTORY')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold ${
            activeTab === 'HISTORY'
              ? 'bg-slate-900 dark:bg-sky-600 text-white'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          {strings.historyTab} (
          <span className="font-mono-num">
            {formatDigitsForDisplay(String(distributions.length), settings.numerals)}
          </span>
          )
        </button>
      </div>

      {activeTab === 'CALCULATOR' ? (
        <div className="space-y-4">
          {/* Overlap Display */}
          {pool.overlappingDistributions.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <p className="font-bold">
                {isAr ? 'توزيعات سابقة متداخلة مع هذه الفترة:' : 'Already distributed in this range:'}
              </p>
              {pool.overlappingDistributions.map(({ distribution, amountInRange }) => (
                <p key={distribution.uuid} className="flex flex-wrap items-center gap-1.5">
                  <span className="ltr-run font-mono-num">
                    {formatInstantDisplay(distribution.confirmedAt, settings.timeZone, settings.numerals)}
                  </span>
                  <span>·</span>
                  <MoneyText
                    amount={amountInRange}
                    currency={settings.currency}
                    numerals={settings.numerals}
                  />
                </p>
              ))}
            </div>
          )}

          {/* Earlier Items Toggle */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <label className="flex items-center gap-2 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={includeEarlier}
                onChange={(e) => setIncludeEarlier(e.target.checked)}
              />
              <span>{strings.includeEarlierItems}</span>
            </label>
            <div className="flex items-center gap-4 text-slate-500">
              <span>
                {isAr ? 'مدفوعات سابقة:' : 'Earlier payments:'}{' '}
                <MoneyText
                  amount={pool.earlierPayments.reduce((s, p) => s + p.remainder, 0)}
                  currency={settings.currency}
                  numerals={settings.numerals}
                  className="font-bold"
                />
              </span>
            </div>
          </div>

          {/* Expense Deduction Choice & Checklist */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
            {offerableCount === 0 && separateCandidates.length === 0 ? (
              <p className="text-xs text-slate-500">{strings.noExpensesToDeduct}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-bold">{strings.expenses}</h3>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Expense deduction mode">
                    <button
                      type="button"
                      onClick={() => setExpenseMode('DEDUCTED')}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold border ${
                        expenseMode === 'DEDUCTED'
                          ? 'bg-slate-900 dark:bg-sky-600 text-white border-transparent'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {strings.deductExpenses}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpenseMode('NOT_DEDUCTED')}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold border ${
                        expenseMode === 'NOT_DEDUCTED'
                          ? 'bg-slate-900 dark:bg-sky-600 text-white border-transparent'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {strings.doNotDeductExpenses}
                    </button>
                  </div>
                </div>

                {expenseMode === null && (
                  <p className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                    {strings.askEachTimePrompt}
                  </p>
                )}

                {expenseMode === 'DEDUCTED' && (
                  <div className="space-y-3">
                    <div className="flex gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          const all: Record<string, number> = {};
                          for (const c of pool.expenseCandidates) {
                            if (
                              c.bucket === 'IN_RANGE' ||
                              (c.bucket === 'EARLIER' && includeEarlier)
                            ) {
                              all[c.expense.uuid] = c.remaining;
                            }
                          }
                          setSelectedExpenseAmounts(all);
                        }}
                        className="underline text-sky-600"
                      >
                        {isAr ? 'تحديد الكل' : 'Select all'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedExpenseAmounts({})}
                        className="underline text-slate-500"
                      >
                        {isAr ? 'إلغاء الكل' : 'Select none'}
                      </button>
                    </div>

                    {pool.expenseCandidates
                      .filter(
                        (c) =>
                          c.bucket === 'IN_RANGE' ||
                          (c.bucket === 'EARLIER' && includeEarlier) ||
                          c.bucket === 'CREDIT'
                      )
                      .map((c) => {
                        const hasDraft = partialExpenseInputs[c.expense.uuid] !== undefined;
                        const checked =
                          c.bucket === 'CREDIT' ||
                          hasDraft ||
                          (selectedExpenseAmounts[c.expense.uuid] ?? 0) > 0;
                        const inputVal =
                          partialExpenseInputs[c.expense.uuid] ??
                          formatMinorToInput(
                            selectedExpenseAmounts[c.expense.uuid] ?? c.remaining,
                            settings.currency.decimals
                          );
                        return (
                          <div
                            key={c.expense.uuid}
                            className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <label className="flex flex-wrap items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={c.bucket === 'CREDIT'}
                                onChange={() =>
                                  handleToggleExpense(c.expense.uuid, c.remaining, c.isThirdParty)
                                }
                              />
                              <span className="font-mono-num font-bold ltr-run">
                                {c.expense.expenseNo}
                              </span>
                              <span>{c.expense.category}</span>
                              <span className="text-slate-400">·</span>
                              <span className="text-slate-500">{c.expense.paidByName}</span>
                              {c.bucket === 'EARLIER' && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 text-[10px] font-semibold">
                                  {isAr ? 'فترة سابقة' : 'Earlier'}
                                </span>
                              )}
                              {c.bucket === 'CREDIT' && (
                                <span className="text-emerald-600 font-semibold">
                                  ({isAr ? 'استرداد رصيد' : 'Credit'})
                                </span>
                              )}
                            </label>
                            {checked && c.bucket !== 'CREDIT' ? (
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                                  <span>{isAr ? 'الأقصى:' : 'Max:'}</span>
                                  <MoneyText
                                    amount={c.remaining}
                                    currency={settings.currency}
                                    numerals={settings.numerals}
                                  />
                                </span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  aria-label={`${c.expense.expenseNo} ${strings.expenseAmount}`}
                                  value={inputVal}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setPartialExpenseInputs((prev) => ({
                                      ...prev,
                                      [c.expense.uuid]: raw,
                                    }));
                                    if (raw.trim() === '') {
                                      setSelectedExpenseAmounts((prev) => ({
                                        ...prev,
                                        [c.expense.uuid]: 0,
                                      }));
                                      return;
                                    }
                                    const val = parseMoneyInput(
                                      raw,
                                      settings.currency.decimals,
                                      false
                                    );
                                    if (val !== null && val >= 0 && val <= c.remaining) {
                                      setSelectedExpenseAmounts((prev) => ({
                                        ...prev,
                                        [c.expense.uuid]: val,
                                      }));
                                    }
                                  }}
                                  onBlur={() => {
                                    const raw = partialExpenseInputs[c.expense.uuid];
                                    setPartialExpenseInputs((prev) => {
                                      const next = { ...prev };
                                      delete next[c.expense.uuid];
                                      return next;
                                    });
                                    if (raw === undefined) return;
                                    const val = parseMoneyInput(
                                      raw,
                                      settings.currency.decimals,
                                      false
                                    );
                                    if (raw.trim() === '' || val === null || val <= 0) {
                                      setSelectedExpenseAmounts((prev) => {
                                        const next = { ...prev };
                                        delete next[c.expense.uuid];
                                        return next;
                                      });
                                    } else if (val > c.remaining) {
                                      setSelectedExpenseAmounts((prev) => ({
                                        ...prev,
                                        [c.expense.uuid]: c.remaining,
                                      }));
                                      showToast(
                                        isAr
                                          ? 'تم ضبط المبلغ للحد الأقصى المتبقي من المصروف'
                                          : 'Clamped to remaining expense balance'
                                      );
                                    } else {
                                      setSelectedExpenseAmounts((prev) => ({
                                        ...prev,
                                        [c.expense.uuid]: val,
                                      }));
                                    }
                                  }}
                                  className="w-28 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num text-end"
                                />
                              </div>
                            ) : (
                              <MoneyText
                                amount={c.remaining}
                                currency={settings.currency}
                                numerals={settings.numerals}
                              />
                            )}
                          </div>
                        );
                      })}

                    {separateCandidates.length > 0 && (
                      <div className="border-t border-slate-200 dark:border-slate-800 pt-2">
                        <button
                          type="button"
                          onClick={() => setShowSeparateGroup((v) => !v)}
                          className="text-xs font-medium text-amber-700 dark:text-amber-300 flex items-center gap-1"
                        >
                          {showSeparateGroup ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {isAr ? 'طرف ثالث / تُسوّى خارج التوزيع' : 'Third-party / handled separately'} (
                            {separateCandidates.length})
                          </span>
                        </button>
                        {showSeparateGroup && (
                          <div className="mt-2 space-y-2">
                            {separateCandidates.map((c) => (
                              <div
                                key={c.expense.uuid}
                                className="p-2.5 rounded-lg border border-amber-200 dark:border-amber-800 flex items-center justify-between text-xs"
                              >
                                <label className="flex items-center gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={(selectedExpenseAmounts[c.expense.uuid] ?? 0) > 0}
                                    onChange={() =>
                                      handleToggleExpense(
                                        c.expense.uuid,
                                        c.remaining,
                                        c.isThirdParty
                                      )
                                    }
                                  />
                                  <span className="font-mono-num font-bold ltr-run">
                                    {c.expense.expenseNo}
                                  </span>
                                  <span>{c.expense.category}</span>
                                  {c.isThirdParty && (
                                    <span className="text-amber-700 font-semibold">
                                      ({strings.thirdParty})
                                    </span>
                                  )}
                                </label>
                                <MoneyText
                                  amount={c.remaining}
                                  currency={settings.currency}
                                  numerals={settings.numerals}
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          {/* Base Ladder & Deficit Guard */}
          <section
            className={`rounded-xl border p-4 space-y-2 text-sm ${
              proposal.isDeficit && expenseMode !== null
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
            }`}
          >
            <div className="flex justify-between">
              <span>{strings.undistributedCollected} (U)</span>
              <MoneyText
                amount={proposal.grossIncluded}
                currency={settings.currency}
                numerals={settings.numerals}
                className="font-bold"
              />
            </div>
            <div className="flex justify-between">
              <span>{strings.selectedExpenses} (E)</span>
              <span className="inline-flex items-center gap-1 font-bold">
                <span>−</span>
                <MoneyText
                  amount={proposal.expensesDeducted}
                  currency={settings.currency}
                  numerals={settings.numerals}
                />
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-200 dark:border-slate-700 pt-2 text-base font-bold">
              <span>{strings.netBase} (N)</span>
              <span className="inline-flex items-center gap-1">
                {proposal.netBase < 0 && <span>{strings.deficit}</span>}
                <MoneyText
                  amount={proposal.netBase}
                  currency={settings.currency}
                  numerals={settings.numerals}
                />
              </span>
            </div>
            {proposal.blockReason === 'DEFICIT' && (
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                <span>
                  {isAr
                    ? 'يوجد عجز: المصاريف المختارة تتجاوز المتاح للتوزيع. ألغِ تحديد بعض المصاريف أو انتظر تحصيلات جديدة.'
                    : 'Deficit: selected expenses exceed available collections. Confirm is blocked.'}
                </span>
              </p>
            )}
          </section>

          {/* Partners Editor & Largest-Remainder Shares */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">{strings.partnersTitle}</h3>
              <div className="flex items-center gap-3 text-xs">
                <span
                  className={`font-mono-num font-bold ${
                    totalPartnerBp === 10000 ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {strings.totalPercent}: {formatBasisPoints(totalPartnerBp, settings.numerals)}
                </span>
                {totalPartnerBp !== 10000 && livePartners.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRescalePartners}
                    className="px-2.5 py-1 rounded bg-amber-600 text-white font-medium"
                  >
                    {strings.rescaleProportionally}
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {livePartners.map((p, idx) => {
                const line = proposal.partnerLines.find((pl) => pl.partnerUuid === p.uuid);
                const isEditingP = editingPartnerUuid === p.uuid;
                return (
                  <div key={p.uuid} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                    {isEditingP ? (
                      <div className="flex flex-wrap items-center gap-2 flex-1">
                        <input
                          type="text"
                          value={editPartnerName}
                          onChange={(e) => setEditPartnerName(e.target.value)}
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                        />
                        <input
                          type="text"
                          value={editPartnerPct}
                          onChange={(e) => setEditPartnerPct(e.target.value)}
                          className="w-24 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs ltr-run font-mono-num"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEditPartner(p.uuid)}
                          className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-semibold"
                        >
                          {strings.save}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPartnerUuid(null)}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs"
                        >
                          {strings.cancel}
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{p.name}</span>
                        <span className="font-mono-num text-xs text-slate-500">
                          {formatBasisPoints(p.percentBp, settings.numerals)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-2.5">
                      <MoneyText
                        amount={line?.amount ?? 0}
                        currency={settings.currency}
                        numerals={settings.numerals}
                        className="font-bold"
                      />
                      <CloudItemSyncButton colName="partners" uuid={p.uuid} label={p.name} compact />
                      {!isEditingP && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPartnerUuid(p.uuid);
                            setEditPartnerName(p.name);
                            setEditPartnerPct((p.percentBp / 100).toString());
                          }}
                          aria-label={`${strings.edit} ${p.name}`}
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => {
                          const prevP = livePartners[idx - 1];
                          const nowIso = new Date().toISOString();
                          updateState((s) => ({
                            ...s,
                            partners: s.partners.map((x) =>
                              x.uuid === p.uuid
                                ? { ...x, sortOrder: idx - 1, updatedAt: nowIso, revision: x.revision + 1 }
                                : x.uuid === prevP.uuid
                                ? { ...x, sortOrder: idx, updatedAt: nowIso, revision: x.revision + 1 }
                                : x
                            ),
                          }));
                        }}
                        aria-label={`Move up ${p.name}`}
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === livePartners.length - 1}
                        onClick={() => {
                          const nextP = livePartners[idx + 1];
                          const nowIso = new Date().toISOString();
                          updateState((s) => ({
                            ...s,
                            partners: s.partners.map((x) =>
                              x.uuid === p.uuid
                                ? { ...x, sortOrder: idx + 1, updatedAt: nowIso, revision: x.revision + 1 }
                                : x.uuid === nextP.uuid
                                ? { ...x, sortOrder: idx, updatedAt: nowIso, revision: x.revision + 1 }
                                : x
                            ),
                          }));
                        }}
                        aria-label={`Move down ${p.name}`}
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await requestConfirm({
                            title: isAr ? 'تأكيد حذف الشريك' : 'Confirm Delete Partner',
                            message: isAr
                              ? `هل تريد حذف الشريك "${p.name}"؟`
                              : `Delete partner "${p.name}"?`,
                            confirmLabel: strings.delete,
                            tone: 'danger',
                          });
                          if (!ok) return;
                          const nowIso = new Date().toISOString();
                          updateState((s) => ({
                            ...s,
                            partners: s.partners.map((x) =>
                              x.uuid === p.uuid
                                ? { ...x, deletedAt: nowIso, updatedAt: nowIso, revision: x.revision + 1 }
                                : x
                            ),
                          }));
                          showToast(isAr ? 'تم حذف الشريك' : 'Partner deleted');
                        }}
                        aria-label={`${strings.delete} ${p.name}`}
                        className="p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleAddPartner} className="flex flex-wrap gap-2 text-xs pt-2">
              <input
                type="text"
                value={newPartnerName}
                onChange={(e) => setNewPartnerName(e.target.value)}
                placeholder={isAr ? 'اسم الشريك الجديد' : 'Partner name'}
                className="flex-1 min-w-[140px] px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                value={newPartnerPct}
                onChange={(e) => setNewPartnerPct(e.target.value)}
                placeholder={isAr ? 'النسبة %' : 'Percent %'}
                className="w-28 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-slate-900 dark:bg-sky-600 text-white font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{strings.add}</span>
              </button>
            </form>

            {/* Manual Override Toggle */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2 text-xs">
              <label className="flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={overrideEnabled}
                  onChange={(e) => setOverrideEnabled(e.target.checked)}
                />
                <span>{strings.manualOverride}</span>
              </label>
              {overrideEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={overrideAmountStr}
                    onChange={(e) => setOverrideAmountStr(e.target.value)}
                    placeholder={isAr ? 'المبلغ اليدوي' : 'Override amount'}
                    className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
                  />
                  <input
                    type="text"
                    value={overrideNote}
                    onChange={(e) => setOverrideNote(e.target.value)}
                    placeholder={isAr ? 'سبب التجاوز (مطلوب)' : 'Override reason (required)'}
                    className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={!proposal.canConfirm}
                onClick={() => setConfirmSheetOpen(true)}
                className="px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-40"
              >
                {strings.confirmDistribution}
              </button>
            </div>
          </section>
        </div>
      ) : (
        /* HISTORY TAB */
        <div className="space-y-3">
          {distributions.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
              {strings.noResults}
            </div>
          ) : (
            distributions.map((d) => (
              <div
                key={d.uuid}
                className={`bg-white dark:bg-slate-900 border rounded-xl p-4 space-y-3 ${
                  d.status === 'VOIDED'
                    ? 'border-slate-300 dark:border-slate-700 opacity-70'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="ltr-run font-mono-num">
                        {formatInstantDisplay(d.confirmedAt, settings.timeZone, settings.numerals)}
                      </span>
                      <span>·</span>
                      <span className="ltr-run font-mono-num">
                        {formatEpochDay(d.startLocalDate, settings.numerals)} →{' '}
                        {formatEpochDay(d.endLocalDate, settings.numerals)}
                      </span>
                      {d.isManualOverride && (
                        <span className="font-semibold text-amber-600">
                          · {strings.manualOverride}
                        </span>
                      )}
                      {d.status === 'VOIDED' && (
                        <span className="font-bold text-rose-600">· {strings.voided}</span>
                      )}
                    </div>
                    <p className="text-sm font-bold mt-1">
                      {isAr ? d.statementAr : d.statementEn}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <MoneyText
                      amount={d.netBase}
                      currency={settings.currency}
                      numerals={settings.numerals}
                      className="font-bold text-base"
                    />
                    <CloudItemSyncButton
                      colName="distributions"
                      uuid={d.uuid}
                      label={isAr ? d.statementAr : d.statementEn}
                      compact
                    />
                    {d.expenseAllocations.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setHistoryExpensesTarget(d)}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium"
                      >
                        {strings.viewDeductedExpenses} ({d.expenseAllocations.length})
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={pdfBusyUuid === d.uuid}
                      onClick={() => void handleExportDistributionPdf(d)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium disabled:opacity-50"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{strings.exportPdf}</span>
                    </button>
                    {d.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => {
                          setVoidTarget(d);
                          setVoidReason('');
                        }}
                        className="px-3 py-1 rounded border border-rose-300 text-rose-600 text-xs font-medium"
                      >
                        {strings.voidDistribution}
                      </button>
                    )}
                  </div>
                </div>

                {d.adjustedDeltaAmount !== 0 && (
                  <p className="text-xs text-amber-700 dark:text-amber-300 font-medium flex flex-wrap items-center gap-1">
                    <span>{strings.adjustedAfterDist}:</span>
                    <span>{d.adjustedDeltaAmount > 0 ? '+' : ''}</span>
                    <MoneyText
                      amount={d.adjustedDeltaAmount}
                      currency={settings.currency}
                      numerals={settings.numerals}
                    />
                    <span>({d.adjustedDeltaNote})</span>
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                  {d.partnerLines.map((pl) => (
                    <div
                      key={pl.partnerUuid}
                      className="p-2 rounded bg-slate-50 dark:bg-slate-800/60 flex justify-between"
                    >
                      <span>
                        {pl.partnerName} ({formatBasisPoints(pl.percentBp, settings.numerals)})
                      </span>
                      <MoneyText
                        amount={pl.amount}
                        currency={settings.currency}
                        numerals={settings.numerals}
                        className="font-bold"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Collector Payments & Handover Sheet */}
      {selectedCollector && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base">{selectedCollector.name}</h3>
                <p className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                  <span>{strings.heldLabel}:</span>
                  <MoneyText
                    amount={selectedCollector.heldTotal}
                    currency={settings.currency}
                    numerals={settings.numerals}
                    className="font-bold"
                  />
                  <span>· {strings.handedOverLabel}:</span>
                  <MoneyText
                    amount={selectedCollector.handedOverTotal}
                    currency={settings.currency}
                    numerals={settings.numerals}
                    className="font-bold"
                  />
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCollector(null)}
                aria-label={strings.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {selectedCollector.payments.map(({ payment, recordId, customerName }) => (
                <div key={payment.uuid} className="py-2 flex justify-between gap-2">
                  <div>
                    <span className="font-mono-num font-bold ltr-run">{recordId}</span> ·{' '}
                    {customerName} · {getPaymentMethodLabel(payment.method, settings.language)}
                    {payment.handoverUuid && (
                      <span className="ms-1 text-emerald-600 font-semibold">
                        ({strings.handedOverLabel})
                      </span>
                    )}
                  </div>
                  <MoneyText
                    amount={payment.type === 'PAYMENT' ? payment.amount : -payment.amount}
                    currency={settings.currency}
                    numerals={settings.numerals}
                    className="font-bold"
                  />
                </div>
              ))}
            </div>

            {selectedCollector.payments.some((x) => !x.payment.handoverUuid) && (
              <div className="flex gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <input
                  type="text"
                  value={handoverNote}
                  onChange={(e) => setHandoverNote(e.target.value)}
                  placeholder={isAr ? 'ملاحظة التسليم للمالك...' : 'Handover note...'}
                  className="flex-1 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const unhanded = selectedCollector.payments
                      .filter((x) => !x.payment.handoverUuid)
                      .map((x) => x.payment.uuid);
                    const nowIso = new Date().toISOString();
                    markHandover({
                      uuid: 'hnd-' + crypto.randomUUID(),
                      collectorKey: selectedCollector.key,
                      collectorName: selectedCollector.name,
                      startLocalDate: bounds.start,
                      endLocalDate: bounds.end,
                      amount: selectedCollector.heldTotal,
                      paymentUuids: unhanded,
                      note: handoverNote.trim(),
                      revertedAt: null,
                      createdAt: nowIso,
                      updatedAt: nowIso,
                      revision: 1,
                      deletedAt: null,
                    });
                    setHandoverNote('');
                    setSelectedCollector(null);
                    showToast(strings.handedOverLabel);
                  }}
                  className="px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                >
                  {strings.markHandedOver}
                </button>
              </div>
            )}

            {handovers
              .filter((h) => h.collectorKey === selectedCollector.key && !h.revertedAt)
              .map((h) => (
                <div key={h.uuid} className="flex items-center justify-between gap-2 text-xs pt-1">
                  <span>{formatMoney(h.amount, settings.currency, settings.numerals)}</span>
                  <div className="flex items-center gap-2">
                    <CloudItemSyncButton
                      colName="handovers"
                      uuid={h.uuid}
                      label={`${selectedCollector.name} · ${formatMoney(h.amount, settings.currency, settings.numerals)}`}
                      compact
                    />
                    <button
                      type="button"
                      onClick={() => {
                        revertHandover(h.uuid);
                        setSelectedCollector(null);
                      }}
                      className="text-rose-600 underline"
                    >
                      {strings.revertHandover}
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Confirm Distribution Review Sheet */}
      {confirmSheetOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center gap-2 text-emerald-600">
              <CheckCircle2 className="w-5 h-5" />
              <h3 className="font-bold text-base">{strings.confirmDistribution}</h3>
            </div>
            <p className="text-sm font-semibold p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              {isAr ? proposal.statementAr : proposal.statementEn}
            </p>
            <div className="space-y-1.5 text-xs">
              {proposal.partnerLines.map((pl) => (
                <div key={pl.partnerUuid} className="flex justify-between">
                  <span>
                    {pl.partnerName} ({formatBasisPoints(pl.percentBp, settings.numerals)})
                  </span>
                  <MoneyText
                    amount={pl.amount}
                    currency={settings.currency}
                    numerals={settings.numerals}
                    className="font-bold"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSheetOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
              >
                {strings.cancel}
              </button>
              <button
                type="button"
                onClick={handleConfirmSubmit}
                className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold"
              >
                {strings.confirm}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Void Distribution Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-sm">
            <h3 className="font-bold text-rose-600">{strings.voidDistribution}</h3>
            <p className="text-xs">{strings.voidReasonPrompt}</p>
            <input
              type="text"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
              >
                {strings.cancel}
              </button>
              <button
                type="button"
                disabled={!voidReason.trim()}
                onClick={() => {
                  voidDistribution(voidTarget.uuid, voidReason.trim());
                  setVoidTarget(null);
                  showToast(strings.voided);
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold disabled:opacity-40"
              >
                {strings.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Period Expenses Modal */}
      {showPeriodExpensesModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">{strings.viewExpenses}</h3>
              <button
                type="button"
                onClick={() => setShowPeriodExpensesModal(false)}
                aria-label={strings.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {periodExpensesList.map((e) => (
                <div key={e.uuid} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono-num font-bold ltr-run">{e.expenseNo}</span> · {e.category} ·{' '}
                    <span className="text-slate-500">{e.paidByName}</span>
                  </div>
                  <MoneyText
                    amount={e.amount}
                    currency={settings.currency}
                    numerals={settings.numerals}
                    className="font-bold"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* History Deducted Expenses Modal */}
      {historyExpensesTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">{strings.viewDeductedExpenses}</h3>
              <button
                type="button"
                onClick={() => setHistoryExpensesTarget(null)}
                aria-label={strings.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {historyExpensesTarget.expenseAllocations.map((alloc) => {
                const exp = expenses.find((x) => x.uuid === alloc.expenseUuid);
                return (
                  <div key={alloc.uuid} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono-num font-bold ltr-run">
                        {exp?.expenseNo ?? alloc.expenseUuid.slice(0, 8)}
                      </span>{' '}
                      · {exp?.category ?? '—'}
                    </div>
                    <MoneyText
                      amount={alloc.amount}
                      currency={settings.currency}
                      numerals={settings.numerals}
                      className="font-bold"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
