"""Build comment-bot/rules.json from every posts/*/publish.json.

Each rule: {"keyword": "REPOS", "public_reply": "...", "dm": "... https://... ..."}.
Output: {"default": [rules], "by_media": {"<instagram media id>": [rules]}}.
Published posts (publish.json has published.media_id) get their own rules, so the same keyword
can send a different DM on different posts. "default" covers everything else; when posts disagree,
the highest-numbered post wins (printed as a note). Rebuild and redeploy after each publish.

Usage: python comment-bot/build_rules.py   (then redeploy the Worker: cd comment-bot && npx wrangler deploy)
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
POSTS = HERE.parent / "posts"
OUT = HERE / "rules.json"


def as_list(x):
    if x is None:
        return []
    return x if isinstance(x, list) else [x]


def pick_link(i, auto, magnets):
    """Lead magnet link for the i-th automation: by keyword if magnets carry one, else by order."""
    if not magnets:
        return None
    kw = auto.get("keyword", "").upper()
    keyed = [m for m in magnets if m.get("keyword")]
    if keyed:
        hit = [m for m in keyed if m["keyword"].upper() == kw]
        return hit[0].get("link") if hit else None
    if len(magnets) == 1:
        return magnets[0].get("link")
    return magnets[i].get("link") if i < len(magnets) else None


def main():
    rules, source, by_media = {}, {}, {}
    for pj in sorted(POSTS.glob("*/publish.json")):
        data = json.loads(pj.read_text(encoding="utf-8"))
        autos = as_list(data.get("comment_automation"))
        magnets = as_list(data.get("lead_magnet"))
        for i, auto in enumerate(autos):
            kw = (auto.get("keyword") or "").strip().upper()
            if not kw or not auto.get("dm"):
                continue
            dm = auto["dm"]
            if "{link}" in dm:
                link = pick_link(i, auto, magnets)
                if not link or not link.startswith("https://"):
                    print(f"SKIP {pj.parent.name} {kw}: link missing or not https ({link!r})")
                    continue
                dm = dm.replace("{link}", link)
            rule = {"keyword": kw, "public_reply": auto.get("public_reply", ""), "dm": dm}
            media_id = (data.get("published") or {}).get("media_id")
            if media_id:
                by_media.setdefault(str(media_id), []).append(rule)
            if kw in rules and rules[kw] != rule:
                print(f"note: {kw} differs between {source[kw]} and {pj.parent.name}; default uses {pj.parent.name}")
            rules[kw] = rule
            source[kw] = pj.parent.name

    out = {"default": sorted(rules.values(), key=lambda r: r["keyword"]), "by_media": by_media}
    OUT.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(rules)} default rule(s) and rules for {len(by_media)} published post(s) to {OUT.name}: "
          + ", ".join(f"{k} (from {source[k]})" for k in sorted(rules)))


if __name__ == "__main__":
    main()
