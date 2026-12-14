import type {
  ExtensionMessage,
  ExtensionStatusResponse,
  OcrExtractResponse,
} from './types';
import {
  API_BASE_URL,
  DEFAULT_HEALTH_PROFILE,
  STORAGE_KEYS,
  fetchCloudProfile,
} from './utils/profileStorage';

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.storage.local.get([STORAGE_KEYS.PROFILE], (existing) => {
      if (!existing[STORAGE_KEYS.PROFILE]) {
        chrome.storage.local.set({
          [STORAGE_KEYS.PROFILE]: { ...DEFAULT_HEALTH_PROFILE },
        });
      }
    });
  }
});

chrome.runtime.onMessage.addListener(
  (
    message: ExtensionMessage,
    _sender,
    sendResponse: (response: ExtensionStatusResponse) => void,
  ) => {
    if (message?.type === 'NUTRISHIELD_PING' || message?.type === 'NUTRISHIELD_GET_STATUS') {
      sendResponse({
        ok: true,
        version: chrome.runtime.getManifest().version,
        backendBaseUrl: API_BASE_URL,
      });
      return false;
    }

    if (message?.type === 'NUTRISHIELD_SYNC_PROFILE' && message.token) {
      fetchCloudProfile(message.token)
        .then(({ profile, user }) => {
          const payload: Record<string, unknown> = {
            [STORAGE_KEYS.TOKEN]: message.token,
            [STORAGE_KEYS.PROFILE]: profile,
          };
          if (user) {
            payload[STORAGE_KEYS.USER] = user;
          }
          chrome.storage.local.set(payload, () => {
            sendResponse({ ok: true, profile });
          });
        })
        .catch((err: unknown) => {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : 'Profile sync failed',
          });
        });

      return true;
    }

    if (message?.type === 'NUTRISHIELD_INJECT_ACTIVE_TAB') {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const activeTab = tabs[0];
        if (!activeTab?.id) {
          sendResponse({ ok: false, error: 'No active tab found.' });
          return;
        }
        chrome.scripting
          .executeScript({
            target: { tabId: activeTab.id },
            files: ['content.js'],
          })
          .then(() => {
            sendResponse({ ok: true });
          })
          .catch((err: unknown) => {
            sendResponse({
              ok: false,
              error: err instanceof Error ? err.message : 'Unable to inject audit script on this tab.',
            });
          });
      });

      return true;
    }

    if (message?.type === 'NUTRISHIELD_OCR_URL' && message.imageUrl) {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (message.token) {
        headers.Authorization = `Bearer ${message.token}`;
      }

      fetch(`${API_BASE_URL}/api/ocr/extract-url`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          image_url: message.imageUrl,
          url: message.imageUrl,
        }),
      })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error(`OCR endpoint returned HTTP ${res.status}`);
          }
          const ocr = (await res.json()) as OcrExtractResponse;
          sendResponse({ ok: true, ocr });
        })
        .catch((err: unknown) => {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : 'Image URL OCR failed',
          });
        });

      return true;
    }

    if (message?.type === 'NUTRISHIELD_FETCH_HTML' && message.url) {
      if (
        !message.url.startsWith('https://www.amazon.in/') &&
        !message.url.startsWith('https://www.flipkart.com/')
      ) {
        sendResponse({ ok: false, error: 'Unsupported fetch origin.' });
        return false;
      }

      fetch(message.url, {
        credentials: 'include',
      })
        .then(async (res) => {
          const html = await res.text();
          const isBotBlock =
            res.status === 403 ||
            res.status === 429 ||
            res.status === 503 ||
            /validateCaptcha|Robot Check|Enter the characters you see|sorry, we just need to make sure you['’]re not a robot|g-recaptcha|cf-challenge|automated access/i.test(
              html,
            );
          if (!res.ok) {
            sendResponse({
              ok: false,
              status: res.status,
              isBotBlock,
              error: `Fetch failed (${res.status})`,
            });
            return;
          }
          sendResponse({ ok: true, html, status: res.status, isBotBlock });
        })
        .catch((err: unknown) => {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : 'Network fetch failed',
          });
        });

      return true;
    }

    return false;
  },
);
