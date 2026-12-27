import { useState } from 'react';
import { Link } from 'react-router';
import { MAX_WISHES, type Member } from '../lib/api';
import { birthdayLabel, countdownLabel, daysSince, daysUntil, nextDate, nextDateLabel } from '../lib/birthdays';
import { useAccount, useGroup } from '../state';
import { Avatar, CakeArt, Candles, ErrorCard, Icon, Loading, Page, useShareInvite } from '../ui';

export const REMINDER_DAYS = 30;
export const byBirthday = (members: Member[]) =>
  members.map((m) => ({ ...m, days: daysUntil(m.profile) }))
    .sort((a, b) => a.days - b.days || a.profile.display_name.localeCompare(b.profile.display_name));

interface Reminder { key: string; title: string; body: string; to: string; action: string }

function useReminders(): Reminder[] {
  const { profile, group } = useAccount();
  const { data } = useGroup();
  if (!data || !group) return [];
  const reminders: Reminder[] = [];
  const mine = data.wishes.filter((w) => w.owner_id === profile.id).length;
  const until = daysUntil(profile);
  const since = daysSince(profile);

  if (since > 0 && since <= 21 && mine > 0) {
    reminders.push({
      key: `after-${nextDate(profile).getUTCFullYear()}`, title: 'Hope you had a lovely birthday!',
      body: 'Archive your list and start fresh whenever you like.', to: '/wishes', action: 'Go to my wishes',
    });
  } else if (until <= REMINDER_DAYS && mine < MAX_WISHES) {
    reminders.push({
      key: `mine-${nextDate(profile).getUTCFullYear()}`,
      title: until === 0 ? 'Happy birthday!' : `Your birthday is ${countdownLabel(until).toLowerCase()}`,
      body: mine === 0 ? 'Your list is empty. Add a wish so friends know what you love.' : `You have room for ${MAX_WISHES - mine} more ${MAX_WISHES - mine === 1 ? 'wish' : 'wishes'}.`,
      to: '/wishes/new', action: 'Add a wish',
    });
  }
  for (const { profile: p, days } of byBirthday(data.members)) {
    if (p.id === profile.id || days > REMINDER_DAYS) continue;
    const theirs = data.wishes.filter((w) => w.owner_id === p.id);
    const holding = theirs.some((w) => w.status === 'mine');
    const free = theirs.filter((w) => w.status === 'available').length;
    reminders.push({
      key: `${p.id}-${nextDate(p).getUTCFullYear()}`,
      title: days === 0 ? `It's ${p.display_name}'s birthday today` : `${p.display_name}'s birthday is ${countdownLabel(days).toLowerCase()}`,
      body: holding ? "You've reserved a gift. Don't forget to buy it."
        : theirs.length === 0 ? 'No wishes yet. Maybe give them a nudge.'
        : free === 0 ? 'Every wish is reserved.'
        : `${free} ${free === 1 ? 'wish is' : 'wishes are'} still available.`,
      to: `/list/${p.id}`, action: 'See wishlist',
    });
  }
  return reminders;
}

function Reminders() {
  const { user, group } = useAccount();
  const storageKey = `lw-seen-${user.id}-${group!.id}`;
  const [seen, setSeen] = useState<string[]>(() => JSON.parse(localStorage.getItem(storageKey) ?? '[]'));
  const open = useReminders().filter((r) => !seen.includes(r.key));
  if (open.length === 0) return null;
  return (
    <section aria-labelledby="reminders">
      <h2 id="reminders">Reminders</h2>
      <ul className="stack plain">
        {open.map((r) => (
          <li key={r.key} className="card reminder">
            <div className="grow">
              <strong>{r.title}</strong>
              <p>{r.body}</p>
              <Link className="text-link" to={r.to}>{r.action}</Link>
            </div>
            <button
              type="button" className="icon-button" aria-label={`Dismiss: ${r.title}`}
              onClick={() => {
                const next = [...seen, r.key].slice(-100);
                localStorage.setItem(storageKey, JSON.stringify(next));
                setSeen(next);
              }}
            ><Icon name="close" /></button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PersonRow({ member, days, wishes }: { member: Member; days: number; wishes: number }) {
  const { profile: me } = useAccount();
  const { profile: p } = member;
  const own = p.id === me.id;
  return (
    <li>
      <Link className="row" to={own ? '/wishes' : `/list/${p.id}`}>
        <Avatar profile={p} />
        <span className="grow">
          <strong>{p.display_name}</strong>{own && ' (you)'}
          <span className="sub">{birthdayLabel(p)}{days <= REMINDER_DAYS && ` · ${countdownLabel(days)}`}</span>
        </span>
        <Candles count={wishes} />
      </Link>
    </li>
  );
}

export function Home() {
  const { group, profile } = useAccount();
  const { data, error, refresh } = useGroup();
  const share = useShareInvite();
  const title = group!.name;
  if (!data) return <Page title={title}>{error ? <ErrorCard message={error} retry={() => void refresh()} /> : <Loading />}</Page>;

  const people = byBirthday(data.members);
  const next = people[0];
  const together = people.filter((m) => m.days === next.days);
  const own = next.profile.id === profile.id && together.length === 1;
  const names = new Intl.ListFormat('en').format(together.map((m) => (m.profile.id === profile.id ? 'you' : m.profile.display_name)));
  const count = (id: string) => data.wishes.filter((w) => w.owner_id === id).length;

  return (
    <Page title={title}>
      {error && <p className="stale" role="alert">Showing what loaded last. {error}</p>}
      <section className="hero" aria-label="Next birthday">
        <div>
          <p className="hero-kicker">{next.days === 0 ? 'Happy birthday' : 'Next birthday'}</p>
          <p className="hero-name">{own ? "It's you!" : names}</p>
          <p>{nextDateLabel(next.profile)}</p>
          <p className="hero-count">
            {next.days === 0 ? 'Today' : <><strong>{next.days}</strong> {next.days === 1 ? 'day' : 'days'} to go</>}
          </p>
          {together.length === 1 && (
            <Link className="button light" to={own ? '/wishes' : `/list/${next.profile.id}`}>{own ? 'Check my list' : 'See wishlist'}</Link>
          )}
        </div>
        <CakeArt />
      </section>

      <Reminders />

      {data.members.length === 1 && (
        <section className="card stack invite-card">
          <h2>It's just you so far</h2>
          <p>Send your friends a link. They'll add their own birthday and wishes.</p>
          <button type="button" className="button" onClick={() => void share(group!)}>Share invite link</button>
        </section>
      )}

      <section aria-labelledby="friends">
        <div className="section-head">
          <h2 id="friends">Everyone's wishlists</h2>
          <Link className="text-link" to="/groups">Invite</Link>
        </div>
        <ul className="rows card">
          {people.map((m) => <PersonRow key={m.profile.id} member={m} days={m.days} wishes={count(m.profile.id)} />)}
        </ul>
      </section>

      <Link className="card row gifts-link" to="/gifts">
        <span className="avatar avatar-m tint-lavender"><Icon name="gift" /></span>
        <span className="grow">
          <strong>Gifts I'm getting</strong>
          <span className="sub">{data.reservations.length === 0 ? 'Nothing reserved yet' : `${data.reservations.length} reserved. Only you can see these.`}</span>
        </span>
        <Icon name="next" />
      </Link>
    </Page>
  );
}

export function Birthdays() {
  const { profile } = useAccount();
  const { data, error, refresh } = useGroup();
  if (!data) return <Page title="Birthdays">{error ? <ErrorCard message={error} retry={() => void refresh()} /> : <Loading />}</Page>;
  const months = new Map<string, ReturnType<typeof byBirthday>>();
  for (const m of byBirthday(data.members)) {
    const label = nextDate(m.profile).toLocaleDateString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    months.set(label, [...(months.get(label) ?? []), m]);
  }
  return (
    <Page title="Birthdays">
      {[...months].map(([month, people]) => (
        <section key={month}>
          <h2>{month}</h2>
          <ul className="rows card">
            {people.map(({ profile: p, days }) => (
              <li key={p.id}>
                <Link className="row" to={p.id === profile.id ? '/wishes' : `/list/${p.id}`}>
                  <span className="date-chip"><span>{nextDate(p).toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' })}</span><strong>{nextDate(p).getUTCDate()}</strong></span>
                  <span className="grow">
                    <strong>{p.display_name}</strong>{p.id === profile.id && ' (you)'}
                    {p.birth_month === 2 && p.birth_day === 29 && <span className="sub">Born on February 29</span>}
                  </span>
                  <span className={days <= REMINDER_DAYS ? 'tag tag-peach' : 'sub'}>{countdownLabel(days)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}
