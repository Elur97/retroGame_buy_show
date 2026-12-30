/**
 * localStorage is untrusted and may be unavailable entirely (blocked
 * cookies, private mode, quota). Every access is guarded so a storage
 * failure degrades to "not saved" instead of blanking the whole app.
 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function safeStorageGet(key: string, storage: StorageLike | null = defaultStorage()): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function safeStorageSet(key: string, value: string, storage: StorageLike | null = defaultStorage()): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

const MAX_STORED_IDS = 2000;
const MAX_ID_LENGTH = 200;

/** Corrupted localStorage must never crash the app: only string arrays
 *  count, duplicates and absurd sizes are trimmed. */
export function parseStoredStringArray(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const entry of value) {
      if (typeof entry !== "string" || entry.length === 0 || entry.length > MAX_ID_LENGTH) continue;
      if (seen.has(entry)) continue;
      seen.add(entry);
      result.push(entry);
      if (result.length >= MAX_STORED_IDS) break;
    }
    return result;
  } catch {
    return [];
  }
}
