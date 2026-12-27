import { createClient } from '@supabase/supabase-js';
import type { Birthday } from './birthdays';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const isConfigured = Boolean(url && key);
export const emailResetEnabled = import.meta.env.VITE_EMAIL_RESET === 'true';
// Without this, a lost connection shows a blank loading screen for seconds.
// Screens have their own "Try again" button.
export const supabase = createClient(url || 'http://not-configured.invalid', key || 'none', { db: { retry: false } });

export const MAX_WISHES = 5;

export interface Profile extends Birthday {
  id: string;
  display_name: string;
  avatar: string;
}
export type ProfileInput = Omit<Profile, 'id'>;
export interface Group { id: string; name: string; invite_code: string; color: string | null }
export interface Member { role: 'owner' | 'member'; profile: Profile }
export interface Wish {
  id: string;
  group_id: string;
  owner_id: string;
  title: string;
  url: string | null;
  notes: string | null;
  archived_at: string | null;
}
/** status is null on your own wishes: the database never tells you. */
export interface ActiveWish extends Wish { status: 'available' | 'reserved' | 'mine' | null }
export type WishInput = Pick<Wish, 'title' | 'url' | 'notes'>;
export interface Reservation {
  id: string;
  wish_id: string | null;
  wish_owner: string | null;
  reserved_title: string;
  title: string | null;
  url: string | null;
  notes: string | null;
  wish_state: 'active' | 'archived' | 'deleted';
}

const MESSAGES: Record<string, string> = {
  wish_limit_reached: 'You already have five active wishes here. Archive one to make room.',
  already_reserved: 'Someone just reserved this one. Your list is now up to date.',
  wish_unavailable: 'This wish is no longer on the list.',
  invite_not_found: "That invite doesn't match a group. Ask your friend for a fresh link.",
  group_full: 'This group is full (50 people).',
  invalid_credentials: "That email and password don't match. Check both and try again.",
  user_already_exists: 'You already have an account with this email. Sign in instead.',
  email_exists: 'You already have an account with this email. Sign in instead.',
  weak_password: 'Choose a longer password, with at least 8 characters.',
  same_password: "That's already your password.",
  email_address_invalid: "That email address doesn't look right.",
  validation_failed: "That email address doesn't look right.",
  otp_expired: 'That code is wrong or has expired. Request a new one.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes, then try again.',
  over_email_send_rate_limit: 'Too many emails requested. Wait a while, then try again.',
  signup_disabled: 'New accounts are turned off right now.',
};

export function friendlyError(error: unknown): string {
  const e = error as { message?: string; code?: string; name?: string };
  const known = MESSAGES[e?.code ?? ''] ?? MESSAGES[e?.message ?? ''];
  if (known) return known;
  if (!navigator.onLine) return "You're offline. Reconnect and try again.";
  if (e?.name === 'AuthRetryableFetchError' || /fetch|network|load failed/i.test(e?.message ?? '')) {
    return "Can't reach Little Wishes. Check your connection and try again. If it keeps happening, the person who runs the site may need to wake the database.";
  }
  return "Something went wrong and nothing was saved. Try again in a moment.";
}

/** Unwraps a Supabase response, throwing its error. */
async function ok<T>(request: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  const { data, error } = await request;
  if (error) throw error;
  return data as NonNullable<T>;
}

const PROFILE = 'id, display_name, avatar, birth_month, birth_day, leap_day_on';
const WISH = 'id, group_id, owner_id, title, url, notes, archived_at';

export const api = {
  async profile(id: string): Promise<Profile | null> {
    return ok(supabase.from('profiles').select(PROFILE).eq('id', id).maybeSingle());
  },
  async createProfile(id: string, input: ProfileInput) {
    await ok(supabase.from('profiles').insert({ id, ...input }));
  },
  async updateProfile(id: string, input: ProfileInput) {
    await ok(supabase.from('profiles').update(input).eq('id', id));
  },
  deleteAccount: () => ok(supabase.rpc('delete_my_account')),

  async groups(): Promise<Group[]> {
    return ok(supabase.from('groups').select('id, name, invite_code, color').order('name'));
  },
  async createGroup(name: string): Promise<string> {
    return ok(supabase.rpc('create_group', { group_name: name }));
  },
  async previewInvite(code: string): Promise<{ group_name: string; member_count: number } | null> {
    return (await ok(supabase.rpc('preview_invite', { code })))[0] ?? null;
  },
  async joinGroup(code: string): Promise<string> {
    return ok(supabase.rpc('join_group', { code }));
  },
  renameGroup: (id: string, name: string) => ok(supabase.from('groups').update({ name }).eq('id', id)),
  setGroupColor: (id: string, color: string | null) => ok(supabase.from('groups').update({ color }).eq('id', id)),
  resetInvite: (gid: string) => ok(supabase.rpc('reset_invite_code', { gid })),
  removeMember: (gid: string, uid: string) =>
    ok(supabase.from('group_members').delete().eq('group_id', gid).eq('user_id', uid)),

  async members(gid: string): Promise<Member[]> {
    const rows = await ok(
      supabase.from('group_members').select(`role, profile:profiles(${PROFILE})`).eq('group_id', gid),
    );
    return rows as unknown as Member[];
  },
  async activeWishes(gid: string): Promise<ActiveWish[]> {
    return ok(supabase.rpc('get_group_wishes', { gid }));
  },
  async archivedWishes(gid: string, uid: string): Promise<Wish[]> {
    return ok(
      supabase.from('wishes').select(WISH).eq('group_id', gid).eq('owner_id', uid)
        .not('archived_at', 'is', null).order('archived_at', { ascending: false }),
    );
  },
  addWish: (gid: string, uid: string, input: WishInput) =>
    ok(supabase.from('wishes').insert({ group_id: gid, owner_id: uid, ...input })),
  updateWish: (id: string, input: WishInput) => ok(supabase.from('wishes').update(input).eq('id', id)),
  archiveWish: (id: string) =>
    ok(supabase.from('wishes').update({ archived_at: new Date().toISOString() }).eq('id', id)),
  restoreWish: (id: string) => ok(supabase.from('wishes').update({ archived_at: null }).eq('id', id)),
  archiveAll: (gid: string, uid: string) =>
    ok(
      supabase.from('wishes').update({ archived_at: new Date().toISOString() })
        .eq('group_id', gid).eq('owner_id', uid).is('archived_at', null),
    ),
  deleteWish: (id: string) => ok(supabase.from('wishes').delete().eq('id', id)),

  async reservations(gid: string): Promise<Reservation[]> {
    return ok(supabase.rpc('my_reservations', { gid }));
  },
  reserve: (wid: string) => ok(supabase.rpc('reserve_wish', { wid })),
  release: (wid: string) => ok(supabase.rpc('release_wish', { wid })),
  releaseReservation: (rid: string) => ok(supabase.rpc('release_reservation', { rid })),
};
