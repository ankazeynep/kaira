// Monochrome SVG charts. History is solid, forecast dashed, scenarios faint; red marks only
// the zero line and negative values. Every chart has hover/focus tooltips with exact values.
import React, { useEffect, useMemo, useRef, useState } from 'react';

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((e) => setW(Math.max(200, Math.floor(e[0].contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceTicks(min: number, max: number, n = 4): number[] {
  if (min === max) {
    max = min + 1;
  }
  const span = max - min;
  const step0 = span / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n + 0.5) ?? mag * 10;
  const lo = Math.floor(min / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= max + step * 0.001; v += step) out.push(Math.round(v * 1e6) / 1e6);
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

export interface Series {
  name: string;
  values: (number | null)[];
  style?: 'solid' | 'dash' | 'faint' | 'muted';
  area?: boolean;
  color?: string;
}

export function LineChart({ labels, series, height = 240, fmt, refs = [], split, tipTitle, tipExtra, onPoint }: {
  labels: string[];
  series: Series[];
  height?: number;
  fmt: (v: number) => string;
  refs?: { value: number; label: string; kind: 'zero' | 'ref' }[];
  split?: number; // index where forecast begins (vertical marker)
  tipTitle?: (i: number) => string;
  tipExtra?: (i: number) => React.ReactNode;
  onPoint?: (i: number) => void;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 64, r: 14, t: 12, b: 26 };
  const vals = series.flatMap((s) => s.values.filter((v): v is number => v !== null)).concat(refs.map((r) => r.value));
  const vmin = Math.min(0, ...vals);
  const vmax = Math.max(1, ...vals);
  const ticks = niceTicks(vmin, vmax);
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const n = labels.length;
  const iw = w - pad.l - pad.r, ih = height - pad.t - pad.b;
  const x = (i: number) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => pad.t + ih - ((v - y0) / (y1 - y0 || 1)) * ih;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))));
  const path = (vs: (number | null)[]) => {
    let d = '';
    let pen = false;
    vs.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const area = (vs: (number | null)[]) => {
    const pts = vs.map((v, i) => (v === null ? null : [x(i), y(v)] as const)).filter(Boolean) as (readonly [number, number])[];
    if (pts.length < 2) return '';
    const base = y(Math.max(y0, Math.min(0, y1)));
    return `M${pts[0][0]},${base}` + pts.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('') + `L${pts[pts.length - 1][0]},${base}Z`;
  };
  const gid = useMemo(() => 'g' + Math.random().toString(36).slice(2, 8), []);
  const style = (s: Series): React.SVGProps<SVGPathElement> => {
    const c = s.color ?? 'var(--c1)';
    if (s.style === 'dash') return { stroke: c, strokeDasharray: '5 5', strokeWidth: 1.8, strokeOpacity: 0.85 };
    if (s.style === 'faint') return { stroke: 'var(--c2)', strokeDasharray: '2 4', strokeWidth: 1.4, strokeOpacity: 0.8 };
    if (s.style === 'muted') return { stroke: 'var(--c3)', strokeWidth: 1.4 };
    return { stroke: c, strokeWidth: 2 };
  };
  const move = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = n <= 1 ? 0 : Math.round(((px - pad.l) / iw) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg className="chart" width={w} height={height} onMouseMove={move} onMouseLeave={() => setHover(null)} onClick={() => hover !== null && onPoint?.(hover)}
        role="img" aria-label={series.map((s) => s.name).join(', ')} tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') setHover((h) => Math.min(n - 1, (h ?? -1) + 1));
          if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n) - 1));
        }}>
        <defs>
          <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--c1)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--c1)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid-l" x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">{fmt(t)}</text>
          </g>
        ))}
        {split !== undefined && split > 0 && split < n && (
          <g>
            <rect x={x(split)} y={pad.t} width={w - pad.r - x(split)} height={ih} fill="rgba(255,255,255,0.018)" />
            <line x1={x(split)} x2={x(split)} y1={pad.t} y2={pad.t + ih} stroke="var(--line-glass)" />
            <text x={x(split) + 6} y={pad.t + 11} style={{ fontSize: 10 }}>Forecast</text>
          </g>
        )}
        {y0 < 0 && <line className="zero" x1={pad.l} x2={w - pad.r} y1={y(0)} y2={y(0)} />}
        {refs.filter((r) => r.kind === 'ref').map((r) => (
          <g key={r.label}>
            <line className="ref" x1={pad.l} x2={w - pad.r} y1={y(r.value)} y2={y(r.value)} />
            <text x={w - pad.r} y={y(r.value) - 5} textAnchor="end" style={{ fontSize: 10 }}>{r.label}</text>
          </g>
        ))}
        {series.filter((s) => s.area).map((s) => <path key={s.name + 'a'} d={area(s.values)} fill={`url(#${gid})`} />)}
        {series.map((s) => <path key={s.name} d={path(s.values)} fill="none" strokeLinejoin="round" strokeLinecap="round" {...style(s)} />)}
        {series.map((s) => s.values.map((v, i) => v !== null && v < 0 && s.style !== 'faint' ? <circle key={s.name + i} cx={x(i)} cy={y(v)} r={2.6} fill="var(--neg)" /> : null))}
        {labels.map((l, i) => (i % every === 0 || i === n - 1 ? <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{l}</text> : null))}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--line-lit)" />
            {series.map((s) => s.values[hover] !== null && s.values[hover] !== undefined ? <circle key={s.name} cx={x(hover)} cy={y(s.values[hover]!)} r={3.5} fill="var(--bg-0)" stroke="var(--c1)" strokeWidth={1.5} /> : null)}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: Math.min(Math.max(0, x(hover) + 12), w - 200), top: 8 }}>
          <div className="tt">{tipTitle ? tipTitle(hover) : labels[hover]}</div>
          {series.map((s) => s.values[hover] !== null && s.values[hover] !== undefined ? (
            <div className="tr" key={s.name}><span>{s.name}</span><span className={s.values[hover]! < 0 ? 'neg' : ''}>{fmt(s.values[hover]!)}</span></div>
          ) : null)}
          {tipExtra?.(hover)}
        </div>
      )}
    </div>
  );
}

export interface Stack { name: string; values: number[]; shade: number } // shade 0..1 (1 = brightest)

/** Groups of stacked bars per label, e.g. [inflows], [card, loan, essential…]. Optional net line. */
export function BarChart({ labels, groups, line, height = 240, fmt, onBar, split }: {
  labels: string[];
  groups: Stack[][];
  line?: { name: string; values: number[] };
  height?: number;
  fmt: (v: number) => string;
  onBar?: (i: number) => void;
  split?: number;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 64, r: 10, t: 10, b: 26 };
  const n = labels.length;
  const totals = labels.map((_, i) => groups.map((g) => g.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0)));
  const lineVals = line?.values ?? [];
  const vmax = Math.max(1, ...totals.flat(), ...lineVals);
  const vmin = Math.min(0, ...lineVals);
  const ticks = niceTicks(vmin, vmax);
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const iw = w - pad.l - pad.r, ih = height - pad.t - pad.b;
  const slot = iw / Math.max(1, n);
  const gw = Math.min(22, (slot * 0.72) / groups.length);
  const y = (v: number) => pad.t + ih - ((v - y0) / (y1 - y0 || 1)) * ih;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 56))));
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg className="chart" width={w} height={height} onMouseLeave={() => setHover(null)} role="img" aria-label="Monthly bars">
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid-l" x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">{fmt(t)}</text>
          </g>
        ))}
        {y0 < 0 && <line className="zero" x1={pad.l} x2={w - pad.r} y1={y(0)} y2={y(0)} />}
        {split !== undefined && split > 0 && split < n && <line x1={pad.l + split * slot} x2={pad.l + split * slot} y1={pad.t} y2={pad.t + ih} stroke="var(--line-glass)" strokeDasharray="3 3" />}
        {labels.map((l, i) => {
          const cx = pad.l + slot * i + slot / 2;
          const start = cx - (gw * groups.length + 3 * (groups.length - 1)) / 2;
          const fut = split !== undefined && i >= split;
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onClick={() => onBar?.(i)} style={{ cursor: onBar ? 'pointer' : undefined }}>
              <rect x={pad.l + slot * i} y={pad.t} width={slot} height={ih} fill={hover === i ? 'rgba(255,255,255,0.035)' : 'transparent'} />
              {groups.map((g, gi) => {
                let acc = 0;
                return g.map((s) => {
                  const v = Math.max(0, s.values[i] ?? 0);
                  if (!v) return null;
                  const yTop = y(acc + v), yBot = y(acc);
                  acc += v;
                  return (
                    <rect key={s.name} x={start + gi * (gw + 3)} y={yTop} width={gw} height={Math.max(0.5, yBot - yTop)} rx={2}
                      fill={`rgba(${shadeRgb()},${0.18 + s.shade * 0.72})`} fillOpacity={fut ? 0.75 : 1} stroke={fut ? 'var(--line-lit)' : 'none'} strokeDasharray={fut ? '2 2' : undefined} />
                  );
                });
              })}
              {(i % every === 0 || i === n - 1) && <text x={cx} y={height - 6} textAnchor="middle">{l}</text>}
            </g>
          );
        })}
        {line && (
          <path fill="none" stroke="var(--c1)" strokeWidth={1.6} strokeDasharray="1 0"
            d={line.values.map((v, i) => `${i ? 'L' : 'M'}${(pad.l + slot * i + slot / 2).toFixed(1)},${y(v).toFixed(1)}`).join('')} />
        )}
        {line?.values.map((v, i) => <circle key={i} cx={pad.l + slot * i + slot / 2} cy={y(v)} r={2.4} fill={v < 0 ? 'var(--neg)' : 'var(--c1)'} />)}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: Math.min(pad.l + slot * hover + slot, w - 210), top: 6 }}>
          <div className="tt">{labels[hover]}</div>
          {groups.flat().filter((s) => (s.values[hover] ?? 0) !== 0).map((s) => (
            <div className="tr" key={s.name}><span>{s.name}</span><span>{fmt(s.values[hover] ?? 0)}</span></div>
          ))}
          {line && <div className="tr" style={{ color: 'var(--tx-1)', marginTop: 4 }}><span>{line.name}</span><span className={line.values[hover] < 0 ? 'neg' : ''}>{fmt(line.values[hover])}</span></div>}
        </div>
      )}
    </div>
  );
}
function shadeRgb() {
  return document.documentElement.dataset.theme === 'light' ? '17,17,17' : '245,245,245';
}

export function Donut({ items, fmt, size = 150, center }: { items: { label: string; value: number }[]; fmt: (v: number) => string; size?: number; center?: React.ReactNode }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = items.reduce((a, x) => a + Math.max(0, x.value), 0) || 1;
  const r = size / 2 - 10, c = size / 2;
  let a0 = -Math.PI / 2;
  const segs = items.map((it, i) => {
    const a = (Math.max(0, it.value) / total) * Math.PI * 2;
    const a1 = a0 + a;
    const large = a > Math.PI ? 1 : 0;
    const d = `M${c + r * Math.cos(a0)},${c + r * Math.sin(a0)} A${r},${r} 0 ${large} 1 ${c + r * Math.cos(a1 - 0.0001)},${c + r * Math.sin(a1 - 0.0001)}`;
    a0 = a1;
    return { d, i };
  });
  const shades = items.map((_, i) => 0.92 - (i / Math.max(1, items.length)) * 0.75);
  return (
    <div className="row gap16" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ position: 'relative', width: size, height: size }}>
        <svg width={size} height={size} role="img" aria-label="Breakdown">
          <circle cx={c} cy={c} r={r} fill="none" stroke="var(--glass-3)" strokeWidth={14} />
          {segs.map(({ d, i }) => (
            <path key={i} d={d} fill="none" strokeWidth={hover === i ? 17 : 14} stroke={`rgba(${shadeRgb()},${shades[i]})`} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
          ))}
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center', fontSize: 12, padding: 24 }}>
          {hover !== null ? (
            <div><div className="muted xs">{items[hover].label}</div><div className="num" style={{ fontWeight: 550 }}>{fmt(items[hover].value)}</div><div className="muted xs">{((items[hover].value / total) * 100).toFixed(1)}%</div></div>
          ) : center}
        </div>
      </div>
      <div className="col gap4 grow" style={{ minWidth: 160 }}>
        {items.map((it, i) => (
          <div key={it.label} className="row between small" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} style={{ opacity: hover === null || hover === i ? 1 : 0.5 }}>
            <span className="row gap4"><i style={{ width: 9, height: 9, borderRadius: 3, background: `rgba(${shadeRgb()},${shades[i]})`, display: 'inline-block' }} /> <span className="sub">{it.label}</span></span>
            <span className="num">{fmt(it.value)} <span className="muted xs">{((it.value / total) * 100).toFixed(0)}%</span></span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Spark({ values, height = 36, width = 120 }: { values: number[]; height?: number; width?: number }) {
  if (values.length < 2) return null;
  const mn = Math.min(...values), mx = Math.max(...values);
  const x = (i: number) => (i / (values.length - 1)) * width;
  const y = (v: number) => height - 2 - ((v - mn) / (mx - mn || 1)) * (height - 4);
  return (
    <svg width={width} height={height} aria-hidden>
      <path d={values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('')} fill="none" stroke="var(--c2)" strokeWidth={1.5} />
    </svg>
  );
}

export function HBars({ items, fmt, max }: { items: { label: string; value: number; sub?: string; marker?: number }[]; fmt: (v: number) => string; max?: number }) {
  const m = max ?? Math.max(1, ...items.map((x) => x.value), ...items.map((x) => x.marker ?? 0));
  return (
    <div className="col gap12">
      {items.map((it) => (
        <div key={it.label}>
          <div className="row between small"><span className="sub">{it.label}</span><span className="num">{fmt(it.value)}{it.sub && <span className="muted xs"> {it.sub}</span>}</span></div>
          <div className="bar mt8" style={{ height: 5 }}>
            <i style={{ width: `${Math.min(100, (it.value / m) * 100)}%` }} />
            {it.marker !== undefined && <span className="mark" style={{ left: `${Math.min(100, (it.marker / m) * 100)}%` }} />}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; kind: 'solid' | 'dash' | 'box' | 'faint'; shade?: number }[] }) {
  return (
    <div className="legend">
      {items.map((it) => (
        <span key={it.label}>
          <i className={it.kind === 'dash' || it.kind === 'faint' ? 'dash' : it.kind === 'box' ? 'box' : ''} style={it.kind === 'box' ? { background: `rgba(${shadeRgb()},${0.18 + (it.shade ?? 1) * 0.72})` } : undefined} />
          {it.label}
        </span>
      ))}
    </div>
  );
}
