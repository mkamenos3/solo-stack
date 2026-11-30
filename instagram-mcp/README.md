# Instagram MCP server

A small MCP server that lets Claude post to your Instagram account directly through Instagram's official Graph API.
No third-party posting service, no monthly fee.

| Tool | What it does |
|---|---|
| `ig_account` | Shows the connected account |
| `ig_check_post` | Checks a post without publishing it (status, slides online, links live) |
| `ig_publish_post` | Publishes a post as one carousel (only with `confirm=true`, after you say "yes, post it") |
| `ig_publish_limit` | How many of the 100 daily API posts are used |
| `ig_recent_media`, `ig_insights`, `ig_reel_insights` | Latest posts and their reach, saves, shares, watch time |
| `ig_comments`, `ig_reply_comment`, `ig_private_reply` | Read comments, reply publicly, send one DM per comment |
| `ig_stories` | Stories live right now |
| `ig_hide_comment` | Hide or unhide a comment (spam), after you approve |
| `ig_reel_queue` | The reel queue in `comment-bot/reels.json` and which reels are already posted |
| `ig_refresh_token` | Renews a 60-day Instagram-login token (system-user tokens never expire, so it does nothing) |

## Dry run (no token needed)

```bash
python instagram-mcp/server.py --check 0001
```

Prints the same preflight `ig_check_post` runs: status, slide count, keywords and any problems. Nothing is posted.

## One-time setup (about 15 minutes, you do these)

1. **Instagram account.** Switch it to a **Creator** or **Business** account (Settings > Account type). No Facebook Page needed.
2. **Meta app.** developers.facebook.com > My Apps > Create app > use case **"Manage messaging & content on Instagram"**.
   - New apps get **API setup with Unified login**. Add the permissions `instagram_business_basic`,
     `instagram_business_content_publish`, `instagram_business_manage_comments`, `instagram_business_manage_messages`,
     `instagram_business_manage_insights`.
   - App roles > Roles > Add People > **Instagram Tester** > your account, then accept it in Instagram
     (Settings > Apps and websites > Tester invites).
   - Generate a token. A system-user token starts with `EAA`, never expires and uses `graph.facebook.com`;
     an Instagram-login token starts with `IG` and lasts 60 days. The server and the comment bot pick the host from the token.
   - The app can stay in Development mode: it only manages your own account (Standard Access), so no app review.
3. **Save the token yourself** in the repo's `.env` (gitignored): `IG_TOKEN=...` and `IG_USER_ID=...`.
   Don't paste tokens into a chat.
4. **Register the server.** The repo's `.mcp.json` registers it for Claude Code when you open the repo
   (start Claude Code from the activated `.venv` so `python` has the dependencies). Or register it explicitly:
   ```bash
   claude mcp add instagram -- /full/path/to/solo-stack/.venv/bin/python /full/path/to/solo-stack/instagram-mcp/server.py
   ```
   Restart Claude and ask it to run `ig_account`.

## How a post goes out

1. `python solo.py stage 0001` copies the JPEGs to `site/media/0001-.../`.
2. Deploy `site/` (any static host). Instagram fetches the images from `<brand.site_url>/media/...`
   (or `MEDIA_BASE_URL` in `.env`).
3. In Claude Code: `/publish-post 0001`. Claude runs the check, shows a summary and posts after your "yes".

## Limits worth knowing
- Images must be JPEG at a public https URL. A carousel takes 2 to 20 slides.
- 100 API posts per 24 hours.
- A comment DM (private reply) can be sent once per comment, within 7 days of the comment.
