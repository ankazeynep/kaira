// Private persistence on the artifact's per-user database (data/users/<uid>/…).
// Only the signed-in owner can read or write that subtree; the page holds no private data.
import { docHash, docsToState, stateToDocs, type Docs } from './serialize';
import type { FinanceState } from '../domain/types';
import type { Db } from './runtime';

export type SaveStatus = 'loading' | 'saving' | 'saved' | 'error' | 'offline' | 'conflict' | 'unavailable' | 'idle';

export interface StoreEvents {
  onStatus(s: SaveStatus, detail?: string): void;
  onRemote(state: FinanceState | null, initial: boolean): void;
}

const MANAGED = /~\d+$/;

export class PrivateStore {
  private coll: any;
  private vault: any;
  private saved = new Map<string, string>(); // docId -> hash last confirmed in storage
  private queue: FinanceState | null = null;
  private writing = false;
  private loaded = false;
  private unsub: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private loadTimer: ReturnType<typeof setTimeout> | null = null;
  pending = false;

  constructor(private db: Db, private uid: string, private ev: StoreEvents) {
    this.coll = db.collection(`data/users/${uid}`);
    this.vault = db.doc(`data/users/${uid}/vault`).collection('backups');
  }

  start() {
    this.ev.onStatus('loading');
    this.loadTimer = setTimeout(() => {
      if (!this.loaded) this.ev.onStatus('offline', 'Storage can’t be reached yet. Your data has not been loaded — nothing will be written until it is.');
    }, 10000);
    this.unsub = this.coll.onSnapshot(
      (snap: any) => {
        const docs: Docs = {};
        for (const d of snap.docs) if (d.exists) docs[d.id] = d.data() as Record<string, unknown>;
        if (snap.metadata?.fromCache && !this.loaded) {
          // Show cached copy, but do not treat it as authoritative.
          const st = Object.keys(docs).length ? docsToState(docs) : null;
          if (st) this.ev.onRemote(st, true);
          return;
        }
        const first = !this.loaded;
        if (first) {
          this.loaded = true;
          if (this.loadTimer) clearTimeout(this.loadTimer);
        }
        if (snap.metadata?.hasPendingWrites) return;
        const remoteHashes = new Map(Object.entries(docs).map(([k, v]) => [k, docHash(v)]));
        if (first) {
          this.saved = remoteHashes;
          this.ev.onRemote(Object.keys(docs).length ? docsToState(docs) : null, true);
          this.ev.onStatus(Object.keys(docs).length ? 'saved' : 'idle');
          return;
        }
        // A change from another device/tab?
        let differs = remoteHashes.size !== this.saved.size;
        if (!differs) for (const [k, h] of remoteHashes) if (this.saved.get(k) !== h) { differs = true; break; }
        if (!differs) return;
        if (this.pending || this.writing) {
          this.ev.onStatus('conflict', 'This data changed on another device while you were editing. Your latest edits will be saved over it.');
          return;
        }
        this.saved = remoteHashes;
        this.ev.onRemote(docsToState(docs), false);
        this.ev.onStatus('saved', 'Updated from another device');
      },
      (err: any) => this.ev.onStatus('error', `Storage listener stopped (${err?.code ?? 'unknown'}). Reload to reconnect.`),
    );
  }

  stop() {
    this.unsub?.();
  }

  isLoaded() {
    return this.loaded;
  }

  /** Debounced save of the full state; writes only documents that changed. */
  save(state: FinanceState, immediate = false) {
    if (!this.loaded) {
      this.ev.onStatus('error', 'Not saved: storage has not finished loading.');
      return;
    }
    this.queue = state;
    this.pending = true;
    this.ev.onStatus('saving');
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), immediate ? 0 : 500);
  }

  async flush(): Promise<boolean> {
    if (this.writing || !this.queue) return true;
    this.writing = true;
    const state = this.queue;
    this.queue = null;
    let ok = true;
    let detail = '';
    try {
      const docs = stateToDocs(state);
      const changes: [string, Record<string, unknown>, string][] = [];
      for (const [id, body] of Object.entries(docs)) {
        const h = docHash(body);
        if (this.saved.get(id) !== h) changes.push([id, body, h]);
      }
      const deletions = [...this.saved.keys()].filter((id) => MANAGED.test(id) && !(id in docs));
      // meta last: a partially written save never looks like a complete newer state
      changes.sort((a, b) => (a[0] === 'meta~0' ? 1 : b[0] === 'meta~0' ? -1 : 0));
      const write = async (fn: () => Promise<void>) => {
        try {
          await fn();
        } catch (e: any) {
          if (e?.code === 'unavailable') {
            await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));
            await fn();
          } else throw e;
        }
      };
      const nonMeta = changes.filter((c) => c[0] !== 'meta~0');
      for (let i = 0; i < nonMeta.length; i += 4) {
        await Promise.all(nonMeta.slice(i, i + 4).map(async ([id, body, h]) => {
          await write(() => this.coll.doc(id).set(body));
          this.saved.set(id, h);
        }));
      }
      for (const [id, body, h] of changes.filter((c) => c[0] === 'meta~0')) {
        await write(() => this.coll.doc(id).set(body));
        this.saved.set(id, h);
      }
      for (const id of deletions) {
        await write(() => this.coll.doc(id).delete());
        this.saved.delete(id);
      }
    } catch (e: any) {
      ok = false;
      detail = e?.code === 'quota_exceeded' ? 'Storage is full. Export a backup and delete old restore points.' : `Save failed (${e?.code ?? e?.message ?? 'unknown error'}). Your changes are kept in this tab — retrying.`;
      this.queue = this.queue ?? state; // keep for retry
    } finally {
      this.writing = false;
    }
    if (this.queue) {
      if (ok) return this.flush();
      this.ev.onStatus(navigator.onLine === false ? 'offline' : 'error', detail);
      setTimeout(() => this.queue && this.flush(), 5000);
      return false;
    }
    this.pending = false;
    this.ev.onStatus('saved');
    return ok;
  }

  // ───────────── Restore points (vault/backups) ─────────────
  async listRestorePoints(): Promise<{ id: string; createdAt: string; label: string; size: number }[]> {
    const snap = await this.vault.get();
    const metas = new Map<string, { id: string; createdAt: string; label: string; size: number }>();
    for (const d of snap.docs) {
      const b = d.data() as any;
      if (b?.part === 0) metas.set(b.rp, { id: b.rp, createdAt: b.createdAt, label: b.label, size: b.size });
    }
    return [...metas.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createRestorePoint(state: FinanceState, label: string, keep = 6): Promise<void> {
    const json = JSON.stringify(state);
    const rp = `rp-${Date.now().toString(36)}`;
    const size = 150_000;
    const parts = Math.ceil(json.length / size) || 1;
    const createdAt = new Date().toISOString();
    for (let i = 0; i < parts; i++) await this.vault.doc(`${rp}-${i}`).set({ rp, part: i, parts, createdAt, label, size: json.length, chunk: json.slice(i * size, (i + 1) * size) });
    const all = await this.listRestorePoints();
    for (const old of all.slice(keep)) await this.deleteRestorePoint(old.id);
  }

  async readRestorePoint(id: string): Promise<FinanceState | null> {
    const snap = await this.vault.get();
    const parts = snap.docs.map((d: any) => d.data()).filter((b: any) => b?.rp === id).sort((a: any, b: any) => a.part - b.part);
    if (!parts.length || parts.length !== parts[0].parts) return null;
    return JSON.parse(parts.map((p: any) => p.chunk).join(''));
  }

  async deleteRestorePoint(id: string) {
    const snap = await this.vault.get();
    for (const d of snap.docs) if ((d.data() as any)?.rp === id) await this.vault.doc(d.id).delete();
  }
}
