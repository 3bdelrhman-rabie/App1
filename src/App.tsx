import React, { useEffect, useRef, useState } from 'react';
import { AccountsModule } from './components/AccountsModule';
import { AppLockGate } from './components/AppLockGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExpensesModule } from './components/ExpensesModule';
import { HomeDashboard, type RecordFilterPreset } from './components/HomeDashboard';
import { Layout } from './components/Layout';
import { ListsModule } from './components/ListsModule';
import { RecordsModule } from './components/RecordsModule';
import { SettingsModule } from './components/SettingsModule';
import { SetupWizard } from './components/SetupWizard';
import { ShopProvider, useShopStore } from './state/useShopStore';

const MainShell: React.FC = () => {
  const {
    state,
    loading,
    activeNav,
    setActiveNav,
    hasUnsavedDrafts,
    setHasUnsavedDrafts,
    setSyncCenterOpen,
    requestConfirm,
  } = useShopStore();
  const [recordPreset, setRecordPreset] = useState<RecordFilterPreset | null>(null);
  const [expenseFailedPresetTrigger, setExpenseFailedPresetTrigger] = useState(0);
  const [newRecordTrigger, setNewRecordTrigger] = useState(0);
  const [newExpenseTrigger, setNewExpenseTrigger] = useState(0);
  const [recordsListReturnTrigger, setRecordsListReturnTrigger] = useState(0);
  const [expensesListReturnTrigger, setExpensesListReturnTrigger] = useState(0);
  const [templateToPostUuid, setTemplateToPostUuid] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [privacyShieldActive, setPrivacyShieldActive] = useState(false);
  const hiddenAtRef = useRef<number | null>(null);

  const lockActive = Boolean(state?.settings.appLockEnabled && state?.settings.appLockPinHash);
  const lockDelaySec = Math.max(0, state?.settings.appLockDelaySec ?? 0);
  const hideContentInRecents = Boolean(state?.settings.hideContentInRecents);

  // Sync Android FLAG_SECURE privacy flag with native plugin when available
  useEffect(() => {
    const plugin = (
      window.Capacitor?.Plugins as
        | { RepairShopAuth?: { setRecentsPrivacy?: (opts: { hide: boolean }) => Promise<void> } }
        | undefined
    )?.RepairShopAuth;
    if (plugin?.setRecentsPrivacy) {
      void plugin.setRecentsPrivacy({ hide: hideContentInRecents });
    }
  }, [hideContentInRecents]);

  // Warn before closing tab/window with unsaved drafts
  useEffect(() => {
    if (!hasUnsavedDrafts) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedDrafts]);

  // Android hardware back button handling
  useEffect(() => {
    const isNative = Boolean(window.Capacitor?.isNativePlatform?.());
    if (!isNative) return;
    let removeListener: (() => Promise<void>) | null = null;
    void import('@capacitor/app')
      .then(({ App: CapApp }) =>
        CapApp.addListener('backButton', async () => {
          if (hasUnsavedDrafts) {
            const discard = await requestConfirm({
              title: state?.settings.language === 'en' ? 'Unsaved Changes' : 'تعديلات غير محفوظة',
              message:
                state?.settings.language === 'en'
                  ? 'You have unsaved changes. Discard and go back?'
                  : 'لديك تعديلات غير محفوظة. هل تريد تجاهلها والرجوع؟',
              confirmLabel: state?.settings.language === 'en' ? 'Discard' : 'تجاهل',
              tone: 'danger',
            });
            if (!discard) return;
            setHasUnsavedDrafts(false);
          }
          if (activeNav !== 'HOME') {
            setActiveNav('HOME');
          } else {
            await CapApp.exitApp();
          }
        })
      )
      .then((handle) => {
        removeListener = () => handle.remove();
      })
      .catch(() => {
        // ignore if plugin absent
      });
    return () => {
      void removeListener?.();
    };
  }, [activeNav, hasUnsavedDrafts, requestConfirm, setActiveNav, setHasUnsavedDrafts, state?.settings.language]);

  // Lock on initial enable/load
  useEffect(() => {
    if (lockActive) {
      setLocked(true);
    } else {
      setLocked(false);
    }
  }, [lockActive]);

  // Lock after visibility change delay & inactivity timeout + hideContentInRecents curtain
  useEffect(() => {
    if (!lockActive && !hideContentInRecents) {
      setPrivacyShieldActive(false);
      return;
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (hideContentInRecents) setPrivacyShieldActive(true);
        if (lockActive) {
          hiddenAtRef.current = Date.now();
          if (lockDelaySec === 0) setLocked(true);
        }
      } else {
        setPrivacyShieldActive(false);
        if (lockActive && hiddenAtRef.current !== null) {
          const elapsedMs = Date.now() - hiddenAtRef.current;
          hiddenAtRef.current = null;
          if (elapsedMs >= lockDelaySec * 1000) {
            setLocked(true);
          }
        }
      }
    };

    const onWindowBlur = () => {
      if (hideContentInRecents) setPrivacyShieldActive(true);
    };
    const onWindowFocus = () => {
      if (document.visibilityState === 'visible') {
        setPrivacyShieldActive(false);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);

    let idleTimer: number | null = null;
    const resetIdleTimer = () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      if (lockActive && lockDelaySec > 0) {
        idleTimer = window.setTimeout(() => {
          setLocked(true);
        }, lockDelaySec * 1000);
      }
    };
    if (lockActive && lockDelaySec > 0) {
      resetIdleTimer();
      window.addEventListener('pointerdown', resetIdleTimer, { passive: true });
      window.addEventListener('keydown', resetIdleTimer, { passive: true });
      window.addEventListener('touchstart', resetIdleTimer, { passive: true });
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      window.removeEventListener('pointerdown', resetIdleTimer);
      window.removeEventListener('keydown', resetIdleTimer);
      window.removeEventListener('touchstart', resetIdleTimer);
    };
  }, [hideContentInRecents, lockActive, lockDelaySec]);

  if (loading || !state) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 text-sm">
        جاري التحميل...
      </div>
    );
  }

  const handleQuickNewRecord = () => {
    setActiveNav('RECORDS');
    setNewRecordTrigger((n) => n + 1);
  };

  const handleQuickNewExpense = () => {
    setActiveNav('EXPENSES');
    setNewExpenseTrigger((n) => n + 1);
  };

  return (
    <>
      <Layout
        onQuickNewRecord={handleQuickNewRecord}
        onQuickNewExpense={handleQuickNewExpense}
        onSelectNav={(nav) => {
          if (nav === 'RECORDS' && activeNav === 'RECORDS') {
            setRecordsListReturnTrigger((n) => n + 1);
          } else if (nav === 'EXPENSES' && activeNav === 'EXPENSES') {
            setExpensesListReturnTrigger((n) => n + 1);
          }
          setActiveNav(nav);
        }}
      >
        {activeNav === 'HOME' && (
          <HomeDashboard
            onNavigateRecords={(preset) => {
              setRecordPreset(preset);
              setActiveNav('RECORDS');
            }}
            onNavigateExpenseFailedMedia={() => {
              setExpenseFailedPresetTrigger((n) => n + 1);
              setActiveNav('EXPENSES');
            }}
            onOpenSyncCenter={() => setSyncCenterOpen(true)}
            onNewRecord={handleQuickNewRecord}
            onNewExpense={handleQuickNewExpense}
            onPostRecurringExpense={(tplUuid) => {
              setTemplateToPostUuid(tplUuid);
              setActiveNav('EXPENSES');
            }}
          />
        )}

        {activeNav === 'RECORDS' && (
          <RecordsModule
            filterPreset={recordPreset}
            openCreateTrigger={newRecordTrigger}
            returnToListTrigger={recordsListReturnTrigger}
            onClearPreset={() => setRecordPreset(null)}
            onClearCreateTrigger={() => setNewRecordTrigger(0)}
          />
        )}

        {activeNav === 'LISTS' && <ListsModule />}

        {activeNav === 'EXPENSES' && (
          <ExpensesModule
            openCreateTrigger={newExpenseTrigger}
            returnToListTrigger={expensesListReturnTrigger}
            failedMediaPresetTrigger={expenseFailedPresetTrigger}
            onClearCreateTrigger={() => setNewExpenseTrigger(0)}
            templateToPostUuid={templateToPostUuid}
            onClearTemplateTrigger={() => setTemplateToPostUuid(null)}
          />
        )}

        {activeNav === 'ACCOUNTS' && <AccountsModule />}

        {activeNav === 'SETTINGS' && <SettingsModule />}
      </Layout>

      <SetupWizard />
      <AppLockGate locked={locked} onUnlock={() => setLocked(false)} />
      {privacyShieldActive && !locked && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-slate-950/90 backdrop-blur-xl flex items-center justify-center p-6 text-white text-sm font-semibold"
        >
          {state.settings.language === 'ar'
            ? 'المحتوى مخفي لحماية الخصوصية'
            : 'Content hidden for privacy'}
        </div>
      )}
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ShopProvider>
        <MainShell />
      </ShopProvider>
    </ErrorBoundary>
  );
}
