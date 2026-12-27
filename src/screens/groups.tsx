import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { api, type Group } from '../lib/api';
import { applyAccent, DEFAULT_COLOR, GROUP_COLORS, readableOnBlack } from '../lib/color';
import { useAccount, useAction, useGroup, useToast } from '../state';
import { Avatar, CakeArt, ErrorCard, Field, Icon, Loading, Page, useConfirm, useGo, useShareInvite } from '../ui';
import { useInvite } from './auth';

function CreateGroup() {
  const { refreshAccount } = useAccount();
  const { busy, run } = useAction();
  const toast = useToast();
  const go = useGo();
  const [name, setName] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const done = await run(async () => {
      const id = await api.createGroup(name.trim());
      await refreshAccount(id);
    });
    if (done) { toast(`${name.trim()} is ready. Now invite your friends.`); go('/'); }
  }
  return (
    <form className="card stack" onSubmit={submit}>
      <h2>Create a group</h2>
      <Field label="Group name" name="group" required maxLength={50} placeholder="Sunday brunch crew" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="button" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create group'}</button>
    </form>
  );
}

function EnterCode() {
  const go = useGo();
  const [code, setCode] = useState('');
  return (
    <form
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        // Accepts the whole link as well as just the code.
        const clean = (code.split('/join/').pop() ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase();
        if (clean) go(`/join/${clean}`);
      }}
    >
      <h2>Join with an invite</h2>
      <Field label="Invite link or code" name="code" required autoCapitalize="characters" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
      <button className="button secondary" disabled={!code.trim()}>Find group</button>
    </form>
  );
}

export function FirstGroup() {
  const { profile } = useAccount();
  return (
    <Page title={`Hello, ${profile.display_name}`}>
      <p className="lead">Start a group for your friends, or join one you've been invited to.</p>
      <div className="two-up"><CreateGroup /><EnterCode /></div>
    </Page>
  );
}

export function Join() {
  const { code } = useParams();
  const { invite, error } = useInvite(code);
  const { refreshAccount } = useAccount();
  const { busy, run } = useAction();
  const toast = useToast();
  const go = useGo();
  if (error) return <Page title="Join a group" back="/"><ErrorCard message={error} retry={() => location.reload()} /></Page>;
  if (invite === undefined) return <Page title="Join a group" back="/"><Loading /></Page>;
  if (!invite) {
    return (
      <Page title="Join a group" back="/">
        <p className="lead">That invite doesn't match a group. It may have been replaced, so ask your friend for a fresh link.</p>
        <EnterCode />
      </Page>
    );
  }
  return (
    <Page title="You're invited" back="/">
      <div className="card empty">
        <CakeArt />
        <h2>{invite.group_name}</h2>
        <p>{invite.member_count === 1 ? '1 person is' : `${invite.member_count} people are`} here already. Everyone in the group will see your name, birthday and wishes.</p>
        <button
          type="button" className="button" disabled={busy}
          onClick={async () => {
            const done = await run(async () => refreshAccount(await api.joinGroup(code!)));
            if (done) { toast(`Welcome to ${invite.group_name}`); go('/'); }
          }}
        >{busy ? 'Joining…' : 'Join group'}</button>
      </div>
    </Page>
  );
}

/** Organizer only. Previews on the whole app; leaving without saving undoes it. */
function GroupColor({ group, close }: { group: Group; close: () => void }) {
  const { refreshAccount } = useAccount();
  const { busy, run } = useAction();
  const toast = useToast();
  const [color, setColor] = useState(group.color);
  useEffect(() => {
    applyAccent(color);
    return () => applyAccent(group.color);
  }, [color, group.color]);
  const custom = color !== null && !GROUP_COLORS.some((c) => c.value === color);
  return (
    <form
      className="card stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await run(async () => { await api.setGroupColor(group.id, color); await refreshAccount(); })) {
          close(); toast('Group colour saved');
        }
      }}
    >
      <fieldset className="field">
        <legend>Colour for {group.name}</legend>
        <div className="swatches">
          {GROUP_COLORS.map((c) => (
            <label key={c.name} className="swatch">
              <input type="radio" name="color" checked={color === c.value} onChange={() => setColor(c.value)} />
              <span><i style={{ background: c.value ?? DEFAULT_COLOR }} />{c.name}</span>
            </label>
          ))}
          <label className={custom ? 'swatch swatch-custom chosen' : 'swatch swatch-custom'}>
            <input type="color" value={color ?? DEFAULT_COLOR} onChange={(e) => setColor(e.target.value.toLowerCase())} />
            <span><i style={custom ? { background: color } : undefined} />Custom</span>
          </label>
        </div>
      </fieldset>
      <p className="hint">
        {color && readableOnBlack(color) !== color
          ? 'This one is dark, so the app shows a lighter version that stands out on black.'
          : 'You\'re seeing it now. Save it to show everyone in the group.'}
      </p>
      <button className="button" disabled={busy || color === group.color}>{busy ? 'Saving…' : 'Save colour'}</button>
      <button type="button" className="button quiet" onClick={close}>Cancel</button>
    </form>
  );
}

export function Groups() {
  const { groups, group, selectGroup, profile, refreshAccount } = useAccount();
  const { data, error, refresh } = useGroup();
  const share = useShareInvite();
  const toast = useToast();
  const go = useGo();
  const { busy, run } = useAction();
  const [dialog, ask] = useConfirm();
  const [newName, setNewName] = useState<string | null>(null);
  const [coloring, setColoring] = useState(false);
  if (!group) return <FirstGroup />;
  const isOwner = data?.members.some((m) => m.profile.id === profile.id && m.role === 'owner');

  return (
    <Page title="Groups" back="/">
      <section aria-labelledby="your-groups">
        <h2 id="your-groups">Your groups</h2>
        <ul className="rows card">
          {groups.map((g) => (
            <li key={g.id}>
              <button
                type="button" className="row" aria-current={g.id === group.id}
                onClick={() => { if (g.id !== group.id) { selectGroup(g.id); toast(`Now showing ${g.name}`); go('/'); } }}
              >
                <i className="group-dot" style={{ background: readableOnBlack(g.color ?? DEFAULT_COLOR) }} />
                <span className="grow"><strong>{g.name}</strong></span>
                {g.id === group.id ? <span className="tag tag-green">Open now</span> : <Icon name="swap" />}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card stack invite-card" aria-labelledby="invite">
        <h2 id="invite">Invite friends to {group.name}</h2>
        <p>Anyone with this link or code can join, so only share it with people you want in the group.</p>
        <p className="invite-code"><span className="sr">Invite code: </span>{group.invite_code.slice(0, 4)}-{group.invite_code.slice(4)}</p>
        <button type="button" className="button" onClick={() => void share(group)}>Share invite link</button>
        {isOwner && (
          <button
            type="button" className="text-button"
            onClick={() => ask({
              title: 'Replace the invite link?', confirm: 'Replace link',
              body: 'The current link and code stop working. People already in the group stay.',
              onConfirm: () => run(async () => { await api.resetInvite(group.id); await refreshAccount(); toast('New invite link ready'); }),
            })}
          >Replace this link</button>
        )}
      </section>

      <section aria-labelledby="people">
        <h2 id="people">People in {group.name}</h2>
        {error && !data ? <ErrorCard message={error} retry={() => void refresh()} /> : !data ? <Loading /> : (
          <ul className="rows card">
            {data.members.map(({ profile: p, role }) => (
              <li key={p.id} className="row">
                <Avatar profile={p} />
                <span className="grow"><strong>{p.display_name}</strong>{p.id === profile.id && ' (you)'}</span>
                {role === 'owner' && <span className="tag">Organizer</span>}
                {isOwner && p.id !== profile.id && (
                  <button
                    type="button" className="text-button" aria-label={`Remove ${p.display_name}`}
                    onClick={() => ask({
                      title: `Remove ${p.display_name}?`, confirm: 'Remove', danger: true,
                      body: 'Their wishes in this group are deleted and any gifts they reserved are released. Replace the invite link too if you don\'t want them to rejoin.',
                      onConfirm: () => run(async () => { await api.removeMember(group.id, p.id); await refresh(); toast(`${p.display_name} was removed`); }),
                    })}
                  >Remove</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {isOwner && (coloring
        ? <GroupColor group={group} close={() => setColoring(false)} />
        : <button type="button" className="button secondary" onClick={() => setColoring(true)}>Change group colour</button>)}

      {isOwner && (newName === null
        ? <button type="button" className="button quiet" onClick={() => setNewName(group.name)}>Rename {group.name}</button>
        : (
          <form
            className="card stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await run(async () => { await api.renameGroup(group.id, newName.trim()); await refreshAccount(); })) {
                setNewName(null); toast('Group renamed');
              }
            }}
          >
            <Field label="Group name" required maxLength={50} value={newName} onChange={(e) => setNewName(e.target.value)} />
            <button className="button" disabled={busy || !newName.trim()}>Save name</button>
            <button type="button" className="button quiet" onClick={() => setNewName(null)}>Cancel</button>
          </form>
        ))}

      <div className="two-up"><CreateGroup /><EnterCode /></div>

      <button
        type="button" className="button quiet danger-text"
        onClick={() => ask({
          title: `Leave ${group.name}?`, confirm: 'Leave group', danger: true,
          body: 'Your wishes in this group, including archived ones, are deleted, and any gifts you reserved are released.',
          onConfirm: async () => {
            if (await run(async () => { await api.removeMember(group.id, profile.id); await refreshAccount(); })) {
              toast(`You left ${group.name}`); go('/');
            }
          },
        })}
      >Leave {group.name}</button>
      {dialog}
    </Page>
  );
}
