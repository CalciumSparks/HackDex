/**
 * Client-side preference storage for HackDex (favorites, dismissed events,
 * explicit interests, recently viewed). Everything lives in localStorage so it
 * needs no account and never leaves the browser.
 *
 * All access is wrapped in try/catch and guarded by `typeof window` so it is safe
 * during SSR and in private-browsing mode (where localStorage may throw).
 */
import { useEffect, useState } from "react";

export const KEYS = {
  favorites: "hackdex:favorites",
  dismissed: "hackdex:dismissed",
  interests: "hackdex:interests",
  recent: "hackdex:recent",
} as const;

/** Custom window event fired in the same tab whenever prefs change. */
export const storageEventName = "hackdex:prefs-change";

export interface FollowRef {
  label: string;
  /** Query string (without leading "?") used to rebuild the followed search feed. */
  qs: string;
}

export interface StoredInterests {
  categories: string[];
  cities: string[];
  modes: string[];
  follows: FollowRef[];
}

export interface LocalState {
  favorites: number[];
  dismissed: number[];
  interests: StoredInterests;
  recent: number[];
}

export const EMPTY_INTERESTS: StoredInterests = { categories: [], cities: [], modes: [], follows: [] };

const MAX_RECENT = 30;

function hasWindow(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readRaw(key: string): string | null {
  if (!hasWindow()) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: string): void {
  if (!hasWindow()) return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* quota / private mode — ignore */
  }
}

function parseNumberArray(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  } catch {
    return [];
  }
}

function parseStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string" && x.length > 0);
}

function parseInterests(raw: string | null): StoredInterests {
  if (!raw) return { ...EMPTY_INTERESTS };
  try {
    const obj = JSON.parse(raw) as Partial<StoredInterests> | null;
    if (!obj || typeof obj !== "object") return { ...EMPTY_INTERESTS };
    const follows: FollowRef[] = Array.isArray(obj.follows)
      ? obj.follows
          .filter((f): f is FollowRef => !!f && typeof f === "object" && typeof f.label === "string" && typeof f.qs === "string")
          .map((f) => ({ label: f.label, qs: f.qs }))
      : [];
    return {
      categories: [...new Set(parseStringArray(obj.categories))],
      cities: [...new Set(parseStringArray(obj.cities))],
      modes: [...new Set(parseStringArray(obj.modes))],
      follows,
    };
  } catch {
    return { ...EMPTY_INTERESTS };
  }
}

function readFavorites(): number[] {
  return parseNumberArray(readRaw(KEYS.favorites));
}
function readDismissed(): number[] {
  return parseNumberArray(readRaw(KEYS.dismissed));
}
function readRecent(): number[] {
  return parseNumberArray(readRaw(KEYS.recent));
}
function readInterests(): StoredInterests {
  return parseInterests(readRaw(KEYS.interests));
}

function notify(): void {
  if (!hasWindow()) return;
  try {
    window.dispatchEvent(new Event(storageEventName));
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Read the full preference state from localStorage (empty defaults on SSR / errors). */
export function loadState(): LocalState {
  return {
    favorites: readFavorites(),
    dismissed: readDismissed(),
    interests: readInterests(),
    recent: readRecent(),
  };
}

/** Persist a partial state patch (merges over the current stored values). */
export function saveState(patch: Partial<LocalState>): LocalState {
  if (patch.favorites) writeRaw(KEYS.favorites, JSON.stringify([...new Set(patch.favorites)]));
  if (patch.dismissed) writeRaw(KEYS.dismissed, JSON.stringify([...new Set(patch.dismissed)]));
  if (patch.recent) writeRaw(KEYS.recent, JSON.stringify(patch.recent.slice(0, MAX_RECENT)));
  if (patch.interests) {
    writeRaw(
      KEYS.interests,
      JSON.stringify({
        categories: [...new Set(patch.interests.categories)],
        cities: [...new Set(patch.interests.cities)],
        modes: [...new Set(patch.interests.modes)],
        follows: patch.interests.follows,
      }),
    );
  }
  notify();
  return loadState();
}

export function isFavorite(id: number): boolean {
  return readFavorites().includes(id);
}

/** Add/remove a favorite. Returns the new favorite state. Favoriting un-dismisses. */
export function toggleFavorite(id: number): boolean {
  const favs = readFavorites();
  const had = favs.includes(id);
  const nextFavs = had ? favs.filter((x) => x !== id) : [id, ...favs];
  writeRaw(KEYS.favorites, JSON.stringify(nextFavs));
  if (!had) {
    const dis = readDismissed();
    if (dis.includes(id)) writeRaw(KEYS.dismissed, JSON.stringify(dis.filter((x) => x !== id)));
  }
  notify();
  return !had;
}

/** Hide an event ("不感兴趣"). Also removes it from favorites. */
export function dismiss(id: number): void {
  const dis = readDismissed();
  if (!dis.includes(id)) writeRaw(KEYS.dismissed, JSON.stringify([id, ...dis]));
  const favs = readFavorites();
  if (favs.includes(id)) writeRaw(KEYS.favorites, JSON.stringify(favs.filter((x) => x !== id)));
  notify();
}

/** Undo "不感兴趣". */
export function restoreDismissed(id: number): void {
  writeRaw(KEYS.dismissed, JSON.stringify(readDismissed().filter((x) => x !== id)));
  notify();
}

export function removeFavorite(id: number): void {
  writeRaw(KEYS.favorites, JSON.stringify(readFavorites().filter((x) => x !== id)));
  notify();
}

/** Record a detail-page view; most recent first, deduped, capped. */
export function recordView(id: number): void {
  const recent = readRecent();
  if (recent[0] === id) return;
  const next = [id, ...recent.filter((x) => x !== id)].slice(0, MAX_RECENT);
  writeRaw(KEYS.recent, JSON.stringify(next));
  notify();
}

/** Merge explicit interests (categories / cities / modes) into the stored set. */
export function recordInterest(input: { categories?: string[]; cities?: string[]; modes?: string[] }): StoredInterests {
  const cur = readInterests();
  const next: StoredInterests = {
    categories: [...new Set([...cur.categories, ...(input.categories ?? [])])],
    cities: [...new Set([...cur.cities, ...(input.cities ?? [])])],
    modes: [...new Set([...cur.modes, ...(input.modes ?? [])])],
    follows: cur.follows,
  };
  writeRaw(KEYS.interests, JSON.stringify(next));
  notify();
  return next;
}

export type InterestKind = "categories" | "cities" | "modes";

/** Toggle a single explicit interest on/off. Returns the updated set. */
export function toggleInterest(kind: InterestKind, key: string): StoredInterests {
  const cur = readInterests();
  const has = cur[kind].includes(key);
  const next: StoredInterests = {
    ...cur,
    [kind]: has ? cur[kind].filter((x) => x !== key) : [...cur[kind], key],
  };
  writeRaw(KEYS.interests, JSON.stringify(next));
  notify();
  return next;
}

/** Replace the whole explicit interests set (used by "清空" / editor save). */
export function setInterests(next: Partial<StoredInterests>): StoredInterests {
  const cur = readInterests();
  const merged: StoredInterests = {
    categories: next.categories ?? cur.categories,
    cities: next.cities ?? cur.cities,
    modes: next.modes ?? cur.modes,
    follows: next.follows ?? cur.follows,
  };
  writeRaw(KEYS.interests, JSON.stringify(merged));
  notify();
  return merged;
}

/** Wipe all HackDex prefs in this browser. */
export function clearAll(): void {
  if (hasWindow()) {
    for (const key of Object.values(KEYS)) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        /* ignore */
      }
    }
  }
  notify();
}

/**
 * Subscribe to preference changes from this tab (custom event) and other tabs
 * (`storage` event, which only fires in the tabs that did NOT make the change).
 */
export function subscribeInterests(listener: () => void): () => void {
  if (!hasWindow()) return () => {};
  const onCustom = () => listener();
  const values: readonly string[] = Object.values(KEYS);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || values.includes(e.key)) listener();
  };
  window.addEventListener(storageEventName, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(storageEventName, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

// ---------------------------------------------------------------------------
// React hook
// ---------------------------------------------------------------------------

const SERVER_STATE: LocalState = { favorites: [], dismissed: [], interests: { ...EMPTY_INTERESTS }, recent: [] };

/**
 * Read prefs after hydration and re-render whenever they change (same tab or another).
 * `ready` is false during SSR / first paint so components can avoid hydration mismatch.
 */
export function usePrefs(): LocalState & { ready: boolean } {
  const [state, setState] = useState<LocalState>(SERVER_STATE);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    const sync = () => {
      if (!alive) return;
      setState(loadState());
    };
    sync();
    setReady(true);
    const unsubscribe = subscribeInterests(sync);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  return { ...state, ready };
}
