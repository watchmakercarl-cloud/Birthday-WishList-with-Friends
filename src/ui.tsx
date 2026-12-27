import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { MAX_WISHES, type Profile } from './lib/api';
import { useToast } from './state';

const PATHS = {
  home: 'M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z',
  cake: 'M4 20h16M5.5 20v-7a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v7M5.5 15.5c1.6 1.4 2.7 1.4 4.3 0 1.6 1.4 2.8 1.4 4.4 0 1.6 1.4 2.7 1.4 4.3 0M12 11V8M12 5.2v.1',
  list: 'M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.700 1.900 7.500 5.500',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  out: 'M14 5h5v5M19 5l-8 8M11 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-5',
  gift: 'M4 10h16v3H4zM5.500 13v7h13v-7M12 10v10M12 10C9 10 7 8.500 8 6.500S11.500 6 12 10c.5-4 3-5.500 4-3.500S15 10 12 10z',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  swap: 'M7 8h12l-3-3M17 16H5l3 3',
  close: 'M6 6l12 12M18 6 6 18',
} as const;

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

const TINTS = ['peach', 'lavender', 'mint', 'butter'];
export function Avatar({ profile, size = 'm' }: { profile: Pick<Profile, 'id' | 'avatar'>; size?: 'm' | 'l' }) {
  const tint = TINTS[parseInt(profile.id.slice(0, 2), 16) % TINTS.length];
  return <span className={`avatar avatar-${size} tint-${tint}`} aria-hidden="true">{profile.avatar}</span>;
}

/** Five birthday candles: one is lit for each active wish. */
export function Candles({ count }: { count: number }) {
  return (
    <span className="candles">
      <svg viewBox="0 0 80 30" aria-hidden="true">
        {Array.from({ length: MAX_WISHES }, (_, i) => (
          <g key={i} transform={`translate(${i * 16 + 4} 0)`} className={i < count ? 'lit' : 'unlit'}>
            <path className="flame" d="M4 1c2.600 3 3.500 4.500 3.500 6.200a3.500 3.500 0 0 1-7 0C.500 5.500 1.400 4 4 1z" />
            <rect className="stick" x="1" y="13" width="6" height="16" rx="2" />
          </g>
        ))}
      </svg>
      <span className="count"><span className="sr">Active wishes: </span>{count}/{MAX_WISHES}</span>
    </span>
  );
}

/** The app's cake, used on the welcome screen and in the birthday banner. */
export function CakeArt({ candles = 3 }: { candles?: number }) {
  return (
    <svg className="cake-art" viewBox="0 0 200 170" aria-hidden="true">
      <ellipse cx="100" cy="157" rx="88" ry="9" fill="#e6dbc3" />
      <path d="M28 104h144v40a10 10 0 0 1-10 10H38a10 10 0 0 1-10-10z" fill="#f6c7a8" />
      <path d="M28 104h144v14c-9 11-18 11-24 0-7 11-17 11-24 0-7 11-17 11-24 0-7 11-17 11-24 0-7 11-17 11-24 0-6 11-15 11-24 0z" fill="#fffaf0" />
      <path d="M50 66h100v38H50z" fill="#cfc4ea" />
      <path d="M50 66h100v11c-6 9-14 9-20 0-6 9-14 9-20 0-6 9-14 9-20 0-6 9-14 9-20 0-6 9-14 9-20 0z" fill="#fffaf0" />
      {Array.from({ length: candles }, (_, i) => {
        const x = 100 + (i - (candles - 1) / 2) * 26;
        return (
          <g key={i} transform={`translate(${x} 0)`}>
            <rect x="-4" y="36" width="8" height="30" rx="2" fill="#8f7cc4" />
            <path className="art-flame" d="M0 10c5 7 7 10 7 14a7 7 0 0 1-14 0c0-4 2-7 7-14z" fill="#e98a54" />
          </g>
        );
      })}
      <circle cx="52" cy="138" r="4" fill="#1f4d3a" /><circle cx="84" cy="142" r="4" fill="#8f7cc4" />
      <circle cx="116" cy="138" r="4" fill="#1f4d3a" /><circle cx="148" cy="142" r="4" fill="#8f7cc4" />
    </svg>
  );
}

export function Page({ title, back, action, children }: {
  title: string; back?: string; action?: ReactNode; children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} · Little Wishes`;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <main className="page">
      <header className="page-head">
        {back && <Link className="icon-button" to={back} aria-label="Back"><Icon name="back" /></Link>}
        <h1 ref={heading} tabIndex={-1}>{title}</h1>
        {action}
      </header>
      {children}
    </main>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="sr">{label}</span>
      <div className="skeleton tall" /><div className="skeleton" /><div className="skeleton" />
    </div>
  );
}

export function ErrorCard({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="card notice" role="alert">
      <h2>That didn't load</h2>
      <p>{message}</p>
      <button type="button" className="button" onClick={retry}>Try again</button>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="card empty">
      <CakeArt candles={1} />
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

export function Field({ label, hint, error, ...input }: {
  label: string; hint?: ReactNode; error?: string;
} & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...input} aria-invalid={Boolean(error)} aria-describedby={hint || error ? `${id}-hint` : undefined} />
      {(error || hint) && (
        <p id={`${id}-hint`} className={error ? 'field-error' : 'hint'} role={error ? 'alert' : undefined}>{error || hint}</p>
      )}
    </div>
  );
}

export interface Confirmation {
  title: string; body: string; confirm: string; danger?: boolean; onConfirm: () => Promise<unknown>;
}

/** Returns [dialog element, ask function]. */
export function useConfirm(): [ReactNode, (c: Confirmation) => void] {
  const [current, setCurrent] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (current) ref.current?.showModal();
  }, [current]);
  const dialog = current && (
    <dialog ref={ref} aria-labelledby="confirm-title" onClose={() => setCurrent(null)}>
      <h2 id="confirm-title">{current.title}</h2>
      <p>{current.body}</p>
      <div className="stack">
        <button
          type="button" disabled={busy}
          className={`button ${current.danger ? 'danger' : ''}`}
          onClick={async () => {
            setBusy(true);
            await current.onConfirm();
            setBusy(false);
            ref.current?.close();
          }}
        >{current.confirm}</button>
        <button type="button" className="button quiet" onClick={() => ref.current?.close()}>Cancel</button>
      </div>
    </dialog>
  );
  return [dialog, setCurrent];
}

/** Opens the phone's share sheet, or copies where there isn't one. */
export function useShareInvite() {
  const toast = useToast();
  return async (group: { name: string; invite_code: string }) => {
    const url = `${location.origin}/#/join/${group.invite_code}`;
    const canShare = 'share' in navigator && matchMedia('(pointer: coarse)').matches;
    try {
      if (canShare) {
        await navigator.share({ title: 'Little Wishes', text: `Join ${group.name} on Little Wishes`, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast('Invite link copied');
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError') toast(`Copy this link: ${url}`, { tone: 'bad' });
    }
  };
}

export function useGo() {
  const navigate = useNavigate();
  return (to: string) => navigate(to);
}
