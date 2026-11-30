"""Solo Stack command line. Run from the repo root.

  python solo.py setup              install Python deps + Chromium, create .env, then run the demo
  python solo.py demo               dry run: render the example post, build the site, preflight the post (posts nothing)
  python solo.py write "<topic>"    research + write a new post with Claude (needs ANTHROPIC_API_KEY), then render it
  python solo.py render <NNNN>      render posts/<NNNN-*> to slide PNG/JPEGs + carousel.pdf
  python solo.py check <NNNN>       Instagram preflight for a post (status, slides online, links), posts nothing
  python solo.py stage <NNNN|all>   copy slide JPEGs into site/media/ for Instagram to fetch after you deploy
  python solo.py site               build the optional lead-magnet site into site/
  python solo.py rules              rebuild comment-bot/rules.json from posts/*/publish.json
  python solo.py reel <folder> ...  render a reel (e.g. reels/pawn-shop-demo --stills 1,6,12); args go to reels/kit/render.py

Publishing is done by Claude through the Instagram MCP (instagram-mcp/server.py) after you say "yes, post it".
"""
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PY = sys.executable


def run(*args: str, check: bool = True) -> int:
    print("$", " ".join(args), flush=True)
    return subprocess.run(list(args), cwd=ROOT, check=check).returncode


def post_folder(n: str) -> Path:
    hits = sorted((ROOT / "posts").glob(f"{n}*"))
    if not hits:
        sys.exit(f"No folder posts/{n}*")
    return hits[0]


def setup() -> None:
    run(PY, "-m", "pip", "install", "--upgrade", "pip", "--quiet")
    run(PY, "-m", "pip", "install", "-r", "requirements.txt")
    run(PY, "-m", "playwright", "install", "chromium")
    env, example = ROOT / ".env", ROOT / ".env.example"
    if not env.exists():
        shutil.copy(example, env)
        print("Created .env from .env.example. Add your own keys there (never commit it).")
    else:
        print(".env already exists, left as is.")
    demo()


def demo() -> None:
    print("\n== 1/4 Render the example carousel (posts/0001-example) ==")
    run(PY, "engine/render.py", "posts/0001-example")
    print("\n== 2/4 Build the lead-magnet site (site/) ==")
    run(PY, "engine/build_site.py")
    print("\n== 3/4 Instagram preflight, dry run (nothing is posted) ==")
    run(PY, "instagram-mcp/server.py", "--check", "0001", check=False)
    print("\n== 4/4 Comment bot tests (fake Instagram API) ==")
    if shutil.which("node"):
        run("node", "comment-bot/test.mjs", check=False)
    else:
        print("Node.js not found: skipped (only needed for the comment bot).")
    print(f"""
Done. Open these to see the result:
  {ROOT / 'posts' / '0001-example' / 'slide-01.png'}  (and slide-02 ... slide-07, carousel.pdf)
  {ROOT / 'site' / 'guide.html'}  (the sign-up page for the example lead magnet)
The preflight lists 'problems' on purpose: the example post is a draft and its slides aren't online.
Next: edit brand/brand.json, then `python solo.py write "<your topic>"` or use /create-post in Claude Code.""")


def main() -> None:
    a = sys.argv[1:]
    if not a or a[0] in ("-h", "--help", "help"):
        sys.exit(__doc__)
    cmd, rest = a[0], a[1:]
    if cmd == "setup":
        setup()
    elif cmd == "demo":
        demo()
    elif cmd == "write":
        run(PY, "engine/write_post.py", *rest)
        newest = sorted((ROOT / "posts").glob("[0-9]*"))[-1]
        run(PY, "engine/render.py", str(newest.relative_to(ROOT)))
    elif cmd == "render":
        run(PY, "engine/render.py", str(post_folder(rest[0]).relative_to(ROOT)))
    elif cmd == "check":
        run(PY, "instagram-mcp/server.py", "--check", rest[0], check=False)
    elif cmd == "stage":
        run(PY, "engine/stage_media.py", *rest)
    elif cmd == "site":
        run(PY, "engine/build_site.py")
    elif cmd == "rules":
        run(PY, "comment-bot/build_rules.py")
    elif cmd == "reel":
        if not (ROOT / "reels" / "kit2" / "sfx" / "music.wav").exists():
            run(PY, "reels/kit2/audio.py")  # music bed + sound effects, synthesised locally
        run(PY, "reels/kit/render.py", *rest)
    else:
        sys.exit(f"Unknown command {cmd!r}.\n\n{__doc__}")


if __name__ == "__main__":
    main()
