import { get, set, del } from 'idb-keyval';
import type { StateStorage } from 'zustand/middleware';

export const ERP_VAULT_STORAGE_KEY = 'umair_autos_karachi_erp_v5';
export const LEGACY_VAULT_STORAGE_KEY = 'umair_autos_karachi_erp_v3';

/**
 * Enterprise IndexedDB Storage Adapter (100MB+ capacity vs 5MB localStorage limit).
 * Gracefully degrades to localStorage in environments where IndexedDB is unavailable,
 * and seamlessly migrates existing localStorage keys into IndexedDB on first read.
 */
const isIndexedDBAvailable = (): boolean => {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof indexedDB !== 'undefined' &&
      window.indexedDB !== null &&
      window.indexedDB !== undefined
    );
  } catch {
    return false;
  }
};

export async function idbGet<T>(key: string, fallback: T): Promise<T> {
  if (!isIndexedDBAvailable()) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  try {
    const val = await get<T>(key);
    if (val !== undefined && val !== null) {
      return val;
    }
    const rawLocal = localStorage.getItem(key);
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal) as T;
      set(key, parsed).catch(() => undefined);
      return parsed;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export async function idbSet<T>(key: string, value: T): Promise<boolean> {
  if (!isIndexedDBAvailable()) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
  try {
    await set(key, value);
    return true;
  } catch {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
}

export async function idbDel(key: string): Promise<void> {
  if (isIndexedDBAvailable()) {
    try {
      await del(key);
    } catch {
      // ignore IndexedDB delete failure
    }
  }
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore localStorage delete failure
  }
}

/**
 * Zustand StateStorage implementation backed by IndexedDB with automatic
 * one-time migration from localStorage for existing factory data.
 */
export const zustandIdbStorage: StateStorage = {
  getItem: async (name: string): Promise<string | null> => {
    if (!isIndexedDBAvailable()) {
      try {
        return localStorage.getItem(name);
      } catch {
        return null;
      }
    }
    try {
      const stored = await get<string>(name);
      if (typeof stored === 'string') return stored;

      const legacy = localStorage.getItem(name);
      if (typeof legacy === 'string') {
        set(name, legacy).catch(() => undefined);
        return legacy;
      }
      return null;
    } catch {
      try {
        return localStorage.getItem(name);
      } catch {
        return null;
      }
    }
  },
  setItem: async (name: string, value: string): Promise<void> => {
    if (!isIndexedDBAvailable()) {
      try {
        localStorage.setItem(name, value);
      } catch {
        // ignore quota error
      }
      return;
    }
    try {
      await set(name, value);
    } catch {
      try {
        localStorage.setItem(name, value);
      } catch {
        // ignore quota error
      }
    }
  },
  removeItem: async (name: string): Promise<void> => {
    await idbDel(name);
  },
};
