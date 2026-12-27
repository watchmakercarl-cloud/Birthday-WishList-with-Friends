# Little Wishes guide

A birthday wishlist app for groups of friends. The website is hosted by Cloudflare Pages and the accounts and wishes live in Supabase. Both are used on their free plans.

## Put it online

### 1. Database (Supabase)

1. Sign up at https://supabase.com and create a project on the **Free** plan. Pick a region near your friends. Save the database password somewhere safe; the app never needs it.
2. Open **SQL Editor**, paste in everything from `database/setup.sql`, and press **Run**. Do this once.
3. Open **Authentication > Sign In / Providers > Email** and turn **Confirm email** off. Set the minimum password length to 8.
   This matters: Supabase's built-in mailer only writes to members of your Supabase team, so your friends would never receive a confirmation email.
4. Copy two values: the **Project URL** and the **Publishable key** (Project Settings > API Keys). Both are safe to be public. Never use a *secret* or *service_role* key in this app.

### 2. Website (Cloudflare Pages)

Put the two values in a file called `.env.local` (copy `.env.example`), then build:

    npm install
    npm run build

Sign up at https://dash.cloudflare.com on the Free plan, then use either way:

- **Upload:** Workers & Pages > Create > Pages > upload assets. Name the project `little-wishes` and drop in the `dist` folder.
- **Command:** `npx wrangler login`, then `npx wrangler pages deploy dist --project-name little-wishes`

If Cloudflare creates a Worker (an address ending in `workers.dev`) instead of a Pages site, that works too and is also free.

Cloudflare then shows the real address. If the name is taken, it adds a few characters or you can choose another name.

To build automatically from a Git repository instead, use build command `npm run build`, output directory `dist`, and add the variables from `.env.example` under Settings > Variables. A project created by upload can't be switched to Git later; you'd make a new one.

### 3. Connect the two

In Supabase, open **Authentication > URL Configuration**. Set **Site URL** to your website address, and add the same address followed by `/**` under **Redirect URLs**.

### 4. Check the live site

Create your account and a group, then open the invite link on another phone with a second account. Add a wish on one, reserve it on the other, and release it. Add the site to an iPhone and an Android home screen.

## Look after it

- **Update the site.** Run `npm run build`, then upload the new `dist` folder to the same Cloudflare project.
- **Someone forgot their password.** In the Supabase SQL Editor, run this with their email and a temporary password. They can change it under Profile.

      update auth.users
      set encrypted_password = extensions.crypt('temporary-password', extensions.gen_salt('bf'))
      where email = 'friend@example.com';

- **Let people reset passwords themselves (optional, free).** Add an email sender under Authentication > Emails > SMTP Settings; a Gmail account with an app password works. In the **Reset password** email template, include `{{ .Token }}` so the email shows the code. Then set `VITE_EMAIL_RESET=true`, rebuild and upload again.
- **Give a group its own colour.** The organizer opens Groups and chooses **Change group colour**. Everyone in the group sees it.
- **Remove someone from a group.** The organizer can do it under Groups. Replace the invite link afterwards so they can't rejoin.
- **Stop new sign-ups.** Anyone with the address can make an account, though they see nothing without an invite. Once everyone is in, you can turn off "Allow new users to sign up" in Supabase.
- **Backups.** The Free plan has none. To save a copy, export tables from Supabase's Table Editor now and then.

## What it costs

$0 a month, with no card needed. The limits that could matter:

| Limit | What it means for you |
| --- | --- |
| Supabase pauses a free project after about a week of very little use | The site opens but can't load wishes. Supabase emails you first. Press **Restore** in the dashboard; nothing is lost. You have one year to do it. |
| 2 active free Supabase projects | This app uses one. |
| 500 MB database, 5 GB transfer a month, 50,000 users a month | Far more than groups of friends will use. |
| Cloudflare Pages: 500 builds a month | Only counts when you update the site. Visits are not limited. |

Stay on the Free plan in both dashboards and there is nothing to be billed for.

## Good to know

- **Who can see reservations.** Friends see "Reserved" but not by whom. The person whose wish it is sees nothing. Whoever owns the Supabase project could look up buyers in the `reservations` table, so don't peek at your own gifts. In a group of three, the others can also guess by elimination.
- **Archiving and reservations.** If a reserved wish is archived or deleted, the buyer sees that under "Gifts I'm getting". A wish restored within 14 days keeps its reservation; later than that, it comes back unreserved.
- **Emails aren't verified** while Confirm email is off, so a mistyped address still makes an account. Friends never see each other's email.
- **Reminders** appear inside the app, from 30 days before a birthday. There are no push notifications.

## Use your own domain later

Buy a domain anywhere, then open the Pages project > **Custom domains** > **Set up a domain** and follow the steps. Add the new address to Supabase's Site URL and Redirect URLs. The `pages.dev` address keeps working. Phones that installed the app from the old address should install it again from the new one.

## For developers

- `src/` is the app (React and TypeScript), `database/setup.sql` the schema and access rules, `public/` the icons and manifest.
- `npm run dev` starts it locally and `npm test` runs the unit tests.
- Database and full app tests use Docker, a local Supabase and Playwright. Point `.env.local` at `http://127.0.0.1:54321` with any key and `VITE_EMAIL_RESET=true`, then:

      ./tests/stack.sh
      node tests/gateway.mjs &
      npm run build && npx wrangler pages dev dist --port 4173 &
      npm run test:db
      npm run test:app

- `node tests/live.mjs https://your-site` checks a live site with two made-up accounts, then deletes them.
- Page addresses come after a `#`, so the site works on any static host without redirect rules.
