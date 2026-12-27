// Checks the database rules through the same public API the website uses.
// Run after tests/stack.sh and tests/gateway.mjs:  node --test tests/db.test.mjs
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { createClient } from '@supabase/supabase-js';

const make = () => createClient('http://127.0.0.1:54321', 'sb_publishable_local', { auth: { persistSession: false } });
const run = Date.now();
const wish = (p, group_id, title = 'Teapot') => ({ group_id, owner_id: p.id, title, url: 'https://shop.example.com/x' });

async function person(name) {
  const db = make();
  const { data, error } = await db.auth.signUp({ email: `${name}-${run}@example.com`, password: 'test-password' });
  assert.equal(error, null);
  const id = data.user.id;
  const made = await db.from('profiles').insert({ id, display_name: name, birth_month: 2, birth_day: 29 });
  assert.equal(made.error, null);
  return { db, id };
}
async function rpc(p, name, args) {
  const { data, error } = await p.db.rpc(name, args);
  assert.equal(error, null, `${name}: ${error?.message}`);
  return data;
}
async function add(p, gid, title) {
  assert.equal((await p.db.from('wishes').insert(wish(p, gid, title))).error, null);
  return (await p.db.from('wishes').select('id').eq('owner_id', p.id).eq('group_id', gid).eq('title', title).single()).data.id;
}

let ana, ben, cat, stranger, gid, code;
before(async () => {
  [ana, ben, cat, stranger] = await Promise.all(['ana', 'ben', 'cat', 'stranger'].map(person));
  gid = await rpc(ana, 'create_group', { group_name: 'Friends' });
  code = (await ana.db.from('groups').select('invite_code').single()).data.invite_code;
  for (const p of [ben, cat]) assert.equal(await rpc(p, 'join_group', { code }), gid);
});

test('invites: readable before sign-in with the code only, forgiving about format', async () => {
  const anon = { db: make() };
  const lower = `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase();
  assert.deepEqual(await rpc(anon, 'preview_invite', { code: lower }), [{ group_name: 'Friends', member_count: 3 }]);
  assert.deepEqual(await rpc(anon, 'preview_invite', { code: 'WRONG234' }), []);
  assert.equal((await stranger.db.rpc('join_group', { code: 'WRONG234' })).error.message, 'invite_not_found');
  assert.equal(await rpc(ben, 'join_group', { code }), gid, 'joining twice is harmless');
});

test('only the organizer sets the group color, and only to a real color', async () => {
  const color = async (p) => (await p.db.from('groups').select('color').eq('id', gid).single()).data?.color;
  assert.equal(await color(ben), null);
  await ben.db.from('groups').update({ color: '#ff0000' }).eq('id', gid);
  await stranger.db.from('groups').update({ color: '#ff0000' }).eq('id', gid);
  assert.equal(await color(ana), null, 'members and strangers cannot change it');
  assert.equal((await ana.db.from('groups').update({ color: '#00f0ff' }).eq('id', gid)).error, null);
  assert.equal(await color(ben), '#00f0ff', 'members see it');
  for (const bad of ['red', '#FFF', 'url(x)', '#00f0ff;']) {
    assert.ok((await ana.db.from('groups').update({ color: bad }).eq('id', gid)).error, bad);
  }
  assert.equal((await ana.db.from('groups').update({ color: null }).eq('id', gid)).error, null);
});

test('signed-out visitors can read and call nothing else', async () => {
  const db = make();
  for (const t of ['profiles', 'groups', 'group_members', 'wishes', 'reservations']) {
    assert.ok((await db.from(t).select('*')).error, t);
  }
  for (const [f, a] of [['get_group_wishes', { gid }], ['join_group', { code }], ['delete_my_account', {}]]) {
    assert.ok((await db.rpc(f, a)).error, f);
  }
});

test('people outside the group see nothing', async () => {
  await add(ana, gid, 'Private teapot');
  assert.deepEqual((await stranger.db.from('profiles').select('id')).data, [{ id: stranger.id }]);
  for (const t of ['groups', 'group_members', 'wishes']) {
    assert.deepEqual((await stranger.db.from(t).select()).data, [], t);
  }
  assert.deepEqual(await rpc(stranger, 'get_group_wishes', { gid }), []);
  assert.ok((await stranger.db.from('wishes').insert(wish(stranger, gid))).error);
  assert.ok((await stranger.db.from('group_members').insert({ group_id: gid, user_id: stranger.id })).error);
  const wid = (await ana.db.from('wishes').select('id').limit(1).single()).data.id;
  assert.equal((await stranger.db.rpc('reserve_wish', { wid })).error.message, 'wish_unavailable');
});

test('members see active wishes but cannot change other people', async () => {
  const wid = await add(ana, gid, 'Lamp');
  assert.ok((await rpc(ben, 'get_group_wishes', { gid })).some((w) => w.id === wid && w.status === 'available'));
  await ben.db.from('wishes').update({ title: 'Hacked' }).eq('id', wid);
  await ben.db.from('wishes').delete().eq('id', wid);
  await ben.db.from('profiles').update({ display_name: 'Hacked' }).eq('id', ana.id);
  await ben.db.from('group_members').delete().eq('user_id', ana.id);
  assert.ok((await ben.db.from('wishes').insert(wish(ana, gid))).error, 'adding to someone else');
  assert.ok((await ben.db.from('group_members').update({ role: 'owner' }).eq('user_id', ben.id)).error, 'self-promotion');
  assert.ok((await ben.db.rpc('reset_invite_code', { gid })).error);
  assert.equal((await ana.db.from('wishes').select('title').eq('id', wid).single()).data.title, 'Lamp');
  assert.equal((await ana.db.from('profiles').select('display_name').eq('id', ana.id).single()).data.display_name, 'ana');
});

test('bad data is refused', async () => {
  for (const [m, d] of [[2, 30], [4, 31], [13, 1], [0, 1], [1, 0]]) {
    assert.ok((await ana.db.from('profiles').update({ birth_month: m, birth_day: d }).eq('id', ana.id)).error, `${m}/${d}`);
  }
  for (const url of ['javascript:alert(1)', 'https://a b.com', '']) {
    assert.ok((await cat.db.from('wishes').insert({ ...wish(cat, gid), url })).error, url);
  }
  assert.ok((await cat.db.from('wishes').insert(wish(cat, gid, '  '))).error);
  assert.equal((await cat.db.from('wishes').insert({ ...wish(cat, gid, 'No link'), url: null })).error, null, 'the link is optional');
  await cat.db.from('wishes').delete().eq('owner_id', cat.id);
});

test('five active wishes at most, even when added at the same moment', async () => {
  const tries = await Promise.all(Array.from({ length: 12 }, (_, i) => ben.db.from('wishes').insert(wish(ben, gid, `Race ${i}`))));
  assert.equal(tries.filter((t) => !t.error).length, 5);
  assert.ok(tries.filter((t) => t.error).every((t) => t.error.message === 'wish_limit_reached'));

  const mine = (await ben.db.from('wishes').select('id').eq('owner_id', ben.id)).data;
  const now = new Date().toISOString();
  await ben.db.from('wishes').update({ archived_at: now }).eq('id', mine[0].id);
  assert.equal((await ben.db.from('wishes').insert(wish(ben, gid, 'Replacement'))).error, null);
  assert.equal((await ben.db.from('wishes').update({ archived_at: null }).eq('id', mine[0].id)).error.message, 'wish_limit_reached');
  assert.equal((await ben.db.from('wishes').update({ title: 'Edited' }).eq('id', mine[1].id)).error, null, 'editing at 5/5');

  assert.equal((await ana.db.from('wishes').select('id').eq('id', mine[0].id)).data.length, 0, 'archived is private');
  await ben.db.from('wishes').update({ archived_at: now }).eq('owner_id', ben.id).is('archived_at', null);
  // One statement restoring all six must fail as a whole.
  assert.equal((await ben.db.from('wishes').update({ archived_at: null }).eq('owner_id', ben.id)).error.message, 'wish_limit_reached');
  const bulk = await ben.db.from('wishes').insert(Array.from({ length: 6 }, (_, i) => wish(ben, gid, `Bulk ${i}`)));
  assert.equal(bulk.error.message, 'wish_limit_reached');
});

test('only one of two simultaneous reservations wins, and the buyer stays secret', async () => {
  for (let round = 0; round < 5; round++) {
    const wid = await add(ana, gid, `Race gift ${round}`);
    const results = await Promise.all([ben, cat].map((p) => p.db.rpc('reserve_wish', { wid })));
    assert.equal(results.filter((r) => !r.error).length, 1);
    assert.equal(results.find((r) => r.error).error.message, 'already_reserved');
    const [winner, loser] = results[0].error ? [cat, ben] : [ben, cat];

    const seen = async (p) => (await rpc(p, 'get_group_wishes', { gid })).find((w) => w.id === wid);
    assert.equal((await seen(winner)).status, 'mine');
    assert.equal((await seen(loser)).status, 'reserved');
    assert.ok(!JSON.stringify(await seen(loser)).includes(winner.id));
    assert.equal((await seen(ana)).status, null, 'the owner is told nothing');
    for (const p of [loser, ana, winner]) assert.ok((await p.db.from('reservations').select('id')).error);
    assert.ok((await ana.db.from('wishes').select('id, xmax')).error, 'lock columns are hidden');
    assert.ok(!(await rpc(loser, 'my_reservations', { gid })).some((r) => r.wish_id === wid));

    await rpc(loser, 'release_wish', { wid });
    assert.equal((await seen(loser)).status, 'reserved', "cannot release someone else's");
    await rpc(winner, 'release_wish', { wid });
    assert.equal((await seen(loser)).status, 'available');
    await ana.db.from('wishes').delete().eq('id', wid);
  }
  const own = await add(ana, gid, 'Own');
  assert.equal((await ana.db.rpc('reserve_wish', { wid: own })).error.message, 'own_wish');
});

test('the buyer is told when a reserved wish is archived or deleted', async () => {
  await ana.db.from('wishes').delete().eq('owner_id', ana.id);
  const wid = await add(ana, gid, 'Scarf');
  await rpc(cat, 'reserve_wish', { wid });
  const state = async () => (await rpc(cat, 'my_reservations', { gid })).find((r) => r.reserved_title === 'Scarf');
  await ana.db.from('wishes').update({ archived_at: new Date().toISOString() }).eq('id', wid);
  assert.equal((await state()).wish_state, 'archived');
  await ana.db.from('wishes').update({ archived_at: null }).eq('id', wid);
  assert.equal((await state()).wish_state, 'active', 'a quick undo keeps the reservation');
  await ana.db.from('wishes').update({ archived_at: '2020-01-01' }).eq('id', wid);
  await ana.db.from('wishes').update({ archived_at: null }).eq('id', wid);
  assert.equal(await state(), undefined, 'an old wish comes back unreserved');
  await rpc(cat, 'reserve_wish', { wid });
  assert.equal((await ana.db.from('wishes').delete().eq('id', wid)).error, null);
  assert.equal((await state()).wish_state, 'deleted');
  await rpc(cat, 'release_reservation', { rid: (await state()).id });
  assert.equal(await state(), undefined);
});

test('groups are separate; leaving hands over ownership; deleting an account cleans up', async () => {
  const [dee, eli] = await Promise.all(['dee', 'eli'].map(person));
  const g2 = await rpc(dee, 'create_group', { group_name: 'Second' });
  const c2 = (await dee.db.from('groups').select('invite_code').single()).data.invite_code;
  await rpc(eli, 'join_group', { code: c2 });
  await rpc(eli, 'join_group', { code });
  assert.equal((await eli.db.from('groups').select('id')).data.length, 2);
  for (let i = 0; i < 5; i++) await add(eli, g2, `Second ${i}`);
  await add(eli, gid, 'First group has its own five');
  assert.equal((await rpc(dee, 'get_group_wishes', { gid: g2 })).length, 5);
  assert.deepEqual((await dee.db.from('profiles').select('id')).data.map((p) => p.id).sort(), [dee.id, eli.id].sort());

  const reset = await rpc(dee, 'reset_invite_code', { gid: g2 });
  assert.notEqual(reset, c2);
  assert.equal((await stranger.db.rpc('join_group', { code: c2 })).error.message, 'invite_not_found');

  const wid = (await rpc(dee, 'get_group_wishes', { gid: g2 }))[0].id;
  await rpc(dee, 'reserve_wish', { wid });
  await rpc(dee, 'delete_my_account');
  const left = (await eli.db.from('group_members').select('user_id, role').eq('group_id', g2)).data;
  assert.deepEqual(left, [{ user_id: eli.id, role: 'owner' }]);
  assert.ok((await make().auth.signInWithPassword({ email: `dee-${run}@example.com`, password: 'test-password' })).error);

  assert.equal((await eli.db.from('group_members').delete().eq('group_id', g2).eq('user_id', eli.id)).error, null);
  assert.equal((await rpc({ db: make() }, 'preview_invite', { code: reset })).length, 0, 'empty group is gone');
});
