"""Build the optional lead-magnet site from brand/kits.json: one email sign-up page per kit, a hidden download page
per kit, "check your email" and "link expired" pages, a hub page and a privacy page. Also writes
signup/kits.generated.json for the sign-up functions (Cloudflare Pages Functions in signup/functions/).

Usage: python engine/build_site.py        (renders each kit's PDF first if it is missing)
Deploy (public, so check it first), FROM THE signup FOLDER so its functions/ (the /api/* routes) go up too:
  cd signup && npx wrangler pages deploy ../site --project-name <your-pages-project> --branch main --commit-dirty=true

Flow: comment KEYWORD -> Comment Bot DMs <site>/<slug> -> first name + email + consent -> POST /api/signup
(unverified row in Supabase, confirm link emailed via Resend) -> /api/verify?t=... marks the row verified
-> /get/<slug>-<token> -> the files.
"""
import html
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
BRAND = json.loads((ROOT / "brand" / "brand.json").read_text(encoding="utf-8"))
NAME = BRAND["name"]
BASE = BRAND.get("site_url", "").rstrip("/")

CSS = """
:root { __VARS__ color-scheme: light; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: var(--paper); color: var(--ink); font-family: "Bricolage Grotesque", system-ui, sans-serif;
  background-image: linear-gradient(rgba(20,20,20,.05) 1px, transparent 1px), linear-gradient(90deg, rgba(20,20,20,.05) 1px, transparent 1px);
  background-size: 32px 32px; min-height: 100vh; }
main { max-width: 980px; margin: 0 auto; padding-block: 32px 48px; padding-left: max(20px, env(safe-area-inset-left, 0px)); padding-right: max(20px, env(safe-area-inset-right, 0px)); }
.top { display: flex; justify-content: space-between; align-items: center; font: 700 14px/1 "JetBrains Mono", monospace; letter-spacing: .08em; text-transform: uppercase; }
.top a { color: inherit; text-decoration: none; }
.brand { display: flex; align-items: center; gap: 10px; }
.logo { width: 22px; height: 22px; background: var(--ink); position: relative; }
.logo::after { content: ""; position: absolute; left: 4px; top: 4px; width: 14px; height: 6px; background: var(--accent); box-shadow: 0 8px 0 var(--paper); }
.grid { display: grid; grid-template-columns: 1.1fr .9fr; gap: 48px; align-items: center; margin-top: 56px; }
.grid > * { min-width: 0; }
.kicker { font: 700 13px/1.3 "JetBrains Mono", monospace; letter-spacing: .08em; text-transform: uppercase; }
h1 { font-size: clamp(44px, 9vw, 88px); font-weight: 800; letter-spacing: -.035em; line-height: .95; margin: 18px 0 20px; text-wrap: balance; }
h2 { font-size: 30px; font-weight: 800; letter-spacing: -.02em; margin: 52px 0 16px; }
mark { background: linear-gradient(transparent 12%, var(--accent) 12%, var(--accent) 88%, transparent 88%); color: inherit; padding: 0 .06em; }
p.sub { font-size: 20px; line-height: 1.45; max-width: 32em; }
form { margin-top: 26px; display: grid; gap: 12px; max-width: 470px; }
.row { display: flex; gap: 10px; flex-wrap: wrap; }
input[type=email], input#name { flex: 1 1 220px; min-width: 0; font: 400 18px/1 "Bricolage Grotesque", sans-serif; padding: 16px 16px; border: 3px solid var(--ink); background: var(--card); color: var(--ink); }
button, .btn { display: inline-flex; align-items: center; justify-content: center; gap: 10px; background: var(--ink); color: var(--accent); text-decoration: none; cursor: pointer;
  font: 700 16px/1 "JetBrains Mono", monospace; padding: 18px 22px; border: 3px solid var(--ink); box-shadow: 6px 6px 0 var(--accent), 6px 6px 0 3px var(--ink); }
button:hover, .btn:hover { transform: translate(2px, 2px); box-shadow: 4px 4px 0 var(--accent), 4px 4px 0 3px var(--ink); }
button:disabled { opacity: .45; cursor: not-allowed; transform: none; }
input:focus-visible, button:focus-visible, .btn:focus-visible, a:focus-visible, input[type=checkbox]:focus-visible { outline: 3px solid var(--ink); outline-offset: 3px; }
label.consent { display: grid; grid-template-columns: 22px 1fr; gap: 10px; font-size: 15px; line-height: 1.45; align-items: start; }
label.consent input { width: 20px; height: 20px; margin-top: 2px; accent-color: var(--ink); }
.small { font: 400 13px/1.55 "JetBrains Mono", monospace; color: var(--muted); }
.small a, footer a, .fine a { color: var(--ink); }
.soon { margin-top: 26px; border: 3px dashed var(--ink); padding: 16px 18px; font: 700 15px/1.5 "JetBrains Mono", monospace; max-width: 470px; }
.meta { margin-top: 22px; display: flex; gap: 10px; flex-wrap: wrap; }
.meta span { border: 2px solid var(--ink); background: var(--card); font: 700 13px/1 "JetBrains Mono", monospace; padding: 9px 11px; }
.cover { border: 4px solid var(--ink); box-shadow: 14px 14px 0 var(--ink); background: var(--ink); max-width: 440px; }
.cover img { display: block; width: 100%; height: auto; }
ol { list-style: none; display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
li { background: var(--card); border: 3px solid var(--ink); padding: 14px 16px; font-size: 17px; display: grid; gap: 6px; }
li b { font: 800 20px/1 "Bricolage Grotesque", sans-serif; white-space: nowrap; }
li small { font: 400 13px/1.4 "JetBrains Mono", monospace; color: var(--muted); }
.kits { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 18px; margin-top: 40px; }
.kit { background: var(--card); border: 3px solid var(--ink); display: grid; grid-template-rows: auto 1fr; text-decoration: none; color: var(--ink); }
.kit img { display: block; width: 100%; height: auto; border-bottom: 3px solid var(--ink); }
.kit div { padding: 14px 16px 18px; display: grid; gap: 8px; align-content: start; }
.kit b { font-size: 22px; font-weight: 800; }
.kit span { font: 700 12px/1.3 "JetBrains Mono", monospace; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
.kit:hover { box-shadow: 8px 8px 0 var(--accent), 8px 8px 0 3px var(--ink); transform: translate(-2px, -2px); }
.files { display: grid; gap: 12px; margin-top: 26px; max-width: 560px; }
.prose { max-width: 62ch; font-size: 17px; line-height: 1.6; display: grid; gap: 14px; }
footer { margin-top: 48px; padding-top: 18px; border-top: 3px solid var(--ink); font: 400 13px/1.6 "JetBrains Mono", monospace; color: var(--muted); }
@media (max-width: 760px) { .grid { grid-template-columns: 1fr; gap: 36px; margin-top: 36px; } ol { grid-template-columns: 1fr; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
"""

FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com">\n<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,800&family=JetBrains+Mono:wght@400;700&display=swap" rel="stylesheet">'
FOOT = f'<footer>{html.escape(BRAND["handle"])} · <a href="/privacy">Privacy</a> · AI can be wrong: check anything legal or financial before relying on it.</footer>'
CSS = CSS.replace("__VARS__", " ".join(f"--{k}: {v};" for k, v in BRAND["colors"].items()))


def mark(s: str) -> str:
    return re.sub(r"\[(.+?)\]", r"<mark>\1</mark>", html.escape(s))


def page(title: str, desc: str, body: str, extra_head: str = "", image: str = "") -> str:
    og = f'<meta property="og:image" content="{BASE}/{image}">' if image else ""
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">
{og}
{extra_head}
{FONTS}
<style>{CSS}</style>
</head>
<body>
<main>
  <div class="top"><a class="brand" href="/"><div class="logo"></div>{html.escape(NAME)}</a><div>Free kits</div></div>
{body}
  {FOOT}
</main>
</body>
</html>
"""


def signup(k: dict) -> str:
    form = f"""<form action="/api/signup" method="post">
        <input type="hidden" name="kit" value="{html.escape(k['slug'])}">
        <input type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px">
        <input type="text" id="name" name="name" autocomplete="given-name" placeholder="Your first name" aria-label="Your first name" maxlength="80" required>
        <div class="row"><input type="email" id="email" name="email" autocomplete="email" placeholder="you@example.com" aria-label="Your email" maxlength="254" required>
        <button type="submit">Send me the kit →</button></div>
        <label class="consent" for="consent"><input type="checkbox" id="consent" name="consent" required>
        <span>Email me the {html.escape(k['name'])} and {html.escape(NAME)}'s tips. Unsubscribe any time.</span></label>
        <p class="small" id="err" hidden style="color:#b3261e"></p>
        <p class="small">We email you a link to confirm your address: the download opens from there. <a href="/privacy">How we use your details</a>.</p>
      </form>
      <script>(function(){{var e=new URLSearchParams(location.search).get("error");if(!e)return;var p=document.getElementById("err");p.hidden=false;
      p.textContent=e==="2"?"We couldn't send the email just now. Please try again in a minute.":"Please add your first name, a valid email and tick the box.";}})();</script>"""
    inside = "\n".join(f'    <li><b>{html.escape(n)}</b>{html.escape(t)}<small>{html.escape(d)}</small></li>' for n, t, d in k["inside"])
    facts = "".join(f"<span>{html.escape(f)}</span>" for f in k["facts"])
    return page(f"The {k['name']} · {NAME}", k["sub"], f"""
  <div class="grid">
    <div>
      <div class="kicker">{html.escape(k['kicker'])}</div>
      <h1>{mark(k['title'])}</h1>
      <p class="sub">{html.escape(k['sub'])}</p>
      {form}
      <div class="meta">{facts}</div>
    </div>
    <div class="cover"><img src="/covers/{k['slug']}.jpg" alt="Cover of the {html.escape(k['name'])}" width="540" height="675"></div>
  </div>
  <h2>What's inside</h2>
  <ol>
{inside}
  </ol>""", image=f"covers/{k['slug']}.jpg")


def download(k: dict) -> str:
    links = "\n".join(f'    <a class="btn" href="/files/{k["token"]}/{html.escape(f[:-5])}">Open it →</a>' if f.endswith(".html")
                      else f'    <a class="btn" href="/files/{k["token"]}/{html.escape(f)}" download>{html.escape(f)} ↓</a>' for f in k["files"])
    return page(f"Your {k['name']} · {NAME}", f"Download the {k['name']}.", f"""
  <div class="grid">
    <div>
      <div class="kicker">You're in. Thanks for confirming.</div>
      <h1>Your <mark>{html.escape(k['name'])}</mark></h1>
      <p class="sub">Download it below. Keep the email too: the link in it brings you back here.</p>
      <div class="files">
{links}
      </div>
    </div>
    <div class="cover"><img src="/covers/{k['slug']}.jpg" alt="Cover of the {html.escape(k['name'])}" width="540" height="675"></div>
  </div>""", extra_head='<meta name="robots" content="noindex, nofollow">')


def hub(kits: list) -> str:
    cards = "\n".join(f"""    <a class="kit" href="/{k['slug']}"><img src="/covers/{k['slug']}.jpg" alt="" width="540" height="675">
      <div><span>Comment {html.escape(k['keyword'])}</span><b>The {html.escape(k['name'])}</b><p class="small">{html.escape(k['sub'])}</p></div></a>""" for k in kits)
    return page(f"{NAME} · free kits", f"Free kits from {NAME}.", f"""
  <div style="margin-top:56px">
    <div class="kicker">Free · one email to get them</div>
    <h1>{html.escape(NAME)} <mark>kits</mark></h1>
    <p class="sub">The full builds behind our posts. Pick one, pop your email in, and it lands in your inbox.</p>
  </div>
  <div class="kits">
{cards}
  </div>""", image=f"covers/{kits[0]['slug']}.jpg")


def privacy(contact) -> str:
    who = f'Questions or deletion requests: <a href="mailto:{html.escape(contact)}">{html.escape(contact)}</a> (or reply to any of our emails).' if contact \
        else "Questions or deletion requests: reply to any of our emails."
    return page(f"Privacy · {NAME}", f"How {NAME} uses your email address.", f"""
  <div style="margin-top:56px" class="prose">
    <h1>Privacy</h1>
    <p>When you ask for a kit, we collect your first name, your email address, the kit you asked for and when you confirmed your email. Nothing else.</p>
    <p>We use it to send you the kit and {html.escape(NAME)}'s emails. You agree to that with the tick box on the form, and every newsletter email has an unsubscribe link.</p>
    <p>Your details are stored in our database at Supabase, and our emails are sent through Resend. We don't sell or share them with anyone else.</p>
    <p>We keep your address until you unsubscribe or ask us to delete it. {who}</p>
    <p class="small">This site sets no tracking cookies.</p>
  </div>""")


def ensure_rendered(k: dict, src: Path) -> None:
    """Render the kit's guide (post.json with "kind": "guide") if its files or cover preview are missing."""
    if (src / "post.json").exists() and (not (src / "preview-01.png").exists() or any(not (src / f).exists() for f in k["files"])):
        subprocess.run([sys.executable, str(ROOT / "engine" / "render.py"), str(src)], check=True)


def main() -> None:
    cfg = json.loads((ROOT / "brand" / "kits.json").read_text(encoding="utf-8"))
    kits = cfg["kits"]
    for d in ["covers", "get", "files"]:
        (SITE / d).mkdir(parents=True, exist_ok=True)
    for k in kits:
        src = ROOT / k["folder"]
        ensure_rendered(k, src)
        out = SITE / "files" / k["token"]
        out.mkdir(exist_ok=True)
        Image.open(src / "preview-01.png").convert("RGB").resize((540, 675), Image.LANCZOS).save(SITE / "covers" / f"{k['slug']}.jpg", quality=86)
        for f in k["files"]:
            shutil.copy2(src / f, out / f)
        (SITE / f"{k['slug']}.html").write_text(signup(k), encoding="utf-8")
        (SITE / "get" / f"{k['slug']}-{k['token']}.html").write_text(download(k), encoding="utf-8")
        print(f"/{k['slug']}  ->  after confirming: {BASE}/get/{k['slug']}-{k['token']}")
    (SITE / "check-email.html").write_text(page(f"Check your email · {NAME}", "Confirm your email to get the kit.", """
  <div style="margin-top:56px" class="prose">
    <div class="kicker">Almost there</div>
    <h1>Check your <mark>email</mark></h1>
    <p class="sub">We just sent you a link. Tap <b>Confirm and download</b> in that email and your kit opens.</p>
    <p class="small">Nothing after a couple of minutes? Look in spam or promotions, or go back and try again.</p>
  </div>""", extra_head='<meta name="robots" content="noindex">'), encoding="utf-8")
    (SITE / "link-expired.html").write_text(page(f"Link expired · {NAME}", "This confirm link has expired.", """
  <div style="margin-top:56px" class="prose">
    <h1>That link has <mark>expired</mark></h1>
    <p class="sub">Confirm links last 7 days. Go back to the kit page and enter your email again for a fresh one.</p>
    <p style="margin-top:24px"><a class="btn" href="/">See the free kits →</a></p>
  </div>""", extra_head='<meta name="robots" content="noindex">'), encoding="utf-8")
    gen = {k["slug"]: {"name": k["name"], "download": f"/get/{k['slug']}-{k['token']}"} for k in kits}
    (ROOT / "signup" / "kits.generated.json").write_text(json.dumps(gen, indent=2) + "\n", encoding="utf-8")
    (SITE / "index.html").write_text(hub(kits), encoding="utf-8")
    (SITE / "privacy.html").write_text(privacy(cfg.get("privacy_contact")), encoding="utf-8")
    (SITE / "_headers").write_text("/get/*\n  X-Robots-Tag: noindex, nofollow\n/files/*\n  X-Robots-Tag: noindex, nofollow\n", encoding="utf-8")
    (SITE / "robots.txt").write_text("User-agent: *\nDisallow: /get/\nDisallow: /files/\n", encoding="utf-8")
    print(f"Site written to {SITE}")


if __name__ == "__main__":
    main()
