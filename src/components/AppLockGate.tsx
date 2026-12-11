import React, { useState } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { useShopStore } from '../state/useShopStore';

export function hashPinSimple(pin: string): string {
  let h = 2166136261;
  for (let i = 0; i < pin.length; i++) {
    h ^= pin.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `pin:${(h >>> 0).toString(16)}`;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : '0' + hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

export async function hashPinSecure(pin: string): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return hashPinSimple(pin);
  }
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: 60000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2:${bytesToHex(salt)}:${bytesToHex(new Uint8Array(derived))}`;
}

export async function verifyPin(pin: string, storedHash: string): Promise<boolean> {
  const clean = pin.trim();
  if (!storedHash) return false;
  if (storedHash.startsWith('pbkdf2:')) {
    const [, saltHex, expectedHex] = storedHash.split(':');
    if (!saltHex || !expectedHex || typeof crypto === 'undefined' || !crypto.subtle) {
      return false;
    }
    const salt = hexToBytes(saltHex);
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(clean),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt.buffer as ArrayBuffer,
        iterations: 60000,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    const actualHex = bytesToHex(new Uint8Array(derived));
    if (actualHex.length !== expectedHex.length) return false;
    let diff = 0;
    for (let i = 0; i < actualHex.length; i++) {
      diff |= actualHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
    }
    return diff === 0;
  }
  return hashPinSimple(clean) === storedHash;
}

export const AppLockGate: React.FC<{
  locked: boolean;
  onUnlock: () => void;
}> = ({ locked, onUnlock }) => {
  const { state, strings } = useShopStore();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  if (!locked || !state?.settings.appLockEnabled || !state.settings.appLockPinHash) {
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking) return;
    setChecking(true);
    try {
      const ok = await verifyPin(pin, state.settings.appLockPinHash ?? '');
      if (ok) {
        setPin('');
        setError('');
        onUnlock();
      } else {
        setError(strings.wrongPin);
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-950 text-white flex items-center justify-center p-6"
      role="dialog"
      aria-modal="true"
      aria-label={strings.appLockTitle}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-sm rounded-xl bg-slate-900 border border-slate-800 p-6 space-y-4 text-center"
      >
        <div className="w-12 h-12 rounded-full bg-slate-800 mx-auto flex items-center justify-center">
          <Lock className="w-6 h-6 text-sky-400" />
        </div>
        <h2 className="text-lg font-bold">{strings.appLockTitle}</h2>
        <input
          type="password"
          inputMode="numeric"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="••••"
          autoFocus
          aria-label="PIN"
          className="w-full px-4 py-3 rounded-lg bg-slate-950 border border-slate-700 text-center text-lg tracking-widest ltr-run focus:outline-none focus:border-sky-500"
        />
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <button
          type="submit"
          disabled={checking}
          className="w-full py-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold text-sm min-h-[44px] disabled:opacity-50"
        >
          {strings.unlockApp}
        </button>
      </form>
    </div>
  );
};

export const PinChallengeModal: React.FC<{
  open: boolean;
  onSuccess: () => void;
  onCancel: () => void;
}> = ({ open, onSuccess, onCancel }) => {
  const { state, strings } = useShopStore();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  if (!open || !state?.settings.appLockPinHash) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking) return;
    setChecking(true);
    try {
      const ok = await verifyPin(pin, state.settings.appLockPinHash ?? '');
      if (ok) {
        setPin('');
        setError('');
        onSuccess();
      } else {
        setError(strings.wrongPin);
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-sky-600" />
            <h3 className="text-base font-bold">{strings.pinChallengeTitle}</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setPin('');
              setError('');
              onCancel();
            }}
            aria-label={strings.close}
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-slate-500">{strings.pinChallengeBody}</p>
        <input
          type="password"
          inputMode="numeric"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="••••"
          autoFocus
          aria-label="Security PIN"
          className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-center text-lg tracking-widest ltr-run"
        />
        {error && <p className="text-xs text-rose-600">{error}</p>}
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setPin('');
              setError('');
              onCancel();
            }}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
          >
            {strings.cancel}
          </button>
          <button
            type="submit"
            disabled={checking}
            className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold disabled:opacity-50"
          >
            {strings.confirm}
          </button>
        </div>
      </form>
    </div>
  );
};
