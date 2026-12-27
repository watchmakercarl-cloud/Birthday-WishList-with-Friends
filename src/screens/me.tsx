import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, supabase, type ProfileInput } from '../lib/api';
import { useAccount, useAction, useToast } from '../state';
import { Field, Icon, Page, useConfirm } from '../ui';
import { ProfileFields } from './auth';

export function Me() {
  const { user, profile, refreshAccount } = useAccount();
  const [value, setValue] = useState<ProfileInput>(() => {
    const { id: _id, ...rest } = profile;
    return rest;
  });
  const [password, setPassword] = useState('');
  const { busy, run } = useAction();
  const toast = useToast();
  const [dialog, ask] = useConfirm();
  const navigate = useNavigate();
  const signOut = async () => {
    await supabase.auth.signOut({ scope: 'local' });
    navigate('/', { replace: true });
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await run(async () => {
      await api.updateProfile(user.id, { ...value, display_name: value.display_name.trim() });
      await refreshAccount();
    })) toast('Profile saved');
  }
  return (
    <Page title="My profile">
      <form className="card stack" onSubmit={save}>
        <ProfileFields value={value} onChange={setValue} />
        <button className="button" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
      </form>

      <ul className="rows card">
        <li><Link className="row" to="/groups"><span className="grow"><strong>Groups and invites</strong></span><Icon name="next" /></Link></li>
        <li><Link className="row" to="/install"><span className="grow"><strong>Put Little Wishes on your phone</strong></span><Icon name="next" /></Link></li>
      </ul>

      <form
        className="card stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(async () => {
            const { error } = await supabase.auth.updateUser({ password });
            if (error) throw error;
          })) { setPassword(''); toast('New password saved'); }
        }}
      >
        <h2>Account</h2>
        <p>Signed in as <strong>{user.email}</strong>. Friends never see your email.</p>
        <input type="email" name="email" autoComplete="username" value={user.email} readOnly hidden />
        <Field label="New password" type="password" autoComplete="new-password" minLength={8} required hint="At least 8 characters." value={password} onChange={(e) => setPassword(e.target.value)} />
        <button className="button secondary" disabled={busy || password.length < 8}>Change password</button>
      </form>

      <button type="button" className="button quiet" onClick={() => void signOut()}>Sign out</button>
      <button
        type="button" className="button quiet danger-text"
        onClick={() => ask({
          title: 'Delete your account?', confirm: 'Delete my account', danger: true,
          body: "Your profile, wishes and reservations are permanently deleted from every group. This can't be undone.",
          onConfirm: () => run(async () => { await api.deleteAccount(); await signOut(); }),
        })}
      >Delete my account</button>
      {dialog}
    </Page>
  );
}

// ---------------------------------------------------------------- install help

interface InstallPrompt extends Event { prompt: () => Promise<unknown> }
let installPrompt: InstallPrompt | null = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event as InstallPrompt;
  window.dispatchEvent(new Event('lw-installable'));
});

export function Install() {
  const [ready, setReady] = useState(Boolean(installPrompt));
  useEffect(() => {
    const update = () => setReady(true);
    window.addEventListener('lw-installable', update);
    return () => window.removeEventListener('lw-installable', update);
  }, []);
  const installed = matchMedia('(display-mode: standalone)').matches;
  return (
    <Page title="Put it on your phone" back="/me">
      <p className="lead">{installed ? "You're using the installed app. Nothing more to do here." : 'Add Little Wishes to your home screen and it opens like any other app. It also works fine right here in the browser.'}</p>
      {ready && !installed && (
        <button type="button" className="button" onClick={() => { void installPrompt?.prompt(); installPrompt = null; setReady(false); }}>Install Little Wishes</button>
      )}
      <section className="card">
        <h2>iPhone and iPad</h2>
        <ol className="steps">
          <li>Open this site in <strong>Safari</strong>. If you came from a chat app, choose "Open in Safari" first.</li>
          <li>Tap the <strong>Share</strong> button, the square with an arrow pointing up. On newer iPhones it may be behind the <strong>•••</strong> button.</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
          <li>Open it from your home screen and sign in once more.</li>
        </ol>
      </section>
      <section className="card">
        <h2>Android</h2>
        <ol className="steps">
          <li>Open this site in <strong>Chrome</strong>.</li>
          <li>Tap the <strong>⋮</strong> menu, then <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li>
          <li>Once installed, you can share a product from a shopping app straight to Little Wishes.</li>
        </ol>
      </section>
      <section className="card">
        <h2>Computer</h2>
        <p>In Chrome or Edge, use the install button at the right of the address bar. In Safari on a Mac, choose File, then Add to Dock.</p>
      </section>
    </Page>
  );
}
