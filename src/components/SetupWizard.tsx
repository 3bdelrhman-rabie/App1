import React, { useState } from 'react';
import { Wrench } from 'lucide-react';
import { buildSeedLists } from '../domain/seed';
import { useShopStore } from '../state/useShopStore';

export const SetupWizard: React.FC = () => {
  const { state, updateSettings, updateState, showToast } = useShopStore();
  const [step, setStep] = useState(0);
  const [shopName, setShopName] = useState(() => state?.settings.shopName ?? '');
  const [shopPhones, setShopPhones] = useState(() => state?.settings.shopPhones ?? '');
  const [shopAddress, setShopAddress] = useState(() => state?.settings.shopAddress ?? '');
  const [currencyLabel, setCurrencyLabel] = useState(() => state?.settings.currency.label ?? 'جنيه مصري');
  const [currencySymbol, setCurrencySymbol] = useState(() => state?.settings.currency.symbol ?? 'ج.م');
  const [decimals, setDecimals] = useState<0 | 1 | 2 | 3>(() => state?.settings.currency.decimals ?? 2);
  const [countryCode, setCountryCode] = useState(() => state?.settings.defaultCountryCode ?? '+20');
  const [seedListsEnabled, setSeedListsEnabled] = useState(true);

  if (!state || state.settings.wizardCompleted) return null;

  const isAr = state.settings.language === 'ar';

  const finishWizard = () => {
    updateState((prev) => {
      const nowIso = new Date().toISOString();
      let customLists = prev.customLists;
      let listFields = prev.listFields;
      let listItems = prev.listItems;
      if (seedListsEnabled && prev.customLists.length === 0) {
        const seeded = buildSeedLists(nowIso);
        customLists = seeded.customLists;
        listFields = seeded.listFields;
        listItems = seeded.listItems;
      }
      return {
        ...prev,
        customLists,
        listFields,
        listItems,
        settings: {
          ...prev.settings,
          wizardCompleted: true,
          shopName: shopName.trim() || prev.settings.shopName,
          shopPhones: shopPhones.trim(),
          shopAddress: shopAddress.trim(),
          defaultCountryCode: countryCode.trim() || '+20',
          currency: {
            ...prev.settings.currency,
            label: currencyLabel.trim() || prev.settings.currency.label,
            symbol: currencySymbol.trim() || prev.settings.currency.symbol,
            decimals,
          },
        },
      };
    });
    showToast(isAr ? 'تم إعداد الورشة بنجاح' : 'Shop setup completed');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-900 dark:bg-sky-600 text-white flex items-center justify-center">
              <Wrench className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold">
                {isAr ? 'معالج الإعداد السريع للورشة' : 'Repair Shop Setup Wizard'}
              </h2>
              <p className="text-xs text-slate-500">
                {isAr ? `الخطوة ${step + 1} من 3` : `Step ${step + 1} of 3`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => updateSettings({ wizardCompleted: true })}
            className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1"
          >
            {isAr ? 'تخطي الكل' : 'Skip all'}
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm">
          {step === 0 && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {isAr ? 'اسم الورشة / المركز' : 'Shop Name'}
                </label>
                <input
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {isAr ? 'أرقام الهاتف' : 'Shop Phones'}
                </label>
                <input
                  type="text"
                  value={shopPhones}
                  onChange={(e) => setShopPhones(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {isAr ? 'العنوان' : 'Address'}
                </label>
                <input
                  type="text"
                  value={shopAddress}
                  onChange={(e) => setShopAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {isAr ? 'اللغة' : 'Language'}
                  </label>
                  <select
                    value={state.settings.language}
                    onChange={(e) =>
                      updateSettings({ language: e.target.value as 'ar' | 'en' })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="ar">العربية (RTL)</option>
                    <option value="en">English (LTR)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {isAr ? 'أرقام العرض' : 'Numerals'}
                  </label>
                  <select
                    value={state.settings.numerals}
                    onChange={(e) =>
                      updateSettings({ numerals: e.target.value as 'WESTERN' | 'ARABIC_INDIC' })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="WESTERN">123 (Western)</option>
                    <option value="ARABIC_INDIC">١٢٣ (عربي)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {isAr ? 'العملة' : 'Currency'}
                  </label>
                  <input
                    type="text"
                    value={currencyLabel}
                    onChange={(e) => setCurrencyLabel(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {isAr ? 'الرمز' : 'Symbol'}
                  </label>
                  <input
                    type="text"
                    value={currencySymbol}
                    onChange={(e) => setCurrencySymbol(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {isAr ? 'الخانات' : 'Decimals'}
                  </label>
                  <select
                    value={decimals}
                    onChange={(e) => setDecimals(Number(e.target.value) as 0 | 1 | 2 | 3)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value={0}>0</option>
                    <option value={2}>2</option>
                    <option value={3}>3</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {isAr ? 'كود الدولة الافتراضي للهاتف' : 'Default Phone Country Code'}
                </label>
                <input
                  type="text"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={seedListsEnabled}
                  onChange={(e) => setSeedListsEnabled(e.target.checked)}
                  className="mt-1"
                />
                <div>
                  <p className="font-semibold text-sm">
                    {isAr
                      ? 'تهيئة القوائم الجاهزة (الأعطال الشائعة، أسعار الصيانة، بنود المصاريف)'
                      : 'Keep seeded lists (Common Faults, Repair Pricing & Expense Items)'}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isAr
                      ? 'تشمل: الأجور، قطع الغيار، الإيجار، الكهرباء، الإنترنت، العدد، المواصلات، صيانة المحل، رسوم وضرائب.'
                      : 'Includes Wages, Parts, Rent, Electricity, Internet, Tools, Transport, Shop Maintenance, Fees.'}
                  </p>
                </div>
              </label>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
                <p>
                  {isAr
                    ? 'يعمل التطبيق بالكامل بدون إنترنت ويحفظ بياناتك محلياً في IndexedDB مع إمكانية ربط حساب Google Drive لاحقاً من الإعدادات أو عبر مركز المزامنة.'
                    : 'Works completely offline with local IndexedDB persistence. You can connect Google Drive anytime in Settings or the Sync Center.'}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-900/60">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium disabled:opacity-40"
          >
            {isAr ? 'السابق' : 'Back'}
          </button>
          {step < 2 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              className="px-5 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold"
            >
              {isAr ? 'التالي' : 'Next'}
            </button>
          ) : (
            <button
              type="button"
              onClick={finishWizard}
              className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              {isAr ? 'ابدأ العمل الآن' : 'Start Using App'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
