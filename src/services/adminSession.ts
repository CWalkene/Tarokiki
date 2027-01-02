import { useSyncExternalStore } from 'react';
import { resolveAsset } from '../lib/assets';
import { isJsonResponse } from '../lib/http';

export const ADMIN_API_PATH = resolveAsset('api/admin');
const ADMIN_TOKEN_KEY = 'tarokiki-admin-token-v1';
const ADMIN_DEV_DEMO_KEY = 'tarokiki-admin-demo-dev';

export interface AdminSessionSnapshot {
  verified: boolean;
  checking: boolean;
}

let verifiedToken = '';
let inflightVerify: { token: string; promise: Promise<boolean> } | null = null;
let storageListenerBound = false;
let autoVerifySubscribers = 0;
const listeners = new Set<() => void>();
const storageListeners = new Set<() => void>();
let cachedSnapshot: AdminSessionSnapshot = { verified: false, checking: false };

function isDevDemoStored(): boolean {
  if (!import.meta.env.DEV || typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(ADMIN_DEV_DEMO_KEY) === '1';
  } catch {
    return false;
  }
}

export function isAdminDemoActive(): boolean {
  return isDevDemoStored();
}

export function setAdminDemoActive(active: boolean): void {
  if (!import.meta.env.DEV || typeof window === 'undefined') return;
  try {
    if (active) {
      window.sessionStorage.setItem(ADMIN_DEV_DEMO_KEY, '1');
    } else {
      window.sessionStorage.removeItem(ADMIN_DEV_DEMO_KEY);
    }
  } catch {
    // 忽略隐私模式限制
  }
  syncSnapshotAndNotify();
}

function computeSnapshot(): AdminSessionSnapshot {
  if (typeof window === 'undefined') return { verified: false, checking: false };
  if (isDevDemoStored()) return { verified: true, checking: false };
  const stored = loadStoredAdminToken();
  if (!stored) return { verified: false, checking: false };
  if (verifiedToken === stored) return { verified: true, checking: false };
  return { verified: false, checking: Boolean(inflightVerify && inflightVerify.token === stored) };
}

function syncSnapshotAndNotify(): void {
  const next = computeSnapshot();
  if (next.verified !== cachedSnapshot.verified || next.checking !== cachedSnapshot.checking) {
    cachedSnapshot = next;
    listeners.forEach((listener) => listener());
  }
}

function bindStorageListener(): void {
  if (storageListenerBound || typeof window === 'undefined') return;
  storageListenerBound = true;
  window.addEventListener('storage', (event) => {
    if (event.key !== ADMIN_TOKEN_KEY && event.key !== null) return;
    verifiedToken = '';
    if (autoVerifySubscribers > 0 && loadStoredAdminToken()) {
      void verifyStoredAdminSessionOnce();
    }
    syncSnapshotAndNotify();
    storageListeners.forEach((listener) => listener());
  });
}

export function subscribeAdminStorageChange(listener: () => void): () => void {
  bindStorageListener();
  storageListeners.add(listener);
  return () => {
    storageListeners.delete(listener);
  };
}

export function loadStoredAdminToken(): string {
  try {
    const localToken = window.localStorage.getItem(ADMIN_TOKEN_KEY) || '';
    if (localToken) return localToken;
    // 兼容旧版仅存在 sessionStorage 的登录态并迁移至 localStorage，便于跨标签页共享
    const legacyToken = window.sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
    if (legacyToken) {
      window.localStorage.setItem(ADMIN_TOKEN_KEY, legacyToken);
      window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
      return legacyToken;
    }
    return '';
  } catch {
    return '';
  }
}

export function saveStoredAdminToken(token: string, options?: { verified?: boolean }): void {
  try {
    if (token) {
      window.localStorage.setItem(ADMIN_TOKEN_KEY, token);
      window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    } else {
      window.localStorage.removeItem(ADMIN_TOKEN_KEY);
      window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    }
  } catch {
    // 忽略隐私模式限制
  }

  verifiedToken = token && options?.verified ? token : '';
  syncSnapshotAndNotify();
}

export function markAdminSessionVerified(token: string): void {
  const next = token || '';
  if (verifiedToken === next) return;
  verifiedToken = next;
  syncSnapshotAndNotify();
}

function readSnapshot(): AdminSessionSnapshot {
  const next = computeSnapshot();
  if (next.verified !== cachedSnapshot.verified || next.checking !== cachedSnapshot.checking) {
    cachedSnapshot = next;
  }
  return cachedSnapshot;
}

const SERVER_SNAPSHOT: AdminSessionSnapshot = { verified: false, checking: false };

export async function verifyStoredAdminSessionOnce(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (isDevDemoStored()) return true;
  const token = loadStoredAdminToken();
  if (!token) {
    if (verifiedToken) {
      verifiedToken = '';
      syncSnapshotAndNotify();
    }
    return false;
  }
  if (verifiedToken === token) return true;
  if (inflightVerify && inflightVerify.token === token) return inflightVerify.promise;

  const promise = (async () => {
    try {
      const res = await fetch(ADMIN_API_PATH, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
        body: JSON.stringify({ action: 'verify' }),
      });

      // 仅口令失效（401）时清理本地会话；403 forbidden-origin 保留本地口令避免误退登
      if (res.status === 401) {
        if (loadStoredAdminToken() === token) {
          saveStoredAdminToken('');
        }
        return false;
      }

      if (!res.ok || !isJsonResponse(res)) {
        return false;
      }

      const data = (await res.json()) as { ok?: unknown };
      if (data.ok === true && loadStoredAdminToken() === token) {
        markAdminSessionVerified(token);
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      if (inflightVerify?.token === token) {
        inflightVerify = null;
        syncSnapshotAndNotify();
      }
    }
  })();

  inflightVerify = { token, promise };
  syncSnapshotAndNotify();
  return promise;
}

function subscribeWithVerify(listener: () => void): () => void {
  bindStorageListener();
  autoVerifySubscribers += 1;
  listeners.add(listener);
  if (typeof window !== 'undefined' && !isDevDemoStored()) {
    const token = loadStoredAdminToken();
    if (token && verifiedToken !== token) {
      void verifyStoredAdminSessionOnce();
    }
  }
  return () => {
    autoVerifySubscribers = Math.max(0, autoVerifySubscribers - 1);
    listeners.delete(listener);
  };
}

function subscribePassive(listener: () => void): () => void {
  bindStorageListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAdminSessionState(options?: { autoVerify?: boolean }): AdminSessionSnapshot {
  const autoVerify = options?.autoVerify !== false;
  return useSyncExternalStore(
    autoVerify ? subscribeWithVerify : subscribePassive,
    readSnapshot,
    () => SERVER_SNAPSHOT,
  );
}

export function useAdminSessionVerified(): boolean {
  return useAdminSessionState().verified;
}
