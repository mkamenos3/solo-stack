"""Render a post.json into 1080x1350 PNG + JPEG slides and a PDF (LinkedIn-style document carousel).

Usage: python engine/render.py posts/<folder>
Reads <folder>/post.json and brand/brand.json, writes slide-01.png/.jpg ... and carousel.pdf into <folder>.
A post with "kind": "guide" (a lead magnet) only gets the PDF (plus preview-NN.png when "preview": true).
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = ROOT / "engine" / "template.html"


def load_brand() -> dict:
    return json.loads((ROOT / "brand" / "brand.json").read_text(encoding="utf-8"))


def render(post_dir: Path) -> int:
    brand = load_brand()
    post = json.loads((post_dir / "post.json").read_text(encoding="utf-8"))

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1080, "height": 1350})
        page.goto(TEMPLATE.as_uri(), wait_until="networkidle")
        n = page.evaluate("([b, p]) => window.renderDeck(b, p)", [brand, post])
        slides = page.locator(".slide").all()

        # guides (lead magnets) only need the PDF; carousels also need PNGs (preview) and JPEGs (Instagram's API only takes JPEG)
        pdf_name = post.get("pdf_name", "carousel.pdf")
        if post.get("kind") != "guide":
            for old in [*post_dir.glob("slide-*.png"), *post_dir.glob("slide-*.jpg")]:
                old.unlink()
            for i, slide in enumerate(slides, 1):
                slide.screenshot(path=str(post_dir / f"slide-{i:02d}.png"))
                slide.screenshot(path=str(post_dir / f"slide-{i:02d}.jpg"), type="jpeg", quality=92)
        if post.get("preview"):
            for i, slide in enumerate(slides, 1):
                slide.screenshot(path=str(post_dir / f"preview-{i:02d}.png"))

        page.pdf(path=str(post_dir / pdf_name), width="1080px", height="1350px", print_background=True)
        browser.close()
    print(f"Rendered {n} slides + {pdf_name} -> {post_dir}")
    return n


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    render(Path(sys.argv[1]).resolve())
