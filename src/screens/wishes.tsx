import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { api, friendlyError, MAX_WISHES, type ActiveWish, type Wish } from '../lib/api';
import { countdownLabel, daysSince, daysUntil, nextDateLabel } from '../lib/birthdays';
import { amazonSearch, cleanLink, fromShare, googleShoppingSearch, shopName } from '../lib/links';
import { useAccount, useAction, useGroup, useToast } from '../state';
import { Avatar, Candles, Empty, ErrorCard, Field, Icon, Loading, Page, useConfirm, useGo } from '../ui';

function ShopLink({ url, title }: { url: string; title: string }) {
  return (
    <a className="shop-link" href={url} target="_blank" rel="noopener noreferrer">
      View on {shopName(url)}<span className="sr">: {title} (opens in a new tab)</span> <Icon name="out" />
    </a>
  );
}

function WishBody({ wish }: { wish: Pick<Wish, 'title' | 'url' | 'notes'> }) {
  return (
    <>
      <h2>{wish.title}</h2>
      {wish.notes && <p className="wish-notes">{wish.notes}</p>}
      {wish.url && <ShopLink url={wish.url} title={wish.title} />}
    </>
  );
}

// ---------------------------------------------------------------- friend's list

function FriendWish({ wish, name }: { wish: ActiveWish; name: string }) {
  const { refresh } = useGroup();
  const { busy, run } = useAction();
  const toast = useToast();
  const change = async (work: () => Promise<unknown>, message: string) => {
    const done = await run(work);
    await refresh();
    if (done) toast(message);
  };
  return (
    <li className={`card wish wish-${wish.status}`}>
      <WishBody wish={wish} />
      {wish.status === 'available' && (
        <button type="button" className="button" disabled={busy} onClick={() => void change(() => api.reserve(wish.id), `Reserved. ${name} won't know.`)}>
          {busy ? 'Reserving…' : "I'll get this"}
        </button>
      )}
      {wish.status === 'mine' && (
        <div className="status status-mine">
          <p><Icon name="gift" /> <span><strong>You're getting this.</strong> Friends see it as reserved, without your name.</span></p>
          <button type="button" className="button secondary" disabled={busy} onClick={() => void change(() => api.release(wish.id), 'Released. Someone else can get it now.')}>
            {busy ? 'Releasing…' : 'Release it'}
          </button>
        </div>
      )}
      {wish.status === 'reserved' && (
        <div className="status"><p><Icon name="lock" /> <span><strong>Reserved.</strong> A friend is getting this one.</span></p></div>
      )}
    </li>
  );
}

export function FriendList() {
  const { userId } = useParams();
  const { data, error, refresh } = useGroup();
  if (!data) return <Page title="Wishlist" back="/">{error ? <ErrorCard message={error} retry={() => void refresh()} /> : <Loading />}</Page>;
  const person = data.members.find((m) => m.profile.id === userId)?.profile;
  if (!person) {
    return <Page title="Wishlist" back="/"><Empty title="Not in this group" action={<Link className="button" to="/">Back to the group</Link>}>This person isn't in the group you have open.</Empty></Page>;
  }
  const wishes = data.wishes.filter((w) => w.owner_id === person.id);
  const days = daysUntil(person);
  return (
    <Page title={`${person.display_name}'s wishes`} back="/">
      <div className="list-head">
        <Avatar profile={person} size="l" />
        <div className="grow"><strong>{nextDateLabel(person)}</strong><span className="sub">{countdownLabel(days)}</span></div>
        <Candles count={wishes.length} />
      </div>
      {wishes.length === 0
        ? <Empty title="No wishes yet">{person.display_name} hasn't added anything. A gentle nudge might help.</Empty>
        : (
          <>
            <p className="explain">Tap "I'll get this" so nobody buys the same gift. Friends see that it's reserved but not by whom, and {person.display_name} sees nothing at all.</p>
            <ul className="wish-list">{wishes.map((w) => <FriendWish key={w.id} wish={w} name={person.display_name} />)}</ul>
          </>
        )}
    </Page>
  );
}

// ---------------------------------------------------------------- my list

export function MyWishes() {
  const { group, profile } = useAccount();
  const { data, error, refresh } = useGroup();
  const { busy, run } = useAction();
  const toast = useToast();
  const [dialog, ask] = useConfirm();
  const archiveLink = <Link className="text-link" to="/wishes/archived">Archived wishes</Link>;
  if (!data) return <Page title="My wishes" action={archiveLink}>{error ? <ErrorCard message={error} retry={() => void refresh()} /> : <Loading />}</Page>;
  const wishes = data.wishes.filter((w) => w.owner_id === profile.id);
  const left = MAX_WISHES - wishes.length;
  const since = daysSince(profile);
  const justHad = since > 0 && since <= 21;

  const archive = async (wish: Wish) => {
    if (await run(async () => { await api.archiveWish(wish.id); await refresh(); })) {
      toast('Moved to archived wishes', {
        undo: () => void run(async () => { await api.restoreWish(wish.id); await refresh(); }),
      });
    }
  };
  return (
    <Page title="My wishes" action={archiveLink}>
      <div className="list-head">
        <div className="grow"><strong>In {group!.name}</strong><span className="sub">{left === 0 ? 'Your list is full' : `Room for ${left} more`}</span></div>
        <Candles count={wishes.length} />
      </div>
      {wishes.length === 0
        ? <Empty title="What would make you smile?" action={<Link className="button" to="/wishes/new">Add your first wish</Link>}>Add up to five things you'd love. Everyone in {group!.name} will see them.</Empty>
        : (
          <>
            {left > 0
              ? <Link className="button" to="/wishes/new"><Icon name="plus" /> Add a wish</Link>
              : <p className="explain">You have five active wishes, the most a list can hold. Archive one to add another.</p>}
            <ul className="wish-list">
              {wishes.map((w) => (
                <li key={w.id} className="card wish">
                  <WishBody wish={w} />
                  <div className="wish-actions">
                    <Link className="button quiet" to={`/wishes/${w.id}/edit`} aria-label={`Edit ${w.title}`}>Edit</Link>
                    <button type="button" className="button quiet" disabled={busy} aria-label={`Archive ${w.title}`} onClick={() => void archive(w)}>Archive</button>
                  </div>
                </li>
              ))}
            </ul>
            <p className="explain">You won't see whether a wish is reserved. That's how the surprise stays a surprise.</p>
            <section className={`card stack ${justHad ? 'invite-card' : ''}`}>
              <h2>{justHad ? 'Birthday over? Start fresh' : 'Start fresh'}</h2>
              <p>Move your whole list to the archive after your birthday. You can bring any wish back later.</p>
              <button
                type="button" className="button secondary" disabled={busy}
                onClick={() => ask({
                  title: 'Archive your whole list?', confirm: `Archive ${wishes.length} ${wishes.length === 1 ? 'wish' : 'wishes'}`,
                  body: `Friends in ${group!.name} will see an empty list until you add new wishes.`,
                  onConfirm: () => run(async () => { await api.archiveAll(group!.id, profile.id); await refresh(); toast('List archived. Ready for new wishes.'); }),
                })}
              >Archive my whole list</button>
            </section>
          </>
        )}
      {dialog}
    </Page>
  );
}

// ---------------------------------------------------------------- add or edit

function WishForm({ wish, start }: { wish?: Wish; start: { title: string; url: string; notes: string } }) {
  const { group, profile } = useAccount();
  const { refresh } = useGroup();
  const { busy, run } = useAction();
  const toast = useToast();
  const go = useGo();
  const [value, setValue] = useState(start);
  const [linkError, setLinkError] = useState('');
  const [dialog, ask] = useConfirm();
  const name = value.title.trim();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const url = cleanLink(value.url);
    if (!url && value.url.trim()) {
      setLinkError('Paste the full web address of the product, such as https://www.etsy.com/listing/123, or leave this empty.');
      return;
    }
    const input = { title: name, url, notes: value.notes.trim() || null };
    const done = await run(async () => {
      await (wish ? api.updateWish(wish.id, input) : api.addWish(group!.id, profile.id, input));
      await refresh();
    });
    if (done) { toast(wish ? 'Wish updated' : 'Wish added'); go('/wishes'); }
  }
  return (
    <>
      <form className="card stack" onSubmit={submit}>
        <Field label="What is it?" name="title" required maxLength={120} placeholder="Blue teapot" value={value.title} onChange={(e) => setValue({ ...value, title: e.target.value })} />
        <Field
          label="Shopping link (optional)" name="url" inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false}
          placeholder="Paste a link from any store" error={linkError} value={value.url}
          onChange={(e) => { setValue({ ...value, url: e.target.value }); setLinkError(''); }}
          onBlur={() => { const url = cleanLink(value.url); if (url) setValue({ ...value, url }); }}
        />
        {name && !value.url && (
          <p className="find">Want to add a link? Search{' '}
            <a href={amazonSearch(name)} target="_blank" rel="noopener noreferrer">Amazon</a> or{' '}
            <a href={googleShoppingSearch(name)} target="_blank" rel="noopener noreferrer">Google Shopping</a>, then copy the product's link here.
          </p>
        )}
        <div className="field">
          <label htmlFor="notes">Notes (optional)</label>
          <textarea id="notes" rows={3} maxLength={500} placeholder="Size, colour, or anything helpful" value={value.notes} onChange={(e) => setValue({ ...value, notes: e.target.value })} />
        </div>
        <button className="button" disabled={busy || !name}>{busy ? 'Saving…' : wish ? 'Save changes' : 'Add wish'}</button>
        <Link className="button quiet" to="/wishes">Cancel</Link>
      </form>
      {wish && (
        <button
          type="button" className="button quiet danger-text"
          onClick={() => ask({
            title: `Delete "${wish.title}"?`, confirm: 'Delete wish', danger: true,
            body: "This can't be undone. To keep it for later, archive it instead.",
            onConfirm: async () => {
              if (await run(async () => { await api.deleteWish(wish.id); await refresh(); })) { toast('Wish deleted'); go('/wishes'); }
            },
          })}
        >Delete wish</button>
      )}
      {dialog}
    </>
  );
}

export function AddWish() {
  const { group, profile } = useAccount();
  const { data, error, refresh } = useGroup();
  const [params] = useSearchParams();
  const [start] = useState(() => ({ ...fromShare(params), notes: '' }));
  // Decided once on arrival, so saving the fifth wish doesn't flash "full".
  const [full, setFull] = useState<boolean | null>(null);
  useEffect(() => {
    if (data && full === null) setFull(data.wishes.filter((w) => w.owner_id === profile.id).length >= MAX_WISHES);
  }, [data, full, profile.id]);
  return (
    <Page title="Add a wish" back="/wishes">
      {full === null
        ? (error ? <ErrorCard message={error} retry={() => void refresh()} /> : <Loading />)
        : full
          ? <Empty title="Your list is full" action={<Link className="button" to="/wishes">Go to my wishes</Link>}>You have five active wishes in {group!.name}. Archive one, then add this.</Empty>
          : <WishForm start={start} />}
    </Page>
  );
}

export function EditWish() {
  const { id } = useParams();
  const { profile } = useAccount();
  const { data, error, refresh } = useGroup();
  const [wish, setWish] = useState<Wish | null | undefined>(undefined);
  useEffect(() => {
    if (data && wish === undefined) setWish(data.wishes.find((w) => w.id === id && w.owner_id === profile.id) ?? null);
  }, [data, wish, id, profile.id]);
  return (
    <Page title="Edit wish" back="/wishes">
      {wish === undefined
        ? (error ? <ErrorCard message={error} retry={() => void refresh()} /> : <Loading />)
        : wish === null
          ? <Empty title="That wish isn't here" action={<Link className="button" to="/wishes">Go to my wishes</Link>}>It may have been archived or deleted.</Empty>
          : <WishForm wish={wish} start={{ title: wish.title, url: wish.url ?? '', notes: wish.notes ?? '' }} />}
    </Page>
  );
}

// ---------------------------------------------------------------- archive

export function Archived() {
  const { group, profile } = useAccount();
  const { data, refresh } = useGroup();
  const [wishes, setWishes] = useState<Wish[] | null>(null);
  const [error, setError] = useState('');
  const { busy, run } = useAction();
  const toast = useToast();
  const [dialog, ask] = useConfirm();
  const load = useCallback(async () => {
    try {
      setWishes(await api.archivedWishes(group!.id, profile.id));
      setError('');
    } catch (e) { setError(friendlyError(e)); }
  }, [group, profile.id]);
  useEffect(() => { void load(); }, [load]);
  const active = data?.wishes.filter((w) => w.owner_id === profile.id).length ?? 0;
  const full = active >= MAX_WISHES;
  const both = () => Promise.all([load(), refresh()]);

  return (
    <Page title="Archived wishes" back="/wishes">
      {error ? <ErrorCard message={error} retry={() => void load()} /> : !wishes ? <Loading /> : wishes.length === 0
        ? <Empty title="Nothing archived">When you archive a wish it waits here, visible only to you, until you want it back.</Empty>
        : (
          <>
            <div className="list-head">
              <div className="grow"><strong>Only you can see these</strong><span className="sub">{full ? 'Your active list is full. Archive one there to restore one here.' : `Room to restore ${MAX_WISHES - active}`}</span></div>
              <Candles count={active} />
            </div>
            <ul className="wish-list">
              {wishes.map((w) => (
                <li key={w.id} className="card wish wish-archived">
                  <WishBody wish={w} />
                  <div className="wish-actions">
                    <button type="button" className="button secondary" disabled={busy || full} aria-label={`Restore ${w.title}`} onClick={() => void run(async () => { await api.restoreWish(w.id); await both(); toast('Back on your list'); })}>Restore</button>
                    <button
                      type="button" className="button quiet danger-text" aria-label={`Delete ${w.title}`}
                      onClick={() => ask({
                        title: `Delete "${w.title}"?`, body: "This can't be undone.", confirm: 'Delete wish', danger: true,
                        onConfirm: () => run(async () => { await api.deleteWish(w.id); await both(); toast('Wish deleted'); }),
                      })}
                    >Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      {dialog}
    </Page>
  );
}

// ---------------------------------------------------------------- gifts I'm getting

export function Gifts() {
  const { data, error, refresh } = useGroup();
  const { busy, run } = useAction();
  const toast = useToast();
  if (!data) return <Page title="Gifts I'm getting" back="/">{error ? <ErrorCard message={error} retry={() => void refresh()} /> : <Loading />}</Page>;
  const name = (id: string | null) => data.members.find((m) => m.profile.id === id)?.profile.display_name ?? 'Someone who left';
  return (
    <Page title="Gifts I'm getting" back="/">
      {data.reservations.length === 0
        ? <Empty title="Nothing reserved yet" action={<Link className="button" to="/">Browse wishlists</Link>}>When you reserve a friend's wish it shows up here. Only you can see this page.</Empty>
        : (
          <>
            <p className="explain">Only you can see this page. Friends see "Reserved" without your name.</p>
            <ul className="wish-list">
              {data.reservations.map((r) => {
                const active = r.wish_state === 'active';
                return (
                  <li key={r.id} className="card wish">
                    <p className="for">For {name(r.wish_owner)}</p>
                    {r.title ? <WishBody wish={{ title: r.title, url: r.url, notes: r.notes }} /> : <h2>{r.reserved_title}</h2>}
                    {r.title && r.title !== r.reserved_title && <p className="status"><span>This was called "{r.reserved_title}" when you reserved it. Check it's still the right thing.</span></p>}
                    {!active && <p className="status"><span>{r.wish_state === 'archived' ? "This wish has since been archived. If you've already given it, clear it from here." : "This wish has since been deleted. Check with them before you buy it."}</span></p>}
                    <button
                      type="button" className="button secondary" disabled={busy}
                      onClick={() => void run(async () => { await api.releaseReservation(r.id); await refresh(); toast(active ? 'Released. Someone else can get it now.' : 'Cleared'); })}
                    >{active ? 'Release it' : 'Clear'}</button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
    </Page>
  );
}
