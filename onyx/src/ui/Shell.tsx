import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Bell, Plus, Search, Undo2, Lock, FlaskConical, PanelLeftClose, PanelLeft, Menu as MenuIcon, X, ShieldCheck, Loader2, LayoutDashboard, ArrowLeftRight, CalendarDays, ShoppingBag } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { NAV, routeLabel, useUI, type RouteName } from './ui';
import { cx, Menu, Seg, Banner } from './kit';
import { QUICK_LABEL, type QuickKind } from './forms';
import { notifications } from './notifications';
import { fmtDate } from '../domain/dates';
import { formatMoney } from '../domain/money';
import { PAGES } from '../pages';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      'claude-share': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>;
    }
  }
}

function SaveIndicator() {
  const { mode, status, statusDetail, identity } = useApp();
  if (mode === 'demo') return <span className="save-ind" title="Demo changes stay in this browser only and never touch private data"><span className="dot" /><span className="hide-m">Demo · local only</span></span>;
  const map: Record<string, [string, string]> = {
    loading: ['busy', 'Loading…'], saving: ['busy', 'Saving…'], saved: ['ok', 'Saved'], error: ['bad', 'Save failed'], offline: ['bad', 'Offline — not saved'],
    conflict: ['bad', 'Changed elsewhere'], unavailable: ['bad', 'Storage unavailable'], idle: ['', identity?.available ? 'Up to date' : 'Not connected'],
  };
  const [k, l] = map[status] ?? ['', status];
  return <span className={cx('save-ind', k)} title={statusDetail || l}><span className="dot" /><span className="hide-m">{l}</span></span>;
}

function ModeSwitch() {
  const { mode, setMode, identity } = useApp();
  const owner = identity?.available && identity.isOwner;
  if (!owner) return <span className="demo-flag"><FlaskConical size={12} /> <span className="hide-m">Portfolio</span> Demo</span>;
  return (
    <Seg value={mode} options={[['private', 'Private'], ['demo', 'Demo']]} onChange={(m) => setMode(m)} />
  );
}

function GlobalSearch() {
  const { state } = useApp();
  const { go, open } = useUI();
  const [q, setQ] = useState('');
  const [focus, setFocus] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  const results = useMemo(() => {
    const t = q.trim().toLocaleLowerCase('tr');
    if (t.length < 2) return [];
    const out: { label: string; sub: string; act: () => void }[] = [];
    for (const g of NAV) for (const i of g.items) if (i.label.toLowerCase().includes(t)) out.push({ label: i.label, sub: 'Page', act: () => go(i.id) });
    for (const a of state.accounts) if (a.name.toLocaleLowerCase('tr').includes(t)) out.push({ label: a.name, sub: 'Account', act: () => go(a.type === 'credit_card' ? 'cards' : 'accounts') });
    for (const l of state.loans) if (l.name.toLocaleLowerCase('tr').includes(t)) out.push({ label: l.name, sub: 'Loan', act: () => go('loans') });
    for (const r of state.recurring) if (r.name.toLocaleLowerCase('tr').includes(t)) out.push({ label: r.name, sub: 'Recurring expense', act: () => go('expenses') });
    for (const p of state.planned) if (p.name.toLocaleLowerCase('tr').includes(t)) out.push({ label: p.name, sub: 'Planned expense', act: () => go('expenses') });
    for (const i of state.incomeSources) if (i.name.toLocaleLowerCase('tr').includes(t)) out.push({ label: i.name, sub: 'Income source', act: () => go('income') });
    for (const g of state.goals) if (g.name.toLocaleLowerCase('tr').includes(t)) out.push({ label: g.name, sub: 'Goal', act: () => go('savings') });
    const txs = state.transactions.filter((x) => x.description.toLocaleLowerCase('tr').includes(t) || (x.payee ?? '').toLocaleLowerCase('tr').includes(t) || (x.notes ?? '').toLocaleLowerCase('tr').includes(t));
    for (const x of txs.slice(-8).reverse()) out.push({ label: x.description, sub: `${fmtDate(x.date)} · ${formatMoney(x.amount, { currency: x.currency })}`, act: () => open({ t: 'tx', tx: x }) });
    return out.slice(0, 14);
  }, [q, state, go, open]);
  return (
    <div style={{ position: 'relative' }} className="hide-m">
      <div className="input-wrap" style={{ width: 240 }}>
        <span className="pre"><Search size={14} /></span>
        <input ref={ref} className="input" style={{ height: 34 }} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)} aria-label="Search everything" />
        <span className="kbd" style={{ position: 'absolute', right: 8 }}>⌘K</span>
      </div>
      {focus && results.length > 0 && (
        <div className="menu" style={{ top: 40, left: 0, width: 340 }}>
          {results.map((r, i) => (
            <button key={i} onMouseDown={() => { r.act(); setQ(''); }}>
              <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
              <span className="muted xs">{r.sub}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const { state, pic, dispatch, mode } = useApp();
  const { go } = useUI();
  const list = useMemo(() => notifications(state, pic), [state, pic]);
  const [open, setOpen] = useState(false);
  const dismiss = (id: string) => dispatch((s) => ({ ...s, dismissedNotifications: { ...s.dismissedNotifications, [id]: pic.today } }));
  const urgent = list.filter((n) => n.tone === 'neg').length;
  return (
    <div style={{ position: 'relative' }}>
      <button className="btn ghost icon" onClick={() => setOpen((o) => !o)} aria-label={`Notifications (${list.length})`}>
        <Bell />
        {list.length > 0 && <span style={{ position: 'absolute', top: 5, right: 5, minWidth: 15, height: 15, borderRadius: 8, fontSize: 10, display: 'grid', placeItems: 'center', background: urgent ? 'var(--neg)' : 'var(--tx-1)', color: 'var(--bg-0)', padding: '0 3px', fontWeight: 600 }}>{list.length}</span>}
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 39 }} onClick={() => setOpen(false)} />
          <div className="menu" style={{ right: 0, top: 44, width: 380, maxHeight: 480, overflowY: 'auto', padding: 10 }}>
            <div className="row between" style={{ padding: '4px 6px 10px' }}><b style={{ fontWeight: 550 }}>Notifications</b><span className="muted xs">In-app · {mode === 'demo' ? 'demo data' : 'private data'}</span></div>
            {!list.length && <p className="muted small" style={{ padding: 8 }}>Nothing needs your attention.</p>}
            {list.map((n) => (
              <div key={n.id} className="row gap8" style={{ padding: '8px 6px', borderTop: '1px solid var(--line)', alignItems: 'flex-start' }}>
                <span className={cx('dot')} style={{ width: 7, height: 7, borderRadius: 4, marginTop: 7, flex: 'none', background: n.tone === 'neg' ? 'var(--neg)' : n.tone === 'warn' ? 'var(--warn)' : 'var(--tx-3)' }} />
                <div className="grow small" style={{ cursor: 'pointer' }} onClick={() => { go(n.link); setOpen(false); }}>
                  <div className="muted xs">{n.group}</div>
                  {n.text}
                </div>
                <button className="btn ghost sm icon" onClick={() => dismiss(n.id)} aria-label="Dismiss"><X /></button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function QuickAddButton() {
  const { quick } = useUI();
  return (
    <Menu trigger={(t) => <button className="btn primary hide-m" onClick={t}><Plus /> Quick add</button>}>
      {(close) => (Object.keys(QUICK_LABEL) as QuickKind[]).map((k) => (
        <button key={k} onClick={() => { close(); quick(k); }}>{QUICK_LABEL[k]}</button>
      ))}
    </Menu>
  );
}

function ScenarioPicker() {
  const { state } = useApp();
  const { scenarioId, setScenarioId, route } = useUI();
  if (!['dashboard', 'cash-flow', 'forecast', 'calendar'].includes(route)) return null;
  return (
    <select className="input hide-m" style={{ width: 170, height: 34 }} value={scenarioId} onChange={(e) => setScenarioId(e.target.value)} aria-label="Scenario">
      {state.scenarios.map((s) => <option key={s.id} value={s.id}>{s.name}{s.id !== 'sc-baseline' ? ' scenario' : ''}</option>)}
    </select>
  );
}

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { route } = useUI();
  const { state, mode } = useApp();
  return (
    <nav className="side" aria-label="Main">
      <div className="brand">
        <span className="mark" aria-hidden />
        <span className="word">{state.settings.productName || 'Onyx'}</span>
      </div>
      {NAV.map((g) => (
        <div key={g.group} className="nav-group nav">
          <div className="nav-label">{g.group}</div>
          {g.items.map((i) => {
            const I = i.icon;
            return (
              <a key={i.id} href={'#' + i.id} className={cx(route === i.id && 'on')} title={i.label} aria-current={route === i.id ? 'page' : undefined}>
                <I size={16} /><span>{i.label}</span>
              </a>
            );
          })}
        </div>
      ))}
      <div className="side-foot">
        <div className="row gap8 small muted" style={{ padding: '2px 8px' }}>
          {mode === 'private' ? <Lock size={13} /> : <FlaskConical size={13} />}
          <span className="lbl">{mode === 'private' ? 'Private workspace' : 'Portfolio Demo · fictional data'}</span>
        </div>
        <button className="btn ghost sm hide-m" onClick={onToggle} aria-label="Collapse sidebar">{collapsed ? <PanelLeft /> : <><PanelLeftClose /><span className="lbl">Collapse</span></>}</button>
      </div>
    </nav>
  );
}

function MobileNav() {
  const { route, quick } = useUI();
  const [more, setMore] = useState(false);
  const items: [RouteName, string, LucideIcon][] = [['dashboard', 'Home', LayoutDashboard], ['transactions', 'Activity', ArrowLeftRight], ['calendar', 'Calendar', CalendarDays], ['afford', 'Afford?', ShoppingBag]];
  return (
    <>
      <nav className="mobile-nav" aria-label="Mobile">
        {items.slice(0, 2).map(([id, l, I]) => <a key={id} href={'#' + id} className={cx(route === id && 'on')}><I size={18} />{l}</a>)}
        <button onClick={() => quick('expense')} aria-label="Quick add"><Plus size={18} />Add</button>
        {items.slice(2).map(([id, l, I]) => <a key={id} href={'#' + id} className={cx(route === id && 'on')}><I size={18} />{l}</a>)}
        <button onClick={() => setMore(true)}><MenuIcon size={18} />More</button>
      </nav>
      {more && (
        <>
          <div className="scrim" onClick={() => setMore(false)} />
          <div className="drawer" style={{ left: 0, right: 'auto', width: 'min(320px, 86vw)' }}>
            <div className="nav">
              {NAV.map((g) => (
                <div key={g.group} className="nav-group">
                  <div className="nav-label">{g.group}</div>
                  {g.items.map((i) => { const I = i.icon; return <a key={i.id} href={'#' + i.id} onClick={() => setMore(false)} className={cx(route === i.id && 'on')}><I size={16} /><span>{i.label}</span></a>; })}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </>
  );
}

function Toasts() {
  const { toasts, dismissToast, undo, canUndo } = useApp();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          <span className={cx('grow', t.tone === 'neg' && 'neg')}>{t.text}</span>
          {t.undo && canUndo && <button className="btn sm" onClick={() => { undo(); dismissToast(t.id); }}><Undo2 /> Undo</button>}
          <button className="btn ghost sm icon" onClick={() => dismissToast(t.id)} aria-label="Dismiss"><X /></button>
        </div>
      ))}
    </div>
  );
}

function Gate({ children }: { children: React.ReactNode }) {
  const { mode, identity, privateReady, privateEmpty, initPrivate, status, statusDetail, setMode } = useApp();
  const { go } = useUI();
  if (mode !== 'private') return <>{children}</>;
  if (!identity || !privateReady) {
    return (
      <div className="empty" style={{ paddingTop: 120 }}>
        <Loader2 className="spin" style={{ animation: 'pulse 1s infinite' }} />
        <h3>Loading your private workspace</h3>
        <p className="small">{status === 'error' || status === 'unavailable' ? statusDetail : 'Reading your data from private storage. Nothing is shown or saved until it has fully loaded.'}</p>
        {(status === 'error' || status === 'unavailable') && <div className="mt16"><button className="btn" onClick={() => setMode('demo')}>Open the Demo instead</button></div>}
      </div>
    );
  }
  if (privateEmpty) {
    return (
      <div style={{ maxWidth: 620, margin: '80px auto' }} className="panel hero">
        <ShieldCheck size={26} />
        <h2 className="mt12">Your private workspace is empty</h2>
        <p className="sub mt8">Private storage is connected and empty. You can start fresh or restore a backup file. Nothing is created until you choose.</p>
        <div className="row wrap mt24">
          <button className="btn primary" onClick={initPrivate}>Start an empty workspace</button>
          <button className="btn" onClick={() => { initPrivate(); setTimeout(() => go('data-backups'), 50); }}>Restore from a backup file</button>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

export function Shell() {
  const { state, mode, identity, undo, canUndo, status, statusDetail } = useApp();
  const { route } = useUI();
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    document.documentElement.dataset.theme = state.settings.appearance.theme;
    document.documentElement.classList.toggle('theme-light', state.settings.appearance.theme === 'light');
    document.documentElement.classList.toggle('glass-reduced', state.settings.appearance.glass === 'reduced');
  }, [state.settings.appearance]);
  useEffect(() => {
    document.title = `${routeLabel(route)} · ${state.settings.productName || 'Onyx'}${mode === 'demo' ? ' (Demo)' : ''}`;
  }, [route, mode, state.settings.productName]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [undo]);
  const Page = PAGES[route];
  return (
    <>
      <div className="ambient" />
      <div className={cx('shell', collapsed && 'collapsed')}>
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
        <div className="main">
          <header className="top">
            <h1>{routeLabel(route)}</h1>
            {mode === 'demo' && identity?.isOwner && <span className="demo-flag hide-m"><FlaskConical size={12} /> Portfolio Demo · fictional data</span>}
            <span className="grow" />
            <ScenarioPicker />
            <GlobalSearch />
            <SaveIndicator />
            <ModeSwitch />
            {canUndo && <button className="btn ghost icon hide-m" onClick={undo} aria-label="Undo" title="Undo (Ctrl+Z)"><Undo2 /></button>}
            <Notifications />
            <QuickAddButton />
            <claude-share />
          </header>
          <main className="content">
            {mode === 'private' && (status === 'error' || status === 'conflict' || status === 'offline') && (
              <div className="mt8" style={{ marginBottom: 16 }}><Banner tone="neg">{statusDetail || 'Your latest changes are not saved yet.'}</Banner></div>
            )}
            <Gate>
              <Suspense fallback={<div className="empty">Loading…</div>}>
                <Page />
              </Suspense>
            </Gate>
            {mode === 'demo' && (
              <p className="attrib">Portfolio Demo — all names, institutions and figures are fictional. A personal project and design study{state.settings.attribution ? ', shown as a portfolio concept for Alephic Labs' : ''}; not a commercial product.</p>
            )}
          </main>
        </div>
      </div>
      <MobileNav />
      <Toasts />
    </>
  );
}
