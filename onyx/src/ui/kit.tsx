// Shared UI primitives: glass panels, metrics, inputs (with Turkish-aware money parsing),
// overlays, tables and status badges. No business logic lives here.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Info, X, AlertTriangle, CheckCircle2, Inbox } from 'lucide-react';
import { formatMoney, parseAmount, toMajor, toMinor, decimalsOf, getNumberLocale } from '../domain/money';
import type { Minor } from '../domain/types';
import { STATUS_LABEL, type ObligationStatus } from '../domain/obligations';
import { useApp } from '../store/AppStore';

export function cx(...xs: (string | false | null | undefined)[]) {
  return xs.filter(Boolean).join(' ');
}

/** Money formatter in the active dataset's primary currency. */
export function useFm() {
  const { state } = useApp();
  const cur = state.settings.primaryCurrency;
  return useMemo(() => {
    const f = (x: Minor | null | undefined, o: { currency?: string; signed?: boolean; compact?: boolean; decimals?: boolean } = {}) =>
      formatMoney(x, { currency: o.currency ?? cur, signed: o.signed, compact: o.compact, decimals: o.decimals });
    return Object.assign(f, {
      whole: (x: Minor | null | undefined, currency?: string) => formatMoney(x, { currency: currency ?? cur, decimals: false }),
      short: (x: Minor | null | undefined, currency?: string) => formatMoney(x, { currency: currency ?? cur, compact: true }),
      cur,
    });
  }, [cur]);
}

export function Money({ v, currency, signed, whole, tone, className }: { v: Minor | null | undefined; currency?: string; signed?: boolean; whole?: boolean; tone?: boolean; className?: string }) {
  const fm = useFm();
  const t = tone && v ? (v < 0 ? 'neg' : 'pos') : '';
  return <span className={cx('num', t, className)}>{fm(v, { currency, signed, decimals: whole ? false : undefined })}</span>;
}

// ───────────── Layout ─────────────
export function Panel({ title, hint, action, children, className, span, hero, onClick, id }: {
  title?: React.ReactNode; hint?: React.ReactNode; action?: React.ReactNode; children?: React.ReactNode; className?: string; span?: number; hero?: boolean; onClick?: () => void; id?: string;
}) {
  return (
    <section id={id} className={cx('panel', hero && 'hero', !!span && `s${span}`, onClick && 'clickable', className)} onClick={onClick}>
      {(title || action) && (
        <div className="panel-head">
          <div>
            {title && <h3>{title}</h3>}
            {hint && <div className="hint">{hint}</div>}
          </div>
          {action && <div className="row gap4" onClick={(e) => e.stopPropagation()}>{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHead({ title, sub, actions }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h2>{title}</h2>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="row wrap">{actions}</div>}
    </div>
  );
}

export function Metric({ label, value, foot, info, lg, tone, onClick }: { label: React.ReactNode; value: React.ReactNode; foot?: React.ReactNode; info?: string; lg?: boolean; tone?: 'pos' | 'neg' | 'warn'; onClick?: () => void }) {
  return (
    <div className={cx('panel metric', onClick && 'clickable')} onClick={onClick}>
      <div className="label">
        {label}
        {info && <Tip text={info} />}
      </div>
      <div className={cx('value', lg && 'lg', tone)}>{value}</div>
      {foot && <div className="foot">{foot}</div>}
    </div>
  );
}

export function Tip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} tabIndex={0} aria-label={text}>
      <Info size={13} style={{ color: 'var(--tx-4)' }} />
      {open && (
        <span className="tip" style={{ left: -8, top: 20, width: 260, whiteSpace: 'normal', fontWeight: 400 }}>
          {text}
        </span>
      )}
    </span>
  );
}

export function Badge({ children, tone, dot }: { children: React.ReactNode; tone?: 'pos' | 'neg' | 'warn' | 'solid' | 'neutral' | 'muted'; dot?: boolean }) {
  return (
    <span className={cx('badge', tone && tone !== 'neutral' && tone !== 'muted' && tone)}>
      {dot && <span className="dot" />}
      {children}
    </span>
  );
}

const STATUS_TONE: Record<ObligationStatus, 'pos' | 'neg' | 'warn' | 'solid' | undefined> = {
  upcoming: undefined, due_soon: 'warn', due: 'warn', partial: 'warn', paid: 'pos', overdue: 'neg', cancelled: undefined, waived: undefined,
};
export function StatusBadge({ s }: { s: ObligationStatus }) {
  return <Badge tone={STATUS_TONE[s]} dot>{STATUS_LABEL[s]}</Badge>;
}

export function Bar({ value, tone, marker }: { value: number | null; tone?: 'pos' | 'neg' | 'warn'; marker?: number }) {
  const v = Math.max(0, Math.min(1, value ?? 0));
  return (
    <div className={cx('bar', tone)} role="progressbar" aria-valuenow={Math.round(v * 100)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${v * 100}%` }} />
      {marker !== undefined && <span className="mark" style={{ left: `${Math.max(0, Math.min(1, marker)) * 100}%` }} />}
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="empty">
      {icon ?? <Inbox />}
      <h3>{title}</h3>
      {children && <p className="small" style={{ maxWidth: 440, margin: '0 auto' }}>{children}</p>}
      {action && <div className="mt16">{action}</div>}
    </div>
  );
}

export function Banner({ tone, children, action, icon }: { tone?: 'warn' | 'neg' | 'pos'; children: React.ReactNode; action?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className={cx('banner', tone)}>
      {icon ?? (tone === 'pos' ? <CheckCircle2 /> : tone ? <AlertTriangle /> : <Info />)}
      <div className="grow">{children}</div>
      {action}
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, size }: { value: T; options: (T | [T, string])[]; onChange: (v: T) => void; size?: 'sm' }) {
  return (
    <div className="seg" role="tablist" style={size ? { fontSize: 12 } : undefined}>
      {options.map((o) => {
        const [v, l] = Array.isArray(o) ? o : [o, o];
        return (
          <button key={v} type="button" role="tab" aria-selected={v === value} className={cx(v === value && 'on')} onClick={() => onChange(v)}>
            {l}
          </button>
        );
      })}
    </div>
  );
}

export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {options.map(([v, l]) => (
        <button key={v} role="tab" aria-selected={v === value} className={cx(v === value && 'on')} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

// ───────────── Inputs ─────────────
export function Field({ label, help, error, children, full }: { label: React.ReactNode; help?: React.ReactNode; error?: string | null; children: React.ReactNode; full?: boolean }) {
  return (
    <div className={cx('field', full && 'full')}>
      <label>{label}</label>
      {children}
      {error ? <div className="err">{error}</div> : help ? <div className="help">{help}</div> : null}
    </div>
  );
}

export function Text({ value, onChange, placeholder, type = 'text', autoFocus, list, ...rest }: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; autoFocus?: boolean; list?: string; min?: string; max?: string; step?: string; 'aria-label'?: string }) {
  return <input className="input" type={type} value={value} placeholder={placeholder} autoFocus={autoFocus} list={list} onChange={(e) => onChange(e.target.value)} {...rest} />;
}

export function NumberInput({ value, onChange, min, max, step, suffix }: { value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; suffix?: string }) {
  const [raw, setRaw] = useState(value === null ? '' : String(value));
  useEffect(() => {
    const n = raw.trim() === '' ? null : Number(raw.replace(',', '.'));
    if (n !== value) setRaw(value === null ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className="input-wrap">
      <input className="input num" inputMode="decimal" value={raw} onChange={(e) => {
        setRaw(e.target.value);
        const t = e.target.value.trim().replace(',', '.');
        if (t === '') return onChange(null);
        const n = Number(t);
        if (Number.isFinite(n)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n)));
      }} step={step} />
      {suffix && <span className="pre" style={{ left: 'auto', right: 12 }}>{suffix}</span>}
    </div>
  );
}

/**
 * Money input. Accepts Turkish (9.837,89) and international (9,837.89) notation. A value like
 * "1.234" is ambiguous; it is interpreted using the number-format setting and the interpretation
 * is shown so the user can confirm or correct it.
 */
export function MoneyInput({ value, onChange, currency, allowNull, allowNegative, placeholder, autoFocus }: {
  value: Minor | null; onChange: (v: Minor | null) => void; currency?: string; allowNull?: boolean; allowNegative?: boolean; placeholder?: string; autoFocus?: boolean;
}) {
  const { state } = useApp();
  const cur = currency ?? state.settings.primaryCurrency;
  const tr = state.settings.numberLocale === 'tr';
  const fmtRaw = (v: Minor | null) => (v === null ? '' : new Intl.NumberFormat(tr ? 'tr-TR' : 'en-GB', { minimumFractionDigits: 0, maximumFractionDigits: decimalsOf(cur) }).format(toMajor(v, cur)));
  const [raw, setRaw] = useState(() => fmtRaw(value));
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setRaw(fmtRaw(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, cur, tr]);
  const sym = { TRY: '₺', USD: '$', EUR: '€', GBP: '£' }[cur] ?? cur;
  const parse = (txt: string) => {
    if (!txt.trim()) {
      setErr(null);
      setNote(null);
      onChange(allowNull ? null : 0);
      return;
    }
    const p = parseAmount(txt, tr);
    if (p.value === null) {
      setErr(p.error ?? 'Not a number');
      return;
    }
    if (p.value < 0 && !allowNegative) {
      setErr('Enter a positive amount');
      return;
    }
    setErr(null);
    setNote(p.ambiguous ? `${p.interpretation} — check this is what you meant.` : null);
    onChange(toMinor(p.value, cur));
  };
  return (
    <div className="col gap4">
      <div className="input-wrap">
        <span className="pre">{sym.length > 1 ? '' : sym}</span>
        <input
          className="input money"
          inputMode="decimal"
          value={raw}
          placeholder={placeholder ?? (allowNull ? 'Unknown' : '0')}
          autoFocus={autoFocus}
          aria-invalid={!!err}
          onFocus={() => (focused.current = true)}
          onBlur={() => {
            focused.current = false;
            if (!err) setRaw(fmtRaw(value));
          }}
          onChange={(e) => {
            setRaw(e.target.value);
            parse(e.target.value);
          }}
        />
      </div>
      {err && <div className="err xs neg">{err}</div>}
      {!err && note && <div className="xs warn">{note}</div>}
    </div>
  );
}

export function Select<T extends string>({ value, onChange, options, placeholder }: { value: T | '' | null; onChange: (v: T) => void; options: ([T, string] | { group: string; items: [T, string][] })[]; placeholder?: string }) {
  return (
    <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value as T)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o, i) =>
        Array.isArray(o) ? (
          <option key={o[0]} value={o[0]}>{o[1]}</option>
        ) : (
          <optgroup key={i} label={o.group}>
            {o.items.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </optgroup>
        ),
      )}
    </select>
  );
}

export function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: React.ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: React.ReactNode }) {
  return (
    <label className="check">
      <input className="switch" type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

// ───────────── Overlays ─────────────
function useEsc(onClose: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
}

export function Modal({ title, sub, onClose, children, foot, wide }: { title: React.ReactNode; sub?: React.ReactNode; onClose: () => void; children: React.ReactNode; foot?: React.ReactNode; wide?: boolean }) {
  useEsc(onClose);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className={cx('modal', wide && 'wide')} role="dialog" aria-modal="true">
        <div className="overlay-head">
          <div>
            <h2>{title}</h2>
            {sub && <p className="sub small mt8">{sub}</p>}
          </div>
          <button className="btn ghost icon sm" onClick={onClose} aria-label="Close"><X /></button>
        </div>
        {children}
        {foot && <div className="overlay-foot">{foot}</div>}
      </div>
    </>
  );
}

export function Drawer({ title, sub, onClose, children, foot }: { title: React.ReactNode; sub?: React.ReactNode; onClose: () => void; children: React.ReactNode; foot?: React.ReactNode }) {
  useEsc(onClose);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true">
        <div className="overlay-head">
          <div>
            <h2>{title}</h2>
            {sub && <p className="sub small mt8">{sub}</p>}
          </div>
          <button className="btn ghost icon sm" onClick={onClose} aria-label="Close"><X /></button>
        </div>
        {children}
        {foot && <div className="overlay-foot">{foot}</div>}
      </aside>
    </>
  );
}

/** Confirmation dialog (the browser's confirm() is unavailable in the artifact sandbox). */
export function Confirm({ title, body, confirmLabel = 'Confirm', danger, typeToConfirm, onConfirm, onClose }: {
  title: string; body: React.ReactNode; confirmLabel?: string; danger?: boolean; typeToConfirm?: string; onConfirm: () => void; onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const ok = !typeToConfirm || typed.trim() === typeToConfirm;
  return (
    <Modal title={title} onClose={onClose} foot={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className={cx('btn', danger ? 'danger' : 'primary')} disabled={!ok} onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</button>
    </>}>
      <div className="sub">{body}</div>
      {typeToConfirm && (
        <div className="mt16">
          <Field label={<>Type <b>{typeToConfirm}</b> to confirm</>}>
            <Text value={typed} onChange={setTyped} autoFocus />
          </Field>
        </div>
      )}
    </Modal>
  );
}

/** Hook returning [element, ask] for imperative confirmations. */
export function useConfirm(): [React.ReactNode, (o: Omit<Parameters<typeof Confirm>[0], 'onClose'>) => void] {
  const [c, setC] = useState<Omit<Parameters<typeof Confirm>[0], 'onClose'> | null>(null);
  return [c ? <Confirm {...c} onClose={() => setC(null)} /> : null, setC];
}

export function Menu({ trigger, children }: { trigger: (open: () => void) => React.ReactNode; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-flex' }}>
      {trigger(() => setOpen((o) => !o))}
      {open && <div className="menu" style={{ right: 0, top: 'calc(100% + 6px)' }}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

// ───────────── Table ─────────────
export interface Col<T> {
  key: string;
  label: React.ReactNode;
  render: (r: T) => React.ReactNode;
  sort?: (r: T) => string | number;
  num?: boolean;
  width?: number | string;
  hideM?: boolean;
}
export function Table<T>({ rows, cols, rowKey, onRow, empty, foot, initialSort, compact, selected, maxHeight }: {
  rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; onRow?: (r: T) => void; empty?: React.ReactNode; foot?: React.ReactNode; initialSort?: [string, 'asc' | 'desc']; compact?: boolean; selected?: Set<string>; maxHeight?: number;
}) {
  const [sort, setSort] = useState<[string, 'asc' | 'desc'] | null>(initialSort ?? null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const c = cols.find((x) => x.key === sort[0]);
    if (!c?.sort) return rows;
    const k = c.sort;
    const out = [...rows].sort((a, b) => {
      const x = k(a), y = k(b);
      return x < y ? -1 : x > y ? 1 : 0;
    });
    return sort[1] === 'desc' ? out.reverse() : out;
  }, [rows, cols, sort]);
  if (!rows.length && empty) return <>{empty}</>;
  return (
    <div className="table-wrap" style={maxHeight ? { maxHeight, overflowY: 'auto' } : undefined}>
      <table className={cx('t', compact && 'compact')}>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} className={cx(c.num && 'n', c.sort && 'sortable', c.hideM && 'hide-m')} style={{ width: c.width }} onClick={() => c.sort && setSort((s) => (s?.[0] === c.key ? [c.key, s[1] === 'asc' ? 'desc' : 'asc'] : [c.key, c.num ? 'desc' : 'asc']))}
                aria-sort={sort?.[0] === c.key ? (sort[1] === 'asc' ? 'ascending' : 'descending') : undefined}>
                <span className="row gap4" style={{ display: 'inline-flex', justifyContent: c.num ? 'flex-end' : undefined }}>
                  {c.label}
                  {sort?.[0] === c.key && (sort[1] === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => {
            const k = rowKey(r);
            return (
              <tr key={k} className={cx(selected?.has(k) && 'sel')} style={onRow ? { cursor: 'pointer' } : undefined} onClick={onRow ? () => onRow(r) : undefined}>
                {cols.map((c) => <td key={c.key} className={cx(c.num && 'n', c.hideM && 'hide-m')}>{c.render(r)}</td>)}
              </tr>
            );
          })}
        </tbody>
        {foot && <tfoot>{foot}</tfoot>}
      </table>
    </div>
  );
}

export function KV({ items }: { items: [React.ReactNode, React.ReactNode][] }) {
  return (
    <div className="kv">
      {items.map(([k, v], i) => (
        <React.Fragment key={i}>
          <span>{k}</span>
          <span>{v}</span>
        </React.Fragment>
      ))}
    </div>
  );
}

export function useLocalPref<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const r = sessionStorage.getItem('onyx.pref.' + key);
      return r ? (JSON.parse(r) as T) : init;
    } catch {
      return init;
    }
  });
  return [v, (x: T) => {
    setV(x);
    try {
      sessionStorage.setItem('onyx.pref.' + key, JSON.stringify(x));
    } catch {
      /* ignore */
    }
  }];
}

export const numLocale = () => getNumberLocale();
