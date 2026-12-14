import React, { useEffect, useState } from 'react';
import type { HealthProfile, PopupTab, StoredUser } from './types';
import {
  DEFAULT_HEALTH_PROFILE,
  STORAGE_KEYS,
  STORE_URL,
  countActiveConditions,
  normalizeProfile,
  pushCloudProfile,
} from './utils/profileStorage';
import {
  isExtensionContextValid,
  safeAddStorageChangeListener,
  safeSendMessage,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
} from './utils/chromeSafe';
import { ProfileTab } from './components/ProfileTab';
import { OcrAuditTab } from './components/OcrAuditTab';
import { NutriShieldBrandMark } from './components/NutriShieldBrandMark';

export const Popup: React.FC = () => {
  const [activeTab, setActiveTab] = useState<PopupTab>('profile');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<StoredUser | null>(null);
  const [profile, setProfile] = useState<HealthProfile>(DEFAULT_HEALTH_PROFILE);
  const [injectStatus, setInjectStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!isExtensionContextValid()) {
      return undefined;
    }

    let active = true;
    void safeStorageGet([STORAGE_KEYS.TOKEN, STORAGE_KEYS.USER, STORAGE_KEYS.PROFILE]).then(
      (result) => {
        if (!active) return;
        const rawToken = result?.[STORAGE_KEYS.TOKEN];
        if (typeof rawToken === 'string') {
          setToken(rawToken);
        }
        if (result?.[STORAGE_KEYS.USER]) {
          setUser(result[STORAGE_KEYS.USER] as StoredUser);
        }
        if (result?.[STORAGE_KEYS.PROFILE]) {
          setProfile(normalizeProfile(result[STORAGE_KEYS.PROFILE]));
        }
      },
    );

    const removeListener = safeAddStorageChangeListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (STORAGE_KEYS.TOKEN in changes) {
        const val = changes[STORAGE_KEYS.TOKEN].newValue;
        setToken(typeof val === 'string' ? val : null);
      }
      if (STORAGE_KEYS.USER in changes) {
        setUser((changes[STORAGE_KEYS.USER].newValue as StoredUser) ?? null);
      }
      if (changes[STORAGE_KEYS.PROFILE]?.newValue) {
        setProfile(normalizeProfile(changes[STORAGE_KEYS.PROFILE].newValue));
      }
    });

    return () => {
      active = false;
      removeListener();
    };
  }, []);

  const persistProfile = (nextProfile: HealthProfile, activeToken: string | null) => {
    setProfile(nextProfile);
    void safeStorageSet({
      [STORAGE_KEYS.PROFILE]: nextProfile,
    });
    if (activeToken) {
      void pushCloudProfile(activeToken, nextProfile);
    }
  };

  const handleUpdateProfile = (nextProfile: HealthProfile) => {
    persistProfile(nextProfile, token);
  };

  const handleAuthSuccess = (
    newToken: string,
    syncedProfile: HealthProfile,
    syncedUser: StoredUser | null,
  ) => {
    setToken(newToken);
    setProfile(syncedProfile);
    setUser(syncedUser);

    const payload: Record<string, unknown> = {
      [STORAGE_KEYS.TOKEN]: newToken,
      [STORAGE_KEYS.PROFILE]: syncedProfile,
    };
    if (syncedUser) {
      payload[STORAGE_KEYS.USER] = syncedUser;
    }
    void safeStorageSet(payload);
  };

  const handleSignOut = () => {
    setToken(null);
    setUser(null);
    void safeStorageRemove([STORAGE_KEYS.TOKEN, STORAGE_KEYS.USER]);
  };

  const handleOpenStore = () => {
    if (isExtensionContextValid() && chrome.tabs?.create) {
      try {
        chrome.tabs.create({ url: STORE_URL });
        return;
      } catch {
        // Fallback to window.open below
      }
    }
    window.open(STORE_URL, '_blank', 'noopener,noreferrer');
  };

  const handleAuditActiveTab = async () => {
    if (!isExtensionContextValid()) {
      setInjectStatus('Available inside Chrome Extension');
      return;
    }

    const resp = await safeSendMessage({ type: 'NUTRISHIELD_INJECT_ACTIVE_TAB' });
    if (resp?.ok) {
      setInjectStatus('Drawer active on tab');
    } else {
      setInjectStatus(resp?.error || 'Cannot audit this tab');
    }
  };

  const activeCount = countActiveConditions(profile);

  return (
    <div className="ns-shell-root flex min-h-[520px] max-h-[600px] w-[400px] flex-col bg-[#F8F7F4] text-[#0F172A]">
      {/* Header */}
      <header className="border-b border-[#E2E0D8] bg-[#FFFFFF] px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <NutriShieldBrandMark size={24} />
            <span className="ns-display text-[17px] font-extrabold tracking-tight text-[#0F172A]">
              NutriShield
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {token ? (
              <span className="ns-mono rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D]">
                Synced
              </span>
            ) : (
              <span className="ns-mono rounded-md border border-[#E2E0D8] bg-[#F2EFE9] px-2.5 py-0.5 text-[11px] font-medium text-[#475569]">
                Local
              </span>
            )}

            <button
              type="button"
              onClick={handleAuditActiveTab}
              className="rounded-md border border-[#BBF7D0] bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-semibold text-[#134E2A] transition-colors hover:border-[#134E2A]"
              title="Trigger NutriShield Audit on Current Site"
            >
              Audit Tab
            </button>

            <button
              type="button"
              onClick={handleOpenStore}
              className="inline-flex items-center gap-1 rounded-md border border-[#E2E0D8] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#134E2A] transition-colors hover:border-[#134E2A] hover:bg-[#ECFDF5]"
              title="Open NutriShield Catalog"
            >
              <span>Catalog</span>
              <svg
                width="11"
                height="11"
                viewBox="0 0 12 12"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M4.5 2.5H9.5V7.5M9.5 2.5L2.5 9.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {/* 2-Tab Switcher */}
      <nav
        aria-label="Popup sections"
        className="grid grid-cols-2 border-b border-[#E2E0D8] bg-[#FFFFFF] px-4 pt-1"
      >
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className={`border-b-2 py-2.5 text-[13px] font-semibold transition-colors ${
            activeTab === 'profile'
              ? 'border-[#134E2A] text-[#134E2A]'
              : 'border-transparent text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          Health Profile
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ocr')}
          className={`border-b-2 py-2.5 text-[13px] font-semibold transition-colors ${
            activeTab === 'ocr'
              ? 'border-[#134E2A] text-[#134E2A]'
              : 'border-transparent text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          Quick Label / OCR Audit
        </button>
      </nav>

      {/* Main Content */}
      <main className="ns-scroll flex-1 overflow-y-auto p-4">
        {activeTab === 'profile' ? (
          <ProfileTab
            token={token}
            user={user}
            profile={profile}
            onUpdateProfile={handleUpdateProfile}
            onAuthSuccess={handleAuthSuccess}
            onSignOut={handleSignOut}
          />
        ) : (
          <OcrAuditTab token={token} profile={profile} />
        )}
      </main>

      {/* Footer */}
      <footer className="flex items-center justify-between border-t border-[#E2E0D8] bg-[#FFFFFF] px-4 py-2.5">
        <span className="ns-mono truncate text-[12px] text-[#475569]">
          {injectStatus ?? `${activeCount} ${activeCount === 1 ? 'Rule' : 'Rules'} Active`}
        </span>
        <span className="ns-mono shrink-0 text-[12px] font-medium text-[#134E2A]">
          localhost:8000
        </span>
      </footer>
    </div>
  );
};
