// Two made-up friends use the real site and database, then delete their accounts.
//   node tests/live.mjs https://your-site.pages.dev
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const SITE = process.argv[2].replace(/\/$/, '');
const run = Date.now();
const browser = await chromium.launch();
const step = (t) => console.log(`ok  ${t}`);
const see = (p, t) => p.getByText(t).first().waitFor();
const btn = (p, name) => p.getByRole('button', { name, exact: true });
const signedUp = [];
let failed = false;

async function open(device) {
  const p = await (await browser.newContext(device)).newPage();
  p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => { failed = true; console.log('PAGE ERROR', e.message); });
  p.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/logout')) console.log(`    ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
  return p;
}
async function join(p, name, month, day) {
  await p.getByLabel('Email').fill(`lw-test-${name.toLowerCase()}-${run}@example.com`);
  await p.getByLabel('Password').fill(`test-${run}-password`);
  await btn(p, 'Create account').click();
  await p.getByLabel('Your name').waitFor();
  signedUp.push(p);
  await p.getByLabel('Your name').fill(name);
  await p.getByLabel('Month').selectOption(String(month));
  await p.getByLabel('Day').selectOption(String(day));
  await btn(p, 'Continue').click();
}

const ana = await open(devices['iPhone 14']);
const ben = await open(devices['Pixel 7']);
try {
  await ana.goto(SITE);
  await btn(ana, 'Create an account').click();
  await join(ana, 'TestAna', 2, 29);
  await ana.getByLabel('Group name').fill('Live test');
  await btn(ana, 'Create group').click();
  await see(ana, "It's just you so far");
  step('sign-up and group creation');

  await ana.getByRole('link', { name: /^Current group/ }).click();
  const code = (await ana.locator('.invite-code').innerText()).slice(-9).replace('-', '');
  await ben.goto(`${SITE}/#/join/${code}`);
  await see(ben, 'Live test');
  await join(ben, 'TestBen', 7, 4);
  await btn(ben, 'Join group').click();
  await see(ben, "Everyone's wishlists");
  step('second friend joined');

  await btn(ana, 'Change group colour').click();
  await ana.getByLabel('Cyan').check({ force: true });
  await btn(ana, 'Save colour').click();
  await see(ana, 'Group colour saved');
  await ben.reload();
  await see(ben, "Everyone's wishlists");
  assert.equal(await ben.evaluate(() => document.documentElement.style.getPropertyValue('--accent')), '#00f0ff');
  step('organizer changes the group colour and a friend sees it');

  for (let i = 1; i <= 5; i++) {
    await ana.getByRole('link', { name: 'My wishes' }).click();
    await ana.getByRole('link', { name: /^Add (a|your first) wish$/ }).click();
    await ana.getByLabel('What is it?').fill(`Wish ${i}`);
    if (i > 1) await ana.getByLabel('Shopping link').fill(`amazon.com/dp/${i}`);
    await btn(ana, 'Add wish').click();
    await see(ana, `${i}/5`);
  }
  assert.equal(await ana.getByRole('link', { name: 'Add a wish' }).count(), 0);
  step('five wishes added, no room for a sixth');

  await ana.getByRole('link', { name: 'Edit Wish 1' }).click();
  await ana.getByLabel('What is it?').fill('Teapot');
  await btn(ana, 'Save changes').click();
  await see(ana, 'Teapot');
  await btn(ana, 'Archive Wish 2').click();
  await see(ana, '4/5');
  await ana.getByRole('link', { name: 'Archived wishes' }).click();
  await btn(ana, 'Restore Wish 2').click();
  await see(ana, 'Nothing archived');
  step('edit, archive and restore');

  await ben.getByRole('link', { name: 'Birthdays' }).click();
  await ben.locator('a.row', { hasText: 'TestAna' }).click();
  const gift = ben.locator('.wish', { hasText: 'Teapot' });
  await gift.getByRole('button', { name: "I'll get this" }).click();
  await gift.getByText("You're getting this").waitFor();
  await ana.getByRole('link', { name: 'My wishes' }).click();
  await see(ana, 'Teapot');
  assert.ok(!/getting this/.test(await ana.locator('.wish-list').innerText()));
  await gift.getByRole('button', { name: 'Release it' }).click();
  await gift.getByRole('button', { name: "I'll get this" }).waitFor();
  await ben.reload();
  await gift.waitFor();
  step("friend sees the list, reserves and releases; the owner isn't told");
} catch (e) {
  failed = true;
  console.log('PROBLEM', e.message.split('\n').slice(0, 5).join('\n'));
}
for (const p of signedUp) {
  try {
    await p.getByRole('link', { name: 'Profile' }).click();
    await btn(p, 'Delete my account').click();
    await btn(p.getByRole('dialog'), 'Delete my account').click();
    await see(p, 'Welcome back');
    step('test account deleted');
  } catch (e) { failed = true; console.log('CLEANUP FAILED', e.message.split('\n')[0]); }
}
await browser.close();
console.log(failed ? '\nProblems found.' : '\nEverything passed.');
process.exit(failed ? 1 : 0);
