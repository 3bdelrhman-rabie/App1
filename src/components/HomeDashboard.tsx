import React from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle,
  DollarSign,
  Plus,
  Receipt,
  Search,
  Wrench,
} from 'lucide-react';
import { formatDigitsForDisplay, isRecordOverdue } from '../domain/money';
import { computePeriodBounds, epochDayToCalendarParts } from '../domain/time';
import { useShopStore, useTodayLocalDate } from '../state/useShopStore';
import { MoneyText } from './MoneyText';

export type RecordFilterPreset =
  | { kind: 'ALL' }
  | { kind: 'OPEN' }
  | { kind: 'READY' }
  | { kind: 'DELIVERED_MONTH' }
  | { kind: 'OVERDUE' }
  | { kind: 'UPLOAD_PROBLEMS' }
  | { kind: 'FOCUS_SEARCH' };

export const HomeDashboard: React.FC<{
  onNavigateRecords: (preset: RecordFilterPreset) => void;
  onNavigateExpenseFailedMedia?: () => void;
  onOpenSyncCenter?: () => void;
  onNewRecord: () => void;
  onNewExpense: () => void;
  onPostRecurringExpense: (templateUuid: string) => void;
}> = ({
  onNavigateRecords,
  onNavigateExpenseFailedMedia,
  onOpenSyncCenter,
  onNewRecord,
  onNewExpense,
  onPostRecurringExpense,
}) => {
  const { state, strings, setActiveNav } = useShopStore();
  const todayDay = useTodayLocalDate();

  if (!state) return null;
  const { records, payments, expenses, media, recurringTemplates, settings } = state;

  const liveRecords = records.filter((r) => r.deletedAt === null);
  const liveRecordUuids = new Set(liveRecords.map((r) => r.uuid));

  const openRepairs = liveRecords.filter(
    (r) => r.status === 'RECEIVED' || r.status === 'IN_REPAIR'
  ).length;
  const readyPickup = liveRecords.filter((r) => r.status === 'READY').length;

  const monthBounds = computePeriodBounds('CURRENT_MONTH', todayDay);
  const deliveredThisMonth = liveRecords.filter(
    (r) =>
      r.status === 'DELIVERED' &&
      r.deliveredLocalDate !== null &&
      r.deliveredLocalDate >= monthBounds.start &&
      r.deliveredLocalDate <= monthBounds.end
  ).length;

  const overdueCount = liveRecords.filter((r) => isRecordOverdue(r, todayDay)).length;
  const recordFailedMediaCount = media.filter(
    (m) => !m.deletedAt && m.status === 'FAILED' && m.ownerType === 'RECORD'
  ).length;
  const expenseFailedMediaCount = media.filter(
    (m) => !m.deletedAt && m.status === 'FAILED' && m.ownerType === 'EXPENSE'
  ).length;
  const outboxFailedCount = state.outbox.filter((o) => o.status === 'FAILED').length;
  const needsAttentionCount = recordFailedMediaCount + expenseFailedMediaCount + outboxFailedCount;

  const collectedToday = payments
    .filter(
      (p) =>
        p.deletedAt === null &&
        p.voidedAt === null &&
        liveRecordUuids.has(p.recordUuid) &&
        p.paidLocalDate === todayDay
    )
    .reduce((sum, p) => sum + (p.type === 'PAYMENT' ? p.amount : -p.amount), 0);

  const monthExpenses = expenses.filter(
    (e) =>
      e.deletedAt === null &&
      e.expenseLocalDate >= monthBounds.start &&
      e.expenseLocalDate <= monthBounds.end
  );
  const expensesMonthTotal = monthExpenses.reduce((s, e) => s + e.amount, 0);
  const thirdPartyMonthTotal = monthExpenses
    .filter((e) => e.paidByKind === 'THIRD_PARTY')
    .reduce((s, e) => s + e.amount, 0);

  const todayParts = epochDayToCalendarParts(todayDay);
  const currentYearMonth = `${todayParts.year}-${String(todayParts.month).padStart(2, '0')}`;
  const dueTemplates = recurringTemplates.filter(
    (t) =>
      t.deletedAt === null &&
      todayParts.day >= t.dayOfMonth &&
      t.lastPostedYearMonth !== currentYearMonth
  );

  const cards: Array<{
    id: string;
    label: string;
    value: React.ReactNode;
    sub?: React.ReactNode;
    icon: React.ReactNode;
    alert?: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'open',
      label: strings.homeOpenRepairs,
      value: formatDigitsForDisplay(String(openRepairs), settings.numerals),
      icon: <Wrench className="w-5 h-5 text-sky-600 dark:text-sky-400" />,
      onClick: () => onNavigateRecords({ kind: 'OPEN' }),
    },
    {
      id: 'ready',
      label: strings.homeReadyPickup,
      value: formatDigitsForDisplay(String(readyPickup), settings.numerals),
      icon: <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />,
      onClick: () => onNavigateRecords({ kind: 'READY' }),
    },
    {
      id: 'delivered',
      label: strings.homeDeliveredMonth,
      value: formatDigitsForDisplay(String(deliveredThisMonth), settings.numerals),
      icon: <CheckCircle className="w-5 h-5 text-slate-600 dark:text-slate-400" />,
      onClick: () => onNavigateRecords({ kind: 'DELIVERED_MONTH' }),
    },
    {
      id: 'overdue',
      label: strings.homeOverdue,
      value: formatDigitsForDisplay(String(overdueCount), settings.numerals),
      icon: (
        <CalendarClock
          className={`w-5 h-5 ${overdueCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}
        />
      ),
      alert: overdueCount > 0,
      onClick: () => onNavigateRecords({ kind: 'OVERDUE' }),
    },
    {
      id: 'attention',
      label: strings.homeNeedsAttention,
      value: formatDigitsForDisplay(String(needsAttentionCount), settings.numerals),
      icon: (
        <AlertCircle
          className={`w-5 h-5 ${needsAttentionCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500'}`}
        />
      ),
      alert: needsAttentionCount > 0,
      onClick: () => {
        if (recordFailedMediaCount > 0) {
          onNavigateRecords({ kind: 'UPLOAD_PROBLEMS' });
        } else if (expenseFailedMediaCount > 0 && onNavigateExpenseFailedMedia) {
          onNavigateExpenseFailedMedia();
        } else if (onOpenSyncCenter) {
          onOpenSyncCenter();
        } else {
          onNavigateRecords({ kind: 'UPLOAD_PROBLEMS' });
        }
      },
    },
    {
      id: 'collected',
      label: strings.homeCollectedToday,
      value: (
        <MoneyText amount={collectedToday} currency={settings.currency} numerals={settings.numerals} />
      ),
      icon: <DollarSign className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />,
      onClick: () => setActiveNav('ACCOUNTS'),
    },
    {
      id: 'expenses',
      label: strings.homeExpensesMonth,
      value: (
        <MoneyText
          amount={expensesMonthTotal}
          currency={settings.currency}
          numerals={settings.numerals}
        />
      ),
      sub:
        thirdPartyMonthTotal > 0 ? (
          <span>
            {strings.homeThirdPartySub}:{' '}
            <MoneyText
              amount={thirdPartyMonthTotal}
              currency={settings.currency}
              numerals={settings.numerals}
            />
          </span>
        ) : undefined,
      icon: <Receipt className="w-5 h-5 text-slate-700 dark:text-slate-300" />,
      onClick: () => setActiveNav('EXPENSES'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Quick Action Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {state.settings.shopName}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {state.settings.shopAddress} · <span className="ltr-run">{state.settings.shopPhones}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateRecords({ kind: 'FOCUS_SEARCH' })}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px]"
          >
            <Search className="w-4 h-4" />
            <span>{strings.quickSearch}</span>
          </button>
          <button
            type="button"
            onClick={onNewExpense}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px]"
          >
            <Plus className="w-4 h-4" />
            <span>{strings.newExpense}</span>
          </button>
          <button
            type="button"
            onClick={onNewRecord}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 dark:hover:bg-sky-700 min-h-[40px]"
          >
            <Plus className="w-4 h-4" />
            <span>{strings.newRecord}</span>
          </button>
        </div>
      </section>

      {/* Reactive Dashboard Counters */}
      <section aria-label={strings.navHome} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={card.onClick}
            className={`text-start p-4 rounded-xl bg-white dark:bg-slate-900 border transition-colors hover:border-slate-400 dark:hover:border-slate-600 flex flex-col justify-between gap-3 ${
              card.alert
                ? 'border-rose-300 dark:border-rose-800'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                {card.label}
              </span>
              {card.icon}
            </div>
            <div>
              <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
                {card.value}
              </p>
              {card.sub && <p className="text-xs text-slate-500 mt-1">{card.sub}</p>}
            </div>
          </button>
        ))}
      </section>

      {/* Recurring Expense Reminders (Should-have) */}
      {dueTemplates.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-amber-800 dark:text-amber-300">
              {strings.dueThisMonth}
            </h3>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {dueTemplates.map((tpl) => (
              <div key={tpl.uuid} className="py-2.5 flex items-center justify-between gap-3">
                <div className="text-sm">
                  <span className="font-semibold">{tpl.title}</span>
                  <span className="mx-2 text-slate-400">·</span>
                  <MoneyText
                    amount={tpl.amount}
                    currency={settings.currency}
                    numerals={settings.numerals}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onPostRecurringExpense(tpl.uuid)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-medium"
                >
                  {strings.postTemplate}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
