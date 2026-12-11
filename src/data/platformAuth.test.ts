import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleOAuthAuthorizeUrl,
  detectPlatformAuthCapabilities,
  generateOAuthState,
  generatePkcePair,
  runDesktopLoopbackGoogleOAuth,
} from './platformAuth';

test('generatePkcePair and generateOAuthState produce URL-safe unique PKCE tokens', async () => {
  const pair1 = await generatePkcePair();
  const pair2 = await generatePkcePair();
  assert.ok(pair1.codeVerifier.length >= 43);
  assert.ok(pair1.codeChallenge.length >= 43);
  assert.notEqual(pair1.codeVerifier, pair2.codeVerifier);
  assert.notEqual(pair1.codeChallenge, pair1.codeVerifier);
  assert.equal(/[+/=]/.test(pair1.codeChallenge), false);

  const s1 = generateOAuthState();
  const s2 = generateOAuthState();
  assert.notEqual(s1, s2);
  assert.equal(/[+/=]/.test(s1), false);
});

test('buildGoogleOAuthAuthorizeUrl encodes PKCE S256 and loopback redirect URI cleanly', async () => {
  const { codeChallenge } = await generatePkcePair();
  const authUrl = buildGoogleOAuthAuthorizeUrl({
    clientId: '12345-desktop.apps.googleusercontent.com',
    redirectUri: 'http://127.0.0.1:49152/oauth/callback',
    scopes: ['openid', 'email', 'https://www.googleapis.com/auth/drive.file'],
    state: 'state_xyz',
    codeChallenge,
    loginHint: 'owner@shop.com',
  });

  const parsed = new URL(authUrl);
  assert.equal(parsed.origin + parsed.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(parsed.searchParams.get('client_id'), '12345-desktop.apps.googleusercontent.com');
  assert.equal(parsed.searchParams.get('redirect_uri'), 'http://127.0.0.1:49152/oauth/callback');
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(parsed.searchParams.get('code_challenge'), codeChallenge);
  assert.equal(parsed.searchParams.get('state'), 'state_xyz');
  assert.equal(parsed.searchParams.get('login_hint'), 'owner@shop.com');
});

test('detectPlatformAuthCapabilities detects Windows Electron loopback, Android GMS, Android fallback, and Web', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;

  try {
    // 1. Windows Desktop (Electron loopback bridge)
    (globalThis as { window?: unknown }).window = {
      repairShopDesktop: {
        prepareLoopbackOAuth: async () => ({
          sessionId: 's1',
          redirectUri: 'http://127.0.0.1:50000/oauth/callback',
        }),
      },
    };
    const winCaps = await detectPlatformAuthCapabilities();
    assert.equal(winCaps.platform, 'WINDOWS_DESKTOP');
    assert.equal(winCaps.desktopBridge, 'ELECTRON');
    assert.equal(winCaps.recommendedGoogleFlow, 'DESKTOP_LOOPBACK_BROWSER');
    assert.equal(winCaps.supportsLoopbackOAuth, true);

    // 2. Android with Google Play Services available
    (globalThis as { window?: unknown }).window = {
      Capacitor: {
        getPlatform: () => 'android',
        Plugins: {
          RepairShopAuth: {
            isGooglePlayServicesAvailable: async () => ({
              available: true,
              statusCode: 0,
              message: 'SUCCESS',
            }),
          },
        },
      },
    };
    const gmsCaps = await detectPlatformAuthCapabilities();
    assert.equal(gmsCaps.platform, 'ANDROID_CAPACITOR');
    assert.equal(gmsCaps.android.playServicesAvailable, true);
    assert.equal(gmsCaps.recommendedGoogleFlow, 'ANDROID_GMS_NATIVE');

    // 3. Android WITHOUT Google Play Services (e.g. Huawei) -> Custom Tabs PKCE fallback
    (globalThis as { window?: unknown }).window = {
      Capacitor: {
        getPlatform: () => 'android',
        Plugins: {
          RepairShopAuth: {
            isGooglePlayServicesAvailable: async () => ({
              available: false,
              statusCode: 9,
              message: 'SERVICE_INVALID',
            }),
          },
        },
      },
    };
    const noGmsCaps = await detectPlatformAuthCapabilities();
    assert.equal(noGmsCaps.platform, 'ANDROID_CAPACITOR');
    assert.equal(noGmsCaps.android.playServicesAvailable, false);
    assert.equal(noGmsCaps.recommendedGoogleFlow, 'ANDROID_CUSTOM_TABS_PKCE');

    // 4. Web Browser
    (globalThis as { window?: unknown }).window = {};
    const webCaps = await detectPlatformAuthCapabilities();
    assert.equal(webCaps.platform, 'WEB');
    assert.equal(webCaps.recommendedGoogleFlow, 'WEB_POPUP');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('runDesktopLoopbackGoogleOAuth verifies CSRF state and completes token exchange', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;

  try {
    let capturedAuthUrl = '';
    (globalThis as { window?: unknown }).window = {
      repairShopDesktop: {
        prepareLoopbackOAuth: async () => ({
          sessionId: 'sess-1',
          redirectUri: 'http://127.0.0.1:51234/oauth/callback',
        }),
        openExternalAndWaitOAuth: async ({ authUrl }: { sessionId: string; authUrl: string }) => {
          capturedAuthUrl = authUrl;
          const state = new URL(authUrl).searchParams.get('state') || '';
          return { code: 'auth_code_ok', state };
        },
        exchangeDesktopToken: async ({ code, codeVerifier }: { code: string; codeVerifier: string }) => {
          assert.equal(code, 'auth_code_ok');
          assert.ok(codeVerifier.length >= 43);
          return {
            access_token: 'ya29.desktop-token',
            id_token: 'eyJ.desktop.idtoken',
            expires_in: 3600,
          };
        },
      },
    };

    const bundle = await runDesktopLoopbackGoogleOAuth({
      clientId: '12345-desktop.apps.googleusercontent.com',
      scopes: ['openid', 'email'],
    });
    assert.equal(bundle.accessToken, 'ya29.desktop-token');
    assert.equal(bundle.idToken, 'eyJ.desktop.idtoken');
    assert.ok(capturedAuthUrl.startsWith('https://accounts.google.com/o/oauth2/v2/auth'));

    // Now test CSRF state mismatch rejection
    (globalThis as { window?: unknown }).window = {
      repairShopDesktop: {
        prepareLoopbackOAuth: async () => ({
          sessionId: 'sess-2',
          redirectUri: 'http://127.0.0.1:51235/oauth/callback',
        }),
        openExternalAndWaitOAuth: async () => ({
          code: 'auth_code_bad',
          state: 'tampered_state',
        }),
      },
    };

    await assert.rejects(
      () =>
        runDesktopLoopbackGoogleOAuth({
          clientId: '12345-desktop.apps.googleusercontent.com',
          scopes: ['openid'],
        }),
      /State mismatch/i
    );
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});
