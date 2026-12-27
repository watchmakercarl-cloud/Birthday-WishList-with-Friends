import '@fontsource/michroma/400.css';
import '@fontsource-variable/exo-2/wght.css';
import './styles.css';
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useMatch } from 'react-router';
import { isConfigured } from './lib/api';
import { applyAccent } from './lib/color';
import { AccountProvider, GroupProvider, SessionProvider, ToastProvider, useAccount, useSession } from './state';
import { Empty, ErrorCard, Icon, Loading } from './ui';
import { Onboarding, SignIn } from './screens/auth';
import { FirstGroup, Groups, Join } from './screens/groups';
import { Birthdays, Home } from './screens/home';
import { Install, Me } from './screens/me';
import { AddWish, Archived, EditWish, FriendList, Gifts, MyWishes } from './screens/wishes';

function Shell() {
  const { group } = useAccount();
  const { pathname } = useLocation();
  // Every screen wears the open group's color. Signing out takes it off.
  useEffect(() => {
    applyAccent(group?.color);
    return () => applyAccent(null);
  }, [group?.color]);
  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <Link to="/" className="brand"><img src="/icons/icon.svg" alt="" width="36" height="36" /> Little Wishes</Link>
        <NavLink to="/" end className={pathname.startsWith('/list') || pathname === '/gifts' ? 'active' : undefined}><Icon name="home" /><span>Home</span></NavLink>
        <NavLink to="/birthdays"><Icon name="cake" /><span>Birthdays</span></NavLink>
        <NavLink to="/wishes"><Icon name="list" /><span>My wishes</span></NavLink>
        <NavLink to="/me"><Icon name="person" /><span>Profile</span></NavLink>
      </nav>
      <div className="content">
        {group && pathname !== '/groups' && (
          <Link to="/groups" className="group-pill"><span className="sr">Current group: </span><span className={pathname === '/' ? 'sr' : 'group-pill-name'}>{group.name}</span><span className="group-pill-action"><Icon name="swap" /> Groups</span></Link>
        )}
        {/* A new group means fresh screens, never the last group's state. */}
        <GroupProvider key={group?.id}><Outlet /></GroupProvider>
      </div>
    </div>
  );
}

const NeedsGroup = () => (useAccount().group ? <Outlet /> : <FirstGroup />);

function App() {
  const session = useSession();
  const code = useMatch('/join/:code')?.params.code;
  if (!isConfigured) {
    return <main className="page"><Empty title="Almost ready">This site hasn't been connected to its database yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, then rebuild.</Empty></main>;
  }
  if (session.status === 'loading') return <main className="page"><Loading /></main>;
  if (session.status === 'out') return <SignIn key={code} code={code} />;
  return (
    <AccountProvider
      key={session.user.id} user={session.user}
      loading={<main className="page"><Loading /></main>}
      failed={(message, retry) => <main className="page"><ErrorCard message={message} retry={retry} /></main>}
      onboarding={(done) => <Onboarding userId={session.user.id} done={done} />}
    >
      <Routes>
        <Route element={<Shell />}>
          <Route path="join/:code" element={<Join />} />
          <Route path="groups" element={<Groups />} />
          <Route path="me" element={<Me />} />
          <Route path="install" element={<Install />} />
          <Route element={<NeedsGroup />}>
            <Route index element={<Home />} />
            <Route path="birthdays" element={<Birthdays />} />
            <Route path="list/:userId" element={<FriendList />} />
            <Route path="gifts" element={<Gifts />} />
            <Route path="wishes" element={<MyWishes />} />
            <Route path="wishes/new" element={<AddWish />} />
            <Route path="wishes/archived" element={<Archived />} />
            <Route path="wishes/:id/edit" element={<EditWish />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AccountProvider>
  );
}

// Addresses live after a # (/#/birthdays) so every link works on any static
// host. This also turns /join/CODE, and products shared to the installed
// Android app (/?text=...), into that form.
const { pathname, search } = location;
if (pathname !== '/' || search) {
  history.replaceState(null, '', `/#${pathname === '/' ? '/wishes/new' : pathname}${search}`);
}

createRoot(document.getElementById('root')!).render(
  <HashRouter>
    <ToastProvider>
      <SessionProvider><App /></SessionProvider>
    </ToastProvider>
  </HashRouter>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js');
}
