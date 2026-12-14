import React from 'react';
import { createRoot } from 'react-dom/client';
import cssText from './index.css?inline';
import { DrawerShell } from './components/DrawerShell';
import {
  API_BASE_URL,
  STORAGE_KEYS,
  decodeJwtUser,
  extractUserFromPayload,
  normalizeProfile,
} from './utils/profileStorage';
import {
  isExtensionContextValid,
  safeSendMessage,
  safeStorageRemove,
  safeStorageSet,
} from './utils/chromeSafe';

const SHADOW_HOST_ID = 'nutrishield-shadow-host';
const ALLOWED_AUTH_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:8000',
  'http://127.0.0.1:8000',
]);

async function syncAuthTokenAndProfile(
  token: string,
  inlineProfile?: unknown,
  inlineUser?: unknown,
): Promise<void> {
  if (!isExtensionContextValid()) {
    return;
  }

  const decodedUser = extractUserFromPayload(inlineUser) ?? decodeJwtUser(token);
  const initialUpdate: Record<string, unknown> = {
    [STORAGE_KEYS.TOKEN]: token,
  };
  if (decodedUser) {
    initialUpdate[STORAGE_KEYS.USER] = decodedUser;
  }
  if (inlineProfile && typeof inlineProfile === 'object') {
    const quickProfile = normalizeProfile(inlineProfile);
    quickProfile.syncedAt = new Date().toISOString();
    initialUpdate[STORAGE_KEYS.PROFILE] = quickProfile;
  }

  await safeStorageSet(initialUpdate);

  try {
    const response = await fetch(`${API_BASE_URL}/api/profile/me`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (response.ok) {
      const data: unknown = await response.json();
      const profile = normalizeProfile(data);
      profile.syncedAt = new Date().toISOString();
      const user = extractUserFromPayload(data) ?? decodedUser;
      const syncUpdate: Record<string, unknown> = {
        [STORAGE_KEYS.PROFILE]: profile,
      };
      if (user) {
        syncUpdate[STORAGE_KEYS.USER] = user;
      }
      await safeStorageSet(syncUpdate);
      return;
    }
  } catch {
    // Fallback to background service worker if content script fetch is blocked
  }

  if (isExtensionContextValid()) {
    await safeSendMessage({ type: 'NUTRISHIELD_SYNC_PROFILE', token });
  }
}

function registerAuthSyncListener(): void {
  const globalWindow = window as Window & { __nutrishieldAuthListenerBound?: boolean };
  if (globalWindow.__nutrishieldAuthListenerBound) {
    return;
  }
  globalWindow.__nutrishieldAuthListenerBound = true;

  if (ALLOWED_AUTH_ORIGINS.has(window.location.origin) && isExtensionContextValid()) {
    try {
      const existingToken = window.localStorage.getItem(STORAGE_KEYS.TOKEN);
      if (typeof existingToken === 'string' && existingToken.trim().length > 0) {
        void syncAuthTokenAndProfile(existingToken.trim());
      }
    } catch {
      // Ignore storage access errors
    }
  }

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) {
      return;
    }
    if (!ALLOWED_AUTH_ORIGINS.has(event.origin)) {
      return;
    }
    if (!isExtensionContextValid()) {
      return;
    }

    const payload = event.data as {
      type?: unknown;
      token?: unknown;
      profile?: unknown;
      user?: unknown;
    } | null;
    if (!payload || typeof payload !== 'object') {
      return;
    }

    if (payload.type === 'NUTRISHIELD_AUTH_TOKEN') {
      if (typeof payload.token === 'string' && payload.token.trim().length > 0) {
        void syncAuthTokenAndProfile(payload.token.trim(), payload.profile, payload.user);
      } else if (payload.token === null) {
        void safeStorageRemove([STORAGE_KEYS.TOKEN, STORAGE_KEYS.USER]);
      }
    }
  });
}

function mountNutriShield(): void {
  if (document.getElementById(SHADOW_HOST_ID)) {
    return;
  }

  const targetParent = document.body || document.documentElement;
  if (!targetParent) {
    return;
  }

  const host = document.createElement('div');
  host.id = SHADOW_HOST_ID;
  host.style.position = 'fixed';
  host.style.bottom = '20px';
  host.style.right = '20px';
  host.style.zIndex = '2147483647';
  targetParent.appendChild(host);

  const shadowRoot = host.attachShadow({ mode: 'open' });
  const container = document.createElement('div');
  container.className = 'ns-shell-root';
  shadowRoot.appendChild(container);

  const root = createRoot(container);
  root.render(
    <React.StrictMode>
      <style>{cssText}</style>
      <DrawerShell />
    </React.StrictMode>,
  );
}

registerAuthSyncListener();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountNutriShield, { once: true });
} else {
  mountNutriShield();
}
