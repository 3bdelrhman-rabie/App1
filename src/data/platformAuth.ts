import { GOOGLE_AUTH_FALLBACK_SCOPE } from './platformScopes';

export type RuntimePlatform =
  | 'WEB'
  | 'WINDOWS_DESKTOP'
  | 'ANDROID_CAPACITOR'
  | 'IOS_CAPACITOR';

export type DesktopBridgeKind = 'ELECTRON' | 'TAURI' | 'NONE';

export type RecommendedGoogleFlow =
  | 'WEB_POPUP'
  | 'WEB_REDIRECT'
  | 'DESKTOP_LOOPBACK_BROWSER'
  | 'ANDROID_GMS_NATIVE'
  | 'ANDROID_CUSTOM_TABS_PKCE';

export interface AndroidAuthCapability {
  isAndroid: boolean;
  hasNativeBridge: boolean;
  playServicesAvailable: boolean | null;
  playServicesStatusCode: number | null;
  playServicesMessage: string;
}

export interface PlatformAuthCapabilities {
  platform: RuntimePlatform;
  desktopBridge: DesktopBridgeKind;
  android: AndroidAuthCapability;
  recommendedGoogleFlow: RecommendedGoogleFlow;
  supportsEmailPassword: boolean;
  supportsPopup: boolean;
  supportsWebRedirect: boolean;
  supportsLoopbackOAuth: boolean;
}

export interface PlatformOAuthOverrides {
  desktopClientId: string;
  androidClientId: string;
  androidRedirectScheme: string;
  preferWebRedirect: boolean;
}

export interface OAuthTokenBundle {
  accessToken: string;
  idToken?: string;
  expiresInSec: number;
  email?: string;
}

export interface RepairShopDesktopBridge {
  platform?: string;
  prepareLoopbackOAuth?: () => Promise<{
    sessionId: string;
    redirectUri: string;
  }>;
  openExternalAndWaitOAuth?: (params: {
    sessionId: string;
    authUrl: string;
  }) => Promise<{
    code?: string;
    state?: string;
    error?: string;
    errorDescription?: string;
  }>;
  exchangeDesktopToken?: (params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    clientId: string;
  }) => Promise<{
    access_token?: string;
    id_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  }>;
}

interface CapacitorPluginRegistry {
  RepairShopAuth?: {
    isGooglePlayServicesAvailable?: () => Promise<{
      available: boolean;
      statusCode?: number;
      message?: string;
    }>;
    signInWithGooglePlayServices?: (options: {
      serverClientId: string;
      scopes?: string[];
      loginHint?: string;
    }) => Promise<{
      idToken?: string;
      accessToken?: string;
      email?: string;
      expiresInSec?: number;
    }>;
    openCustomTabsOAuth?: (options: {
      authUrl: string;
      callbackScheme: string;
    }) => Promise<{
      callbackUrl?: string;
      error?: string;
    }>;
    setRecentsPrivacy?: (options: { hide: boolean }) => Promise<void>;
  };
  GoogleAuth?: {
    signIn?: () => Promise<{
      authentication?: {
        idToken?: string;
        accessToken?: string;
      };
      email?: string;
    }>;
  };
  Browser?: {
    open?: (options: { url: string }) => Promise<void>;
    close?: () => Promise<void>;
  };
  App?: {
    addListener?: (
      eventName: 'appUrlOpen',
      listenerFunc: (event: { url: string }) => void
    ) => Promise<{ remove: () => Promise<void> }>;
  };
}

interface TauriInvokeBridge {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

declare global {
  interface Window {
    repairShopDesktop?: RepairShopDesktopBridge;
    __TAURI__?: { core?: TauriInvokeBridge };
    __TAURI_INTERNALS__?: TauriInvokeBridge;
    Capacitor?: {
      getPlatform?: () => string;
      isNativePlatform?: () => boolean;
      Plugins?: CapacitorPluginRegistry;
    };
  }
}

const PLATFORM_OAUTH_STORAGE_KEY = 'repair_shop_platform_oauth_v1';
export const DEFAULT_ANDROID_REDIRECT_SCHEME = 'com.repairshop.app';

export function getPlatformOAuthOverrides(): PlatformOAuthOverrides {
  const env =
    typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      : undefined;

  let stored: Partial<PlatformOAuthOverrides> = {};
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(PLATFORM_OAUTH_STORAGE_KEY);
      if (raw) stored = JSON.parse(raw) as Partial<PlatformOAuthOverrides>;
    } catch {
      // Ignore malformed localStorage preference
    }
  }

  return {
    desktopClientId: (
      stored.desktopClientId ||
      env?.VITE_GOOGLE_DESKTOP_CLIENT_ID ||
      ''
    ).trim(),
    androidClientId: (
      stored.androidClientId ||
      env?.VITE_GOOGLE_ANDROID_CLIENT_ID ||
      ''
    ).trim(),
    androidRedirectScheme: (
      stored.androidRedirectScheme ||
      env?.VITE_ANDROID_REDIRECT_SCHEME ||
      DEFAULT_ANDROID_REDIRECT_SCHEME
    ).trim(),
    preferWebRedirect: Boolean(stored.preferWebRedirect),
  };
}

export function savePlatformOAuthOverrides(
  patch: Partial<PlatformOAuthOverrides>
): PlatformOAuthOverrides {
  const current = getPlatformOAuthOverrides();
  const next: PlatformOAuthOverrides = {
    desktopClientId: (patch.desktopClientId ?? current.desktopClientId).trim(),
    androidClientId: (patch.androidClientId ?? current.androidClientId).trim(),
    androidRedirectScheme:
      (patch.androidRedirectScheme ?? current.androidRedirectScheme).trim() ||
      DEFAULT_ANDROID_REDIRECT_SCHEME,
    preferWebRedirect:
      patch.preferWebRedirect !== undefined
        ? Boolean(patch.preferWebRedirect)
        : current.preferWebRedirect,
  };
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      window.localStorage.setItem(PLATFORM_OAUTH_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota error
    }
  }
  return next;
}

export function detectDesktopBridge(): DesktopBridgeKind {
  if (typeof window === 'undefined') return 'NONE';
  if (window.repairShopDesktop?.prepareLoopbackOAuth) return 'ELECTRON';
  if (window.__TAURI_INTERNALS__?.invoke || window.__TAURI__?.core?.invoke) return 'TAURI';
  return 'NONE';
}

export function detectRuntimePlatform(): RuntimePlatform {
  if (typeof window === 'undefined') return 'WEB';
  const capPlatform = window.Capacitor?.getPlatform?.();
  if (capPlatform === 'android') return 'ANDROID_CAPACITOR';
  if (capPlatform === 'ios') return 'IOS_CAPACITOR';

  const desktopBridge = detectDesktopBridge();
  if (desktopBridge !== 'NONE') return 'WINDOWS_DESKTOP';

  if (typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent)) {
    return 'WINDOWS_DESKTOP';
  }
  return 'WEB';
}

export async function detectPlatformAuthCapabilities(): Promise<PlatformAuthCapabilities> {
  const platform = detectRuntimePlatform();
  const desktopBridge = detectDesktopBridge();
  const overrides = getPlatformOAuthOverrides();

  const android: AndroidAuthCapability = {
    isAndroid: platform === 'ANDROID_CAPACITOR',
    hasNativeBridge: false,
    playServicesAvailable: null,
    playServicesStatusCode: null,
    playServicesMessage: '',
  };

  if (platform === 'ANDROID_CAPACITOR' && typeof window !== 'undefined') {
    const plugins = window.Capacitor?.Plugins;
    if (plugins?.RepairShopAuth?.isGooglePlayServicesAvailable) {
      android.hasNativeBridge = true;
      try {
        const res = await plugins.RepairShopAuth.isGooglePlayServicesAvailable();
        android.playServicesAvailable = Boolean(res.available);
        android.playServicesStatusCode = res.statusCode ?? null;
        android.playServicesMessage = res.message ?? '';
      } catch (err) {
        android.playServicesAvailable = false;
        android.playServicesMessage = err instanceof Error ? err.message : 'GMS check failed';
      }
    } else if (plugins?.GoogleAuth?.signIn) {
      android.hasNativeBridge = true;
      android.playServicesAvailable = true;
      android.playServicesMessage = 'Capacitor GoogleAuth plugin detected';
    }
  }

  let recommendedGoogleFlow: RecommendedGoogleFlow = overrides.preferWebRedirect
    ? 'WEB_REDIRECT'
    : 'WEB_POPUP';

  if (platform === 'WINDOWS_DESKTOP' && desktopBridge !== 'NONE') {
    recommendedGoogleFlow = 'DESKTOP_LOOPBACK_BROWSER';
  } else if (platform === 'ANDROID_CAPACITOR') {
    recommendedGoogleFlow =
      android.playServicesAvailable === true
        ? 'ANDROID_GMS_NATIVE'
        : 'ANDROID_CUSTOM_TABS_PKCE';
  }

  return {
    platform,
    desktopBridge,
    android,
    recommendedGoogleFlow,
    supportsEmailPassword: true,
    supportsPopup: platform === 'WEB',
    supportsWebRedirect: platform === 'WEB',
    supportsLoopbackOAuth: desktopBridge !== 'NONE',
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function generateOAuthState(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function generatePkcePair(): Promise<{
  codeVerifier: string;
  codeChallenge: string;
}> {
  const randomBytes = new Uint8Array(48);
  crypto.getRandomValues(randomBytes);
  const codeVerifier = toBase64Url(randomBytes);
  const encoded = new TextEncoder().encode(codeVerifier);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const codeChallenge = toBase64Url(new Uint8Array(digest));
  return { codeVerifier, codeChallenge };
}

export function buildGoogleOAuthAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string;
  codeChallenge: string;
  loginHint?: string;
}): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', params.clientId.trim());
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', params.scopes.join(' '));
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('access_type', 'online');
  url.searchParams.set('prompt', params.loginHint ? 'select_account' : 'consent select_account');
  if (params.loginHint?.trim()) {
    url.searchParams.set('login_hint', params.loginHint.trim());
  }
  return url.toString();
}

export async function exchangeOAuthCodeForTokens(params: {
  clientId: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<OAuthTokenBundle> {
  const desktopBridge = typeof window !== 'undefined' ? window.repairShopDesktop : undefined;
  if (desktopBridge?.exchangeDesktopToken) {
    const bridgeResp = await desktopBridge.exchangeDesktopToken({
      code: params.code,
      codeVerifier: params.codeVerifier,
      redirectUri: params.redirectUri,
      clientId: params.clientId.trim(),
    });
    if (bridgeResp.error || !bridgeResp.access_token) {
      throw new Error(
        bridgeResp.error_description || bridgeResp.error || 'Desktop token exchange failed'
      );
    }
    return {
      accessToken: bridgeResp.access_token,
      idToken: bridgeResp.id_token,
      expiresInSec: Number(bridgeResp.expires_in ?? 3500),
    };
  }

  const body = new URLSearchParams();
  body.set('client_id', params.clientId.trim());
  body.set('code', params.code);
  body.set('code_verifier', params.codeVerifier);
  body.set('redirect_uri', params.redirectUri);
  body.set('grant_type', 'authorization_code');

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = (await res.json()) as {
    access_token?: string;
    id_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || data.error || !data.access_token) {
    throw new Error(
      data.error_description || data.error || `OAuth token exchange failed (${res.status})`
    );
  }
  return {
    accessToken: data.access_token,
    idToken: data.id_token,
    expiresInSec: Number(data.expires_in ?? 3500),
  };
}

async function getTauriInvoke(): Promise<TauriInvokeBridge['invoke'] | null> {
  if (typeof window === 'undefined') return null;
  if (window.__TAURI_INTERNALS__?.invoke) return window.__TAURI_INTERNALS__.invoke;
  if (window.__TAURI__?.core?.invoke) return window.__TAURI__.core.invoke;
  return null;
}

export async function runDesktopLoopbackGoogleOAuth(params: {
  clientId: string;
  scopes: string[];
  loginHint?: string;
}): Promise<OAuthTokenBundle> {
  const clientId = params.clientId.trim();
  if (!clientId) {
    throw new Error(
      'مطلوب معرّف عميل Google OAuth (Desktop / Web Client ID) لتسجيل الدخول عبر المتصفح على ويندوز'
    );
  }

  const { codeVerifier, codeChallenge } = await generatePkcePair();
  const expectedState = generateOAuthState();

  const electronBridge = typeof window !== 'undefined' ? window.repairShopDesktop : undefined;
  if (electronBridge?.prepareLoopbackOAuth && electronBridge.openExternalAndWaitOAuth) {
    const prep = await electronBridge.prepareLoopbackOAuth();
    const authUrl = buildGoogleOAuthAuthorizeUrl({
      clientId,
      redirectUri: prep.redirectUri,
      scopes: params.scopes,
      state: expectedState,
      codeChallenge,
      loginHint: params.loginHint,
    });
    const cb = await electronBridge.openExternalAndWaitOAuth({
      sessionId: prep.sessionId,
      authUrl,
    });
    if (cb.error) {
      throw new Error(cb.errorDescription || cb.error);
    }
    if (!cb.code || cb.state !== expectedState) {
      throw new Error('فشل التحقق من حالة الأمان (OAuth State mismatch) عند العودة من المتصفح');
    }
    return exchangeOAuthCodeForTokens({
      clientId,
      code: cb.code,
      codeVerifier,
      redirectUri: prep.redirectUri,
    });
  }

  const tauriInvoke = await getTauriInvoke();
  if (tauriInvoke) {
    const prep = await tauriInvoke<{ sessionId: string; redirectUri: string }>(
      'oauth_loopback_prepare'
    );
    const authUrl = buildGoogleOAuthAuthorizeUrl({
      clientId,
      redirectUri: prep.redirectUri,
      scopes: params.scopes,
      state: expectedState,
      codeChallenge,
      loginHint: params.loginHint,
    });
    const cb = await tauriInvoke<{
      code?: string;
      state?: string;
      error?: string;
      errorDescription?: string;
    }>('oauth_loopback_wait', {
      sessionId: prep.sessionId,
      authUrl,
    });
    if (cb.error) {
      throw new Error(cb.errorDescription || cb.error);
    }
    if (!cb.code || cb.state !== expectedState) {
      throw new Error('فشل التحقق من حالة الأمان (OAuth State mismatch) عند العودة من المتصفح');
    }
    return exchangeOAuthCodeForTokens({
      clientId,
      code: cb.code,
      codeVerifier,
      redirectUri: prep.redirectUri,
    });
  }

  throw new Error(
    'جسر سطح المكتب (Electron / Tauri) غير متاح لإطلاق خادم localhost المؤقت'
  );
}

export async function runAndroidGoogleOAuth(params: {
  webClientId: string;
  androidClientId?: string;
  redirectScheme?: string;
  scopes: string[];
  loginHint?: string;
}): Promise<OAuthTokenBundle> {
  const plugins = typeof window !== 'undefined' ? window.Capacitor?.Plugins : undefined;
  if (!plugins) {
    throw new Error('بيئة Capacitor Android غير متاحة');
  }

  const trimmedWebClientId = params.webClientId.trim();
  const trimmedAndroidClientId = (params.androidClientId ?? '').trim();
  const canUseGmsServerClientId =
    Boolean(trimmedWebClientId) && trimmedWebClientId !== trimmedAndroidClientId;

  // 1. Check Google Play Services first when our native plugin is installed and Web Client ID is distinct
  if (plugins.RepairShopAuth?.isGooglePlayServicesAvailable && canUseGmsServerClientId) {
    try {
      const gms = await plugins.RepairShopAuth.isGooglePlayServicesAvailable();
      if (gms.available && plugins.RepairShopAuth.signInWithGooglePlayServices) {
        const nativeRes = await plugins.RepairShopAuth.signInWithGooglePlayServices({
          serverClientId: trimmedWebClientId,
          scopes: params.scopes,
          loginHint: params.loginHint,
        });
        if (nativeRes.idToken || nativeRes.accessToken) {
          return {
            accessToken: nativeRes.accessToken ?? '',
            idToken: nativeRes.idToken,
            expiresInSec: Number(nativeRes.expiresInSec ?? 3500),
            email: nativeRes.email,
          };
        }
      }
    } catch (gmsErr) {
      const msg = gmsErr instanceof Error ? gmsErr.message : String(gmsErr);
      if (/cancel|abort|dismiss/i.test(msg) || !trimmedAndroidClientId) {
        throw gmsErr;
      }
      // Otherwise fall through to Custom Tabs + PKCE when androidClientId is configured
    }
  } else if (plugins.GoogleAuth?.signIn && canUseGmsServerClientId) {
    try {
      const res = await plugins.GoogleAuth.signIn();
      const idToken = res.authentication?.idToken;
      const accessToken = res.authentication?.accessToken ?? '';
      if (idToken || accessToken) {
        return {
          accessToken,
          idToken,
          expiresInSec: 3500,
          email: res.email,
        };
      }
    } catch (gmsErr) {
      const msg = gmsErr instanceof Error ? gmsErr.message : String(gmsErr);
      if (/cancel|abort|dismiss/i.test(msg) || !trimmedAndroidClientId) {
        throw gmsErr;
      }
    }
  }

  // 2. Fallback for Android devices WITHOUT Google Play Services (e.g. Huawei) or when Custom Tabs PKCE is configured
  const effectiveAndroidClient = (trimmedAndroidClientId || trimmedWebClientId).trim();
  if (!effectiveAndroidClient) {
    throw new Error(
      'خدمات Google Play غير متوفرة ويلزم إدخال معرّف OAuth لتسجيل الدخول عبر المتصفح'
    );
  }
  const scheme = (params.redirectScheme || DEFAULT_ANDROID_REDIRECT_SCHEME).trim();
  const redirectUri = `${scheme}:/oauth/callback`;
  const { codeVerifier, codeChallenge } = await generatePkcePair();
  const expectedState = generateOAuthState();
  const authUrl = buildGoogleOAuthAuthorizeUrl({
    clientId: effectiveAndroidClient,
    redirectUri,
    scopes: params.scopes.length > 0 ? params.scopes : [...GOOGLE_AUTH_FALLBACK_SCOPE],
    state: expectedState,
    codeChallenge,
    loginHint: params.loginHint,
  });

  if (plugins.RepairShopAuth?.openCustomTabsOAuth) {
    const result = await new Promise<{ callbackUrl?: string; error?: string }>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        reject(new Error('انتهت مهلة انتظار العودة من المتصفح'));
      }, 180_000);
      plugins.RepairShopAuth!.openCustomTabsOAuth!({
        authUrl,
        callbackScheme: scheme,
      }).then(
        (res) => {
          window.clearTimeout(timer);
          resolve(res);
        },
        (err) => {
          window.clearTimeout(timer);
          reject(err);
        }
      );
    });
    if (result.error) {
      throw new Error(result.error);
    }
    if (!result.callbackUrl) {
      throw new Error('لم يصل رابط العودة من متصفح أندرويد');
    }
    return parseCallbackAndExchange({
      callbackUrl: result.callbackUrl,
      expectedState,
      clientId: effectiveAndroidClient,
      codeVerifier,
      redirectUri,
    });
  }

  if (plugins.Browser?.open && plugins.App?.addListener) {
    const callbackUrl = await new Promise<string>((resolve, reject) => {
      let settled = false;
      let handle: { remove: () => Promise<void> } | null = null;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        void handle?.remove();
        reject(new Error('انتهت مهلة انتظار العودة من المتصفح'));
      }, 180_000);

      void plugins.App!.addListener!('appUrlOpen', (ev) => {
        if (settled) return;
        if (ev.url.startsWith(`${scheme}:`)) {
          settled = true;
          window.clearTimeout(timer);
          void handle?.remove();
          void plugins.Browser?.close?.();
          resolve(ev.url);
        }
      }).then((sub) => {
        handle = sub;
      });

      void plugins.Browser!.open!({ url: authUrl }).catch((err) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        void handle?.remove();
        reject(err instanceof Error ? err : new Error('Failed to open Android browser'));
      });
    });

    return parseCallbackAndExchange({
      callbackUrl,
      expectedState,
      clientId: effectiveAndroidClient,
      codeVerifier,
      redirectUri,
    });
  }

  throw new Error('لا يتوفر جسر المتصفح المخصص (Custom Tabs / Browser) على أندرويد');
}

async function parseCallbackAndExchange(params: {
  callbackUrl: string;
  expectedState: string;
  clientId: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<OAuthTokenBundle> {
  const parsed = new URL(params.callbackUrl);
  const error = parsed.searchParams.get('error');
  if (error) {
    throw new Error(parsed.searchParams.get('error_description') || error);
  }
  const state = parsed.searchParams.get('state');
  const code = parsed.searchParams.get('code');
  if (!code || state !== params.expectedState) {
    throw new Error('فشل التحقق من رمز الأمان (OAuth State mismatch)');
  }
  return exchangeOAuthCodeForTokens({
    clientId: params.clientId,
    code,
    codeVerifier: params.codeVerifier,
    redirectUri: params.redirectUri,
  });
}
