"""Copy a post's slide JPEGs into site/media/<post folder>/ so Instagram can fetch them once the site is deployed.
Instagram's publishing API only takes images from public https URLs.

Usage: python engine/stage_media.py 0001 [0002 ...]   (or "all")
Then deploy the site folder to any static host, e.g. Cloudflare Pages:
  npx wrangler pages deploy site --project-name <your-pages-project> --branch main --commit-dirty=true
The URLs become <brand.site_url>/media/<post folder>/slide-NN.jpg.
"""
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def stage(wanted: list[str]) -> None:
    folders = sorted(p for p in (ROOT / "posts").iterdir() if (p / "publish.json").exists())
    if wanted != ["all"]:
        folders = [p for p in folders if any(p.name.startswith(w) for w in wanted)]
    for folder in folders:
        pub = json.loads((folder / "publish.json").read_text(encoding="utf-8"))
        out = ROOT / "site" / "media" / folder.name
        out.mkdir(parents=True, exist_ok=True)
        for m in pub["media"]:
            shutil.copy2(folder / m, out / m)
        print(f"{folder.name}: {len(pub['media'])} slides -> site/media/{folder.name}/")


if __name__ == "__main__":
    stage(sys.argv[1:] or sys.exit(__doc__))
