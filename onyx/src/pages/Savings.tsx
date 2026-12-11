import React, { useState } from 'react';
import { Plus, ArrowDownToLine, ArrowUpFromLine, Pencil } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { Badge, Banner, Bar, Empty, Field, KV, Modal, MoneyInput, PageHead, Panel, Select, Seg, Text, useFm } from '../ui/kit';
import { accountOptions } from '../ui/forms';
import type { Fund, Goal } from '../domain/types';
import { makeFund, makeGoal } from '../domain/builders';
import { audit, moveFund, upsert } from '../domain/actions';
import { goalProgress } from '../domain/analytics';
import { fmtDate, fmtMonth } from '../domain/dates';
import { sum } from '../domain/money';

export default function Savings() {
  const { state, pic, today } = useApp();
  const fm = useFm();
  const [fund, setFund] = useState<Fund | 'new' | null>(null);
  const [goal, setGoal] = useState<Goal | 'new' | null>(null);
  const [move, setMove] = useState<{ f: Fund; dir: 1 | -1 } | null>(null);
  const bal = (f: Fund) => sum(f.moves.filter((m) => m.date <= today).map((m) => m.amount));
  const emergency = state.funds.find((f) => f.type === 'emergency');
  const em = pic.emergencyFund;
  const ess = pic.unavoidableMonthly;
  const target = pic.reserveTarget;
  return (
    <div className="col gap16">
      <PageHead title="Savings & Goals" sub="Earmarked funds reduce unrestricted cash without leaving your account. Goals track progress and the monthly amount needed."
        actions={<><button className="btn" onClick={() => setGoal('new')}><Plus /> Goal</button><button className="btn primary" onClick={() => setFund('new')}><Plus /> Savings fund</button></>} />
      <Panel hero title="Emergency reserve" hint={state.settings.reserve.method === 'fixed' ? `Target ${fm.whole(target)} (fixed)` : `Target ${state.settings.reserve.months} months of unavoidable costs`}>
        <div className="grid">
          <div className="s6 col gap12">
            <div className="row between"><span className="num" style={{ fontSize: 32, fontWeight: 560 }}>{fm.whole(em)}</span><span className="muted">of {fm.whole(target)}</span></div>
            <Bar value={target ? em / target : null} />
            <p className="small sub">{em >= target ? 'Target reached. Keep it separate from everyday spending.' : `${fm.whole(target - em)} to go.${emergency?.monthlyContribution ? ` At ${fm.whole(emergency.monthlyContribution)}/month: about ${Math.ceil((target - em) / emergency.monthlyContribution)} months.` : ''}`}</p>
            {!emergency && <Banner action={<button className="btn sm" onClick={() => setFund('new')}>Create</button>}>No emergency fund yet.</Banner>}
            {emergency && <div className="row gap8"><button className="btn sm" onClick={() => setMove({ f: emergency, dir: 1 })}><ArrowDownToLine /> Allocate</button><button className="btn sm" onClick={() => setMove({ f: emergency, dir: -1 })}><ArrowUpFromLine /> Withdraw</button></div>}
          </div>
          <div className="s6">
            <div className="xs muted" style={{ marginBottom: 8 }}>Benchmarks — unavoidable costs {fm.whole(ess)}/month</div>
            {[1, 3, 6].map((n) => (
              <div key={n} className="mt8">
                <div className="row between small"><span>{n} month{n > 1 ? 's' : ''}</span><span className="num">{fm.whole(ess * n)}</span></div>
                <div className="mt8"><Bar value={ess ? em / (ess * n) : null} /></div>
              </div>
            ))}
          </div>
        </div>
      </Panel>
      <div className="grid">
        {state.funds.filter((f) => f.type !== 'emergency').map((f) => {
          const b = bal(f);
          return (
            <Panel key={f.id} span={4} title={f.name} hint={`${f.type} · ${f.priority} priority`} action={<button className="btn ghost sm icon" onClick={() => setFund(f)} aria-label="Edit"><Pencil /></button>}>
              <div className="row between"><span className="num" style={{ fontSize: 22, fontWeight: 550 }}>{fm.whole(b)}</span><span className="muted small">{f.target ? `of ${fm.whole(f.target)}` : 'No target'}</span></div>
              {f.target && <div className="mt8"><Bar value={b / f.target} /></div>}
              <div className="xs muted mt8">{f.monthlyContribution ? `${fm.whole(f.monthlyContribution)}/month planned` : 'No monthly contribution'}{f.targetDate ? ` · by ${fmtDate(f.targetDate)}` : ''}</div>
              <div className="row gap8 mt12"><button className="btn sm" onClick={() => setMove({ f, dir: 1 })}>Allocate</button><button className="btn sm" onClick={() => setMove({ f, dir: -1 })}>Withdraw</button></div>
            </Panel>
          );
        })}
      </div>
      <Panel title="Goals" action={<button className="btn ghost sm" onClick={() => setGoal('new')}><Plus /> Add goal</button>}>
        {!state.goals.length ? <Empty title="No goals yet">Set goals such as becoming debt-free, a travel fund or a deposit. Link a goal to a savings fund to track it automatically.</Empty> : (
          <div className="grid">
            {state.goals.map((g) => {
              const p = goalProgress(state, g, today);
              return (
                <div key={g.id} className="panel flat s6 clickable" onClick={() => setGoal(g)}>
                  <div className="row between"><b style={{ fontWeight: 550 }}>{g.name}</b>{g.status !== 'active' ? <Badge tone="pos">{g.status}</Badge> : p.onTrack === null ? <Badge>No deadline</Badge> : <Badge tone={p.onTrack ? 'pos' : 'warn'} dot>{p.onTrack ? 'On track' : 'Behind'}</Badge>}</div>
                  <div className="row between mt8 small"><span className="num">{fm.whole(p.current)}</span><span className="muted">{g.target ? `of ${fm.whole(g.target)}` : 'No target amount'}</span></div>
                  <div className="mt8"><Bar value={p.progress} /></div>
                  <div className="mt12"><KV items={[
                    ['Monthly contribution', fm.whole(g.monthlyContribution)],
                    ...(p.required !== null ? [['Needed per month', fm.whole(p.required)] as [string, string]] : []),
                    ['Projected completion', p.projectedDate ? fmtMonth(p.projectedDate, true) : 'Set a contribution'],
                    ...(g.targetDate ? [['Target date', fmtDate(g.targetDate)] as [string, string]] : []),
                  ]} /></div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>
      {fund && <FundForm initial={fund === 'new' ? undefined : fund} onClose={() => setFund(null)} />}
      {goal && <GoalForm initial={goal === 'new' ? undefined : goal} onClose={() => setGoal(null)} />}
      {move && <MoveForm f={move.f} dir={move.dir} onClose={() => setMove(null)} />}
    </div>
  );
}

function FundForm({ initial, onClose }: { initial?: Fund; onClose: () => void }) {
  const { state, dispatch } = useApp();
  const [f, setF] = useState<Fund>(() => initial ?? makeFund({ name: '', type: state.funds.some((x) => x.type === 'emergency') ? 'general' : 'emergency' }));
  const set = (p: Partial<Fund>) => setF((x) => ({ ...x, ...p }));
  return (
    <Modal title={initial ? `Edit ${initial.name}` : 'New savings fund'} sub="A fund earmarks money inside your accounts. Allocating to it reduces unrestricted cash, not total cash." onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.name.trim()} onClick={() => dispatch((s) => audit(upsert(s, 'funds', f), 'save', 'fund', f.id, f.name), 'Fund saved') && onClose()}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name"><Text value={f.name} onChange={(v) => set({ name: v })} autoFocus /></Field>
        <Field label="Purpose"><Select value={f.type} onChange={(v) => set({ type: v })} options={(['emergency', 'medical', 'veterinary', 'travel', 'education', 'tax', 'vehicle', 'housing', 'purchase', 'general'] as Fund['type'][]).map((t) => [t, t[0].toUpperCase() + t.slice(1)])} /></Field>
        <Field label="Target"><MoneyInput value={f.target} onChange={(v) => set({ target: v })} allowNull /></Field>
        <Field label="Target date"><Text type="date" value={f.targetDate ?? ''} onChange={(v) => set({ targetDate: v || null })} /></Field>
        <Field label="Planned monthly contribution" help="Included in the forecast as earmarking (cash stays in your account)."><MoneyInput value={f.monthlyContribution} onChange={(v) => set({ monthlyContribution: v ?? 0 })} /></Field>
        <Field label="Priority"><Seg value={f.priority} onChange={(v) => set({ priority: v })} options={[['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]} /></Field>
        <Field label="Held in" full><Select value={f.accountId ?? ''} onChange={(v) => set({ accountId: v || null })} options={accountOptions(state, (a) => a.type !== 'credit_card')} placeholder="Any account" /></Field>
      </div>
    </Modal>
  );
}

function GoalForm({ initial, onClose }: { initial?: Goal; onClose: () => void }) {
  const { state, dispatch } = useApp();
  const [g, setG] = useState<Goal>(() => initial ?? makeGoal({ name: '' }));
  const set = (p: Partial<Goal>) => setG((x) => ({ ...x, ...p }));
  return (
    <Modal title={initial ? `Edit ${initial.name}` : 'New goal'} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!g.name.trim()} onClick={() => dispatch((s) => audit(upsert(s, 'goals', g), 'save', 'goal', g.id, g.name), 'Goal saved') && onClose()}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name"><Text value={g.name} onChange={(v) => set({ name: v })} autoFocus /></Field>
        <Field label="Kind"><Select value={g.category} onChange={(v) => set({ category: v })} options={(['debt_free', 'emergency', 'education', 'travel', 'vehicle', 'property', 'retirement', 'purchase', 'custom'] as Goal['category'][]).map((c) => [c, c.replace('_', ' ')])} /></Field>
        <Field label="Target amount"><MoneyInput value={g.target} onChange={(v) => set({ target: v })} allowNull /></Field>
        <Field label="Target date"><Text type="date" value={g.targetDate ?? ''} onChange={(v) => set({ targetDate: v || null })} /></Field>
        <Field label="Monthly contribution"><MoneyInput value={g.monthlyContribution} onChange={(v) => set({ monthlyContribution: v ?? 0 })} /></Field>
        <Field label="Track with fund"><Select value={g.fundId ?? ''} onChange={(v) => set({ fundId: v || null })} options={state.funds.map((f) => [f.id, f.name])} placeholder="Enter progress manually" /></Field>
        {!g.fundId && <Field label="Current progress"><MoneyInput value={g.manualCurrent} onChange={(v) => set({ manualCurrent: v ?? 0 })} /></Field>}
        <Field label="Priority"><Seg value={g.priority} onChange={(v) => set({ priority: v })} options={[['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]} /></Field>
        <Field label="Status"><Seg value={g.status} onChange={(v) => set({ status: v })} options={[['active', 'Active'], ['paused', 'Paused'], ['achieved', 'Achieved']]} /></Field>
      </div>
    </Modal>
  );
}

function MoveForm({ f, dir, onClose }: { f: Fund; dir: 1 | -1; onClose: () => void }) {
  const { dispatch, today, pic } = useApp();
  const fm = useFm();
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const over = dir === 1 && amount !== null && amount > pic.unrestricted;
  return (
    <Modal title={`${dir === 1 ? 'Allocate to' : 'Withdraw from'} ${f.name}`} sub={dir === 1 ? `Unrestricted cash now: ${fm(pic.unrestricted)}` : undefined} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!amount} onClick={() => dispatch((s) => moveFund(s, f.id, dir * amount!, date, note), dir === 1 ? 'Allocated' : 'Withdrawn') && onClose()}>Save</button></>}>
      <div className="form-grid">
        <Field label="Amount"><MoneyInput value={amount} onChange={setAmount} allowNull autoFocus /></Field>
        <Field label="Date"><Text type="date" value={date} onChange={setDate} /></Field>
        <Field label="Note" full><Text value={note} onChange={setNote} /></Field>
      </div>
      {over && <div className="mt12"><Banner tone="warn">This is more than your unrestricted cash. Earmarking it leaves less available for bills.</Banner></div>}
    </Modal>
  );
}
