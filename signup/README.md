# Sign-up: email-verified lead-magnet downloads (optional)

Free stack: Cloudflare Pages (+ Functions) for the site, Supabase for the sign-up list, Resend for the confirm email.

**Flow:** comment KEYWORD > the bot DMs `<site>/<kit>` > first name + email + consent > `POST /api/signup` >
an unverified row in Supabase and a "Confirm and download" email > `/api/verify?t=...` marks it verified and opens
`/get/<kit>-<token>` (the download page).

| Piece | Where |
|---|---|
| Sign-up, "check your email", "link expired", hub and privacy pages | `python solo.py site` > `site/` (from `brand/kits.json`) |
| `/api/signup`, `/api/verify` | `signup/functions/api/*.js` (helpers in `signup/lib.js`) |
| Kit list for the functions | `signup/kits.generated.json` (written by `python solo.py site`) |
| Database | Supabase: run `signup/schema.sql` once in the SQL editor |
| Email | Resend: verify a sending domain |

## Setup
1. Supabase: create a free project, run `schema.sql`, copy the project URL and the publishable (anon) key.
   The table is closed to that key; only `signup_start` and `signup_verify` can be called with it.
2. Resend: add and verify your domain, create an API key.
3. Cloudflare Pages project > Settings > Environment variables: `SITE_URL`, `EMAIL_FROM`, `BRAND_NAME`,
   and as secrets `RESEND_API_KEY`, `SUPABASE_URL`, `SUPABASE_KEY`.
4. Build and deploy from this folder, so `functions/` goes up with the site:
   ```bash
   python solo.py site
   cd signup && npx wrangler pages deploy ../site --project-name <your-pages-project> --branch main --commit-dirty=true
   ```

Safety: confirm links are random and stored only as a SHA-256 hash; a new link can be requested once a minute per
email + kit; unconfirmed links expire after 7 days; a hidden "website" field catches bots. Give every kit its own random
`token` in `brand/kits.json` so download URLs can't be guessed.
