import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { FinanceState } from '../domain/types';
import { analyse, effectiveToday, type Picture } from '../domain/picture';
import { todayIn, setDateFormat, monthOf } from '../domain/dates';
import { setNumberLocale } from '../domain/money';
import { emptyState, migrate } from '../domain/defaults';
import { ActionError, takeForecastSnapshot } from '../domain/actions';
import { identify, type Identity } from './runtime';
import { PrivateStore, type SaveStatus } from './persistence';
import { buildDemoState } from '../domain/demo';

export type Mode = 'private' | 'demo';
const DEMO_KEY = 'onyx.demo.v1';

export interface Toast { id: number; text: string; tone?: 'neg' | 'pos' | 'neutral'; undo?: boolean }

interface Ctx {
  mode: Mode;
  setMode(m: Mode): void;
  identity: Identity | null;
  privateReady: boolean; // definitive load done
  privateEmpty: boolean;
  state: FinanceState;
  pic: Picture;
  today: string;
  status: SaveStatus;
  statusDetail: string;
  dispatch(fn: (s: FinanceState) => FinanceState, toast?: string): boolean;
  replace(s: FinanceState, label: string): Promise<void>;
  undo(): void;
  canUndo: boolean;
  toasts: Toast[];
  notify(text: string, tone?: Toast['tone']): void;
  dismissToast(id: number): void;
  store: PrivateStore | null;
  initPrivate(): void;
  resetDemo(): void;
}

const C = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(C);

function loadDemo(today: string): FinanceState {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) {
      const s = migrate(JSON.parse(raw));
      if (s.dataset === 'demo') return s;
    }
  } catch {
    /* storage unavailable */
  }
  return buildDemoState(today);
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const realToday = useRealToday();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [mode, setModeRaw] = useState<Mode>('demo');
  const [privateState, setPrivateState] = useState<FinanceState | null>(null);
  const [privateReady, setPrivateReady] = useState(false);
  const [demoState, setDemoState] = useState<FinanceState>(() => loadDemo(realToday));
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [statusDetail, setStatusDetail] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const undoStack = useRef<{ mode: Mode; state: FinanceState }[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const storeRef = useRef<PrivateStore | null>(null);
  const privateRef = useRef<FinanceState | null>(null);
  privateRef.current = privateState;

  const notify = useCallback((text: string, tone: Toast['tone'] = 'neutral', undo = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, tone, undo }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), undo ? 7000 : 4200);
  }, []);

  // Identify viewer & connect private storage (owner only).
  useEffect(() => {
    let cancelled = false;
    identify().then((id) => {
      if (cancelled) return;
      setIdentity(id);
      if (!id.available || !id.isOwner || !id.uid) {
        setStatus(id.available ? 'idle' : 'unavailable');
        setStatusDetail(id.available ? 'Private Mode is available only to the owner.' : 'Private storage is unavailable in this view. Demo Mode only.');
        return;
      }
      const st = new PrivateStore(id.db, id.uid, {
        onStatus: (s, d) => {
          setStatus(s);
          setStatusDetail(d ?? '');
        },
        onRemote: (s) => {
          setPrivateState(s);
          if (storeRef.current?.isLoaded()) setPrivateReady(true);
        },
      });
      storeRef.current = st;
      st.start();
      let pref: string | null = null;
      try {
        pref = sessionStorage.getItem('onyx.mode');
      } catch {
        /* ignore */
      }
      setModeRaw(pref === 'demo' ? 'demo' : 'private');
    });
    const onOff = () => setStatus((s) => (navigator.onLine ? (s === 'offline' ? 'saved' : s) : 'offline'));
    window.addEventListener('online', onOff);
    window.addEventListener('offline', onOff);
    return () => {
      cancelled = true;
      storeRef.current?.stop();
      window.removeEventListener('online', onOff);
      window.removeEventListener('offline', onOff);
    };
  }, []);

  // Warn before closing with unsaved private changes
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (storeRef.current?.pending) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);

  const setMode = useCallback((m: Mode) => {
    if (m === 'private' && !(identity?.isOwner && identity.available)) return;
    setModeRaw(m);
    undoStack.current = [];
    setCanUndo(false);
    try {
      sessionStorage.setItem('onyx.mode', m);
    } catch {
      /* ignore */
    }
  }, [identity]);

  const state = mode === 'private' ? privateState ?? emptyState('private') : demoState;
  const today = effectiveToday(state, state.settings.timeZone ? todayIn(state.settings.timeZone) : realToday);
  setDateFormat(state.settings.dateFormat);
  setNumberLocale(state.settings.numberLocale === 'tr' ? 'tr-TR' : 'en-GB');
  const pic = useMemo(() => analyse(state, today), [state, today]);

  const persist = useCallback((m: Mode, next: FinanceState) => {
    if (m === 'demo') {
      try {
        localStorage.setItem(DEMO_KEY, JSON.stringify(next));
      } catch {
        /* demo kept in memory only */
      }
      return;
    }
    storeRef.current?.save(next);
  }, []);

  const dispatch = useCallback((fn: (s: FinanceState) => FinanceState, toast?: string): boolean => {
    const m = mode;
    const cur = m === 'private' ? privateRef.current : demoState;
    if (m === 'private' && (!cur || !storeRef.current?.isLoaded())) {
      notify('Private data has not finished loading — nothing was changed.', 'neg');
      return false;
    }
    try {
      const next = fn(cur!);
      if (next === cur) return true;
      undoStack.current = [...undoStack.current.slice(-19), { mode: m, state: cur! }];
      setCanUndo(true);
      if (m === 'private') setPrivateState(next);
      else setDemoState(next);
      persist(m, next);
      if (toast) notify(toast, 'pos', true);
      return true;
    } catch (e) {
      notify(e instanceof ActionError ? e.message : `Something went wrong: ${(e as Error).message}`, 'neg');
      if (!(e instanceof ActionError)) console.error(e);
      return false;
    }
  }, [mode, demoState, persist, notify]);

  const undo = useCallback(() => {
    const last = undoStack.current.pop();
    setCanUndo(undoStack.current.length > 0);
    if (!last || last.mode !== mode) return;
    if (mode === 'private') setPrivateState(last.state);
    else setDemoState(last.state);
    persist(mode, last.state);
    notify('Undone');
  }, [mode, persist, notify]);

  const replace = useCallback(async (next: FinanceState, label: string) => {
    if (mode === 'private') {
      const st = storeRef.current;
      if (!st?.isLoaded()) throw new ActionError('Private storage is not ready');
      if (privateRef.current) await st.createRestorePoint(privateRef.current, `Before: ${label}`);
      const n = migrate({ ...next, dataset: 'private' } as any);
      setPrivateState(n);
      st.save(n, true);
    } else {
      const n = migrate({ ...next, dataset: 'demo' } as any);
      setDemoState(n);
      persist('demo', n);
    }
    undoStack.current = [];
    setCanUndo(false);
  }, [mode, persist]);

  const initPrivate = useCallback(() => {
    const st = storeRef.current;
    if (!st?.isLoaded() || privateRef.current) return;
    let s = emptyState('private');
    s = takeForecastSnapshot(s, today, 'Original forecast', 'initial');
    setPrivateState(s);
    st.save(s, true);
  }, [today]);

  const resetDemo = useCallback(() => {
    const s = buildDemoState(realToday);
    setDemoState(s);
    persist('demo', s);
    notify('Demo data reset', 'pos');
  }, [realToday, persist, notify]);

  // First load housekeeping (private): original forecast snapshot, month tracking.
  useEffect(() => {
    if (mode !== 'private' || !privateState || !privateReady) return;
    const cm = monthOf(today);
    if (!privateState.forecastSnapshots.length || privateState.meta.lastOpenedMonth !== cm) {
      let n = privateState;
      if (!n.forecastSnapshots.length) n = takeForecastSnapshot(n, today, 'Original forecast', 'initial');
      n = { ...n, meta: { ...n.meta, lastOpenedMonth: cm } };
      setPrivateState(n);
      storeRef.current?.save(n);
    }
  }, [mode, privateState, privateReady, today]);

  const value: Ctx = {
    mode, setMode, identity, privateReady, privateEmpty: privateReady && !privateState, state, pic, today, status, statusDetail,
    dispatch, replace, undo, canUndo, toasts, notify: (t, tone) => notify(t, tone), dismissToast: (id) => setToasts((t) => t.filter((x) => x.id !== id)),
    store: storeRef.current, initPrivate, resetDemo,
  };
  return <C.Provider value={value}>{children}</C.Provider>;
}

function useRealToday() {
  const [t, setT] = useState(() => todayIn('Europe/Istanbul'));
  useEffect(() => {
    const id = setInterval(() => setT(todayIn('Europe/Istanbul')), 60_000);
    return () => clearInterval(id);
  }, []);
  return t;
}
