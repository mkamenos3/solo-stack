"""Put a reel's stills side by side in one image, for a quick look.

Usage: python reels/kit/sheet.py reels/my-reel [--cols 5]   ->  stills/sheet.png
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

reel = Path(sys.argv[1]).resolve()
cols = int(sys.argv[sys.argv.index("--cols") + 1]) if "--cols" in sys.argv else 5
files = sorted(f for f in (reel / "stills").glob("still_*.png"))
w, h, pad = 432, 768, 10
rows = -(-len(files) // cols)
sheet = Image.new("RGB", (cols * (w + pad) + pad, rows * (h + pad + 26) + pad), "#141414")
d = ImageDraw.Draw(sheet)
for i, f in enumerate(files):
    x, y = pad + (i % cols) * (w + pad), pad + (i // cols) * (h + pad + 26)
    sheet.paste(Image.open(f).convert("RGB").resize((w, h), Image.LANCZOS), (x, y))
    d.text((x + 4, y + h + 6), f.stem.replace("still_", "t = ") + " s", fill="#F2EFE6")
sheet.save(reel / "stills" / "sheet.png")
print("sheet ->", reel / "stills" / "sheet.png")
