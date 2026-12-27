import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, emailResetEnabled, friendlyError, supabase, type ProfileInput } from '../lib/api';
import { daysInMonth, MONTHS } from '../lib/birthdays';
import { useAction, useToast } from '../state';
import { CakeArt, Field } from '../ui';

const FACES = ['🎈', '🌷', '🦊', '🐻', '🐰', '🐱', '🐶', '🦉', '🐝', '🐢', '🍓', '🍋', '🌙', '⭐', '🌈', '🍄'];

function Welcome({ children }: { children: ReactNode }) {
  return (
    <main className="welcome">
      <div className="welcome-art">
        <CakeArt />
        <p className="wordmark">Little Wishes</p>
      </div>
      <div className="card welcome-card">{children}</div>
    </main>
  );
}

export interface Invite { group_name: string; member_count: number }

/** undefined while loading, null when the code matches nothing. */
export function useInvite(code: string | undefined) {
  const [state, setState] = useState<{ invite?: Invite | null; error?: string }>({});
  useEffect(() => {
    if (!code) return;
    api.previewInvite(code).then((invite) => setState({ invite }), (e) => setState({ error: friendlyError(e) }));
  }, [code]);
  return state;
}

export function SignIn({ code }: { code?: string }) {
  const { invite, error: inviteError } = useInvite(code);
  const [mode, setMode] = useState<'in' | 'up' | 'forgot' | 'code'>(code ? 'up' : 'in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const change = (next: typeof mode) => { setMode(next); setError(''); setPassword(''); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if ((mode === 'up' || mode === 'code') && password.length < 8) {
      setError('Choose a longer password, with at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'up') {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) {
          // Only happens if "Confirm email" is switched on in Supabase.
          change('in');
          toast('Check your email to confirm your account, then sign in.');
        }
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email);
        if (error) throw error;
        change('code');
      } else {
        const { error } = await supabase.auth.verifyOtp({ email, token: resetCode.trim(), type: 'recovery' });
        if (error) throw error;
        const saved = await supabase.auth.updateUser({ password });
        if (saved.error && saved.error.code !== 'same_password') {
          toast("You're signed in, but the new password wasn't saved. Set it under Profile.", { tone: 'bad' });
        } else {
          toast('New password saved');
        }
      }
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const heading = { in: 'Welcome back', up: 'Create your account', forgot: 'Reset your password', code: 'Check your email' }[mode];
  const action = { in: 'Sign in', up: 'Create account', forgot: 'Email me a code', code: 'Save and sign in' }[mode];

  return (
    <Welcome>
      {code && invite && (
        <p className="invite-note">You're invited to <strong>{invite.group_name}</strong>. Sign in or create an account to join.</p>
      )}
      {code && (invite === null || inviteError) && (
        <p className="invite-note" role="alert">{inviteError ?? "This invite link isn't active any more. Ask your friend for a fresh one. You can still sign in."}</p>
      )}
      <h1>{heading}</h1>
      {!code && mode !== 'forgot' && mode !== 'code' && (
        <p className="lead">Share birthday wishlists with your friends, and never buy the same gift twice.</p>
      )}
      <form onSubmit={submit} className="stack">
        {mode === 'code' && <p>We sent a code to <strong>{email}</strong>. If it doesn't arrive, check your spam folder.</p>}
        {mode !== 'code' && (
          <Field label="Email" type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
        {mode === 'code' && (
          <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" required value={resetCode} onChange={(e) => setResetCode(e.target.value)} />
        )}
        {mode !== 'forgot' && (
          <Field
            label={mode === 'code' ? 'New password' : 'Password'} type="password" name="password" required
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            hint={mode === 'in' ? undefined : 'At least 8 characters.'}
            value={password} onChange={(e) => setPassword(e.target.value)}
          />
        )}
        {error && <p className="field-error" role="alert">{error}</p>}
        <button className="button" disabled={busy}>{busy ? 'One moment…' : action}</button>
      </form>
      <div className="stack welcome-links">
        {mode === 'in' && <button type="button" className="button quiet" onClick={() => change('up')}>Create an account</button>}
        {mode !== 'in' && <button type="button" className="button quiet" onClick={() => change('in')}>I already have an account</button>}
        {mode === 'in' && (emailResetEnabled
          ? <button type="button" className="text-button" onClick={() => change('forgot')}>Forgot password?</button>
          : <p className="hint">Forgot your password? Ask the person who runs your Little Wishes site to reset it.</p>)}
      </div>
    </Welcome>
  );
}

export function ProfileFields({ value, onChange }: { value: ProfileInput; onChange: (next: ProfileInput) => void }) {
  const set = (patch: Partial<ProfileInput>) => onChange({ ...value, ...patch });
  return (
    <>
      <Field
        label="Your name" name="name" autoComplete="given-name" required maxLength={40}
        hint="What your friends call you." value={value.display_name}
        onChange={(e) => set({ display_name: e.target.value })}
      />
      <fieldset className="field">
        <legend>Birthday</legend>
        <div className="birthday-inputs">
          <select
            aria-label="Month" required value={value.birth_month || ''}
            onChange={(e) => {
              const birth_month = Number(e.target.value);
              set({ birth_month, birth_day: value.birth_day > daysInMonth(birth_month) ? 0 : value.birth_day });
            }}
          >
            <option value="" disabled>Month</option>
            {MONTHS.map((month, i) => <option key={month} value={i + 1}>{month}</option>)}
          </select>
          <select aria-label="Day" required value={value.birth_day || ''} onChange={(e) => set({ birth_day: Number(e.target.value) })}>
            <option value="" disabled>Day</option>
            {Array.from({ length: value.birth_month ? daysInMonth(value.birth_month) : 31 }, (_, i) => (
              <option key={i} value={i + 1}>{i + 1}</option>
            ))}
          </select>
        </div>
        <p className="hint">Just the month and day. We don't ask for the year.</p>
      </fieldset>
      {value.birth_month === 2 && value.birth_day === 29 && (
        <fieldset className="field">
          <legend>When it isn't a leap year, celebrate on</legend>
          <div className="choice-row">
            {([['feb28', 'February 28'], ['mar1', 'March 1']] as const).map(([day, label]) => (
              <label key={day} className="choice">
                <input type="radio" name="leap" checked={value.leap_day_on === day} onChange={() => set({ leap_day_on: day })} />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset className="field">
        <legend>Your picture</legend>
        <div className="faces">
          {FACES.map((face) => (
            <label key={face} className="face">
              <input type="radio" name="avatar" aria-label={face} checked={value.avatar === face} onChange={() => set({ avatar: face })} />
              <span>{face}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export function Onboarding({ userId, done }: { userId: string; done: () => Promise<void> }) {
  const [value, setValue] = useState<ProfileInput>({
    display_name: '', avatar: '🎈', birth_month: 0, birth_day: 0, leap_day_on: 'feb28',
  });
  const { busy, run } = useAction();
  return (
    <Welcome>
      <h1>Tell your friends who you are</h1>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api.createProfile(userId, { ...value, display_name: value.display_name.trim() });
            await done();
          });
        }}
      >
        <ProfileFields value={value} onChange={setValue} />
        <button className="button" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</button>
        <button type="button" className="text-button" onClick={() => void supabase.auth.signOut({ scope: 'local' })}>Sign out</button>
      </form>
    </Welcome>
  );
}
