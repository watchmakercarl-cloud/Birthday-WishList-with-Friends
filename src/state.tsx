import type { User } from '@supabase/supabase-js';
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { useLocation } from 'react-router';
import {
  api, friendlyError, supabase,
  type ActiveWish, type Group, type Member, type Profile, type Reservation,
} from './lib/api';

// ---------------------------------------------------------------- toasts

interface Toast { id: number; text: string; tone: 'good' | 'bad'; undo?: () => void }
const ToastContext = createContext<(text: string, options?: { tone?: 'good' | 'bad'; undo?: () => void }) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const show = useCallback((text: string, options: { tone?: 'good' | 'bad'; undo?: () => void } = {}) => {
    setToast({ id: Date.now(), text, tone: options.tone ?? 'good', undo: options.undo });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.undo || toast.tone === 'bad' ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toast-area" role="status" aria-live="polite">
        {toast && (
          <div key={toast.id} className={`toast toast-${toast.tone}`}>
            <span>{toast.text}</span>
            {toast.undo && (
              <button type="button" onClick={() => { toast.undo?.(); setToast(null); }}>Undo</button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

/** Runs a save, guarding against double taps and turning failures into toasts. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async (work: () => Promise<unknown>) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      await work();
      return true;
    } catch (error) {
      toast(friendlyError(error), { tone: 'bad' });
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [toast]);
  return { busy, run };
}

// ---------------------------------------------------------------- session

type Session = { status: 'loading' } | { status: 'out' } | { status: 'in'; user: User };
const SessionContext = createContext<Session>({ status: 'loading' });
export const useSession = () => useContext(SessionContext);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ status: 'loading' });
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession((current) => {
        if (!next) return { status: 'out' };
        if (current.status === 'in' && current.user.id === next.user.id) return current;
        return { status: 'in', user: next.user };
      });
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

// ---------------------------------------------------------------- account

interface Account {
  user: User;
  profile: Profile;
  groups: Group[];
  group: Group | null;
  selectGroup: (id: string) => void;
  /** Re-reads profile and groups, optionally switching to a group. */
  refreshAccount: (selectId?: string) => Promise<void>;
}
const AccountContext = createContext<Account | null>(null);
export const useAccount = () => useContext(AccountContext)!;

export function AccountProvider({ user, children, onboarding, loading, failed }: {
  user: User;
  children: ReactNode;
  onboarding: (done: () => Promise<void>) => ReactNode;
  loading: ReactNode;
  failed: (message: string, retry: () => void) => ReactNode;
}) {
  const storageKey = `lw-group-${user.id}`;
  const [data, setData] = useState<{ profile: Profile | null; groups: Group[] } | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(() => localStorage.getItem(storageKey));

  const selectGroup = useCallback((id: string) => {
    localStorage.setItem(storageKey, id);
    setSelected(id);
  }, [storageKey]);

  const refreshAccount = useCallback(async (selectId?: string) => {
    const [profile, groups] = await Promise.all([api.profile(user.id), api.groups()]);
    if (selectId) selectGroup(selectId);
    setData({ profile, groups });
  }, [user.id, selectGroup]);

  const load = useCallback(() => {
    setError('');
    refreshAccount().catch((e) => setError(friendlyError(e)));
  }, [refreshAccount]);
  useEffect(load, [load]);

  const value = useMemo(() => {
    if (!data?.profile) return null;
    const group = data.groups.find((g) => g.id === selected) ?? data.groups[0] ?? null;
    return { user, profile: data.profile, groups: data.groups, group, selectGroup, refreshAccount };
  }, [data, selected, user, selectGroup, refreshAccount]);

  if (!data) return error ? failed(error, load) : loading;
  if (!value) return onboarding(() => refreshAccount());
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

// ---------------------------------------------------------------- current group

interface GroupData { members: Member[]; wishes: ActiveWish[]; reservations: Reservation[] }
interface GroupState {
  data: GroupData | null;
  error: string;
  refresh: () => Promise<void>;
}
const GroupContext = createContext<GroupState>({ data: null, error: '', refresh: async () => {} });
export const useGroup = () => useContext(GroupContext);

export function GroupProvider({ children }: { children: ReactNode }) {
  const { group, refreshAccount } = useAccount();
  const { pathname } = useLocation();
  const id = group?.id;
  const [state, setState] = useState<{ id?: string; data: GroupData | null; error: string }>({ data: null, error: '' });
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    if (!id) return;
    const turn = ++latest.current;
    try {
      const [members, wishes, reservations] = await Promise.all([
        api.members(id), api.activeWishes(id), api.reservations(id),
      ]);
      if (turn !== latest.current) return;
      if (members.length === 0) {
        // Removed from the group since the last look.
        await refreshAccount();
        return;
      }
      setState({ id, data: { members, wishes, reservations }, error: '' });
    } catch (error) {
      if (turn !== latest.current) return;
      setState((s) => ({ id, data: s.id === id ? s.data : null, error: friendlyError(error) }));
    }
  }, [id, refreshAccount]);

  // Keep friends in step: on every screen change, on return to the app, and once a minute.
  // The timer also re-reads the groups, so a new name or color reaches everyone.
  useEffect(() => { void refresh(); }, [refresh, pathname]);
  useEffect(() => {
    const whenVisible = () => { 
      if (document.visibilityState !== 'visible') return;
      void refresh();
      refreshAccount().catch(() => {});
    };
    const timer = setInterval(whenVisible, 60_000);
    document.addEventListener('visibilitychange', whenVisible);
    window.addEventListener('online', whenVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', whenVisible);
      window.removeEventListener('online', whenVisible);
    };
  }, [refresh, refreshAccount]);

  const value = useMemo(
    () => (state.id === id ? { data: state.data, error: state.error, refresh } : { data: null, error: '', refresh }),
    [state, id, refresh],
  );
  return <GroupContext.Provider value={value}>{children}</GroupContext.Provider>;
}
