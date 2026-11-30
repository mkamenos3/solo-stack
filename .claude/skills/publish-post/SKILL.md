---
name: publish-post
description: Publish a ready post (posts/<NNNN-slug>/publish.json) to Instagram through this repo's Instagram MCP (ig_* tools). Use when the user says "/publish-post 0001", "post it", "send post 1 out" or "schedule post 0001".
---

# Publish a post

Publishing is public and can't be fully undone, so **always get an explicit "yes, post it" from the user in this
conversation before the publish step**, even if they asked to publish earlier.

## 0. Preconditions (stop and tell the user what's missing)
- The `ig_*` tools are available. If not, point the user to `instagram-mcp/README.md` (the token goes in `.env`,
  which they edit themselves; never ask for the token in chat).
- `ig_account` works and shows the handle from `brand/brand.json`.

## 1. Put the slides online
Instagram fetches images from public URLs. Run `python solo.py stage <NNNN>`. If `site/media/<folder>/` is new or changed,
deploying the site is a public action: ask the user, then deploy `site/` to their static host
(for Cloudflare Pages: `cd signup && npx wrangler pages deploy ../site --project-name <their project> --branch main --commit-dirty=true`).

## 2. Preflight
Call `ig_check_post` with the post number. It checks status ready, no `needs` field, 2-20 JPEG slides, every
lead-magnet link is https, and every slide URL serves a JPEG. Fix anything in `problems` first.

## 3. Final check with the user
One short message: account, number of slides, first line of the caption, the comment keyword(s), and that it goes
out now. Ask: "Post it?" (The API has no scheduling; to post later, set up a one-off scheduled task that runs this
skill, and get the "yes" when setting it up.)

## 4. Publish (only after "yes")
Call `ig_publish_post` with `confirm=true`. It creates the carousel, publishes it, and writes `status: published`
plus the link into `publish.json`.

## 5. Comment -> DM
If the post has `comment_automation`, run `python solo.py rules` and redeploy the comment bot
(`cd comment-bot && npx wrangler deploy`, ask first). Then give the user the post link.

## If something fails
Report Instagram's exact error. Don't retry `ig_publish_post` blindly: first check `ig_recent_media` so the post never goes out twice.
