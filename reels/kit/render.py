"""Render a reel: its scene.html frame by frame in headless Chromium, then an MP4 with the voice.

Usage (from the repo root):
  python reels/kit/render.py reels/my-reel                  full render -> <folder name>.mp4
  python reels/kit/render.py reels/my-reel --stills 1,4.5,12  a few PNG stills -> stills/
  python reels/kit/render.py reels/my-reel --range 27-38      re-render only those seconds, then re-encode
  python reels/kit/render.py reels/my-reel --encode           only re-encode from existing frames
  options: --workers N (default 3)   --contact (also write <name>-contact.png, 12 frames from the MP4)
           --software (render without the graphics card: slower, use if the GPU output looks wrong)

How it works: a small local web server serves the Reels folder (the page imports ../kit/*.js),
N browser processes each render a slice of the frames in parallel, ffmpeg joins frames + voice.wav.
The page must set window.READY = true, window.DURATION (seconds), window.VO_START (seconds)
and window.setTime(t).

Music and sound effects (kit2 reels; sounds are made by reels/kit2/audio.py, see its docstring):
  <reel>/sfx.json    [{"t": 0.25, "sfx": "whoosh", "gain": 0.8}, {"t": 1.5, "sfx": "pop"}, ...]
                     t = video seconds; sfx = name in reels/kit2/sfx/ or a .wav path relative to the reel; gain 0..1
  <reel>/music.json  {"file": "../kit2/sfx/music.wav", "gain": 0.5}   path relative to the reel; {"file": null} = no music
                     If sfx.json exists without music.json, that default bed is used.
  With either file: voice (levelled, delayed by VO_START) + music (looped to the video, 0.3 s fade in, 1.2 s fade out,
  ducked under the voice with sidechaincompress) + each hit, amix -> loudnorm I=-16 TP=-1.5. Works without voice.wav.
  With neither file the reel encodes exactly as before (voice only).
"""
import functools
import http.server
import json
import subprocess
import sys
import threading
import time
from pathlib import Path

import imageio_ffmpeg
from playwright.sync_api import sync_playwright

FPS = 30
W, H = 1080, 1920
# The graphics card (Direct3D on Windows) is about 7x faster than software rendering here. --software forces the old way.
GPU_ARGS = ((["--use-angle=d3d11"] if sys.platform == "win32" else []) + ["--enable-gpu", "--ignore-gpu-blocklist"])
SOFT_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
ARGS = SOFT_ARGS if "--software" in sys.argv else GPU_ARGS
FF = imageio_ffmpeg.get_ffmpeg_exe()


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def serve(root: Path):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def open_page(p, url):
    browser = p.chromium.launch(args=ARGS)
    page = browser.new_page(viewport={"width": W, "height": H})
    page.on("console", lambda m: print("page:", m.text, flush=True) if m.type == "error" else None)
    page.on("pageerror", lambda e: print("page error:", e, flush=True))
    # stop at once if the page throws (for example a cue word that is not in the script)
    page.add_init_script("window.__ERR='';addEventListener('error',e=>window.__ERR=e.message||'error');addEventListener('unhandledrejection',e=>window.__ERR=String(e.reason&&e.reason.message||e.reason));")
    page.goto(url)
    page.wait_for_function("window.READY === true || window.__ERR", timeout=120000)
    err = page.evaluate("window.__ERR")
    if err:
        browser.close()
        sys.exit(f"the page failed to start: {err}")
    return browser, page


def worker(url: str, frames_dir: Path, start: int, end: int) -> None:
    with sync_playwright() as p:
        browser, page = open_page(p, url)
        for i in range(start, end):
            page.evaluate(f"window.setTime({i / FPS})")
            page.screenshot(path=str(frames_dir / f"f{i:05d}.jpg"), type="jpeg", quality=93)
        browser.close()


SFX_DIR = Path(__file__).resolve().parent.parent / "kit2" / "sfx"
DEFAULT_MUSIC = {"file": str(SFX_DIR / "music.wav"), "gain": 0.5}
STEREO = "aresample=44100,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo"


def audio_mix(reel: Path, duration: float, vo_start: float):
    """Inputs + filter graph for voice + music bed + SFX hits (sfx.json / music.json). None if the reel uses neither."""
    sfx_file, music_file = reel / "sfx.json", reel / "music.json"
    if not sfx_file.exists() and not music_file.exists():
        return None
    hits = json.loads(sfx_file.read_text(encoding="utf-8")) if sfx_file.exists() else []
    music = json.loads(music_file.read_text(encoding="utf-8")) if music_file.exists() else DEFAULT_MUSIC
    inputs, chains, mix = [], [], []
    idx = 1  # input 0 is the frames

    if (reel / "voice.wav").exists():
        inputs += ["-i", str(reel / "voice.wav")]
        # level the voice first so the music gain means the same thing in every reel
        chains.append(f"[{idx}:a]{STEREO},loudnorm=I=-16:TP=-1.5:LRA=11,{STEREO},adelay={int(vo_start * 1000)}:all=1,apad,atrim=0:{duration:.3f}[vo]")
        idx += 1
        voice = True
    else:
        voice = False

    if music.get("file") and float(music.get("gain", 0.5)) > 0:
        path = Path(music["file"]) if Path(music["file"]).is_absolute() else (reel / music["file"]).resolve()
        if not path.exists():
            sys.exit(f"music file not found: {path}")
        inputs += ["-stream_loop", "-1", "-i", str(path)]
        fade_out = max(0.0, duration - 1.2)
        chains.append(f"[{idx}:a]{STEREO},atrim=0:{duration:.3f},asetpts=N/SR/TB,volume={float(music.get('gain', 0.5)):.3f},"
                      f"afade=t=in:d=0.3,afade=t=out:st={fade_out:.3f}:d=1.2[bed]")
        idx += 1
        if voice:
            chains.append("[vo]asplit=2[vo_mix][vo_key]")
            chains.append("[bed][vo_key]sidechaincompress=threshold=0.06:ratio=3:attack=15:release=300:knee=4:makeup=1[music]")
            mix += ["[vo_mix]", "[music]"]
        else:
            mix.append("[bed]")
    elif voice:
        mix.append("[vo]")

    # one input per distinct sound, split as often as it is used
    by_name = {}
    for h in hits:
        by_name.setdefault(h["sfx"], []).append(h)
    for name, group in by_name.items():
        path = Path(name) if name.lower().endswith(".wav") else SFX_DIR / f"{name}.wav"
        if not path.is_absolute():
            path = (reel / path).resolve()
        if not path.exists():
            sys.exit(f"sfx not found: {path}")
        inputs += ["-i", str(path)]
        labels = [f"s{idx}_{k}" for k in range(len(group))]
        chains.append(f"[{idx}:a]{STEREO},asplit={len(group)}" + "".join(f"[{l}i]" for l in labels) if len(group) > 1
                      else f"[{idx}:a]{STEREO},anull[{labels[0]}i]")
        for l, h in zip(labels, group):
            chains.append(f"[{l}i]adelay={max(0, int(round(float(h['t']) * 1000)))}:all=1,volume={float(h.get('gain', 1.0)):.3f}[{l}]")
            mix.append(f"[{l}]")
        idx += 1

    if not mix:
        return None
    pre = f"{''.join(mix)}amix=inputs={len(mix)}:duration=longest:normalize=0" if len(mix) > 1 else f"{mix[0]}anull"
    chains.append(f"{pre},apad,atrim=0:{duration:.3f},loudnorm=I=-16:TP=-1.5:LRA=11,aresample=44100,apad[aout]")
    return inputs, ";".join(chains)


def encode(reel: Path, n_frames: int, vo_start: float, contact: bool) -> None:
    out = reel / f"{reel.name}.mp4"
    cmd = [FF, "-y", "-framerate", str(FPS), "-i", str(reel / "frames" / "f%05d.jpg")]
    mixed = audio_mix(reel, n_frames / FPS, vo_start)
    if mixed:  # kit2 reels: voice + ducked music bed + sound effects
        inputs, graph = mixed
        cmd += inputs + ["-filter_complex", graph, "-map", "0:v", "-map", "[aout]", "-c:a", "aac", "-b:a", "160k", "-ar", "44100"]
    elif (reel / "voice.wav").exists():
        cmd += ["-i", str(reel / "voice.wav"), "-af", f"adelay={int(vo_start * 1000)}:all=1,loudnorm=I=-16:TP=-1.5:LRA=11,apad", "-c:a", "aac", "-b:a", "160k", "-ar", "44100"]
    cmd += ["-frames:v", str(n_frames), "-vf", "scale=in_range=full:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "19",
            "-movflags", "+faststart", "-shortest", str(out)]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print("video ->", out, flush=True)
    if contact:
        step = max(1, n_frames // 12)
        sheet = reel / f"{reel.name.split('-')[0]}-contact.png"
        subprocess.run([FF, "-y", "-i", str(out), "-vf", f"select=not(mod(n\\,{step})),scale=360:-1,tile=6x2:padding=8:color=0x141414",
                        "-frames:v", "1", "-vsync", "vfr", str(sheet)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        print("contact sheet ->", sheet, flush=True)


def main() -> None:
    a = sys.argv[1:]
    reel = Path(a[0]).resolve()
    opt = lambda name, default=None: a[a.index(name) + 1] if name in a else default
    if "--worker" in a:  # internal: python render.py <reel> --worker <url> <start> <end>
        i = a.index("--worker")
        worker(a[i + 1], reel / "frames", int(a[i + 2]), int(a[i + 3]))
        return

    srv, port = serve(reel.parent)
    url = f"http://127.0.0.1:{port}/{reel.name}/scene.html"
    t0 = time.time()
    with sync_playwright() as p:
        browser, page = open_page(p, url)
        duration, vo_start = page.evaluate("[window.DURATION, window.VO_START || 0]")
        # kit2 scenes list their sound effects from their own cue times (window.SFX); save them for encode()
        sfx = page.evaluate("window.SFX || null")
        if sfx:
            (reel / "sfx.json").write_text(json.dumps([{**s, "t": round(s["t"], 3)} for s in sfx], indent=0), encoding="utf-8")
        if "--stills" in a:
            stills = reel / "stills"
            stills.mkdir(exist_ok=True)
            for t in [float(x) for x in opt("--stills").split(",")]:
                page.evaluate(f"window.setTime({t})")
                page.screenshot(path=str(stills / f"still_{t:05.1f}.png"))
            browser.close()
            print(f"stills -> {stills}  ({time.time() - t0:.0f}s)")
            return
        browser.close()

    n_frames = int(duration * FPS)
    frames = reel / "frames"
    frames.mkdir(exist_ok=True)
    first, last = 0, n_frames
    if "--range" in a:
        lo, hi = opt("--range").split("-")
        first, last = max(0, int(float(lo) * FPS)), min(n_frames, int(float(hi) * FPS) + 1)
    if "--encode" not in a:
        if "--range" not in a:
            for f in frames.glob("*.jpg"):
                f.unlink()
        n = int(opt("--workers", "3"))
        size = -(-(last - first) // n)
        extra = ["--software"] if "--software" in a else []
        procs = [subprocess.Popen([sys.executable, __file__, str(reel), "--worker", url, str(s), str(min(last, s + size))] + extra)
                 for s in range(first, last, size)]
        while any(pr.poll() is None for pr in procs):
            time.sleep(5)
            print(f"  {len(list(frames.glob('*.jpg')))}/{n_frames} frames  ({time.time() - t0:.0f}s)", flush=True)
        if any(pr.returncode for pr in procs):
            sys.exit("a render worker failed")
    missing = [i for i in range(n_frames) if not (frames / f"f{i:05d}.jpg").exists()]
    if missing:
        sys.exit(f"{len(missing)} frames missing, first {missing[0]}")
    encode(reel, n_frames, vo_start, "--contact" in a)
    print(f"{duration:.1f}s video, {n_frames} frames, done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
