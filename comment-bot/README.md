# Comment bot (comment KEYWORD > auto DM)

A small Cloudflare Worker (the free plan is enough). Every 5 minutes it reads comments on your posts from the last 30 days.
When someone comments a keyword like `GUIDE`, it sends them a private DM with your lead-magnet link and posts a short
public reply ("Sent! Check your DMs"). It can also post one queued reel a day.

- Keywords, replies and DMs come from `comment_automation` and `lead_magnet` in each `posts/*/publish.json`.
  `python solo.py rules` turns them into `rules.json`, which is bundled into the Worker. Published posts get their own
  rules, so the same keyword can send different DMs on different posts.
- Matching is whole-word and ignores case: "guide!" and "Guide please" count, "guidelines" doesn't.
- Your own comments are ignored. Each comment gets at most one DM (tracked in KV), at most 40 per run.
- A 60-day Instagram-login token is refreshed weekly and kept in KV.
- `GET /health` (if `workers_dev = true`) shows the last run, how many comments were handled and the last error.

## Test (no network)

```bash
node comment-bot/test.mjs
```

Runs the Worker against a fake Instagram API and a fake KV store (27 checks).

## Deploy

```bash
cd comment-bot
npx wrangler login
npx wrangler kv namespace create STATE     # paste the id into wrangler.toml
# put your Instagram user id into IG_USER_ID in wrangler.toml
npx wrangler secret put IG_TOKEN           # the token is never written to a file
cd .. && python solo.py rules && cd comment-bot
npx wrangler deploy                        # DRY_RUN = "true": it only logs what it would send
npx wrangler tail                          # watch a cron run
```

When the logs look right, set `DRY_RUN = "false"` in `wrangler.toml` and run `npx wrangler deploy` again.
Rebuild the rules and redeploy whenever a new post adds a keyword.

## Daily reel (optional)

`reels.json` is a queue: one reel per day at 17:00 UTC (change the cron in `wrangler.toml` and `REEL_CRON` in
`src/index.js` together). Each entry:

```json
{
  "day": 1,
  "name": "My first reel",
  "video_url": "https://your-site.example/media/reels/day1.mp4",
  "caption": "Hook line\n\nBody... Comment PROMPT and I'll send it to you.\n\n#tag1 #tag2",
  "keyword": "PROMPT",
  "public_reply": "Sent! Check your DMs 📩",
  "first_comment": "👇 Comment PROMPT and I'll DM you the prompt.",
  "story_url": "https://your-site.example/media/reels/day1-story.jpg",
  "dm": "Here's the prompt 👇 ..."
}
```

`story_url` and `first_comment` are optional. Comments with the reel's keyword on that reel get that reel's DM.
Safety: nothing posts while `REELS_START` is empty or before that date, at most one reel starts per day, a reel is never
posted twice, and `DRY_RUN = "true"` only logs. A video Instagram fails to process is retried at the next day's slot.

## Instagram limits
- A DM can only be sent within **7 days** of the comment, once per comment, as plain text.
- If the commenter doesn't follow you, the DM may land in Message Requests, so the public reply matters.
- Needs `instagram_business_basic`, `instagram_business_manage_comments` and `instagram_business_manage_messages`.
