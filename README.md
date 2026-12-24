# CodeNoJutsu Portfolio

Felix's developer portfolio for the CodeNoJutsu brand, with a private admin dashboard.

- **Public site** (`public/`): Home, About, Work, Team and Contact pages. Static HTML, CSS and JS with no build step.
- **API** (`api/index.js` + `lib/`): one Vercel serverless function that talks to a Neon Postgres database.
- **Installable app**: `manifest.webmanifest` + `sw.js` make the site installable and usable offline.

## Admin dashboard

Open it by tapping the logo in the footer **five times**, or go to `/admin/`.

| Who | Can do |
| --- | --- |
| Owner (admin) | Projects, team, profile photo, messages, invite/disable/remove staff, reset staff passwords, activity log, email settings |
| Invited staff | Manage the Team page, change own password |

- **First sign-in**: the dashboard asks for a one-time setup code to create the owner account, then shows a recovery code. Keep it safe.
- **Forgot password**: the owner can use the recovery code on the sign-in page, or get an email link once email is set up. The owner can reset any staff password from *Staff & Access*.
- **Activity**: every sign-in, change and contact message is logged with who, what, when and IP.

## Contact form email

Messages are always saved in the dashboard under *Messages*. To also receive them in Gmail, create a [Gmail app password](https://myaccount.google.com/apppasswords) (needs 2-Step Verification) and enter your Gmail address and the app password in *Settings*.

## Running it

Environment variables (set in Vercel):

| Name | Required | What |
| --- | --- | --- |
| `DATABASE_URL` | yes | Neon Postgres connection string |
| `SESSION_SECRET` | no | Signs login cookies. If unset, one is generated and stored in the database |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `CONTACT_EMAIL` | no | Override the email settings from the dashboard |
| `SITE_URL` | no | Public URL used in invite and reset links |

Database: run `db/schema.sql` then `db/seed.sql` on a new database.

Local preview:

```bash
npm install
DATABASE_URL=postgres://... npm run dev   # http://localhost:3000
```

## Placeholders

LinkedIn and X links in the footer are still `#`. Search the HTML for `EDIT`.

## Security notes

- Sessions: the cookie lasts only while the browser is open, the dashboard signs out after 15 minutes idle (server: 20), and no session lives past 8 hours. Leaving the dashboard page signs out at once; switching away for more than a minute signs out on return (except while choosing a photo).
- Ten failed sign-in, recovery or password attempts from one network in 15 minutes block that network for 15 minutes.
- Uploaded images are checked by their file bytes, not just their name.
- `vercel.json` sets a Content-Security-Policy. The two small inline `<script>` blocks in each page's `<head>` are allowed by their SHA-256 hash, so if you change either one, update its hash in `vercel.json` (any new inline script or `onclick` attribute will be blocked).
