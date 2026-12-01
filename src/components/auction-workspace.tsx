'use client';

import React, { useEffect, useId, useRef, useState, type ReactNode, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LoaderCircle, X, ArrowDownRight, ArrowRight, Check, Clock3, Gavel, Plus, Timer } from 'lucide-react';
import { api, ApiError } from './api';
import { triggerLabels, type Rfq, type Detail, type Trigger, type Status, type Bid } from './types';

const decimalSeparator = new Intl.NumberFormat().formatToParts(1.1).find(part => part.type === 'decimal')?.value ?? '.';
const money = (value: string | null | undefined) => {
  if (value == null) return 'N/A';
  const [whole, fraction = ''] = value.split('.');
  return `${BigInt(whole).toLocaleString()}${decimalSeparator}${fraction.padEnd(2, '0').slice(0, 2)}`;
};
const sumCharges = (charges: string[]) => {
  const cents = charges.reduce((sum, value) => {
    if (!/^\d+(\.\d{0,2})?$/.test(value)) return sum;
    const [whole, fraction = ''] = value.split('.');
    return sum + BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  }, 0n);
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
};
const dateTime = (value: string) => new Date(value).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const dateOnly = (value: string) => new Date(value.slice(0, 10) + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

function useLive<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [refreshKey, refresh] = useState(0);
  const [offset, setOffset] = useState(0);
  useEffect(() => { setData(undefined); setError(''); }, [path]);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const result = await api<T & { serverTime: string }>(path, undefined, controller.signal);
        if (!controller.signal.aborted) { setData(result); setOffset(new Date(result.serverTime).getTime() - Date.now()); setError(''); }
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Could not load auction data'); }
      finally { if (!controller.signal.aborted) timer = setTimeout(load, 2000); }
    }
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [path, refreshKey]);
  return { data, error, offset, refresh: () => refresh(x => x + 1) };
}
function useNow(offset = 0) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  return now + offset;
}
function currentStatus(rfq: Rfq, now: number): Status {
  if (now < new Date(rfq.currentCloseAt).getTime()) return 'Active';
  return rfq.currentCloseAt === rfq.forcedCloseAt ? 'Force Closed' : 'Closed';
}
function Badge({ status }: { status: Status }) { return <span className={`badge ${status === 'Active' ? 'active' : status === 'Force Closed' ? 'forced' : ''}`}><span />{status}</span>; }
function Alert({ children }: { children: ReactNode }) { return <div className="alert" role="alert">{children}</div>; }
function Field({ label, error, hint, children }: { label: string; error?: string[]; hint?: string; children: ReactNode }) {
  const id = useId();
  const control = React.isValidElement<React.InputHTMLAttributes<HTMLInputElement>>(children)
    ? React.cloneElement(children, {
      id, 'aria-labelledby': `${id}-label`,
      'aria-describedby': error || hint ? `${id}-help` : undefined,
      'aria-invalid': error ? true : undefined,
    }) : children;
  return <div className={`field ${error ? 'invalid' : ''}`}>
    <label id={`${id}-label`} htmlFor={id}>{label}</label>{control}
    {error ? <small id={`${id}-help`} role="alert">{error.join('. ')}</small>
      : hint && <small id={`${id}-help`} className="hint">{hint}</small>}
  </div>;
}
function PageHeader({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <header className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</header>;
}

function AuctionSkeleton({ detail = false }: { detail?: boolean }) {
  return <div className="loading-layout" role="status">
    <span className="sr-only">{detail ? 'Loading auction…' : 'Loading auctions…'}</span>
    <div aria-hidden="true">
      {detail && <div className="loading-heading"><span className="skeleton short"/><span className="skeleton heading"/><span className="skeleton medium"/></div>}
      <div className="loading-metrics">{[0, 1, 2].map(item => <div key={item}><span className="skeleton medium"/><span className="skeleton figure"/></div>)}</div>
      <div className="panel loading-table">
        <div className="loading-tabs"><span className="skeleton medium"/><span className="skeleton short"/></div>
        {[0, 1, 2, 3].map(row => <div className="loading-row" key={row}>{[0, 1, 2, 3, 4].map(cell => <span className="skeleton" key={cell}/>)}</div>)}
      </div>
    </div>
  </div>;
}

function NavigationLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname();
  const active = href === '/' ? pathname === '/' || (pathname.startsWith('/rfqs/') && pathname !== '/rfqs/new') : pathname === href;
  return <Link href={href} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}>{children}</Link>;
}

export function Shell({ children }: { children: ReactNode }) {
  return <div className="app">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <aside className="sidebar">
      <Link href="/" className="brand" aria-label="RFQ home">RFQ<span className="brand-period">/</span></Link>
      <div className="workspace-label">Procurement</div>
      <nav aria-label="Main navigation">
        <NavigationLink href="/"><Gavel size={18} /> Auctions</NavigationLink>
        <NavigationLink href="/rfqs/new"><Plus size={18} /> Create RFQ</NavigationLink>
      </nav>
      <div className="sidebar-note"><strong>British Auction</strong><p>Open quotes with automatic extensions and a fixed final deadline</p></div>
      <div className="sidebar-bottom"><span>RFQ auction system</span></div>
    </aside>
    <div className="main-shell">
      <div className="topbar"><span>Procurement <span className="separator">/</span> <strong>British Auctions</strong></span><span className="topbar-note">Supplier bidding</span></div>
      <main id="main-content">{children}</main>
      <footer><span>RFQ / British Auctions</span><span>All times shown in your local timezone</span></footer>
    </div>
  </div>;
}

export function Listing() {
  const { data, error, offset, refresh } = useLive<{ auctions: Rfq[]; serverTime: string }>('/rfqs');
  const now = useNow(offset);
  const [filter, setFilter] = useState('All auctions');
  const auctions = data?.auctions ?? [];
  const active = auctions.filter(r => currentStatus(r, now) === 'Active').length;
  const filtered = auctions.filter(r => filter === 'All auctions' || (filter === 'Active' ? currentStatus(r, now) === 'Active' : currentStatus(r, now) !== 'Active'));
  return <><PageHeader eyebrow="RFQ workspace" title="British Auctions" description="Compare supplier quotes and follow auction deadlines" action={<Link className="button primary" href="/rfqs/new"><Plus size={17}/> Create RFQ</Link>}/>
    {!data && !error ? <AuctionSkeleton/> : <><div className="stats"><div className="stat"><span>Total auctions</span><strong>{data ? String(auctions.length) : 'N/A'}</strong><small>British Auctions</small></div><div className="stat"><span>Active auctions</span><strong>{data ? String(active) : 'N/A'}</strong><small>Open or scheduled for bidding</small></div><div className="stat"><span>Supplier bids</span><strong>{data ? String(auctions.reduce((n, r) => n + r.bidCount, 0)) : 'N/A'}</strong><small>Quotes received</small></div></div>
    <section className="panel"><div className="panel-toolbar"><div className="tabs">{['All auctions', 'Active', 'Closed'].map(tab => <button key={tab} onClick={() => setFilter(tab)} aria-pressed={filter === tab} className={filter === tab ? 'selected' : ''}>{tab}{tab === 'All auctions' && <span>{auctions.length}</span>}</button>)}</div><span className="live-label"><i className="live-dot"/> Refreshes every 2 seconds</span></div>{error && <Alert>{error} <button className="retry" onClick={refresh}>Try again</button></Alert>}
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable auction listing"><table aria-label="British Auctions"><thead><tr><th>RFQ / reference</th><th>Current lowest bid</th><th>Bid close time</th><th>Forced close time</th><th>Status</th><th><span className="sr-only">Open auction</span></th></tr></thead><tbody>{filtered.map(r => <tr key={r.id}><td><Link className="rfq-link" href={`/rfqs/${r.id}`}>{r.name}</Link><small className="reference">{r.referenceId}</small></td><td className="price">{money(r.lowestBid)}<small className="reference">{r.bidCount} bid{r.bidCount === 1 ? '' : 's'}</small></td><td>{dateTime(r.currentCloseAt)}<small className="reference">{now < new Date(r.bidStartAt).getTime() ? `Starts ${dateTime(r.bidStartAt)}` : 'Local time'}</small></td><td>{dateTime(r.forcedCloseAt)}<small className="reference">Hard deadline</small></td><td><Badge status={currentStatus(r, now)}/></td><td><Link className="icon-link" aria-label={`Open ${r.name}`} href={`/rfqs/${r.id}`}>View</Link></td></tr>)}</tbody></table></div>
      {data && filtered.length === 0 && <div className="empty"><h3>{auctions.length ? 'No auctions in this view' : 'No auctions yet'}</h3><p>{auctions.length ? 'Choose another tab to see your auctions.' : 'Create an RFQ with a bidding window and a forced close time'}</p>{!auctions.length && <Link className="button primary" href="/rfqs/new"><Plus size={16}/> Create your first RFQ</Link>}</div>}
      <div className="table-footer"><span>{data ? filtered.length : 'N/A'} auction{filtered.length === 1 ? '' : 's'}</span><span><Clock3 size={13}/> All times in your local timezone</span></div>
    </section></>}<div className="explainer"><span className="explainer-icon"><Timer size={23}/></span><div><strong>How auction extensions work</strong><p>Qualifying bids near closing extend the auction automatically — always within the forced close time.</p></div><span className="explainer-tag">British Auction</span></div></>;
}

export function CreateRfq() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [values, setValues] = useState<Record<string, FormDataEntryValue> | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setFields({});
    setValues(Object.fromEntries(new FormData(event.currentTarget)));
    dialog.current?.showModal();
  }
  async function submit() {
    if (!values || busy) return;
    setBusy(true); setError('');
    try {
      const result = await api<Rfq>('/rfqs', { ...values,
        bidStartAt: new Date(String(values.bidStartAt)).toISOString(), bidCloseAt: new Date(String(values.bidCloseAt)).toISOString(), forcedCloseAt: new Date(String(values.forcedCloseAt)).toISOString(),
        triggerWindowMinutes: Number(values.triggerWindowMinutes), extensionMinutes: Number(values.extensionMinutes),
      });
      router.push(`/rfqs/${result.id}`);
    } catch (e) { dialog.current?.close(); setError(e instanceof Error ? e.message : 'Unable to create RFQ'); if (e instanceof ApiError) setFields(e.fields); }
    finally { setBusy(false); }
  }
  return <><Link className="back-link" href="/"> All auctions</Link><PageHeader eyebrow="New request" title="Create an RFQ" description="Set the request details, bidding times, and extension rules"/>
    <form onSubmit={review} className="creation-layout"><div className="form-main"><section className="panel form-section"><h2>RFQ details</h2><p>Use a unique reference to identify this request</p><div className="form-grid"><Field label="RFQ name" error={fields.name}><input name="name" required maxLength={200} placeholder="e.g. Ocean freight · Mumbai to Dubai"/></Field><Field label="Reference ID" error={fields.referenceId}><input name="referenceId" required maxLength={80} placeholder="e.g. RFQ-2026-001"/></Field><Field label="Pickup / service date" error={fields.serviceDate}><input type="date" name="serviceDate" required/></Field></div></section>
    <section className="panel form-section"><h2>Auction timeline</h2><p>Dates and times are entered in your local timezone.</p><div className="form-grid"><Field label="Bid start date & time" error={fields.bidStartAt}><input type="datetime-local" name="bidStartAt" required/></Field><Field label="Bid close date & time" error={fields.bidCloseAt}><input type="datetime-local" name="bidCloseAt" required/></Field><Field label="Forced bid close date & time" error={fields.forcedCloseAt} hint="Must be later than the bid close time."><input type="datetime-local" name="forcedCloseAt" required/></Field></div></section>
    <section className="panel form-section"><div className="section-title"><h2>British Auction rules</h2><span className="enabled"><Check size={13}/> Enabled</span></div><p>Select the activity that extends the current close time</p><div className="form-grid"><Field label="Trigger window · X minutes" error={fields.triggerWindowMinutes}><input type="number" name="triggerWindowMinutes" min="1" max="525600" step="1" defaultValue="10" required/></Field><Field label="Extension duration · Y minutes" error={fields.extensionMinutes}><input type="number" name="extensionMinutes" min="1" max="525600" step="1" defaultValue="5" required/></Field></div><Field label="Extension trigger" error={fields.triggerType}><select name="triggerType">{Object.entries(triggerLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></Field></section>
    {error && <Alert>{error}</Alert>}<div className="form-actions"><Link className="button secondary" href="/">Cancel</Link><button className="button primary" disabled={busy}>{busy ? 'Creating…' : 'Create RFQ'}</button></div></div><aside className="guidance"><h3>The forced close is final</h3><p>During the last X minutes, your selected trigger adds Y minutes to the current close time.</p><div className="rule-line"/><p>Extensions can repeat. Bidding always ends by the <strong>forced close time.</strong></p><small>Suppliers can keep improving their quotes while bidding is open.</small></aside></form><dialog ref={dialog} className="confirm-dialog" aria-labelledby="rfq-confirm-title" onCancel={event => { if (busy) event.preventDefault(); }}><h2 id="rfq-confirm-title">Review your RFQ</h2><p>Check the reference and auction deadlines before creating the RFQ.</p><dl><div><dt>RFQ name</dt><dd>{String(values?.name ?? 'N/A')}</dd></div><div><dt>Reference ID</dt><dd>{String(values?.referenceId ?? 'N/A')}</dd></div><div><dt>Bid close</dt><dd>{values?.bidCloseAt ? dateTime(String(values.bidCloseAt)) : 'N/A'}</dd></div><div><dt>Forced close</dt><dd>{values?.forcedCloseAt ? dateTime(String(values.forcedCloseAt)) : 'N/A'}</dd></div></dl><div className="dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button><button type="button" className="button primary" disabled={busy} onClick={submit}>{busy ? 'Creating…' : 'Confirm creation'}</button></div></dialog></>;
}

function QuoteTable({ bids, history = false }: { bids: Bid[]; history?: boolean }) {
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={history ? 'Scrollable bid history' : 'Scrollable supplier rankings'}><table aria-label={history ? 'Bid history' : 'Supplier rankings'}><thead><tr>{!history && <th>Rank</th>}<th>Carrier</th><th>Freight</th><th>Origin</th><th>Destination</th><th>Total</th><th>Transit</th><th>Valid until</th>{history && <th>Submitted</th>}</tr></thead><tbody>{bids.map(b => <tr key={b.id}>{!history && <td><span className={`rank ${b.rank === 1 ? 'leader' : ''}`}>L{b.rank}</span></td>}<td className="carrier">{b.supplier.carrierName}</td><td>{money(b.freightCharges)}</td><td>{money(b.originCharges)}</td><td>{money(b.destinationCharges)}</td><td className="price">{money(b.totalPrice)}</td><td>{b.transitTimeDays} days</td><td>{dateOnly(b.validUntil)}</td>{history && <td>{dateTime(b.submittedAt)}</td>}</tr>)}</tbody></table></div>;
}

export function AuctionDetails({ id }: { id: string }) {
  const { data, error, offset, refresh } = useLive<Detail>(`/rfqs/${id}`);
  const now = useNow(offset);
  const [showHistory, setShowHistory] = useState(false);
  if (!data) return <>{error ? <Alert>{error} <button className="retry" onClick={refresh}>Try again</button></Alert> : <AuctionSkeleton detail/>}<Link className="back-link" href="/">Return to auctions</Link></>;
  const status = currentStatus(data, now);
  const waiting = now < new Date(data.bidStartAt).getTime();
  const open = status === 'Active' && !waiting;
  const remaining = Math.max(0, Math.ceil((new Date(waiting ? data.bidStartAt : data.currentCloseAt).getTime() - now) / 1000));
  const countdown = `${Math.floor(remaining / 3600).toString().padStart(2, '0')}:${Math.floor(remaining % 3600 / 60).toString().padStart(2, '0')}:${(remaining % 60).toString().padStart(2, '0')}`;
  return <><Link className="back-link" href="/"> All auctions</Link><PageHeader eyebrow={data.referenceId} title={data.name} description={`Pickup / service date · ${dateOnly(data.serviceDate)}`} action={<div className="auction-actions"><Badge status={status}/><QuoteForm rfqId={data.id} open={open} disabledReason={waiting ? `Bidding opens ${dateTime(data.bidStartAt)}` : 'This auction is closed'} onSuccess={refresh}/></div>}/>{error && <Alert>{error} Displayed data may be out of date.</Alert>}
    <div className="auction-summary"><div><span className="eyebrow">Current lowest bid</span><strong>{money(data.rankings[0]?.totalPrice)}</strong><small>{data.rankings[0]?.supplier.carrierName ?? 'Awaiting the first supplier quote'}</small></div><div><span className="eyebrow">{waiting ? 'Bidding starts in' : status === 'Active' ? 'Time to current close' : 'Bidding complete'}</span><strong className="countdown" aria-label="Auction countdown">{status === 'Active' ? countdown : 'Closed'}</strong><small>{data.bids.length} bid{data.bids.length === 1 ? '' : 's'} · {data.rankings.length} supplier{data.rankings.length === 1 ? '' : 's'}</small></div><div className="deadline-summary"><span>Current close <strong>{dateTime(data.currentCloseAt)}</strong></span><span>Forced close <strong>{dateTime(data.forcedCloseAt)}</strong></span><span>Bid start <strong>{dateTime(data.bidStartAt)}</strong></span><span>Original close <strong>{dateTime(data.originalCloseAt)}</strong></span></div></div>
    <div className="config-strip"><Gavel size={19}/><strong>British Auction</strong><span>Window <b>{data.triggerWindowMinutes} min</b></span><span>Extension <b>{data.extensionMinutes} min</b></span><span>Trigger <b>{triggerLabels[data.triggerType as Trigger]}</b></span></div>
    <section className="panel"><div className="panel-toolbar"><div className="tabs"><button aria-pressed={!showHistory} className={!showHistory ? 'selected' : ''} onClick={() => setShowHistory(false)}>Supplier rankings <span>{data.rankings.length}</span></button><button aria-pressed={showHistory} className={showHistory ? 'selected' : ''} onClick={() => setShowHistory(true)}>Bid history <span>{data.bids.length}</span></button></div><span className="live-label"><i className="live-dot"/> Refreshes every 2 seconds</span></div><QuoteTable bids={showHistory ? [...data.bids].reverse() : data.rankings} history={showHistory}/>{!data.bids.length && <div className="empty compact"><h3>No supplier quotes yet</h3><p>Submit the first quote to establish the supplier ranking</p></div>}<div className="table-footer"><span>{showHistory ? 'All submissions · newest first' : 'Ranked by total charges · lowest first'}</span><span>All charges use the same currency</span></div></section>
    <div className="detail-bottom"><section className="panel activity-panel"><h2>Auction activity</h2><p className="section-description">Every bid and extension, in order.</p><ol className="activity-list" tabIndex={0} aria-label="Auction activity log">{data.activityLogs.map(log => <li key={log.id} className={log.eventType === 'TIME_EXTENDED' ? 'extension-event' : ''}><span className="event-icon">{log.eventType === 'TIME_EXTENDED' ? <Timer size={15}/> : <ArrowDownRight size={15}/>}</span><div><strong>{log.eventType === 'TIME_EXTENDED' ? 'Auction extended' : 'Quote submitted'}</strong><p>{log.reason}</p>{log.newCloseAt && <p className="extension-times">{dateTime(log.previousCloseAt!)} <ArrowRight size={12}/> {dateTime(log.newCloseAt)}</p>}<time>{dateTime(log.occurredAt)}</time></div></li>)}</ol>{!data.activityLogs.length && <p className="muted">Activity will appear after the first bid.</p>}</section></div></>;
}

function QuoteForm({ rfqId, open, disabledReason, onSuccess }: {
  rfqId: string; open: boolean; disabledReason: string; onSuccess: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const carrierInput = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [charges, setCharges] = useState(['', '', '']);
  const title = useId();
  const description = useId();

  function showForm() {
    setError('');
    setFields({});
    setSuccess('');
    dialog.current?.showModal();
    carrierInput.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !open) return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    submitting.current = true;
    setBusy(true);
    setError('');
    setFields({});
    try {
      const result = await api<{ extended: boolean }>(`/rfqs/${rfqId}/bids`, {
        ...values, transitTimeDays: Number(values.transitTimeDays),
      });
      form.reset();
      setCharges(['', '', '']);
      dialog.current?.close();
      setSuccess(result.extended ? 'Quote accepted. The auction close time has been extended.' : 'Quote accepted. Supplier rankings have been updated.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to submit quote');
      if (error instanceof ApiError) setFields(error.fields);
    } finally {
      submitting.current = false;
      setBusy(false);
      onSuccess();
    }
  }

  return <div className="quote-action">
    <button type="button" className="button primary" aria-haspopup="dialog" aria-describedby={open ? undefined : description} disabled={!open} onClick={showForm}>
      <Plus size={16}/> Submit quote
    </button>
    {!open && <small id={description} className="muted">{disabledReason}</small>}
    {success && <div className="success" role="status"><Check size={16}/>{success}</div>}
    <dialog ref={dialog} className="confirm-dialog quote-dialog" aria-labelledby={title} onCancel={event => { if (submitting.current) event.preventDefault(); }}>
      <header className="modal-heading">
        <div><h2 id={title}>Submit supplier quote</h2><p>Returning suppliers must use the same carrier name and lower their previous total.</p></div>
        <button className="close-dialog" type="button" aria-label="Close quote form" disabled={busy} onClick={() => dialog.current?.close()}><X size={20}/></button>
      </header>
      <form aria-label="Submit supplier quote" onSubmit={submit}>
        <fieldset disabled={!open || busy} aria-busy={busy}>
          <Field label="Carrier name" error={fields.carrierName}><input ref={carrierInput} name="carrierName" maxLength={200} required/></Field>
          <div className="charges-grid">
            {([['freightCharges', 'Freight charges'], ['originCharges', 'Origin charges'], ['destinationCharges', 'Destination charges']] as const).map(([name, label], index) =>
              <Field key={name} label={label} error={fields[name]}>
                <input name={name} type="number" min="0" max="999999999999999.99" step="0.01" placeholder="0.00"
                  value={charges[index]} onChange={event => setCharges(previous => previous.map((value, i) => i === index ? event.target.value : value))} required/>
              </Field>
            )}
          </div>
          <div className="form-grid">
            <Field label="Transit time · days" error={fields.transitTimeDays}><input name="transitTimeDays" type="number" min="1" max="3650" step="1" required/></Field>
            <Field label="Quote valid until" error={fields.validUntil}><input name="validUntil" type="date" required/></Field>
          </div>
        </fieldset>
        <div className="quote-total"><span>Total quote</span><strong>{charges.every(Boolean) ? money(sumCharges(charges)) : 'N/A'}</strong></div>
        {error && <Alert>{error}</Alert>}
        {!open && <Alert>{disabledReason}</Alert>}
        <div className="dialog-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="button primary" disabled={busy || !open}>{busy && <LoaderCircle className="button-spinner" aria-hidden="true"/>}{busy ? 'Submitting…' : 'Confirm submission'}</button>
        </div>
      </form>
    </dialog>
  </div>;
}
