/** Device-local saved ids only; no account, network or record dossiers. */
export const SAVED_KEY = "vacant-mantle.saved.v1";
export interface SavedStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
const validId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

export function parseSaved(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    return Array.isArray(value) ? [...new Set(value.filter(validId))] : [];
  } catch {
    return [];
  }
}

export function serializeSaved(ids: readonly string[]): string {
  return JSON.stringify([...new Set(ids.filter(validId))]);
}

export function toggleSaved(ids: readonly string[], id: string): string[] {
  const clean = parseSaved(serializeSaved(ids));
  if (!validId(id)) return clean;
  return clean.includes(id)
    ? clean.filter((value) => value !== id)
    : [...clean, id];
}

export function readSaved(storage?: SavedStorage): {
  ids: string[];
  available: boolean;
} {
  try {
    const target = storage ?? globalThis.localStorage;
    return { ids: parseSaved(target.getItem(SAVED_KEY)), available: true };
  } catch {
    return { ids: [], available: false };
  }
}

export function writeSaved(
  ids: readonly string[],
  storage?: SavedStorage,
): boolean {
  try {
    const target = storage ?? globalThis.localStorage;
    target.setItem(SAVED_KEY, serializeSaved(ids));
    return true;
  } catch {
    return false;
  }
}
