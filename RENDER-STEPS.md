# DOVECHEK — Launch steps (Render)

Everything in this folder is ready to deploy. You do the accounts;
Render does the hosting. No code changes are needed.

## What you need

- A GitHub account (free) — to hold the code.
- A Render account (free to create; the server itself is ~$7.25/month,
  card required) — to run the site.
- A domain name — dovechek.com if it is free (about $10–15/year).
- A Gmail app password — so the site can send confirmation codes.

## Step 1 — Put the code on GitHub

1. Download `dovechek-public.zip` (Muse will give you the link) and
   unzip it on your laptop.
2. Go to github.com, sign in, click **New repository**, name it
   `dovechek`, leave it Public, click **Create repository**.
3. On the new repo page click **uploading an existing file**, drag in
   everything from the unzipped folder (all files and folders), then
   click **Commit changes**.
   - Do NOT upload the `server/node_modules` folder (it is big and
     Render installs it for you). It is already left out of the zip.

## Step 2 — Create the server on Render

1. Go to render.com, sign up / sign in.
2. Click **New +** → **Blueprint**, connect your GitHub account and
   pick the `dovechek` repo. Render finds `render.yaml` in it.
3. Click **Apply**. Render creates the web service and the disk.
   This takes a few minutes. The service is on the Starter plan
   ($7/month) plus a 1 GB disk ($0.25/month).
4. When it finishes, Render gives you a web address like
   `https://dovechek.onrender.com`. Open it — the app should load
   with empty states (no reports yet). That is correct for a fresh
   start.

## Step 3 — Email for the confirmation codes

Without this, nobody can confirm an account.

1. In your Google account, turn on 2-Step Verification, then create an
   **App password** (Google Account → Security → App passwords,
   name it "DOVECHEK").
2. In the Render dashboard, open the `dovechek` service → **Environment**
   and set:
   - `SMTP_HOST` = `smtp.gmail.com`
   - `SMTP_PORT` = `587`
   - `SMTP_USER` = `dovecallis@gmail.com`
   - `SMTP_PASS` = the 16-character app password from step 1
   - `SMTP_FROM` = `DOVECHEK <noreply@dovechek.com>` (change to your
     real address once the domain is live)
3. Save — Render restarts the service automatically.

## Step 4 — The domain (dovechek.com)

1. Buy the domain at a registrar (Namecheap, Cloudflare Registrar,
   or Google Domains). If `dovechek.com` is taken, tell Muse and we
   will pick another (e.g. `dovechek.app`).
2. In the Render dashboard, open the `dovechek` service → **Settings**
   → **Custom Domain** → add `dovechek.com` (and `www.dovechek.com`).
   Render shows you the DNS records to add.
3. At your registrar, add those DNS records (an `A` record and/or a
   `CNAME`, exactly as Render shows). DNS can take minutes to hours.
4. When it resolves, `https://dovechek.com` opens the app with a
   padlock. Render handles the HTTPS certificate for you.

## Step 5 — First launch checks

1. Open `https://dovechek.com` and create the first account — that
   account is automatically the **admin**. Keep its login safe.
2. Check the confirmation-code email arrives. If it does not, check
   spam, then check the SMTP values in Step 3.
3. Create one test report, check it shows on the map, then delete it.
4. Confirm `https://dovechek.com/api/health` shows `{"ok":true}`.
5. Full checklist: see `DEPLOY.md` (pre-launch checklist section).

## Costs

- Render Starter + 1 GB disk: ~**$7.25/month**.
- Domain: ~**$10–15/year**.
- Email (Gmail SMTP): free.
- Total first year: roughly **$100**.

## If something breaks

- Render dashboard → service → **Logs** shows the server log.
- `DEV_MODE` must stay `0` in production — never set it to `1` on
  the live site (it would expose email codes).
- The database lives on the Render disk — do not delete the disk.
