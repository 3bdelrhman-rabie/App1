import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Image as ImageIcon,
  Info,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  clearDraftExpense,
  exportExpensesCsv,
  loadDraftExpense,
  saveDraftExpense,
} from '../data/db';
import { processMediaFile } from '../data/media';
import { getPaidByKindLabel } from '../domain/i18n';
import {
  formatDigitsForDisplay,
  formatMinorToInput,
  formatMoney,
  parseMoneyInput,
} from '../domain/money';
import { matchesSearchQuery, normalizeArabicText } from '../domain/normalizers';
import {
  activeExpenseAllocationsMap,
  detectAffectedDistributionsForExpenseEdit,
  unsettledExpenseAmount,
} from '../domain/settlement';
import {
  epochDayNoonInTimeZoneIso,
  epochDayToIsoDate,
  formatEpochDay,
  formatInstantDisplay,
  isoDateToEpochDay,
} from '../domain/time';
import type {
  DeductionPolicy,
  Expense,
  MediaAttachment,
  PaidByKind,
  RecurringExpenseTemplate,
} from '../domain/types';
import { useShopStore, useTodayLocalDate } from '../state/useShopStore';
import { CloudItemSyncButton } from './CloudItemSyncButton';
import { MediaGallery } from './MediaGallery';
import { MoneyText } from './MoneyText';

interface ExpenseDraft {
  draftUuid: string;
  existingUuid: string | null;
  amountStr: string;
  expenseDateStr: string;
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
  postingTemplateUuid: string | null;
  localReceipts: MediaAttachment[];
}

function emptyExpenseDraft(todayDay: number): ExpenseDraft {
  return {
    draftUuid: 'exp-draft-' + crypto.randomUUID(),
    existingUuid: null,
    amountStr: '',
    expenseDateStr: epochDayToIsoDate(todayDay),
    category: '',
    categorySourceListUuid: null,
    categorySourceItemUuid: null,
    categorySourceListName: null,
    categoryAttributesSnapshotJson: '{}',
    payee: '',
    payeeStaffUuid: null,
    note: '',
    reference: '',
    paidByKind: 'OWNER',
    paidByStaffUuid: null,
    paidByName: '',
    deductionPolicy: 'OFFER',
    relatedRecordUuid: null,
    postingTemplateUuid: null,
    localReceipts: [],
  };
}

interface StoredExpenseDraft {
  draft: ExpenseDraft;
  isDirty: boolean;
  savedAt: string;
}

function isStoredExpenseDraft(val: unknown): val is StoredExpenseDraft {
  return Boolean(
    val &&
      typeof val === 'object' &&
      'isDirty' in val &&
      'draft' in val &&
      (val as StoredExpenseDraft).isDirty === true
  );
}

function parseSnapshotRecord(json: string): Record<string, string> {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (v !== undefined && v !== null) out[k] = String(v);
      }
      return out;
    }
  } catch {
    // Ignore malformed snapshot JSON
  }
  return {};
}

export const ExpensesModule: React.FC<{
  openCreateTrigger: number;
  returnToListTrigger?: number;
  onClearCreateTrigger?: () => void;
  templateToPostUuid: string | null;
  onClearTemplateTrigger: () => void;
  failedMediaPresetTrigger?: number;
}> = ({
  openCreateTrigger,
  returnToListTrigger = 0,
  onClearCreateTrigger,
  templateToPostUuid,
  onClearTemplateTrigger,
  failedMediaPresetTrigger = 0,
}) => {
  const {
    state,
    strings,
    showToast,
    requestConfirm,
    saveExpenseTransactional,
    softDeleteExpense,
    restoreExpense,
    updateState,
    setHasUnsavedDrafts,
  } = useShopStore();
  const todayDay = useTodayLocalDate();

  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<PaidByKind | 'ALL'>('ALL');
  const [policyFilter, setPolicyFilter] = useState<DeductionPolicy | 'ALL'>('ALL');
  const [dateFromStr, setDateFromStr] = useState('');
  const [dateToStr, setDateToStr] = useState('');
  const [onlyFailedMedia, setOnlyFailedMedia] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const [sortBy, setSortBy] = useState<'DATE_DESC' | 'AMOUNT_DESC' | 'CATEGORY_ASC'>('DATE_DESC');
  const [visibleCount, setVisibleCount] = useState(30);

  const [draft, setDraft] = useState<ExpenseDraft | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<ExpenseDraft | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [deductionPolicyTouched, setDeductionPolicyTouched] = useState(false);
  const lastReturnTriggerRef = useRef(returnToListTrigger);
  const lastFailedTriggerRef = useRef(failedMediaPresetTrigger);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tplTitle, setTplTitle] = useState('');
  const [tplAmountStr, setTplAmountStr] = useState('');
  const [tplCategory, setTplCategory] = useState('');
  const [tplDay, setTplDay] = useState(1);

  const [deleteTargetExpense, setDeleteTargetExpense] = useState<Expense | null>(null);
  const [deleteReasonStr, setDeleteReasonStr] = useState('');

  useEffect(() => {
    setHasUnsavedDrafts(Boolean(draft && isDirty));
    return () => {
      setHasUnsavedDrafts(false);
    };
  }, [draft, isDirty, setHasUnsavedDrafts]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(queryInput), 150);
    return () => window.clearTimeout(t);
  }, [queryInput]);

  useEffect(() => {
    setVisibleCount(30);
  }, [debouncedQuery, kindFilter, policyFilter, dateFromStr, dateToStr, onlyFailedMedia, showDeleted, sortBy]);

  useEffect(() => {
    if (failedMediaPresetTrigger > lastFailedTriggerRef.current) {
      lastFailedTriggerRef.current = failedMediaPresetTrigger;
      setDraft(null);
      setIsDirty(false);
      setKindFilter('ALL');
      setPolicyFilter('ALL');
      setDateFromStr('');
      setDateToStr('');
      setShowDeleted(false);
      setOnlyFailedMedia(true);
    }
  }, [failedMediaPresetTrigger]);

  useEffect(() => {
    const saved = loadDraftExpense<StoredExpenseDraft | ExpenseDraft>();
    if (isStoredExpenseDraft(saved)) {
      setRecoverableDraft(saved.draft);
    } else if (saved) {
      clearDraftExpense();
    }
  }, []);

  useEffect(() => {
    if (openCreateTrigger > 0) {
      const d = emptyExpenseDraft(todayDay);
      setDraft(d);
      setIsDirty(false);
      setDeductionPolicyTouched(false);
      setErrorMsg(null);
      onClearCreateTrigger?.();
    }
  }, [openCreateTrigger, todayDay, onClearCreateTrigger]);

  useEffect(() => {
    if (!templateToPostUuid || !state) return;
    const tpl = state.recurringTemplates.find((t) => t.uuid === templateToPostUuid);
    if (tpl) {
      const d = emptyExpenseDraft(todayDay);
      d.amountStr = formatMinorToInput(tpl.amount, state.settings.currency.decimals);
      d.category = tpl.category;
      d.payee = tpl.payee;
      d.paidByKind = tpl.paidByKind;
      d.paidByStaffUuid = tpl.paidByStaffUuid;
      d.paidByName = tpl.paidByName;
      d.deductionPolicy = tpl.deductionPolicy;
      d.postingTemplateUuid = tpl.uuid;
      setDraft(d);
      setIsDirty(true);
      setDeductionPolicyTouched(false);
      saveDraftExpense({ draft: d, isDirty: true, savedAt: new Date().toISOString() });
    }
    onClearTemplateTrigger();
  }, [templateToPostUuid, state, todayDay, onClearTemplateTrigger]);

  const expenses = state?.expenses ?? [];
  const distributions = state?.distributions ?? [];
  const customLists = state?.customLists ?? [];
  const listFields = state?.listFields ?? [];
  const listItems = state?.listItems ?? [];
  const staff = state?.staff ?? [];
  const records = state?.records ?? [];
  const media = state?.media ?? [];
  const settings = state?.settings;

  const expAllocMap = useMemo(() => activeExpenseAllocationsMap(distributions), [distributions]);

  const filteredExpenses = useMemo(() => {
    const lang = settings?.language ?? 'ar';
    const fromDay = dateFromStr ? isoDateToEpochDay(dateFromStr) : null;
    const toDay = dateToStr ? isoDateToEpochDay(dateToStr) : null;
    const failedExpUuids = onlyFailedMedia
      ? new Set(
          media
            .filter((m) => !m.deletedAt && m.status === 'FAILED' && m.ownerType === 'EXPENSE' && m.ownerUuid)
            .map((m) => m.ownerUuid!)
        )
      : null;

    return expenses
      .filter((e) => (showDeleted ? e.deletedAt !== null : e.deletedAt === null))
      .filter((e) => (kindFilter === 'ALL' ? true : e.paidByKind === kindFilter))
      .filter((e) => (policyFilter === 'ALL' ? true : e.deductionPolicy === policyFilter))
      .filter((e) => (fromDay !== null ? e.expenseLocalDate >= fromDay : true))
      .filter((e) => (toDay !== null ? e.expenseLocalDate <= toDay : true))
      .filter((e) => (failedExpUuids ? failedExpUuids.has(e.uuid) : true))
      .filter((e) => (debouncedQuery ? matchesSearchQuery(e.searchText, debouncedQuery) : true))
      .sort((a, b) => {
        if (sortBy === 'AMOUNT_DESC') return b.amount - a.amount;
        if (sortBy === 'CATEGORY_ASC') return a.category.localeCompare(b.category, lang);
        return b.expenseLocalDate - a.expenseLocalDate || b.seq - a.seq;
      });
  }, [
    expenses,
    showDeleted,
    kindFilter,
    policyFilter,
    dateFromStr,
    dateToStr,
    onlyFailedMedia,
    media,
    debouncedQuery,
    sortBy,
    settings?.language,
  ]);

  if (!state || !settings) return null;
  const isAr = settings.language === 'ar';

  const visibleExpenses = filteredExpenses.slice(0, visibleCount);
  const filteredTotal = filteredExpenses.reduce((s, e) => s + e.amount, 0);
  const filteredThirdPartyTotal = filteredExpenses
    .filter((e) => e.paidByKind === 'THIRD_PARTY')
    .reduce((s, e) => s + e.amount, 0);

  const patchDraft = (fn: (d: ExpenseDraft) => ExpenseDraft) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      saveDraftExpense({ draft: next, isDirty: true, savedAt: new Date().toISOString() });
      setRecoverableDraft(next);
      return next;
    });
    setIsDirty(true);
  };

  const attemptCloseExpenseEditor = async () => {
    if (isDirty) {
      const ok = await requestConfirm({
        title: strings.unsavedPromptTitle,
        message: strings.unsavedPromptBody,
        confirmLabel: strings.discard,
        tone: 'danger',
      });
      if (!ok) return;
    }
    clearDraftExpense();
    setRecoverableDraft(null);
    setIsDirty(false);
    setDeductionPolicyTouched(false);
    setDraft(null);
  };

  useEffect(() => {
    if (returnToListTrigger > lastReturnTriggerRef.current) {
      lastReturnTriggerRef.current = returnToListTrigger;
      if (draft) {
        void attemptCloseExpenseEditor();
      }
    }
  }, [returnToListTrigger]);

  const openExisting = (e: Expense) => {
    const recMedia = media.filter((m) => m.ownerUuid === e.uuid && !m.deletedAt);
    const d: ExpenseDraft = {
      draftUuid: e.draftUuid ?? 'exp-draft-' + e.uuid,
      existingUuid: e.uuid,
      amountStr: formatMinorToInput(e.amount, settings.currency.decimals),
      expenseDateStr: epochDayToIsoDate(e.expenseLocalDate),
      category: e.category,
      categorySourceListUuid: e.categorySourceListUuid,
      categorySourceItemUuid: e.categorySourceItemUuid,
      categorySourceListName: e.categorySourceListName,
      categoryAttributesSnapshotJson: e.categoryAttributesSnapshotJson,
      payee: e.payee,
      payeeStaffUuid: e.payeeStaffUuid,
      note: e.note,
      reference: e.reference,
      paidByKind: e.paidByKind,
      paidByStaffUuid: e.paidByStaffUuid,
      paidByName: e.paidByName,
      deductionPolicy: e.deductionPolicy,
      relatedRecordUuid: e.relatedRecordUuid,
      postingTemplateUuid: null,
      localReceipts: recMedia,
    };
    setDraft(d);
    setIsDirty(false);
    setDeductionPolicyTouched(true);
    setErrorMsg(null);
  };

  const handleSave = async () => {
    if (!draft) return;
    const amount = parseMoneyInput(draft.amountStr, settings.currency.decimals, false);
    if (!amount || amount <= 0) {
      setErrorMsg(isAr ? 'قيمة المصروف يجب أن تكون أكبر من صفر' : 'Amount must be greater than 0');
      return;
    }
    if (!draft.category.trim()) {
      setErrorMsg(isAr ? 'البند (الفئة) مطلوب' : 'Category is required');
      return;
    }
    const chosenStaff = staff.find((s) => s.uuid === draft.paidByStaffUuid) ?? null;
    const paidByName =
      draft.paidByKind === 'THIRD_PARTY'
        ? draft.paidByName.trim() || strings.thirdParty
        : chosenStaff?.name ?? draft.paidByName.trim();

    if (!paidByName) {
      setErrorMsg(isAr ? 'يجب تحديد الدافع' : 'Paid by is required');
      return;
    }

    const expDay = isoDateToEpochDay(draft.expenseDateStr) ?? todayDay;
    const expIso = epochDayNoonInTimeZoneIso(expDay, settings.timeZone);

    if (draft.existingUuid) {
      const affected = detectAffectedDistributionsForExpenseEdit(draft.existingUuid, distributions);
      const oldExp = expenses.find((x) => x.uuid === draft.existingUuid);
      if (affected.length > 0 && oldExp) {
        const delta = oldExp.amount - amount;
        const msg = isAr
          ? `هذا المصروف مخصوم داخل (${affected.length}) توزيع أرباح. القيمة السابقة: ${formatMoney(
              oldExp.amount,
              settings.currency,
              settings.numerals
            )} والجديدة: ${formatMoney(amount, settings.currency, settings.numerals)}. الأثر على التوزيع القادم: ${
              delta >= 0 ? '+' : ''
            }${formatMoney(delta, settings.currency, settings.numerals)}. متابعة؟`
          : `This expense is allocated in ${affected.length} distribution(s). Continue with edit cascade?`;
        const ok = await requestConfirm({
          title: isAr ? 'تنبيه توزيع أرباح' : 'Distribution Impact Warning',
          message: msg,
          confirmLabel: isAr ? 'متابعة التعديل' : 'Continue',
          tone: 'primary',
        });
        if (!ok) return;
      }
    }

    setSaving(true);
    const saved = saveExpenseTransactional({
      draftUuid: draft.draftUuid,
      existingUuid: draft.existingUuid,
      fields: {
        amount,
        expenseLocalDate: expDay,
        expenseAt: expIso,
        category: draft.category.trim(),
        categorySourceListUuid: draft.categorySourceListUuid,
        categorySourceItemUuid: draft.categorySourceItemUuid,
        categorySourceListName: draft.categorySourceListName,
        categoryAttributesSnapshotJson: draft.categoryAttributesSnapshotJson,
        payee: draft.payee.trim(),
        payeeStaffUuid: draft.payeeStaffUuid,
        note: draft.note.trim(),
        reference: draft.reference.trim(),
        paidByKind: draft.paidByKind,
        paidByStaffUuid: draft.paidByKind === 'THIRD_PARTY' ? null : draft.paidByStaffUuid,
        paidByName,
        deductionPolicy: draft.deductionPolicy,
        relatedRecordUuid: draft.relatedRecordUuid,
        deleteReason: null,
      },
      pendingMedia: draft.localReceipts,
      postingTemplateUuid: draft.postingTemplateUuid,
    });
    setSaving(false);
    setIsDirty(false);
    setDeductionPolicyTouched(false);
    clearDraftExpense();
    setRecoverableDraft(null);
    setDraft(null);
    showToast(`${saved.expenseNo} — ${isAr ? 'تم حفظ المصروف' : 'Expense saved'}`);
  };

  if (draft) {
    const expenseLists = customLists.filter((l) => l.deletedAt === null && l.role === 'EXPENSES');
    const selectedExpenseFields = draft.categorySourceListUuid
      ? listFields
          .filter(
            (f) =>
              f.listUuid === draft.categorySourceListUuid && !f.deletedAt && !f.archivedAt
          )
          .sort((a, b) => a.sortOrder - b.sortOrder)
      : [];
    const attrValues = parseSnapshotRecord(draft.categoryAttributesSnapshotJson);
    const expDay = isoDateToEpochDay(draft.expenseDateStr) ?? todayDay;
    const parsedAmt = parseMoneyInput(draft.amountStr, settings.currency.decimals, false);
    const dupSuspect =
      parsedAmt && draft.category
        ? expenses.find(
            (e) =>
              e.deletedAt === null &&
              e.uuid !== draft.existingUuid &&
              e.amount === parsedAmt &&
              e.expenseLocalDate === expDay &&
              normalizeArabicText(e.category) === normalizeArabicText(draft.category)
          )
        : undefined;
    const coversDistributedPeriod = distributions.find(
      (d) =>
        d.status === 'ACTIVE' &&
        !d.deletedAt &&
        expDay >= d.startLocalDate &&
        expDay <= d.endLocalDate
    );
    const isFuture = expDay > todayDay + 1;

    return (
      <div className="space-y-4 max-w-3xl mx-auto">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void attemptCloseExpenseEditor()}
              aria-label={strings.backToList}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold min-h-[40px]"
            >
              {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              <span>{strings.backToList}</span>
            </button>
            <h2 className="text-base font-bold">{strings.expenseFormTitle}</h2>
          </div>
          <div className="flex items-center gap-2">
            {draft.existingUuid && (
              <CloudItemSyncButton
                colName="expenses"
                uuid={draft.existingUuid}
                label={
                  expenses.find((x) => x.uuid === draft.existingUuid)?.expenseNo ??
                  strings.expenseFormTitle
                }
                compact
              />
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="px-5 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold min-h-[40px]"
            >
              {saving ? strings.saving : strings.save}
            </button>
          </div>
        </div>

        {/* Separation Help Banner */}
        <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-2.5">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="leading-relaxed">{strings.separationHelpText}</p>
        </div>

        {errorMsg && (
          <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 text-rose-700 dark:text-rose-200 text-xs">
            {errorMsg}
          </div>
        )}

        {/* Non-blocking banners */}
        {(dupSuspect || coversDistributedPeriod || isFuture) && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
            {dupSuspect && (
              <div className="flex items-center justify-between gap-2">
                <p>
                  {isAr ? 'مصروف مشابه مسجل مسبقاً:' : 'Possible duplicate:'}{' '}
                  <strong className="ltr-run">{dupSuspect.expenseNo}</strong> ({dupSuspect.category})
                </p>
                <button
                  type="button"
                  onClick={() => openExisting(dupSuspect)}
                  className="underline font-semibold text-amber-900 dark:text-amber-100 shrink-0"
                >
                  {strings.view}
                </button>
              </div>
            )}
            {coversDistributedPeriod && (
              <p>
                {isAr
                  ? 'هذا التاريخ يقع ضمن فترة سبق توزيعها؛ سيظهر المصروف تحت "مصاريف سابقة غير مسوّاة".'
                  : 'This date falls inside an already distributed period; it will appear under Earlier unsettled expenses.'}
              </p>
            )}
            {isFuture && (
              <p>{isAr ? 'تنبيه: التاريخ المدخل في المستقبل.' : 'Notice: Expense date is in the future.'}</p>
            )}
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">
                {strings.expenseAmount} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={draft.amountStr}
                onChange={(e) => patchDraft((d) => ({ ...d, amountStr: e.target.value }))}
                placeholder="0.00"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{strings.expenseDate}</label>
              <input
                type="date"
                value={draft.expenseDateStr}
                onChange={(e) => patchDraft((d) => ({ ...d, expenseDateStr: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
              />
            </div>
          </div>

          {/* Category picker from EXPENSES lists or ad hoc */}
          <div className="space-y-2">
            <label className="block text-xs font-medium">
              {strings.category} <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={draft.category}
              onChange={(e) =>
                patchDraft((d) => ({
                  ...d,
                  category: e.target.value,
                  categorySourceListUuid: null,
                  categorySourceItemUuid: null,
                  categorySourceListName: null,
                  categoryAttributesSnapshotJson: '{}',
                }))
              }
              placeholder={isAr ? 'اختر من البنود أدناه أو اكتب البند...' : 'Pick below or type category...'}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            {expenseLists.map((list) => {
              const fields = listFields.filter(
                (f) => f.listUuid === list.uuid && !f.deletedAt && !f.archivedAt
              );
              const primaryPrice = fields.find((f) => f.isPrimaryPrice);
              const items = listItems.filter((it) => it.listUuid === list.uuid && !it.deletedAt);
              return (
                <div key={list.uuid} className="space-y-1">
                  <p className="text-[11px] font-semibold text-slate-500">{list.name}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {items.map((it) => {
                      const active = draft.categorySourceItemUuid === it.uuid;
                      return (
                        <button
                          key={it.uuid}
                          type="button"
                          onClick={() => {
                            const defAmt = primaryPrice ? Number(it.values[primaryPrice.uuid] ?? 0) : 0;
                            patchDraft((d) => ({
                              ...d,
                              category: it.name,
                              categorySourceListUuid: list.uuid,
                              categorySourceItemUuid: it.uuid,
                              categorySourceListName: list.name,
                              categoryAttributesSnapshotJson: JSON.stringify(it.values),
                              amountStr:
                                defAmt > 0 && !d.amountStr
                                  ? formatMinorToInput(defAmt, settings.currency.decimals)
                                  : d.amountStr,
                            }));
                          }}
                          className={`px-2.5 py-1 rounded-lg border text-xs ${
                            active
                              ? 'bg-slate-900 dark:bg-sky-600 text-white border-transparent'
                              : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {it.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Custom attributes editor for selected EXPENSES list */}
            {selectedExpenseFields.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                {selectedExpenseFields.map((f) => (
                  <div key={f.uuid}>
                    <label className="block font-medium mb-1">{f.label}</label>
                    {f.type === 'SELECT' ? (
                      <select
                        value={attrValues[f.uuid] ?? ''}
                        onChange={(e) => {
                          const updated = { ...attrValues, [f.uuid]: e.target.value };
                          patchDraft((d) => ({
                            ...d,
                            categoryAttributesSnapshotJson: JSON.stringify(updated),
                          }));
                        }}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">--</option>
                        {f.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={f.type === 'DATE' ? 'date' : 'text'}
                        value={
                          f.type === 'PRICE' && attrValues[f.uuid]
                            ? formatMinorToInput(
                                Number(attrValues[f.uuid]) || 0,
                                settings.currency.decimals
                              )
                            : attrValues[f.uuid] ?? ''
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          let storedVal = raw;
                          if (f.type === 'PRICE') {
                            const minor = parseMoneyInput(raw, settings.currency.decimals, false);
                            storedVal = minor !== null ? String(minor) : raw;
                          }
                          const updated = { ...attrValues, [f.uuid]: storedVal };
                          patchDraft((d) => ({
                            ...d,
                            categoryAttributesSnapshotJson: JSON.stringify(updated),
                          }));
                        }}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Paid By & Third-Party */}
          <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
            <label className="block text-xs font-medium">
              {strings.paidBy} <span className="text-rose-500">*</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {(['OWNER', 'MANAGER', 'STAFF', 'THIRD_PARTY'] as PaidByKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() =>
                    patchDraft((d) => ({
                      ...d,
                      paidByKind: k,
                      deductionPolicy: deductionPolicyTouched
                        ? d.deductionPolicy
                        : k === 'THIRD_PARTY'
                        ? 'HANDLED_SEPARATELY'
                        : 'OFFER',
                      paidByName: k === 'THIRD_PARTY' ? strings.thirdParty : d.paidByName,
                    }))
                  }
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                    draft.paidByKind === k
                      ? k === 'THIRD_PARTY'
                        ? 'bg-amber-600 text-white border-transparent'
                        : 'bg-slate-900 dark:bg-sky-600 text-white border-transparent'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {getPaidByKindLabel(k, settings.language)}
                </button>
              ))}
            </div>

            {draft.paidByKind !== 'THIRD_PARTY' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={draft.paidByStaffUuid ?? ''}
                  onChange={(e) => {
                    const st = staff.find((s) => s.uuid === e.target.value);
                    patchDraft((d) => ({
                      ...d,
                      paidByStaffUuid: st?.uuid ?? null,
                      paidByKind: st ? st.role : d.paidByKind,
                      paidByName: st?.name ?? d.paidByName,
                      deductionPolicy: deductionPolicyTouched ? d.deductionPolicy : 'OFFER',
                    }));
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="">{isAr ? '-- اختر من فريق العمل --' : '-- Pick staff --'}</option>
                  {staff
                    .filter((s) => s.deletedAt === null && s.active)
                    .map((s) => (
                      <option key={s.uuid} value={s.uuid}>
                        {s.name}
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  value={draft.paidByName}
                  onChange={(e) => patchDraft((d) => ({ ...d, paidByName: e.target.value }))}
                  placeholder={isAr ? 'أو اكتب اسم الدافع...' : 'Or type payer name...'}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
            ) : (
              <input
                type="text"
                value={draft.paidByName}
                onChange={(e) => patchDraft((d) => ({ ...d, paidByName: e.target.value }))}
                placeholder={isAr ? 'اسم الطرف الثالث (اختياري)' : 'Third-party name'}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            )}

            <label className="flex items-center gap-2 text-xs font-medium pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.deductionPolicy === 'HANDLED_SEPARATELY'}
                onChange={(e) => {
                  setDeductionPolicyTouched(true);
                  patchDraft((d) => ({
                    ...d,
                    deductionPolicy: e.target.checked ? 'HANDLED_SEPARATELY' : 'OFFER',
                  }));
                }}
              />
              <span>{strings.handledSeparatelySwitch}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-medium mb-1">{strings.payee}</label>
              <input
                type="text"
                list="expense-payee-suggestions"
                value={draft.payee}
                onChange={(e) => {
                  const val = e.target.value;
                  const norm = normalizeArabicText(val);
                  const matchedStaff = staff.find(
                    (s) => s.active && !s.deletedAt && normalizeArabicText(s.name) === norm
                  );
                  patchDraft((d) => ({
                    ...d,
                    payee: val,
                    payeeStaffUuid: matchedStaff?.uuid ?? null,
                  }));
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <datalist id="expense-payee-suggestions">
                {Array.from(
                  new Set([
                    ...expenses.map((ex) => ex.payee).filter(Boolean),
                    ...staff.filter((s) => s.active && !s.deletedAt).map((s) => s.name),
                  ])
                ).map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block font-medium mb-1">{strings.invoiceRef}</label>
              <input
                type="text"
                value={draft.reference}
                onChange={(e) => patchDraft((d) => ({ ...d, reference: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">{strings.relatedRecordOptional}</label>
              <select
                value={draft.relatedRecordUuid ?? ''}
                onChange={(e) =>
                  patchDraft((d) => ({ ...d, relatedRecordUuid: e.target.value || null }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{isAr ? '-- بدون ربط --' : '-- None --'}</option>
                {records
                  .filter((r) => r.deletedAt === null)
                  .map((r) => (
                    <option key={r.uuid} value={r.uuid}>
                      {r.recordId} — {r.customerName}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">{strings.note}</label>
            <input
              type="text"
              value={draft.note}
              onChange={(e) => patchDraft((d) => ({ ...d, note: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>

          {/* Receipt Photos */}
          <div className="space-y-2">
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
              <ImageIcon className="w-4 h-4" />
              <span>{strings.receiptPhotos}</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                onChange={async (e) => {
                  if (!e.target.files) return;
                  const added: MediaAttachment[] = [];
                  for (const f of Array.from(e.target.files)) {
                    added.push(
                      await processMediaFile({
                        file: f,
                        ownerType: 'EXPENSE',
                        ownerUuid: draft.existingUuid,
                        draftUuid: draft.draftUuid,
                        slot: 'EXPENSE_RECEIPT',
                        label: f.name,
                        photoLongEdgePx: settings.photoLongEdgePx,
                      })
                    );
                  }
                  patchDraft((d) => ({ ...d, localReceipts: [...added, ...d.localReceipts] }));
                }}
              />
            </label>
            <MediaGallery
              items={draft.localReceipts}
              onDownloaded={(uuid, dataUrl) =>
                setDraft((prev) =>
                  prev
                    ? {
                        ...prev,
                        localReceipts: prev.localReceipts.map((m) =>
                          m.uuid === uuid
                            ? { ...m, localDataUrl: dataUrl, status: 'UPLOADED', waitReason: null }
                            : m
                        ),
                      }
                    : prev
                )
              }
              onRemove={(uuid) =>
                patchDraft((d) => ({
                  ...d,
                  localReceipts: d.localReceipts.filter((x) => x.uuid !== uuid),
                }))
              }
            />
          </div>

          {draft.existingUuid && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1.5 text-xs">
              <p className="font-semibold text-slate-700 dark:text-slate-300">
                {strings.activityLogSection}
              </p>
              {state.auditEvents
                .filter((a) => a.subjectUuid === draft.existingUuid)
                .map((a) => (
                  <div
                    key={a.uuid}
                    className="flex items-center justify-between text-[11px] text-slate-500 border-b border-slate-100 dark:border-slate-800 pb-1"
                  >
                    <span>
                      <strong>{a.type}</strong> · {a.actingStaffName}
                    </span>
                    <span className="ltr-run font-mono-num">
                      {formatInstantDisplay(a.timestamp, settings.timeZone, settings.numerals)}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  const hasActiveFilters = Boolean(
    queryInput ||
      kindFilter !== 'ALL' ||
      policyFilter !== 'ALL' ||
      dateFromStr ||
      dateToStr ||
      onlyFailedMedia ||
      showDeleted
  );

  return (
    <div className="space-y-4">
      {recoverableDraft && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-amber-900 dark:text-amber-200 font-medium">
            {isAr ? 'توجد مسودة مصروف غير محفوظة' : 'Unsaved expense draft available'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDraft(recoverableDraft);
                setIsDirty(true);
                setDeductionPolicyTouched(Boolean(recoverableDraft.existingUuid));
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-semibold hover:bg-amber-800"
            >
              {isAr ? 'استكمال التحرير' : 'Resume Draft'}
            </button>
            <button
              type="button"
              onClick={() => {
                clearDraftExpense();
                setRecoverableDraft(null);
              }}
              className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-medium"
            >
              {strings.discard}
            </button>
          </div>
        </div>
      )}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="search"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder={isAr ? 'بحث في المصاريف (الرقم، البند، المستفيد)...' : 'Search expenses...'}
              className="w-full ps-9 pe-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            <option value="DATE_DESC">{isAr ? 'الأحدث أولاً' : 'Newest'}</option>
            <option value="AMOUNT_DESC">{isAr ? 'الأعلى قيمة' : 'Highest amount'}</option>
            <option value="CATEGORY_ASC">{isAr ? 'البند' : 'Category'}</option>
          </select>
          <button
            type="button"
            onClick={() => exportExpensesCsv(filteredExpenses)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
          >
            <Download className="w-4 h-4" />
            <span>{strings.exportCsv}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const d = emptyExpenseDraft(todayDay);
              setDraft(d);
              setIsDirty(false);
              setDeductionPolicyTouched(false);
              setErrorMsg(null);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs sm:text-sm font-semibold min-h-[40px]"
          >
            <Plus className="w-4 h-4" />
            <span>{strings.newExpense}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(['ALL', 'OWNER', 'MANAGER', 'STAFF', 'THIRD_PARTY'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={`px-2.5 py-1.5 rounded-lg border font-medium ${
                kindFilter === k
                  ? 'bg-slate-900 dark:bg-sky-600 text-white border-transparent'
                  : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              {k === 'ALL' ? (isAr ? 'الكل' : 'All') : getPaidByKindLabel(k, settings.language)}
            </button>
          ))}

          <select
            aria-label={isAr ? 'تصفية سياسة الخصم' : 'Deduction policy filter'}
            value={policyFilter}
            onChange={(e) => setPolicyFilter(e.target.value as typeof policyFilter)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="ALL">{isAr ? 'كل سياسات الخصم' : 'All policies'}</option>
            <option value="OFFER">{isAr ? 'يُعرض في التوزيع' : 'Offered in distribution'}</option>
            <option value="HANDLED_SEPARATELY">{strings.handledSeparately}</option>
          </select>

          <button
            type="button"
            onClick={() => setOnlyFailedMedia((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border font-medium ${
              onlyFailedMedia
                ? 'bg-amber-600 text-white border-transparent'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          >
            {strings.failedMediaOnly}
          </button>

          <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
            <span>{strings.dateFrom}</span>
            <input
              type="date"
              value={dateFromStr}
              onChange={(e) => setDateFromStr(e.target.value)}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
          </label>
          <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
            <span>{strings.dateTo}</span>
            <input
              type="date"
              value={dateToStr}
              onChange={(e) => setDateToStr(e.target.value)}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
          </label>

          <label className="inline-flex items-center gap-1.5 px-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showDeleted}
              onChange={(e) => setShowDeleted(e.target.checked)}
            />
            <span>{isAr ? 'عرض المحذوفة' : 'Show deleted'}</span>
          </label>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setQueryInput('');
                setKindFilter('ALL');
                setPolicyFilter('ALL');
                setDateFromStr('');
                setDateToStr('');
                setOnlyFailedMedia(false);
                setShowDeleted(false);
              }}
              className="text-sky-600 underline font-medium px-1"
            >
              {strings.clear}
            </button>
          )}

          <div className="ms-auto flex items-center gap-3 text-xs">
            <span>
              {formatDigitsForDisplay(String(filteredExpenses.length), settings.numerals)} ·{' '}
              <strong className="font-mono-num">
                <MoneyText
                  amount={filteredTotal}
                  currency={settings.currency}
                  numerals={settings.numerals}
                />
              </strong>
            </span>
            {filteredThirdPartyTotal > 0 && (
              <span className="text-amber-700 dark:text-amber-400">
                ({strings.thirdParty}:{' '}
                <MoneyText
                  amount={filteredThirdPartyTotal}
                  currency={settings.currency}
                  numerals={settings.numerals}
                />
                )
              </span>
            )}
          </div>
        </div>
      </div>

      {filteredExpenses.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
          {strings.noResults}
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleExpenses.map((e) => {
            const alloc = expAllocMap.get(e.uuid) ?? 0;
            const rem = unsettledExpenseAmount(e, alloc);
            const dedLabel =
              e.deductionPolicy === 'HANDLED_SEPARATELY'
                ? strings.handledSeparately
                : alloc === 0
                ? strings.unsettled
                : rem === 0
                ? isAr
                  ? 'مخصوم بالكامل'
                  : 'Deducted'
                : isAr
                ? 'مخصوم جزئياً'
                : 'Partly deducted';

            return (
              <div
                key={e.uuid}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => openExisting(e)}
                  className="text-start flex-1 min-w-0 space-y-1"
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-mono-num font-bold ltr-run">{e.expenseNo}</span>
                    <span className="text-slate-400">·</span>
                    <span className="font-semibold">{e.category}</span>
                    {e.paidByKind === 'THIRD_PARTY' && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>{strings.thirdParty}</span>
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    <span className="ltr-run font-mono-num">
                      {formatEpochDay(e.expenseLocalDate, settings.numerals)}
                    </span>
                    <span className="mx-1.5">·</span>
                    <span>{e.paidByName}</span>
                    {e.payee && (
                      <>
                        <span className="mx-1.5">·</span>
                        <span>{e.payee}</span>
                      </>
                    )}
                    <span className="mx-1.5">·</span>
                    <span>{dedLabel}</span>
                  </p>
                </button>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono-num font-bold text-sm">
                    <MoneyText
                      amount={e.amount}
                      currency={settings.currency}
                      numerals={settings.numerals}
                    />
                  </span>
                  {e.deletedAt ? (
                    <button
                      type="button"
                      onClick={() => restoreExpense(e.uuid)}
                      className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs"
                    >
                      {strings.restore}
                    </button>
                  ) : (
                    <>
                      <CloudItemSyncButton
                        colName="expenses"
                        uuid={e.uuid}
                        label={e.expenseNo}
                        compact
                      />
                      <button
                        type="button"
                        aria-label={`${strings.delete} ${e.expenseNo}`}
                        onClick={() => {
                          setDeleteTargetExpense(e);
                          setDeleteReasonStr('');
                        }}
                        className="p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}

          {filteredExpenses.length > visibleCount && (
            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + 30)}
                className="px-5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {strings.loadMore} ({filteredExpenses.length - visibleCount})
              </button>
            </div>
          )}
        </div>
      )}

      {/* Recurring Expense Templates Section */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 text-xs">
        <h3 className="font-bold text-sm">
          {isAr ? 'قوالب المصاريف الدورية الشهرية' : 'Recurring Monthly Expense Templates'}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
          <input
            type="text"
            value={tplTitle}
            onChange={(e) => setTplTitle(e.target.value)}
            placeholder={isAr ? 'عنوان القالب (مثلاً إيجار المحل)' : 'Template title'}
            className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <input
            type="text"
            inputMode="decimal"
            value={tplAmountStr}
            onChange={(e) => setTplAmountStr(e.target.value)}
            placeholder={strings.expenseAmount}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
          />
          <input
            type="text"
            value={tplCategory}
            onChange={(e) => setTplCategory(e.target.value)}
            placeholder={strings.category}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              max={28}
              value={tplDay}
              onChange={(e) => setTplDay(Math.min(28, Math.max(1, Number(e.target.value) || 1)))}
              aria-label={isAr ? 'يوم الشهر' : 'Day of month'}
              className="w-16 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
            <button
              type="button"
              onClick={() => {
                const amt = parseMoneyInput(tplAmountStr, settings.currency.decimals, false);
                if (!tplTitle.trim() || !amt || amt <= 0) return;
                const nowIso = new Date().toISOString();
                const owner = staff.find((s) => s.active && !s.deletedAt) ?? null;
                const newTpl: RecurringExpenseTemplate = {
                  uuid: 'rec-tpl-' + crypto.randomUUID(),
                  title: tplTitle.trim(),
                  amount: amt,
                  category: tplCategory.trim() || tplTitle.trim(),
                  payee: '',
                  paidByKind: 'OWNER',
                  paidByStaffUuid: owner?.uuid ?? null,
                  paidByName: owner?.name ?? 'Owner',
                  deductionPolicy: 'OFFER',
                  dayOfMonth: tplDay,
                  lastPostedYearMonth: null,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                  revision: 1,
                  deletedAt: null,
                };
                updateState((prev) => ({
                  ...prev,
                  recurringTemplates: [newTpl, ...prev.recurringTemplates],
                }));
                setTplTitle('');
                setTplAmountStr('');
                setTplCategory('');
                showToast(isAr ? 'تمت إضافة القالب الدوري' : 'Recurring template added');
              }}
              className="flex-1 px-3 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white font-semibold"
            >
              {strings.add}
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
          {state.recurringTemplates
            .filter((t) => !t.deletedAt)
            .map((tpl) => (
              <div key={tpl.uuid} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">{tpl.title}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span>{tpl.category}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="font-mono-num font-semibold">
                    <MoneyText
                      amount={tpl.amount}
                      currency={settings.currency}
                      numerals={settings.numerals}
                    />
                  </span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="text-slate-500">
                    {isAr ? `يوم ${tpl.dayOfMonth}` : `Day ${tpl.dayOfMonth}`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <CloudItemSyncButton
                    colName="recurringTemplates"
                    uuid={tpl.uuid}
                    label={tpl.title}
                    compact
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const d = emptyExpenseDraft(todayDay);
                      d.amountStr = formatMinorToInput(tpl.amount, settings.currency.decimals);
                      d.category = tpl.category;
                      d.payee = tpl.payee;
                      d.paidByKind = tpl.paidByKind;
                      d.paidByStaffUuid = tpl.paidByStaffUuid;
                      d.paidByName = tpl.paidByName;
                      d.deductionPolicy = tpl.deductionPolicy;
                      d.postingTemplateUuid = tpl.uuid;
                      setDraft(d);
                      setIsDirty(true);
                      setDeductionPolicyTouched(false);
                      saveDraftExpense({ draft: d, isDirty: true, savedAt: new Date().toISOString() });
                    }}
                    className="px-2.5 py-1 rounded bg-slate-900 dark:bg-sky-600 text-white"
                  >
                    {strings.postTemplate}
                  </button>
                  <button
                    type="button"
                    aria-label={`${strings.delete} ${tpl.title}`}
                    onClick={async () => {
                      const ok = await requestConfirm({
                        title: isAr ? 'تأكيد حذف القالب' : 'Confirm Delete Template',
                        message: isAr
                          ? `هل تريد حذف قالب المصروف الدوري "${tpl.title}"؟`
                          : `Delete recurring template "${tpl.title}"?`,
                        confirmLabel: strings.delete,
                        tone: 'danger',
                      });
                      if (!ok) return;
                      const nowIso = new Date().toISOString();
                      updateState((prev) => ({
                        ...prev,
                        recurringTemplates: prev.recurringTemplates.map((t) =>
                          t.uuid === tpl.uuid
                            ? { ...t, deletedAt: nowIso, updatedAt: nowIso, revision: t.revision + 1 }
                            : t
                        ),
                      }));
                      showToast(isAr ? 'تم حذف القالب' : 'Template deleted');
                    }}
                    className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
        </div>
      </section>

      {/* Delete Expense Reason Modal */}
      {deleteTargetExpense && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-rose-600">
                {isAr ? 'تأكيد حذف المصروف' : 'Confirm Delete Expense'}
              </h3>
              <button
                type="button"
                onClick={() => setDeleteTargetExpense(null)}
                aria-label={strings.close}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs">
              <strong className="ltr-run">{deleteTargetExpense.expenseNo}</strong> · {deleteTargetExpense.category} (
              <MoneyText
                amount={deleteTargetExpense.amount}
                currency={settings.currency}
                numerals={settings.numerals}
              />
              )
            </p>
            {detectAffectedDistributionsForExpenseEdit(deleteTargetExpense.uuid, distributions).length > 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                {isAr
                  ? 'تنبيه: هذا المصروف مخصوم في توزيع أرباح سابق؛ حذفه سيعيد رصيده للتوزيع القادم.'
                  : 'Warning: This expense is allocated in an active distribution; deleting it restores balance to next distribution.'}
              </p>
            )}
            <p className="text-xs text-slate-500">{strings.deleteReasonPrompt}</p>
            <input
              type="text"
              value={deleteReasonStr}
              onChange={(e) => setDeleteReasonStr(e.target.value)}
              placeholder={isAr ? 'سبب الحذف...' : 'Reason...'}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTargetExpense(null)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
              >
                {strings.cancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  softDeleteExpense(
                    deleteTargetExpense.uuid,
                    deleteReasonStr.trim() || (isAr ? 'حذف يدوي' : 'Manual delete')
                  );
                  setDeleteTargetExpense(null);
                  setDeleteReasonStr('');
                  showToast(isAr ? 'تم حذف المصروف' : 'Expense deleted');
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold"
              >
                {strings.delete}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
