"""Research and write a new carousel post with Claude: topic in, posts/<NNNN-slug>/post.json + publish.json out.

Usage: python engine/write_post.py "how a florist can stop missing enquiries" [--keyword GUIDE] [--slides 7]
Needs ANTHROPIC_API_KEY in .env (or any credential the Anthropic SDK picks up).
Claude searches the web for current facts, then writes the slides in your brand voice (brand/brand.json).
The post is saved as a draft (publish.json "status": "draft"). Read it, render it (python solo.py render <NNNN>),
then set "status": "ready" when you're happy. Nothing is posted from here.

If you use Claude Code you don't need this script: the /create-post skill in .claude/skills does the same job
interactively, with Claude Code's own web search.
"""
import argparse
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODEL = os.environ.get("SOLO_STACK_MODEL", "claude-opus-5-5")
LAYOUTS = {"hook", "build", "prompt", "compare", "list", "cta"}
VISUALS = {"chat", "dashboard", "flow", "sheet", "pick", "repo"}

SPEC = """post.json is {"number": <int>, "topic": "<one line>", "slides": [ ... ]}. Text formatting inside any text field:
[words] = highlighter on those words (use once per title), {words} = a fill-in variable inside a prompt, \\n = line break.

Slide layouts (the "layout" field), with their fields:
- hook: kicker, bignum (optional, e.g. "3" or "30s"), title (max ~8 words), sub (one sentence), chips (2-4 tool names, optional), swipe
- build: label (2-4 WORDS UPPERCASE), title, sub, visual (one of the visuals below), stack (optional list of tool names)
- prompt: label, title, prompt (a copy-paste prompt, max ~12 short lines, use {variables}), note (one sentence)
- compare: title, before_label, after_label, before (3-4 short items), after (3-4 short items), note (optional)
- list: title, rows: [{text, detail, badge (optional, short), hot (optional bool)}] (3-6 rows), dense (bool), fill (bool)
- cta: keyword, pre (e.g. "WANT THE FULL SETUP?"), sub (what they get, starts with "and I'll DM you ...")

Visuals for "build" slides (the "type" field):
- chat: name, status, messages: [{from: "me"|"them", text, time, highlight (optional bool)}] (2-4 messages)
- flow: steps: [{app, text, hot (optional bool)}] (3-5 steps)
- dashboard: title, period, kpis: [{label, value, delta}] (exactly 3), bars: [numbers 10-100] (6-10)
- sheet: title, note_right, cols: [3 names], rows: [[3 cells]] (3-5 rows; prefix a cell with ! for crossed-out, + for highlighted), note
- pick: label, tool, by, why: [3 short reasons], facts: [2-3 short facts]
- repo: owner, name, desc, stars, lang, license, updated, ask (optional prompt the reader sends to Claude)

publish.json is {"caption": "...", "alt_text": "...", "comment_automation": {"keyword": "...", "public_reply": "Sent! Check your DMs 📩",
"dm": "... {link} ..."}, "sources": [{"title": "...", "url": "..."}]}.
The caption: hook line, 2-3 short paragraphs, "Comment <KEYWORD> and I'll DM you ...", "(Follow first so the DM reaches you.)",
then at most 5 hashtags. alt_text describes every slide in one paragraph."""


def load_env() -> None:
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                if v.strip() and not os.environ.get(k.strip()):
                    os.environ[k.strip()] = v.strip()


def next_folder(topic: str) -> Path:
    nums = [int(p.name[:4]) for p in (ROOT / "posts").glob("[0-9][0-9][0-9][0-9]-*")]
    n = max(nums, default=0) + 1
    slug = "-".join(re.findall(r"[a-z0-9]+", topic.lower())[:6]) or "post"
    return ROOT / "posts" / f"{n:04d}-{slug}"


def validate(post: dict, pub: dict) -> list[str]:
    errs = []
    slides = post.get("slides") or []
    if not 4 <= len(slides) <= 12:
        errs.append(f"{len(slides)} slides; use 4-12")
    for i, s in enumerate(slides, 1):
        if s.get("layout") not in LAYOUTS:
            errs.append(f"slide {i}: unknown layout {s.get('layout')!r}")
        if s.get("layout") == "build" and (s.get("visual") or {}).get("type") not in VISUALS:
            errs.append(f"slide {i}: unknown visual {(s.get('visual') or {}).get('type')!r}")
    if slides and slides[0].get("layout") != "hook":
        errs.append("first slide must be a hook")
    if slides and slides[-1].get("layout") != "cta":
        errs.append("last slide must be a cta")
    for k in ("caption", "alt_text", "comment_automation"):
        if not pub.get(k):
            errs.append(f"publish.json is missing {k}")
    return errs


def write(topic: str, keyword: str, n_slides: int) -> Path:
    import anthropic

    brand = json.loads((ROOT / "brand" / "brand.json").read_text(encoding="utf-8"))
    system = f"""You write Instagram carousel posts for {brand['name']} ({brand['handle']}), a faceless brand about {brand.get('niche', 'its niche')}.
Audience: {brand.get('audience', 'busy people')}. Voice: {brand.get('voice', 'plain and friendly')}.
Research the topic with web search first. Only state facts you found and can source; never invent numbers, quotes or
testimonials. Businesses and people in examples are made up and the caption says so. One idea per slide, 15-25 words.

{SPEC}

Reply with exactly one JSON object and nothing else: {{"post": <post.json>, "publish": <publish.json>}}"""
    user = (f"Topic: {topic}\nWrite {n_slides} slides. The comment keyword is {keyword}. "
            f"Suggested hashtags: {' '.join(brand.get('hashtags', []))}")

    client = anthropic.Anthropic()
    messages = [{"role": "user", "content": user}]
    tools = [{"type": "web_search_20260209", "name": "web_search", "max_uses": 6}]
    for _ in range(5):  # resume server-side tool loops that pause (stop_reason "pause_turn")
        with client.beta.messages.stream(
            model=MODEL,
            max_tokens=32000,
            system=system,
            messages=messages,
            tools=tools,
            thinking={"type": "adaptive"},
            output_config={"effort": "high"},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",  # if the model declines, the API retries on a fallback model
        ) as stream:
            msg = stream.get_final_message()
        if msg.stop_reason != "pause_turn":
            break
        messages = [{"role": "user", "content": user}, {"role": "assistant", "content": msg.content}]
    if msg.stop_reason == "refusal":
        sys.exit(f"Claude declined this topic ({getattr(msg, 'stop_details', None)}). Try another topic.")
    text = "".join(b.text for b in msg.content if b.type == "text")
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        sys.exit("No JSON in Claude's reply:\n" + text[:2000])
    data = json.loads(match.group(0))
    post, pub = data["post"], data["publish"]

    folder = next_folder(topic)
    post["number"] = int(folder.name[:4])
    errs = validate(post, pub)
    folder.mkdir(parents=True)
    n = len(post["slides"])
    pub = {"post": folder.name[:4], "status": "draft", "platforms": ["instagram"],
           "media": [f"slide-{i:02d}.jpg" for i in range(1, n + 1)], **pub,
           "lead_magnet": {"link": f"{brand.get('site_url', '').rstrip('/')}/{keyword.lower()}"}, "published": None}
    (folder / "post.json").write_text(json.dumps(post, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (folder / "publish.json").write_text(json.dumps(pub, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {folder.relative_to(ROOT)} ({n} slides)")
    for e in errs:
        print("  check:", e)
    return folder


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("topic")
    ap.add_argument("--keyword", default=None, help="comment keyword (default: brand.cta_keyword)")
    ap.add_argument("--slides", type=int, default=7)
    a = ap.parse_args()
    load_env()
    kw = a.keyword or json.loads((ROOT / "brand" / "brand.json").read_text(encoding="utf-8")).get("cta_keyword", "GUIDE")
    write(a.topic, kw.upper(), a.slides)
