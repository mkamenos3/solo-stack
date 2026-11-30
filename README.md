# Solo Stack

**Claude researches, writes, designs and posts your Instagram carousels and reels, then DMs everyone who comments your keyword.**

Open source · runs on your machine · your own Instagram MCP server · comment-to-DM bot on Cloudflare's free tier · about $0/month beyond your Claude plan

Built by [Marcos Kamenos](https://github.com/mkamenos3).

![Three slides of the demo carousel, rendered by Solo Stack for the demo brand Acme Studio](docs/hero.png)

Solo Stack is the content machine behind a real faceless Instagram account, cleaned up so anyone can run it. You give it
a brand (colours, fonts, voice, niche) and a topic. Claude searches the web for facts, writes a 7-slide carousel with a
caption and alt text, the engine renders it to pixel-perfect 1080x1350 slides with Playwright, and Claude publishes it
through an MCP server that talks straight to Instagram's Graph API, after you say "yes, post it". When someone comments
the keyword on the last slide, a Cloudflare Worker DMs them your free lead magnet, and an optional sign-up site collects
their email first.

No Canva, no Blotato, no ManyChat. The slides above were rendered by the setup command on a fresh clone.

## How it works

```mermaid
flowchart LR
    T["Topic"] --> R["Claude researches<br/>(web search)"]
    R --> W["Claude writes<br/>post.json + caption"]
    W --> D["Engine renders<br/>HTML template → PNG/JPEG/PDF"]
    D --> A{"You approve"}
    A -->|"yes, post it"| M["Instagram MCP<br/>ig_publish_post"]
    M --> IG[("Instagram")]
    IG -->|"comment GUIDE"| B["Comment bot<br/>(Cloudflare Worker)"]
    B -->|"DM with link"| L["Lead-magnet page<br/>email sign-up"]
    L --> E["Confirm email<br/>→ download"]
```

1. **Research and write.** `/create-post <topic>` in Claude Code (or `python solo.py write "<topic>"` with the Claude API)
   produces `posts/NNNN-slug/post.json` (the slides) and `publish.json` (caption, alt text, keyword, DM text). Facts come
   from web search; examples are labelled as made up; nothing is invented.
2. **Design.** `engine/template.html` holds one locked brand template with 6 slide layouts (hook, build, prompt, compare,
   list, cta) and 6 mock-up visuals (chat, flow, dashboard, spreadsheet, tool pick, repo card). `engine/render.py` fills it
   from `brand/brand.json` and the post, fits the text, and saves PNGs, JPEGs and a PDF. Lead magnets use the same engine.
3. **Reels (optional).** `reels/` renders 9:16 videos entirely in code: a Three.js diorama, word-synced captions,
   a voiceover (edge-tts or local Kokoro) and a synthesised music bed. No stock footage.
4. **Publish.** `instagram-mcp/server.py` gives Claude `ig_check_post`, `ig_publish_post`, insights, comments and DMs.
   Publishing needs `confirm=true`, which the `/publish-post` skill only sends after your explicit yes.
5. **Capture leads.** `comment-bot/` reads new comments every 5 minutes and sends one DM per keyword comment, plus a public
   "Sent! Check your DMs" reply. `signup/` + `python solo.py site` give you email-verified download pages.

## Quick start

```bash
git clone https://github.com/mkamenos3/solo-stack && cd solo-stack
./setup.sh                                          # macOS / Linux
powershell -ExecutionPolicy Bypass -File setup.ps1  # Windows
```

One command creates a `.venv`, installs the Python packages and Chromium, copies `.env.example` to `.env`, and runs a
**dry-run demo** that posts nothing:

1. renders the example carousel to `posts/0001-example/slide-01.png ... slide-07.png` and `carousel.pdf`,
2. builds the lead-magnet site into `site/` (sign-up page, download page, privacy page),
3. runs the Instagram preflight on the example post (it reports "draft" and "not online yet" on purpose),
4. runs the comment bot's 27 offline tests (if Node.js is installed).

Needs Python 3.10+ (Node.js 18+ only for the comment bot and Cloudflare deploys). Run `python solo.py demo` any time to
repeat it.

Then make it yours:

```bash
# 1. your brand: name, handle, site_url, niche, voice, colours, fonts
$EDITOR brand/brand.json
# 2. a new post (Claude Code: /create-post "how a florist can stop missing enquiries")
python solo.py write "how a florist can stop missing enquiries"
# 3. publish from Claude Code after the one-time Instagram setup
/publish-post 0002
```

## Configuration

| File | What goes in it |
|---|---|
| `brand/brand.json` | Name, handle, `site_url`, series name, default keyword, niche, audience, voice, hashtags, 5 colours, 2 Google Fonts |
| `brand/kits.json` | Your lead magnets: slug, keyword, title, what's inside, source folder, files, a random token per kit |
| `.env` (from `.env.example`) | `ANTHROPIC_API_KEY` (only for `solo.py write`), `IG_TOKEN`, `IG_USER_ID`, optional `MEDIA_BASE_URL` |
| `comment-bot/wrangler.toml` | KV namespace id, `IG_USER_ID`, `DRY_RUN`, `REELS_START`; the token goes in with `wrangler secret put` |
| Cloudflare Pages env vars | `SITE_URL`, `EMAIL_FROM`, `BRAND_NAME`, secrets `RESEND_API_KEY`, `SUPABASE_URL`, `SUPABASE_KEY` |

Step-by-step guides: [Instagram MCP](instagram-mcp/README.md) · [Comment bot](comment-bot/README.md) ·
[Sign-up site](signup/README.md) · [Reel kit](reels/README.md).

### Commands

| Command | Does |
|---|---|
| `python solo.py demo` | Dry run: render, build site, preflight, tests |
| `python solo.py write "<topic>"` | Research + write a post with the Claude API, then render it |
| `python solo.py render 0002` | Render a post's slides and PDF |
| `python solo.py check 0002` | Instagram preflight, posts nothing |
| `python solo.py stage 0002` | Copy slide JPEGs into `site/media/` so Instagram can fetch them |
| `python solo.py site` | Build the lead-magnet site |
| `python solo.py rules` | Rebuild the comment bot's keyword rules from your posts |
| `python solo.py reel reels/pawn-shop-demo --stills 1,6,12` | Render reel stills (drop `--stills` for the MP4) |

### Claude Code skills

| Skill | Use |
|---|---|
| `/create-post <topic>` | Research, write, render and review a carousel |
| `/publish-post <NNNN>` | Stage, preflight, confirm with you, publish, update the comment rules |
| `/make-reel <idea>` | Script, voice, scene, stills, MP4 |

## Tech stack

| Layer | Tool |
|---|---|
| Brain | Claude Code (skills + MCP) or the Claude API (`claude-opus-5-5` with web search) |
| Design | One HTML/CSS template, filled from JSON |
| Render | Playwright (Chromium) for PNG/JPEG/PDF and reel frames, ffmpeg via `imageio-ffmpeg` |
| Reels | Three.js scenes, edge-tts or Kokoro voice, numpy-synthesised music and effects |
| Posting | Own MCP server on the Instagram Graph API (Python, `mcp` SDK) |
| Comment → DM | Cloudflare Worker + KV (JavaScript, cron every 5 min) |
| Lead capture | Static site + Cloudflare Pages Functions + Supabase + Resend |

## Project structure

```
solo-stack/
├── solo.py                 # one CLI for setup, demo, write, render, check, stage, site, rules, reel
├── setup.sh / setup.ps1    # one-command install + dry-run demo
├── brand/                  # brand.json (look + voice), kits.json (lead magnets)
├── engine/                 # template.html, render.py, write_post.py, build_site.py, stage_media.py
├── posts/0001-example/     # post.json (slides) + publish.json (caption, keyword, DM)
├── lead-magnets/           # guides rendered to PDF by the same engine
├── instagram-mcp/          # MCP server: publish, insights, comments, DMs
├── comment-bot/            # Cloudflare Worker: keyword → DM, daily reel queue, offline tests
├── signup/                 # Pages Functions + Supabase schema for email-verified downloads
├── reels/                  # code-only reel kit (kit v1 host, kit v2 diorama) + a demo scene
├── .claude/skills/         # create-post, publish-post, make-reel
└── .mcp.json               # registers the Instagram MCP server for Claude Code
```

## Good to know

- **Approval gate.** Nothing is published without your explicit yes. New accounts that post fully automatically from
  day one get flagged; warm the account up by hand for a few weeks.
- **Honesty.** The prompts tell Claude never to invent numbers, quotes or testimonials, and to label made-up examples.
  Label AI voices and mark affiliate posts as ads where the rules ask for it.
- **Fonts and CDNs.** Rendering loads Google Fonts (and Three.js for reels) from the internet.
- **Instagram limits.** JPEG only, 2-20 slides, 100 API posts a day, one DM per comment within 7 days.

## Roadmap

- [ ] More slide layouts (quote, timeline, before/after image) and a second template
- [ ] LinkedIn document posts and TikTok as MCP tools
- [ ] Scheduled posting with a queue and a daily approval digest
- [ ] Weekly analytics report that feeds the best hooks back into `/create-post`
- [ ] Docker image and a hosted demo

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md): small focused changes, the demo must
still render, and never commit secrets.

## License

MIT. See [LICENSE](LICENSE). Built by [Marcos Kamenos](https://github.com/mkamenos3).
