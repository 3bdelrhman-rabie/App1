import React, { useState } from 'react';
import { CheckCircle2, Globe, KeyRound, Mail, RefreshCw, Smartphone, Monitor } from 'lucide-react';
import { useShopStore } from '../state/useShopStore';
import { GoogleSignInButton } from './MediaGallery';

export const CloudAuthPanel: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const {
    state,
    strings,
    platformCapabilities,
    cloudSyncState,
    unverifiedCloudUser,
    signInCloudSync,
    signInCloudEmail,
    registerCloudEmail,
    resendCloudVerification,
    refreshCloudAuthUser,
    sendCloudPasswordReset,
    signOutCloudSync,
  } = useShopStore();

  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailMode, setEmailMode] = useState<'SIGN_IN' | 'REGISTER' | 'RESET'>('SIGN_IN');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busyEmail, setBusyEmail] = useState(false);

  if (!state) return null;
  const isAr = state.settings.language === 'ar';

  const getRuntimeSummary = () => {
    if (!platformCapabilities) {
      return {
        icon: <Globe className="w-3.5 h-3.5 shrink-0" />,
        label: isAr ? 'جاري فحص بيئة التشغيل...' : 'Detecting runtime...',
      };
    }
    const { platform, recommendedGoogleFlow, android } = platformCapabilities;
    if (platform === 'WINDOWS_DESKTOP') {
      return {
        icon: <Monitor className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-400" />,
        label:
          recommendedGoogleFlow === 'DESKTOP_LOOPBACK_BROWSER'
            ? isAr
              ? 'بيئة ويندوز: تسجيل الدخول يفتح المتصفح الافتراضي وينتظر الرد على localhost'
              : 'Windows Desktop: Signs in via system browser and listens on localhost callback'
            : isAr
            ? 'بيئة ويندوز: وضع الويب القياسي'
            : 'Windows Desktop: Web mode',
      };
    }
    if (platform === 'ANDROID_CAPACITOR') {
      if (android.playServicesAvailable) {
        return {
          icon: <Smartphone className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />,
          label: isAr
            ? 'بيئة أندرويد: تم رصد خدمات Google Play — دخول أصلي مباشر'
            : 'Android: Google Play Services detected — native sign-in active',
        };
      }
      return {
        icon: <Smartphone className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />,
        label: isAr
          ? 'بيئة أندرويد: خدمات Google Play غير متوفرة — تحول تلقائي للمتصفح (Custom Tabs) أو البريد'
          : 'Android: Google Play Services unavailable — fallback to Custom Tabs or Email',
      };
    }
    return {
      icon: <Globe className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-400" />,
      label: isAr
        ? 'بيئة الويب: تسجيل الدخول بنافذة Google أو إعادة التوجيه (Redirect)'
        : 'Web Browser: Google Popup or Redirect sign-in',
    };
  };

  const runtimeInfo = getRuntimeSummary();

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setBusyEmail(true);
    try {
      if (emailMode === 'RESET') {
        await sendCloudPasswordReset(email);
      } else if (emailMode === 'REGISTER') {
        await registerCloudEmail(email, password);
      } else {
        await signInCloudEmail(email, password);
      }
    } finally {
      setBusyEmail(false);
    }
  };

  return (
    <div className="space-y-2.5 pt-1">
      {/* Detected platform & method badge */}
      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/70 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300">
        {runtimeInfo.icon}
        <span className="leading-snug">{runtimeInfo.label}</span>
      </div>

      {/* Email verification gate notice */}
      {unverifiedCloudUser && (
        <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 space-y-2 text-xs">
          <p className="font-semibold">
            {isAr
              ? `بانتظار تأكيد البريد الإلكتروني: ${unverifiedCloudUser.email ?? ''}`
              : `Email verification pending: ${unverifiedCloudUser.email ?? ''}`}
          </p>
          <p className="opacity-90 leading-relaxed">
            {isAr
              ? 'افتح رسالة التفعيل في بريدك الإلكتروني ثم اضغط "تحققت الآن" لتفعيل المزامنة السحابية.'
              : 'Open the verification link in your inbox, then tap "I verified" to activate cloud sync.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void refreshCloudAuthUser()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isAr ? 'تحققت الآن' : 'I verified'}</span>
            </button>
            <button
              type="button"
              onClick={() => void resendCloudVerification()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400 dark:border-amber-600 font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isAr ? 'إعادة إرسال الرابط' : 'Resend link'}</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutCloudSync()}
              className="px-2.5 py-1.5 rounded-lg text-rose-600 dark:text-rose-400 font-medium hover:underline"
            >
              {strings.cancel}
            </button>
          </div>
        </div>
      )}

      {/* Primary Google + Web Redirect + Email/Password toggle */}
      <div className="flex flex-wrap items-center gap-2">
        <GoogleSignInButton
          label={strings.cloudSyncEnableBtn}
          disabled={cloudSyncState === 'CONNECTING'}
          onClick={() => void signInCloudSync()}
        />

        {platformCapabilities?.supportsWebRedirect && (
          <button
            type="button"
            disabled={cloudSyncState === 'CONNECTING'}
            onClick={() => void signInCloudSync({ preferRedirect: true })}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px] disabled:opacity-50"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{isAr ? 'دخول بإعادة التوجيه (Redirect)' : 'Sign in via Redirect'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowEmailForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px]"
        >
          <Mail className="w-3.5 h-3.5" />
          <span>{isAr ? 'البريد وكلمة المرور' : 'Email & Password'}</span>
        </button>
      </div>

      {/* Collapsible Email/Password auth panel */}
      {showEmailForm && (
        <form
          onSubmit={(e) => void handleEmailSubmit(e)}
          className={`p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-2.5 ${
            compact ? 'text-xs' : 'text-xs'
          }`}
        >
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['SIGN_IN', isAr ? 'تسجيل دخول' : 'Sign In'],
                ['REGISTER', isAr ? 'حساب جديد' : 'Create Account'],
                ['RESET', isAr ? 'استعادة كلمة المرور' : 'Reset Password'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setEmailMode(mode)}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  emailMode === mode
                    ? 'bg-slate-900 dark:bg-sky-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@shop.com"
              className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
            {emailMode !== 'RESET' && (
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isAr ? 'كلمة المرور (6+ أحرف)' : 'Password (6+ chars)'}
                className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">
              {isAr
                ? 'يعمل على جميع الأجهزة بدون خدمات Google (تأكد من تفعيل Email/Password في Firebase Console).'
                : 'Works on all devices without Google Play Services (enable Email/Password in Firebase Console).'}
            </p>
            <button
              type="submit"
              disabled={busyEmail}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white font-semibold disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>
                {busyEmail
                  ? isAr
                    ? 'جاري التنفيذ...'
                    : 'Working...'
                  : emailMode === 'REGISTER'
                  ? isAr
                    ? 'إنشاء الحساب وإرسال التفعيل'
                    : 'Register & Verify'
                  : emailMode === 'RESET'
                  ? isAr
                    ? 'إرسال رابط الاستعادة'
                    : 'Send Reset Link'
                  : isAr
                  ? 'دخول بالبريد'
                  : 'Sign In'}
              </span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
