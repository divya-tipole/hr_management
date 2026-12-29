import { useCallback, useEffect, useRef, useState } from 'react';

const paths = {
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  users: 'M16 20v-1.5a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V20M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M22 20v-1.5a4 4 0 0 0-3-3.87M16 4.13a3.5 3.5 0 0 1 0 6.75',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  calendar: 'M8 3v4M16 3v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
  wallet: 'M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3M4 7.5V18a2 2 0 0 0 2 2h14V8H6.5A2.5 2.5 0 0 1 4 5.5M16.5 14h.01',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  spark: 'M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z',
  check: 'M5 12.5l4.5 4.5L19 7',
  x: 'M6 6l12 12M18 6L6 18',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  arrow: 'M5 12h14M13 6l6 6-6 6',
};

export function Icon({ name }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={paths[name]} />
    </svg>
  );
}

export function useLoader(load, deps) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const latest = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(async () => {
    const request = ++latest.current;
    setState((current) => ({ ...current, loading: true, error: '' }));
    try {
      const data = await load();
      if (request === latest.current) setState({ data, error: '', loading: false });
    } catch (error) {
      if (request === latest.current) setState((current) => ({ ...current, error: error.message, loading: false }));
    }
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

export function PageHeader({ eyebrow, title, description, children }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        <p className="eyebrow">{eyebrow}</p>
        {description && <p className="subtitle">{description}</p>}
      </div>
      {children && <div className="header-actions">{children}</div>}
    </header>
  );
}

export function StatCard({ icon, label, value, detail, tone = 'blue' }) {
  return (
    <article className={`stat-card tone-${tone}`}>
      <span className="stat-icon"><Icon name={icon} /></span>
      <div>
        <p>{label}</p>
        <strong>{value}</strong>
        {detail && <small>{detail}</small>}
      </div>
    </article>
  );
}

export const statusTone = {
  Present: 'green',
  Remote: 'blue',
  'Half Day': 'amber',
  Absent: 'red',
  'On Leave': 'purple',
  Pending: 'amber',
  Approved: 'green',
  Rejected: 'red',
  Draft: 'gray',
  Paid: 'green',
  'Not marked': 'gray',
};

export function StatusBadge({ status }) {
  return <span className={`badge tone-${statusTone[status] ?? 'gray'}`}>{status}</span>;
}

const avatarTones = ['blue', 'green', 'purple', 'amber', 'red'];

export function Person({ person, detail }) {
  const initials = `${person.first_name[0] ?? ''}${person.last_name[0] ?? ''}`.toUpperCase();
  return (
    <div className="person">
      <span className={`avatar tone-${avatarTones[person.id % avatarTones.length] ?? 'blue'}`} aria-hidden="true">
        {initials}
      </span>
      <div>
        <strong>{person.first_name} {person.last_name}</strong>
        {detail && <small>{detail}</small>}
      </div>
    </div>
  );
}

export function ErrorPanel({ message, onRetry }) {
  return (
    <div className="error-panel" role="alert">
      <p><strong>Could not load data.</strong> {message}</p>
      {onRetry && <button className="button secondary" type="button" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function TableMessage({ colSpan, children }) {
  return <tr><td className="table-message" colSpan={colSpan}>{children}</td></tr>;
}

export function FormModal({ title, description, submitLabel, onClose, onSubmit, children }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector('.modal-body :is(input, select, textarea):not(:disabled)')?.focus();
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      await onSubmit(values);
    } catch (submitError) {
      setError(submitError.message);
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="modal-title"
      onCancel={(event) => { if (busy) event.preventDefault(); }}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <div className="modal-header">
          <div>
            <h2 id="modal-title">{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button className="icon-button" type="button" aria-label="Close" disabled={busy} onClick={() => dialog.current?.close()}>
            <Icon name="x" />
          </button>
        </div>
        <fieldset className="modal-body" disabled={busy}>{children}</fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button className="button secondary" type="button" disabled={busy} onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button className="button primary" type="submit" disabled={busy}>{busy ? 'Saving...' : submitLabel}</button>
        </div>
      </form>
    </dialog>
  );
}
