"""Solo Stack's Instagram MCP server: lets Claude (or any MCP client) publish and manage your Instagram account
through Instagram's official Graph API. No third-party posting service needed.

Two token kinds work and the host follows the token: an Instagram-login token ("IG...", graph.instagram.com, 60 days)
or a Unified-login system-user token ("EAA...", graph.facebook.com, never expires; what new Meta apps get).
Instagram fetches slides from public URLs, so each post's JPEGs are served from your site at
<brand.site_url>/media/<post folder>/slide-NN.jpg (see engine/stage_media.py). Override with MEDIA_BASE_URL.

Secrets live in the repo's .env (gitignored), never in this file:
  IG_TOKEN=<long-lived token>
  IG_USER_ID=<the account's Instagram user id>
Run as an MCP server:  python instagram-mcp/server.py           (stdio; see .mcp.json)
Preflight one post:    python instagram-mcp/server.py --check 0001   (no posting, no token needed)
"""
import json
import logging
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx
try:
    from mcp.server.mcpserver import MCPServer  # MCP Python SDK 2.x
except ImportError:  # MCP Python SDK 1.x
    from mcp.server.fastmcp import FastMCP as MCPServer

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ENV_FILE = ROOT / ".env"
API = "https://graph.instagram.com/v26.0"
FB_API = "https://graph.facebook.com/v26.0"




def is_fb_token(token: str) -> bool:
    return token.startswith("EAA")


def media_base() -> str:
    base = load_env().get("MEDIA_BASE_URL")
    if not base:
        brand = json.loads((ROOT / "brand" / "brand.json").read_text(encoding="utf-8"))
        base = brand.get("site_url", "").rstrip("/") + "/media"
    return base.rstrip("/")


mcp = MCPServer("instagram")
logging.getLogger("httpx").setLevel(logging.WARNING)  # request logs would print URLs on every call


def load_env() -> dict:
    env = {}
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip()
    for k in ("IG_TOKEN", "IG_USER_ID", "MEDIA_BASE_URL"):
        env[k] = os.environ.get(k) or env.get(k, "")
    return env


def save_env_value(key: str, value: str) -> None:
    lines = ENV_FILE.read_text(encoding="utf-8").splitlines() if ENV_FILE.exists() else []
    lines = [l for l in lines if not l.startswith(f"{key}=")] + [f"{key}={value}"]
    ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")


def call(method: str, path: str, **params) -> dict:
    """One Graph API call. Raises with Instagram's own error message (never the token)."""
    env = load_env()
    if not env["IG_TOKEN"]:
        raise RuntimeError(f"No IG_TOKEN. Put it in {ENV_FILE} (see instagram-mcp/README.md).")
    headers = {"Authorization": f"Bearer {env['IG_TOKEN']}"}
    base = FB_API if is_fb_token(env["IG_TOKEN"]) else API
    url = path if path.startswith("http") else f"{base}/{path.lstrip('/')}"
    if method == "GET":
        r = httpx.get(url, params=params, headers=headers, timeout=60)
    else:
        r = httpx.post(url, json=params, headers=headers, timeout=60)
    data = r.json() if r.content else {}
    if r.status_code >= 400 or "error" in data:
        err = data.get("error", {})
        raise RuntimeError(f"Instagram API {r.status_code}: {err.get('error_user_msg') or err.get('message') or data}")
    return data


def user_id() -> str:
    uid = load_env()["IG_USER_ID"]
    return uid or call("GET", "me", fields="user_id")["user_id"]


def post_dir(post: str) -> Path:
    hits = sorted((ROOT / "posts").glob(f"{post}*"))
    if not hits:
        raise ValueError(f"No folder posts/{post}*")
    return hits[0]


def media_urls(folder: Path, pub: dict) -> list[str]:
    return [f"{media_base()}/{folder.name}/{m}" for m in pub["media"]]


def check(post: str) -> tuple[Path, dict, list[str], list[str]]:
    """Preflight. Returns (folder, publish.json, image urls, problems)."""
    folder = post_dir(post)
    pub = json.loads((folder / "publish.json").read_text(encoding="utf-8"))
    problems = []
    if pub.get("status") != "ready":
        problems.append(f"status is '{pub.get('status')}', not 'ready'")
    if pub.get("needs"):
        problems.append(f"needs: {pub['needs']}")
    if not 2 <= len(pub["media"]) <= 20:
        problems.append(f"{len(pub['media'])} slides; a carousel takes 2-20")
    if any(not m.lower().endswith((".jpg", ".jpeg")) for m in pub["media"]):
        problems.append("Instagram's API only accepts JPEG")
    magnets = pub.get("lead_magnet") or []
    for lm in magnets if isinstance(magnets, list) else [magnets]:
        if not str(lm.get("link", "")).startswith("https://"):
            problems.append(f"lead magnet link isn't live: {lm.get('link')}")
    urls = media_urls(folder, pub)
    for u in urls:
        try:
            # some static hosts answer unknown paths with the home page (200, text/html), so check the type too
            r = httpx.head(u, timeout=20, follow_redirects=True)
            ok = r.status_code == 200 and r.headers.get("content-type", "").startswith("image/jpeg")
        except httpx.HTTPError:
            ok = False
        if not ok:
            problems.append(f"slide not online yet: {u} (run engine/stage_media.py and deploy site/)")
            break
    return folder, pub, urls, problems


def wait_ready(container_id: str, tries: int = 30) -> None:
    for _ in range(tries):
        status = call("GET", container_id, fields="status_code").get("status_code")
        if status == "FINISHED":
            return
        if status in ("ERROR", "EXPIRED"):
            raise RuntimeError(f"container {container_id} {status}")
        time.sleep(3)
    raise RuntimeError(f"container {container_id} still processing")


@mcp.tool()
def ig_account() -> dict:
    """Show the connected Instagram account (username, name, bio, link, followers, following, posts)."""
    if is_fb_token(load_env()["IG_TOKEN"]):
        return call("GET", user_id(), fields="id,username,name,biography,website,followers_count,follows_count,media_count")
    return call("GET", "me", fields="user_id,username,account_type,followers_count,media_count")


@mcp.tool()
def ig_publish_limit() -> dict:
    """How many API posts have been used in the last 24 hours (the cap is 100)."""
    return call("GET", f"{user_id()}/content_publishing_limit", fields="quota_usage,config")


@mcp.tool()
def ig_check_post(post: str) -> dict:
    """Preflight a post (e.g. "0001") without publishing: status, slide count, live links, slides online."""
    folder, pub, urls, problems = check(post)
    auto = pub.get("comment_automation") or []
    return {"folder": folder.name, "slides": len(urls), "caption_first_line": pub["caption"].split("\n")[0],
            "comment_keywords": [a["keyword"] for a in (auto if isinstance(auto, list) else [auto])],
            "ready": not problems, "problems": problems}


@mcp.tool()
def ig_publish_post(post: str, confirm: bool = False) -> dict:
    """Publish a ready post (e.g. "0001") as one carousel. Goes out publicly at once.
    Only call with confirm=true after the user said "yes, post it" in this conversation."""
    folder, pub, urls, problems = check(post)
    if problems:
        return {"published": False, "problems": problems}
    if not confirm:
        return {"published": False, "note": "Preflight passed. Ask the user, then call again with confirm=true."}
    uid = user_id()
    children = []
    for k, u in enumerate(urls):
        params = {"image_url": u, "is_carousel_item": True}
        if k == 0 and pub.get("alt_text"):
            params["alt_text"] = pub["alt_text"]
        try:
            children.append(call("POST", f"{uid}/media", **params)["id"])
        except RuntimeError:
            if "alt_text" not in params:
                raise
            params.pop("alt_text")  # older API versions reject alt_text; post without it
            children.append(call("POST", f"{uid}/media", **params)["id"])
    for c in children:
        wait_ready(c)
    parent = call("POST", f"{uid}/media", media_type="CAROUSEL", caption=pub["caption"], children=",".join(children))["id"]
    wait_ready(parent)
    media_id = call("POST", f"{uid}/media_publish", creation_id=parent)["id"]
    permalink = call("GET", media_id, fields="permalink").get("permalink")
    pub["status"] = "published"
    pub["published"] = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "url": permalink,
                        "media_id": media_id, "via": "instagram-mcp"}
    (folder / "publish.json").write_text(json.dumps(pub, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return {"published": True, "media_id": media_id, "url": permalink}


@mcp.tool()
def ig_recent_media(limit: int = 10) -> list:
    """The account's latest posts with likes, comments and links."""
    return call("GET", f"{user_id()}/media", fields="id,caption,timestamp,permalink,like_count,comments_count",
                limit=limit).get("data", [])


@mcp.tool()
def ig_insights(media_id: str) -> dict:
    """Reach, saves, shares and views for one post."""
    return call("GET", f"{media_id}/insights", metric="reach,saved,shares,views,total_interactions")


REEL_METRICS = ["views", "reach", "saved", "shares", "likes", "comments", "total_interactions",
                "ig_reels_avg_watch_time", "ig_reels_video_view_total_time", "follows", "profile_visits", "ig_reels_skip_rate"]


@mcp.tool()
def ig_reel_insights(media_id: str) -> dict:
    """Everything the weekly loop scores a reel on: views, reach, saves, shares, likes, comments, average watch time (ms),
    total watch time, follows, profile visits and skip rate. Each metric is asked for on its own, so one the API
    doesn't offer (or a missing permission) shows up under "unavailable" instead of failing the whole call."""
    got, missing = {}, {}
    for m in REEL_METRICS:
        try:
            data = call("GET", f"{media_id}/insights", metric=m).get("data", [])
            if data:
                v = data[0].get("values", [{}])[0].get("value", data[0].get("total_value", {}).get("value"))
                got[m] = v
        except Exception as e:  # noqa: BLE001 - report, don't fail the batch
            missing[m] = str(e)[:160]
    return {"media_id": media_id, "metrics": got, "unavailable": missing}


@mcp.tool()
def ig_comments(media_id: str) -> list:
    """Comments on one post (id, text, username, time)."""
    return call("GET", f"{media_id}/comments", fields="id,text,username,timestamp", limit=50).get("data", [])


@mcp.tool()
def ig_reply_comment(comment_id: str, message: str) -> dict:
    """Reply publicly under a comment. Public: only after the user approved the text."""
    return call("POST", f"{comment_id}/replies", message=message)


@mcp.tool()
def ig_private_reply(comment_id: str, message: str) -> dict:
    """DM the person who wrote a comment (one DM per comment, within 7 days). Only after the user approved it."""
    return call("POST", f"{user_id()}/messages", recipient={"comment_id": comment_id}, message={"text": message})


@mcp.tool()
def ig_stories() -> list:
    """Stories that are live right now (the last 24 hours). Highlights can't be read through the API."""
    return call("GET", f"{user_id()}/stories", fields="id,media_type,timestamp,permalink").get("data", [])


@mcp.tool()
def ig_hide_comment(comment_id: str, hide: bool = True) -> dict:
    """Hide (or unhide) a comment on our post, e.g. spam. Only after the user approved it."""
    return call("POST", comment_id, hide=hide)


@mcp.tool()
def ig_reel_queue() -> list:
    """The daily reel queue (comment-bot/reels.json) and which reels are already on the account.
    The Comment Bot posts these by itself at its daily slot; don't post them by hand or they go out twice."""
    reels = json.loads((ROOT / "comment-bot" / "reels.json").read_text(encoding="utf-8"))
    posted = call("GET", f"{user_id()}/media", fields="id,caption,timestamp,permalink,media_product_type", limit=50).get("data", [])
    out = []
    for r in reels:
        first = r["caption"].split("\n")[0].strip()
        hit = next((m for m in posted if (m.get("caption") or "").split("\n")[0].strip() == first), None)
        out.append({"day": r["day"], "name": r["name"], "keyword": r["keyword"],
                    "posted": bool(hit), "url": hit.get("permalink") if hit else None, "at": hit.get("timestamp") if hit else None})
    return out


@mcp.tool()
def ig_refresh_token() -> dict:
    """Renew the 60-day token (do it monthly). Saves the new token to .env; never shows it."""
    if is_fb_token(load_env()["IG_TOKEN"]):
        return {"refreshed": False, "reason": "system-user token: it never expires, nothing to renew"}
    data = call("GET", "https://graph.instagram.com/refresh_access_token", grant_type="ig_refresh_token")
    save_env_value("IG_TOKEN", data["access_token"])
    return {"refreshed": True, "expires_in_days": round(data.get("expires_in", 0) / 86400)}


if __name__ == "__main__":
    import sys
    if "--check" in sys.argv:  # dry run: preflight a post without publishing anything
        print(json.dumps(ig_check_post(sys.argv[sys.argv.index("--check") + 1]), indent=2, ensure_ascii=False))
    else:
        mcp.run()
