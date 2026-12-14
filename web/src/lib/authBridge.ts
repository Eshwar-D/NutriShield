export const API_BASE_URL = 'http://localhost:8000';
export const TOKEN_STORAGE_KEY = 'nutrishield_token';

declare global {
  interface Window {
    __NUTRISHIELD_AUTH__?: {
      token: string | null;
      user?: unknown;
      profile?: unknown;
    };
  }
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function syncAuthToExtension(
  token: string | null,
  user?: unknown,
  profile?: unknown,
): void {
  try {
    if (token && token.trim().length > 0) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }

  window.__NUTRISHIELD_AUTH__ = {
    token,
    user,
    profile,
  };

  window.postMessage({ type: 'NUTRISHIELD_AUTH_TOKEN', token, profile }, '*');
  window.dispatchEvent(new Event('nutrishield:web-auth-changed'));
}
