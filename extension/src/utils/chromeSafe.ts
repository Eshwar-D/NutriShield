import type { ExtensionMessage, ExtensionStatusResponse } from '../types';

/**
 * Checks whether the extension runtime context is still active.
 * Returns false after extension reload/disable while tabs remain open.
 */
export function isExtensionContextValid(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

export function isRunningInsideChromeApi(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime);
  } catch {
    return false;
  }
}

export async function safeSendMessage<TResponse = ExtensionStatusResponse>(
  message: ExtensionMessage,
): Promise<TResponse | undefined> {
  if (!isExtensionContextValid() || !chrome.runtime?.sendMessage) {
    return undefined;
  }

  return new Promise<TResponse | undefined>((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response) => {
        try {
          if (chrome.runtime.lastError) {
            resolve(undefined);
            return;
          }
        } catch {
          resolve(undefined);
          return;
        }
        resolve(response as TResponse | undefined);
      });
    } catch {
      resolve(undefined);
    }
  });
}

export async function safeStorageGet(
  keys: string[],
): Promise<Record<string, unknown>> {
  if (!isExtensionContextValid() || !chrome.storage?.local) {
    return {};
  }

  return new Promise<Record<string, unknown>>((resolve) => {
    try {
      chrome.storage.local.get(keys, (result) => {
        try {
          if (chrome.runtime.lastError) {
            resolve({});
            return;
          }
        } catch {
          resolve({});
          return;
        }
        resolve((result as Record<string, unknown>) ?? {});
      });
    } catch {
      resolve({});
    }
  });
}

export async function safeStorageSet(
  items: Record<string, unknown>,
): Promise<boolean> {
  if (!isExtensionContextValid() || !chrome.storage?.local) {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    try {
      chrome.storage.local.set(items, () => {
        try {
          if (chrome.runtime.lastError) {
            resolve(false);
            return;
          }
        } catch {
          resolve(false);
          return;
        }
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

export async function safeStorageRemove(keys: string[]): Promise<boolean> {
  if (!isExtensionContextValid() || !chrome.storage?.local) {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    try {
      chrome.storage.local.remove(keys, () => {
        try {
          if (chrome.runtime.lastError) {
            resolve(false);
            return;
          }
        } catch {
          resolve(false);
          return;
        }
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

export function safeAddStorageChangeListener(
  listener: (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string,
  ) => void,
): () => void {
  if (!isExtensionContextValid() || !chrome.storage?.onChanged) {
    return () => {};
  }

  const wrapped = (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string,
  ) => {
    if (!isExtensionContextValid()) return;
    listener(changes, areaName);
  };

  try {
    chrome.storage.onChanged.addListener(wrapped);
  } catch {
    return () => {};
  }

  return () => {
    try {
      if (isExtensionContextValid() && chrome.storage?.onChanged) {
        chrome.storage.onChanged.removeListener(wrapped);
      }
    } catch {
      // Context already invalidated
    }
  };
}
