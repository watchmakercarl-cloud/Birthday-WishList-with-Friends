// Walks through the whole app as friends on phones, against the production build.
// Needs tests/stack.sh, tests/gateway.mjs, a build pointing at the local
// Supabase, and `npx wrangler pages dev dist --port 4173`. See GUIDE.md.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const SITE = 'http://127.0.0.1:4173';
const OUT = new URL('./output/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const run = Date.now();
const browser = await chromium.launch();
const problems = [];
const step = (text) => console.log(`ok  ${text}`);

async function open(name, device) {
  const context = await browser.newContext({ ...device, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 4|INTERNET_DISCONNECTED/.test(m.text())) problems.push(`${name}: ${m.text()}`); });
  return page;
}
const btn = (p, name, exact = false) => p.getByRole('button', { name, exact });
const link = (p, name) => p.getByRole('link', { name });
const see = (p, text) => p.getByText(text).first().waitFor();
async function shot(p, name) {
  await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}${name}.png`, fullPage: true });
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 0) problems.push(`${name}: scrolls sideways by ${overflow}px`);
  const small = await p.evaluate(() => [...document.querySelectorAll('button, .button, .nav a, .row, .icon-button, .text-link, .shop-link')]
    .filter((e) => e.checkVisibility() && !e.closest('.toast')).map((e) => [e.textContent, e.getBoundingClientRect().height]).filter(([, h]) => h > 0 && h < 43.9));
  if (small.length) problems.push(`${name}: small touch targets ${JSON.stringify(small)}`);
}
async function profile(p, name, days, face) {
  const d = new Date(Date.now() + days * 864e5);
  await p.getByLabel('Your name').fill(name);
  await p.getByLabel('Month').selectOption(String(d.getMonth() + 1));
  await p.getByLabel('Day').selectOption(String(d.getDate()));
  await p.getByLabel(face).check({ force: true });
}
async function signUp(p, email) {
  await p.getByLabel('Email').fill(email);
  await p.getByLabel('Password').fill('first-password');
  await btn(p, 'Create account', true).click();
}
async function addWish(p, title, url, notes) {
  await p.goto(`${SITE}/wishes/new`);
  await p.getByLabel('What is it?').fill(title);
  if (url) await p.getByLabel('Shopping link').fill(url);
  if (notes) await p.getByLabel('Notes').fill(notes);
  await btn(p, 'Add wish').click();
  await p.waitForURL('**/wishes');
  await see(p, title);
}

try {
  const ana = await open('ana', devices['iPhone 14']);
  const ben = await open('ben', devices['Pixel 7']);
  const cat = await open('cat', { viewport: { width: 1280, height: 860 } });

  await ana.goto(SITE);
  await shot(ana, '01-sign-in');
  await ana.getByLabel('Email').fill(`nobody-${run}@example.com`);
  await ana.getByLabel('Password').fill('wrong-password');
  await btn(ana, 'Sign in', true).click();
  await see(ana, "don't match");
  await btn(ana, 'Create an account').click();
  await signUp(ana, `ana-${run}@example.com`);
  await ana.getByLabel('Month').selectOption('2');
  await ana.getByLabel('Day').selectOption('29');
  await see(ana, 'When it isn\'t a leap year');
  await shot(ana, '02-profile-setup');
  await profile(ana, 'Ana', 4, '🦊');
  await btn(ana, 'Continue').click();
  step('account created, wrong password explained, February 29 offered');

  await ana.getByLabel('Group name').fill('Sunday Brunch Crew');
  await shot(ana, '03-first-group');
  await btn(ana, 'Create group').click();
  await see(ana, "It's just you so far");
  await link(ana, /^Current group/).click();
  const code = (await ana.locator('.invite-code').innerText()).slice(-9).replace('-', '');
  step(`group created, invite code has ${code.length} characters`);
  assert.equal(code.length, 8);

  await Promise.all([[ben, 'Ben', 60, '🐻'], [cat, 'Cat', -3, '🌷']].map(async ([p, name, days, face]) => {
    await p.goto(`${SITE}/#/join/${code}`);
    await see(p, 'Sunday Brunch Crew');
    if (p === ben) await shot(p, '04-invitation');
    await signUp(p, `${name.toLowerCase()}-${run}@example.com`);
    await p.getByLabel('Your name').waitFor();
    await profile(p, name, days, face);
    await btn(p, 'Continue').click();
    await btn(p, 'Join group').click();
    await see(p, "Everyone's wishlists");
  }));
  step('two friends joined through the invitation link');

  const items = [
    ['Blue enamel teapot', 'amazon.com/dp/B0TEAPOT', 'The 1.2 liter one, not the big one.'],
    ['Linen apron', ''],
    ['Pocket field guide to birds', 'Check this out! https://a.co/d/birds'],
    ['Lavender candle', 'https://www.google.com/shopping/product/42', 'Any size.\nNot vanilla, please.'],
  ];
  await ana.goto(`${SITE}/wishes/new`);
  await ana.getByLabel('What is it?').fill('Bad link');
  await see(ana, 'Want to add a link?');
  await ana.getByLabel('Shopping link').fill('not a link');
  await btn(ana, 'Add wish').click();
  await see(ana, 'Paste the full web address');
  await shot(ana, '05-add-wish');
  for (const item of items) await addWish(ana, ...item);
  await see(ana, '4/5');
  assert.equal(await ana.locator('.wish', { hasText: 'Linen apron' }).locator('.shop-link').count(), 0);
  // Two tabs adding a fifth at once: the database lets only one through.
  const tab = await ana.context().newPage();
  for (const p of [ana, tab]) {
    await p.goto(`${SITE}/wishes/new`);
    await p.getByLabel('What is it?').fill('Wool socks');
    await p.getByLabel('Shopping link').fill('https://example.com/socks');
  }
  await Promise.all([ana, tab].map((p) => btn(p, 'Add wish').click()));
  await Promise.any([ana, tab].map((p) => p.getByText('You already have five active wishes here').waitFor()));
  await tab.close();
  await ana.goto(`${SITE}/wishes`);
  await see(ana, '5/5');
  assert.equal(await link(ana, 'Add a wish').count(), 0);
  await shot(ana, '06-my-wishes-full');
  await ana.goto(`${SITE}/wishes/new`);
  await see(ana, 'Your list is full');
  step('five wishes added; a sixth is refused by the screen and the database');

  await ana.goto(`${SITE}/wishes`);
  await link(ana, 'Edit Linen apron').click();
  await ana.getByLabel('What is it?').fill('Linen apron, green');
  await btn(ana, 'Save changes').click();
  await see(ana, 'Linen apron, green');
  await btn(ana, 'Archive Wool socks').click();
  await see(ana, '4/5');
  await btn(ana, 'Undo').click();
  await see(ana, '5/5');
  await btn(ana, 'Archive Wool socks').click();
  await see(ana, '4/5');
  await link(ana, 'Archived wishes').click();
  await see(ana, 'Wool socks');
  await shot(ana, '07-archived');
  await btn(ana, 'Restore Wool socks').click();
  await see(ana, 'Nothing archived');
  await see(ana, 'Back on your list');
  step('edit, archive, undo and restore');

  await cat.goto(SITE);
  await ben.goto(SITE);
  await see(ben, "Ana's birthday is in 4 days");
  await shot(ben, '08-dashboard');
  await cat.goto(SITE);
  await see(cat, "Ana's birthday is in 4 days");
  await shot(cat, '08-dashboard-desktop');
  await link(ben, /^Birthdays/).click();
  const order = await ben.locator('.rows strong').allInnerTexts();
  assert.deepEqual(order.filter((t) => /Ana|Ben|Cat/.test(t)), ['Ana', 'Ben', 'Cat']);
  await shot(ben, '09-birthdays');
  step('dashboard, reminders and birthday order');

  for (const p of [ben, cat]) { await p.goto(SITE); await p.locator('.rows a.row', { hasText: 'Ana' }).click(); await see(p, 'Blue enamel teapot'); }
  // Both tap the same gift at the same moment.
  await Promise.all([ben, cat].map((p) => p.locator('.wish', { hasText: 'teapot' }).getByRole('button').click()));
  await Promise.any([ben, cat].map((p) => p.getByText('Someone just reserved this one').waitFor()));
  await Promise.all([ben, cat].map((p) => p.locator('.wish-mine, .wish-reserved', { hasText: 'teapot' }).waitFor()));
  const states = await Promise.all([ben, cat].map((p) => p.locator('.wish', { hasText: 'teapot' }).getAttribute('class')));
  assert.deepEqual(states.map((s) => s.match(/wish-(mine|reserved)/)[1]).sort(), ['mine', 'reserved']);
  const [buyer, other] = states[0].includes('mine') ? [ben, cat] : [cat, ben];
  const buyerName = buyer === ben ? 'Ben' : 'Cat';
  assert.ok(!(await other.locator('.wish-list').innerText()).includes(buyerName));
  await shot(ben, '10-friend-list');
  await shot(cat, '10-friend-list-desktop');
  await ana.goto(`${SITE}/wishes`);
  await see(ana, 'Blue enamel teapot');
  assert.ok(!/You're getting|A friend is getting/.test(await ana.locator('.wish-list').innerText()));
  await buyer.goto(`${SITE}/gifts`);
  await see(buyer, 'For Ana');
  await shot(buyer, '11-gifts');
  await btn(buyer, 'Release it').click();
  await see(buyer, 'Nothing reserved yet');
  await other.reload();
  await other.locator('.wish-available', { hasText: 'teapot' }).waitFor();
  step('simultaneous reservation: one wins, buyer stays private, owner sees nothing, release works');

  await addWish(cat, 'Red scarf', 'https://www.target.com/p/scarf');
  await see(cat, 'Birthday over? Start fresh');
  await cat.goto(SITE);
  await see(cat, 'Hope you had a lovely birthday');
  await btn(cat, /^Dismiss: Hope/).click();
  await cat.reload();
  await see(cat, "Everyone's wishlists");
  assert.equal(await cat.getByText('Hope you had a lovely birthday').count(), 0);
  await cat.goto(`${SITE}/wishes`);
  await btn(cat, 'Archive my whole list').click();
  await shot(cat, '12-archive-all');
  await btn(cat, 'Archive 1 wish').click();
  await see(cat, 'What would make you smile?');
  step('after-birthday reminder, dismissing it, and archiving the whole list');

  await link(ben, 'Profile').click();
  await profile(ben, 'Benny', 1, '🐻');
  await btn(ben, 'Save profile').click();
  await see(ben, 'Profile saved');
  await shot(ben, '13-profile');
  await ana.goto(SITE);
  await ana.locator('.hero', { hasText: 'Benny' }).waitFor();
  await see(ana, "Benny's birthday is tomorrow");
  step('birthday edited and seen by another member');

  await ben.goto(`${SITE}/groups`);
  await ben.getByLabel('Group name').fill('Cousins');
  await btn(ben, 'Create group').click();
  await see(ben, "It's just you so far");
  await link(ben, 'My wishes').click();
  await see(ben, '0/5');
  await link(ben, /^Current group/).click();
  await shot(ben, '14-groups');
  const accent = (p) => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  const violet = await accent(ben);
  await btn(ben, 'Change group colour').click();
  await ben.getByLabel('Green').check({ force: true });
  assert.equal(await accent(ben), '#2bff88', 'previews at once');
  await btn(ben, 'Cancel').click();
  assert.equal(await accent(ben), violet, 'cancel undoes the preview');
  await btn(ben, 'Change group colour').click();
  await ben.getByLabel('Custom').fill('#000080');
  await see(ben, 'This one is dark');
  await ben.getByLabel('Green').check({ force: true });
  await shot(ben, '14b-colour-picker');
  await btn(ben, 'Save colour').click();
  await see(ben, 'Group colour saved');
  await ben.reload();
  await btn(ben, 'Change group colour').waitFor();
  assert.equal(await accent(ben), '#2bff88', 'kept after a reload');
  await link(ben, 'Home').click();
  await shot(ben, '14c-green-home');
  await link(ben, 'Groups').click();
  step('organizer picks a group colour, with preview and cancel');
  await btn(ben, /Sunday Brunch Crew/).first().click();
  await link(ben, /Ana/).first().waitFor();
  await ben.reload();
  await link(ben, /Ana/).first().waitFor();
  assert.equal(await accent(ben), violet, 'the other group keeps its own colour');
  await ben.goto(`${SITE}/groups`);
  await see(ben, 'People in Sunday Brunch Crew');
  await see(ben, 'Organizer');
  assert.equal(await btn(ben, 'Change group colour').count(), 0, 'members cannot change it');
  await ben.goto(SITE);
  step('second group, switching, and the choice is remembered');

  await ana.goto(`${SITE}/groups`);
  await btn(ana, 'Replace this link').click();
  await btn(ana, 'Replace link', true).click();
  await see(ana, 'New invite link ready');
  const stale = await open('visitor', devices['iPhone SE']);
  await stale.goto(`${SITE}/join/${code}`);
  await see(stale, "isn't active any more");
  await shot(stale, '15-stale-invite-small-phone');
  step('replaced invite stops working');

  await ana.goto(`${SITE}/me`);
  await btn(ana, 'Sign out').click();
  await btn(ana, 'Forgot password?').click();
  await ana.getByLabel('Email').fill(`ana-${run}@example.com`);
  await btn(ana, 'Email me a code').click();
  await see(ana, 'We sent a code');
  const inbox = await (await fetch(`http://127.0.0.1:54324/api/v1/search?query=to:ana-${run}@example.com`)).json();
  assert.equal(inbox.messages.length, 1, 'reset email sent');
  // The local email template has only a link (GUIDE.md adds the code for the
  // real site), so ask the auth service for a code the way an admin can.
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ role: 'service_role', exp: Math.floor(Date.now() / 1000) + 60 })}`;
  const jwt = `${body}.${createHmac('sha256', 'local-testing-only-jwt-secret-not-for-production').update(body).digest('base64url')}`;
  const issued = await (await fetch('http://127.0.0.1:54329/admin/generate_link', {
    method: 'POST', headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'recovery', email: `ana-${run}@example.com` }),
  })).json();
  await ana.getByLabel('Code').fill('000000');
  await ana.getByLabel('New password').fill('second-password');
  await btn(ana, 'Save and sign in').click();
  await see(ana, 'That code is wrong');
  await ana.getByLabel('Code').fill(issued.email_otp);
  await btn(ana, 'Save and sign in').click();
  await see(ana, "Everyone's wishlists");
  step('password reset: wrong code refused, real code works');

  await ana.goto(`${SITE}/install`);
  await shot(ana, '16-install');
  const cdp = await ana.context().newCDPSession(ana);
  const manifest = await cdp.send('Page.getAppManifest');
  assert.deepEqual(manifest.errors, []);
  const install = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(install.installabilityErrors.filter((e) => e.errorId !== 'in-incognito'), []);
  await ana.evaluate(() => navigator.serviceWorker.ready);
  await ana.reload();
  await ana.context().setOffline(true);
  await ana.goto(`${SITE}/birthdays`);
  await ana.getByText(/You're offline|Can't reach Little Wishes/).waitFor({ timeout: 3000 });
  await shot(ana, '17-offline');
  await ana.context().setOffline(false);
  await btn(ana, 'Try again').click();
  await see(ana, 'Birthdays');
  await ana.goto(`${SITE}/?text=${encodeURIComponent('Enamel mug https://a.co/d/mug')}`);
  await ana.getByText('Your list is full').waitFor();
  step('installable, opens offline with a clear message, recovers');

  await cat.goto(`${SITE}/me`);
  await btn(cat, 'Delete my account').click();
  await btn(cat.getByRole('dialog'), 'Delete my account').click();
  await see(cat, 'Welcome back');
  await ana.goto(SITE);
  await see(ana, "Everyone's wishlists");
  assert.equal(await link(ana, /Cat/).count(), 0);
  step('account deleted and gone from the group');
} catch (error) {
  problems.push(error.stack.split('\n').slice(0, 12).join('\n'));
  let i = 0;
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${OUT}failure-${i++}.png` }).catch(() => {});
}
await browser.close();
if (problems.length) { console.error('\nPROBLEMS\n' + problems.join('\n')); process.exit(1); }
console.log('\nEverything passed.');
