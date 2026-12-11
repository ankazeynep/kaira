// Thin, typed access to the Claude artifact runtime. Every capability may be absent.
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Db = any;
export type UserCap = any;
export type DownloadsCap = any;

declare global {
  interface Window {
    claude?: { use(name: string): Promise<any> };
  }
}

const cache = new Map<string, Promise<any>>();

/** Resolve a capability or null. Waits for the runtime to inject `window.claude` (up to `waitMs`). */
export function useCapability<T = any>(name: string, waitMs = 8000): Promise<T | null> {
  if (cache.has(name)) return cache.get(name)!;
  const p = (async () => {
    const start = Date.now();
    while (!window.claude?.use) {
      if (Date.now() - start > waitMs) return null;
      await new Promise((r) => setTimeout(r, 100));
    }
    try {
      return (await window.claude.use(name)) ?? null;
    } catch {
      return null;
    }
  })();
  cache.set(name, p);
  return p;
}

export interface Identity {
  available: boolean; // runtime with db + user
  uid: string | null;
  isOwner: boolean;
  db: Db | null;
}

export async function identify(): Promise<Identity> {
  const [db, user] = await Promise.all([useCapability('db', 12000), useCapability('user', 12000)]);
  if (!db || !user) return { available: false, uid: null, isOwner: false, db: null };
  let uid: string | null = null;
  let isOwner = false;
  try {
    uid = await user.id();
  } catch {
    uid = null;
  }
  try {
    isOwner = (await user.isOwner()) ?? false;
  } catch {
    isOwner = false;
  }
  return { available: true, uid, isOwner, db };
}

/** Save a generated file via the platform (downloads capability). Returns a status string for the UI. */
export async function saveFile(filename: string, data: string | Blob): Promise<'saved' | 'declined' | 'unavailable' | 'error'> {
  const d = await useCapability('downloads', 3000);
  if (!d) return 'unavailable';
  try {
    await d.save({ filename, data });
    return 'saved';
  } catch (e: any) {
    if (e?.code === 'declined') return 'declined';
    if (['unavailable', 'not_granted', 'capability_disabled', 'capability_removed', 'host_unavailable'].includes(e?.code)) return 'unavailable';
    return 'error';
  }
}
