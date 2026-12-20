import { useSyncExternalStore } from 'react';

export const ADMIN_API_PATH = '/api/admin';
const ADMIN_TOKEN_KEY = 'tarokiki-admin-token-v1';

let verifiedToken = '';
let inflightVerify: { token: string; promise: Promise<boolean> } | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => listener());
}

export function loadStoredAdminToken(): string {
  try {
    return window.sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function saveStoredAdminToken(token: string): void {
  try {
    if (token) {
      window.sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    } else {
      window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    }
  } catch {
    // 忽略隐私模式限制
  }

  if (verifiedToken !== token) {
    verifiedToken = '';
    notifyListeners();
  }
}

export function markAdminSessionVerified(token: string): void {
  const next = token || '';
  if (verifiedToken === next) return;
  verifiedToken = next;
  notifyListeners();
}

export function isAdminSessionVerifiedSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  const stored = loadStoredAdminToken();
  return Boolean(stored && verifiedToken && verifiedToken === stored);
}

export async function verifyStoredAdminSessionOnce(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const token = loadStoredAdminToken();
  if (!token) {
    if (verifiedToken) {
      verifiedToken = '';
      notifyListeners();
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

      // 口令失效时清理本地会话，避免后续页面重复请求
      if (res.status === 401 || res.status === 403) {
        if (loadStoredAdminToken() === token) {
          saveStoredAdminToken('');
        }
        return false;
      }

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.toLowerCase().includes('application/json')) {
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
      }
    }
  })();

  inflightVerify = { token, promise };
  return promise;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== 'undefined') {
    const token = loadStoredAdminToken();
    if (token && verifiedToken !== token) {
      void verifyStoredAdminSessionOnce();
    }
  }
  return () => {
    listeners.delete(listener);
  };
}

export function useAdminSessionVerified(): boolean {
  return useSyncExternalStore(subscribe, isAdminSessionVerifiedSnapshot, () => false);
}
