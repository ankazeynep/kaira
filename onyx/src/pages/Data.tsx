import React, { useEffect, useState } from 'react';
import { Archive, Download, FileUp, History, KeyRound, RotateCcw, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { Badge, Banner, Check, Field, KV, Modal, PageHead, Panel, Text, useConfirm } from '../ui/kit';
import { emptyState, migrate, nowIso, uid } from '../domain/defaults';
import { upsert } from '../domain/actions';
import { fmtDate } from '../domain/dates';
import { saveFile } from '../store/runtime';
import { toCsv } from '../ui/csv';
import type { FinanceState } from '../domain/types';

// ───────────── Encryption (WebCrypto: PBKDF2-SHA256 → AES-GCM-256). The passphrase is never stored. ─────────────
const ITER = 250_000;
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function keyFrom(pass: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encryptJson(json: string, pass: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pass, salt), new TextEncoder().encode(json)));
  let bin = '';
  for (let i = 0; i < ct.length; i += 0x8000) bin += String.fromCharCode(...ct.subarray(i, i + 0x8000));
  return JSON.stringify({ format: 'onyx-encrypted', v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt), iv: b64(iv), data: btoa(bin) });
}
export async function decryptJson(env: { salt: string; iv: string; data: string; iter?: number }, pass: string) {
  const salt = unb64(env.salt);
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: env.iter ?? ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(env.iv) }, key, unb64(env.data));
  return new TextDecoder().decode(pt);
}

function summary(s: FinanceState): [string, React.ReactNode][] {
  return [
    ['Dataset', s.dataset === 'private' ? 'Private' : 'Demo'], ['Schema version', String(s.schemaVersion)],
    ['Accounts', String(s.accounts.length)], ['Transactions', String(s.transactions.length)], ['Income sources', String(s.incomeSources.length)],
    ['Recurring & planned', `${s.recurring.length} · ${s.planned.length}`], ['Loans', String(s.loans.length)], ['Goals & funds', `${s.goals.length} · ${s.funds.length}`],
    ['Closed months', String(s.monthCloses.length)], ['Saved simulations', String(s.simulations.length)],
  ];
}

export default function Data() {
  const { state, mode, dispatch, notify, replace, store, resetDemo, status } = useApp();
  const [confirmEl, ask] = useConfirm();
  const [encOpen, setEncOpen] = useState(false);
  const [importing, setImporting] = useState<{ raw: string; name: string } | null>(null);
  const [points, setPoints] = useState<{ id: string; createdAt: string; label: string; size: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const isPrivate = mode === 'private';

  const loadPoints = async () => { if (store && isPrivate) try { setPoints(await store.listRestorePoints()); } catch { setPoints([]); } };
  useEffect(() => { loadPoints(); /* eslint-disable-next-line */ }, [store, isPrivate]);

  const stamp = new Date().toISOString().slice(0, 10);
  const markBackup = () => dispatch((s) => ({ ...s, meta: { ...s.meta, lastBackupAt: nowIso() } }));
  const report = (r: string, what: string) => notify(r === 'saved' ? `${what} saved` : r === 'declined' ? 'Download cancelled' : r === 'unavailable' ? 'Downloads are not available in this view' : 'The file could not be saved', r === 'saved' ? 'pos' : 'neg');

  const exportJson = async () => {
    const r = await saveFile(`onyx-${state.dataset}-backup-${stamp}.json`, JSON.stringify({ format: 'onyx-backup', exportedAt: nowIso(), state }, null, 1));
    if (r === 'saved') markBackup();
    report(r, 'Backup');
  };
  const exportCsv = async () => {
    const acc = new Map(state.accounts.map((a) => [a.id, a.name]));
    const cat = new Map(state.categories.map((c) => [c.id, c.name]));
    const rows = [['Date', 'Kind', 'Description', 'Amount', 'Currency', 'Account', 'To account', 'Category', 'Status', 'Tags', 'Notes'],
      ...state.transactions.map((t) => [t.date, t.kind, t.description, t.amount / 100, t.currency, acc.get(t.accountId) ?? '', t.toAccountId ? acc.get(t.toAccountId) ?? '' : '', t.categoryId ? cat.get(t.categoryId) ?? '' : '', t.status, (t.tags ?? []).join(' '), t.notes ?? ''])];
    report(await saveFile(`onyx-transactions-${stamp}.csv`, toCsv(rows)), 'CSV');
  };
  const pickFile = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      if (f.size > 20 * 1024 * 1024) return notify('That file is too large to be a backup', 'neg');
      setImporting({ raw: await f.text(), name: f.name });
    };
    inp.click();
  };
  const restorePoint = (id: string, label: string) => ask({
    title: 'Restore this point?', body: <>Your current data will be replaced by “{label}”. A restore point of the current state is created first, so this can be reversed.</>, confirmLabel: 'Restore',
    onConfirm: async () => {
      setBusy(true);
      try {
        const s = await store!.readRestorePoint(id);
        if (!s) throw new Error('Restore point is incomplete');
        await replace(s, `Restore ${label}`);
        notify('Restored', 'pos');
        loadPoints();
      } catch (e: any) { notify(e?.message ?? 'Restore failed', 'neg'); } finally { setBusy(false); }
    },
  });

  return (
    <div className="col gap16">
      <PageHead title="Data & Backups" sub="Export, import, restore points and data controls." />
      {!isPrivate && <Banner icon={<ShieldCheck />}>You are in Portfolio Demo Mode. Everything here acts on fictional demo data stored only in this browser. Demo mode has no route to private records.</Banner>}
      <div className="grid">
        <Panel span={6} title="Storage" hint={isPrivate ? 'Private, per-user storage tied to your signed-in account' : 'Demo data lives in this browser only'}>
          <KV items={[
            ['Mode', isPrivate ? <Badge tone="solid">Private</Badge> : <Badge>Demo</Badge>],
            ['Save status', status],
            ['Last backup file', state.meta.lastBackupAt ? fmtDate(state.meta.lastBackupAt.slice(0, 10)) : 'Never'],
            ...summary(state),
          ]} />
        </Panel>
        <Panel span={6} title="Export">
          <div className="col gap12">
            <button className="btn" onClick={exportJson}><Download /> Full backup (JSON)</button>
            <button className="btn" onClick={() => setEncOpen(true)}><KeyRound /> Encrypted backup</button>
            <button className="btn" onClick={exportCsv}><Download /> Transactions (CSV)</button>
            <p className="xs muted">A JSON backup contains every record, setting, schedule, simulation and history entry. Keep unencrypted backups somewhere private.</p>
          </div>
        </Panel>
        <Panel span={6} title="Import & restore from file">
          <div className="col gap12">
            <button className="btn" onClick={pickFile}><Upload /> Choose a backup file…</button>
            <p className="xs muted">You see a preview before anything changes. Importing replaces the current {isPrivate ? 'private' : 'demo'} data; a restore point is created first. For bank CSV files use Transactions → Import.</p>
          </div>
        </Panel>
        {isPrivate && (
          <Panel span={6} title="Restore points" hint="Kept in your private storage; the 6 most recent are retained" action={<button className="btn sm" disabled={busy || !store} onClick={async () => { setBusy(true); try { await store!.createRestorePoint(state, 'Manual restore point'); notify('Restore point created', 'pos'); await loadPoints(); } catch { notify('Could not create a restore point', 'neg'); } finally { setBusy(false); } }}><Archive /> Create</button>}>
            {points === null ? <p className="muted small">Loading…</p> : points.length === 0 ? <p className="muted small">No restore points yet. One is created automatically before every import, restore and reset.</p> : (
              <div className="list">
                {points.map((p) => (
                  <div className="li" key={p.id}>
                    <div className="main"><div className="t1">{p.label}</div><div className="t2">{fmtDate(p.createdAt.slice(0, 10))} {p.createdAt.slice(11, 16)} · {(p.size / 1024).toFixed(0)} KB</div></div>
                    <button className="btn sm" disabled={busy} onClick={() => restorePoint(p.id, p.label)}><History /> Restore</button>
                    <button className="btn sm ghost" aria-label="Delete restore point" disabled={busy} onClick={() => ask({ title: 'Delete this restore point?', body: 'This cannot be undone.', danger: true, confirmLabel: 'Delete', onConfirm: async () => { await store!.deleteRestorePoint(p.id); loadPoints(); } })}><Trash2 /></button>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        )}
        <OpenQuestions />
        <Panel span={12} title="Danger zone">
          <div className="row wrap gap8">
            {!isPrivate && <button className="btn" onClick={() => ask({ title: 'Reset demo data?', body: 'All demo changes are discarded and the fictional sample data is rebuilt.', confirmLabel: 'Reset demo', onConfirm: resetDemo })}><RotateCcw /> Reset demo data</button>}
            {isPrivate && <DeleteAll />}
            {!isPrivate && <button className="btn danger" onClick={() => ask({ title: 'Clear demo data?', body: 'Start the demo with an empty workspace. You can reset it to sample data at any time.', danger: true, confirmLabel: 'Clear', onConfirm: () => replace(emptyState('demo'), 'Clear demo') })}><Trash2 /> Clear demo data</button>}
          </div>
        </Panel>
      </div>
      {encOpen && <EncryptDialog onClose={() => setEncOpen(false)} onDone={markBackup} />}
      {importing && <ImportDialog file={importing} onClose={() => setImporting(null)} onDone={loadPoints} />}
      {confirmEl}
    </div>
  );
}

function DeleteAll() {
  const { replace, store, notify } = useApp();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [points, setPoints] = useState(true);
  return (
    <>
      <button className="btn danger" onClick={() => setOpen(true)}><Trash2 /> Delete all private data</button>
      {open && (
        <Modal title="Delete all private data?" sub="Every account, transaction, schedule, plan and history entry is removed from private storage." onClose={() => setOpen(false)}
          foot={<><button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button><button className="btn danger" disabled={typed !== 'DELETE'} onClick={async () => {
            try {
              await replace(emptyState('private'), 'Delete all data');
              if (points && store) for (const p of await store.listRestorePoints()) await store.deleteRestorePoint(p.id);
              notify('All private data deleted', 'pos');
              setOpen(false);
            } catch (e: any) { notify(e?.message ?? 'Delete failed', 'neg'); }
          }}>Delete everything</button></>}>
          <div className="col gap12">
            <Banner tone="neg">Download a backup first if you may want this data again.</Banner>
            <Check checked={points} onChange={setPoints} label="Also delete all restore points (otherwise the data can still be restored from them)" />
            <Field label={<>Type <b>DELETE</b> to confirm</>}><Text value={typed} onChange={setTyped} autoFocus /></Field>
          </div>
        </Modal>
      )}
    </>
  );
}

function EncryptDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { state, notify } = useApp();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = a.length >= 10 && a === b;
  return (
    <Modal title="Encrypted backup" sub="AES-256-GCM with a key derived from your passphrase (PBKDF2, 250,000 rounds). The passphrase is never saved — if you lose it, the file cannot be opened." onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok || busy} onClick={async () => {
        setBusy(true);
        try {
          const env = await encryptJson(JSON.stringify({ format: 'onyx-backup', exportedAt: nowIso(), state }), a);
          const r = await saveFile(`onyx-${state.dataset}-backup-${new Date().toISOString().slice(0, 10)}.onyx.json`, env);
          if (r === 'saved') { onDone(); notify('Encrypted backup saved', 'pos'); onClose(); } else notify(r === 'declined' ? 'Download cancelled' : 'Downloads are not available in this view', 'neg');
        } catch { notify('Encryption failed in this browser', 'neg'); } finally { setBusy(false); }
      }}>Encrypt & save</button></>}>
      <div className="form">
        <Field label="Passphrase" help="At least 10 characters" full><Text type="password" value={a} onChange={setA} autoFocus /></Field>
        <Field label="Repeat passphrase" error={b && a !== b ? 'Does not match' : null} full><Text type="password" value={b} onChange={setB} /></Field>
      </div>
    </Modal>
  );
}

function ImportDialog({ file, onClose, onDone }: { file: { raw: string; name: string }; onClose: () => void; onDone: () => void }) {
  const { replace, notify, mode } = useApp();
  const [pass, setPass] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [parsed, setParsed] = useState<FinanceState | null>(null);
  const [encrypted, setEncrypted] = useState(false);
  const [busy, setBusy] = useState(false);
  const accept = (obj: any) => {
    const st = obj?.format === 'onyx-backup' ? obj.state : obj;
    if (!st || typeof st !== 'object' || !Array.isArray(st.accounts) || !Array.isArray(st.transactions) || !st.settings) throw new Error('This file is not a recognised backup.');
    setParsed(migrate(st));
  };
  useEffect(() => {
    try {
      const obj = JSON.parse(file.raw);
      if (obj?.format === 'onyx-encrypted') setEncrypted(true);
      else accept(obj);
    } catch (e: any) { setErr(e?.message?.includes('JSON') ? 'The file is not valid JSON.' : e?.message ?? 'Unreadable file'); }
    // eslint-disable-next-line
  }, [file]);
  const unlock = async () => {
    setBusy(true);
    try { accept(JSON.parse(await decryptJson(JSON.parse(file.raw), pass))); setErr(null); } catch { setErr('Wrong passphrase, or the file is damaged.'); } finally { setBusy(false); }
  };
  const cross = parsed && parsed.dataset !== (mode === 'private' ? 'private' : 'demo');
  return (
    <Modal title="Import backup" sub={file.name} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button>{parsed && <button className="btn primary" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await replace(parsed, `Import ${file.name}`); notify('Backup imported', 'pos'); onDone(); onClose(); } catch (e: any) { notify(e?.message ?? 'Import failed', 'neg'); } finally { setBusy(false); }
      }}><FileUp /> Replace current data</button>}</>}>
      <div className="col gap12">
        {err && <Banner tone="neg">{err}</Banner>}
        {encrypted && !parsed && (
          <div className="row gap8"><div className="grow"><Text type="password" value={pass} onChange={setPass} placeholder="Passphrase" autoFocus /></div><button className="btn" disabled={!pass || busy} onClick={unlock}>Unlock</button></div>
        )}
        {parsed && (
          <>
            {cross && <Banner tone="warn">This backup was made from {parsed.dataset} data. Importing it here stores it as {mode === 'private' ? 'private' : 'demo'} data.</Banner>}
            <KV items={summary(parsed)} />
            <p className="xs muted">Older backups are upgraded to the current format automatically. A restore point of your current data is created before replacing it.</p>
          </>
        )}
      </div>
    </Modal>
  );
}

function OpenQuestions() {
  const { state, dispatch } = useApp();
  const [label, setLabel] = useState('');
  const open = state.openQuestions.filter((q) => !q.resolved);
  const done = state.openQuestions.filter((q) => q.resolved);
  return (
    <Panel span={12} title="Missing information" hint="Details the app still needs; projections that depend on them are labelled as estimates">
      {state.openQuestions.length === 0 && <p className="muted small">Nothing outstanding.</p>}
      <div className="list">
        {open.map((q) => (
          <div key={q.id} className="li"><div className="main"><div className="t1">{q.label}</div><div className="t2">{q.area}</div></div>
            <button className="btn sm" onClick={() => dispatch((s) => upsert(s, 'openQuestions', { ...q, resolved: true, resolvedAt: nowIso() }), 'Marked as provided')}>Provided</button></div>
        ))}
      </div>
      {done.length > 0 && <details className="mt12"><summary className="small muted">{done.length} resolved</summary><div className="list">{done.map((q) => (
        <div key={q.id} className="li"><div className="main"><div className="t1 muted">{q.label}</div></div><button className="btn sm ghost" onClick={() => dispatch((s) => upsert(s, 'openQuestions', { ...q, resolved: false, resolvedAt: null }))}>Reopen</button></div>
      ))}</div></details>}
      <div className="row gap8 mt12"><div className="grow"><Text value={label} onChange={setLabel} placeholder="Add a missing detail to track…" /></div>
        <button className="btn" disabled={!label.trim()} onClick={() => { dispatch((s) => upsert(s, 'openQuestions', { id: uid('q'), label: label.trim(), area: 'General', resolved: false, resolvedAt: null })); setLabel(''); }}>Add</button></div>
    </Panel>
  );
}
