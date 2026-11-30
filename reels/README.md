# Reel kit

Makes a vertical reel (1080×1920, 30 fps) from a script, entirely in code: a low poly 3D scene with a host
character, on-screen text, word-synced captions and a voiceover. Kit v1 (`kit/`) is a host character in a low poly room; kit v2 (`kit2/`) is a diorama of floating islands with money
"pills", coins and a maths card. `pawn-shop-demo/` is a worked kit v2 example and `kit2/template-scene.html` a full scene to copy.

## What is in here

| File | What it does |
|---|---|
| `stage.js` | The room, desk and lights; the host character with joints, blinking and lip-sync; poses and gestures; camera shots; small helpers (`span`, `pop`, `panel`, `ease`…). |
| `props.js` | Reusable low poly props: hanging price tag, scissors, app window mock-up, layer stack, file icon, wifi-off sign, star burst, keycap, cone, sign, comment bubble. |
| `overlay.js` + `overlay.css` | On-screen text: hook title, repo card, three feature cards, chip rows, "THE CATCH" card, `COMMENT "PROMPT"` end card, captions. Positions respect Instagram's safe zones. |
| `reel.js` | Loads `voice.json`, gives word cues (`cue("layers")`), and connects the page to the renderer. |
| `voice.py` | `script.txt` → `voice.wav`, `voice.mp3`, `voice.json` (word timings + loudness per frame). Trims the long pauses between sentences. |
| `render.py` | Renders `scene.html` frame by frame and joins the frames with the voice into an MP4. |
| `sheet.py` | Puts a reel's stills side by side in one image for a quick check. |

## Make a new reel (run from the repo root)

1. **Create the folder**: copy `reels/kit2/template-scene.html` to `reels/<name>/scene.html`.
2. **Write `script.txt`**: the approved voiceover, exactly. One blank line between paragraphs.
3. **Make the voice**: `python reels/kit/voice.py reels/<name>`
   It prints each sentence with its start time. `voice.json` holds every word's time.
4. **Edit `scene.html`** (details below): the text, the cues, the props, the gestures, the camera.
5. **Check stills** at every beat: `python reels/kit/render.py reels/<name> --stills 0,3.5,9,14`
   then `python reels/kit/sheet.py reels/<name>` and look at `stills/sheet.png`.
6. **Render**: `python reels/kit/render.py reels/<name> --contact` → `<name>.mp4` and `<name>-contact.png`.
   About 1.5 minutes for a 50 s reel. Fix one part without redoing it all: `--range 27-38`.
7. **Preview live** (optional): serve the `reels` folder (`python -m http.server` inside it) and open
   `http://localhost:8000/dayN-name/scene.html?play` in a browser. It plays with the voice.

## What to change in `scene.html`

Everything is a function of time `t` (seconds), so any frame can be drawn on its own. Never use
`Math.random()` or real time; use `rnd(i)` from `stage.js`.

- **Cues** (`const T = {…}`): `cue("word")` is the moment that word is spoken; `cue("no", 2)` the second
  time; `cue("free", 1, -.2)` 0.2 s early. `sentence(i)` is the start of sentence `i` (0-based). If a word
  isn't in the script the render stops at once and names it. Spoken numbers are matched as written
  ("seventy").
- **Text**: `ui.hook([...])` (start a line with `*` for the lime highlight), `ui.repo({name, chips})`,
  `ui.features([three strings])`, `ui.row(n, chips)`, `ui.theCatch([lines])`, `ui.endCard()`. Keep hook
  lines to about 15 characters and feature cards to about 17.
- **Showing text**: in `frame(t)` call `ui.showHook`, `ui.showRepo`, `ui.showFeature(i, t, start, end)`,
  `ui.showRow`, `ui.showCatch(t, start, end, [line times])`, `ui.showEnd(t, start)`, `ui.captions(t - VO)`.
- **Props**: build them once (from `props.js`, or new ones with `box`, `cyl`, `ico`, `panel`), then in
  `frame(t)` use `pop(obj, span(t, start, end).k)` to pop them in and out. Float them at `PROP`
  (right of the host, between the host and the desk). New props go in `props.js`.
- **Gestures**: `[[time, "poseName"], …]` in time order. Poses: rest, type, wave, present, pointUp, reach,
  shrug, palms, count, thumbs, think, lookUp, pointCam. Add new ones to `POSES` in `stage.js`.
- **Camera**: a list of keys. No `ease` = a hard cut; `ease: .5` = a move. Shots: `SHOTS.main`
  (host left, prop right), `SHOTS.prop` (two-shot, prop large), `SHOTS.host` (closer on the host), `SHOTS.wide`.
- **Mood**: the catch section dims the lights (`stage.hemi`, `stage.sun`); copy that block.

## Layout rules (already built into overlay.css)

- Nothing important in the top 250 px, the bottom 340 px, or the right 130 px of the lower half.
- Top cards live between y = 320 and y = 680. The host's head starts at about y = 700 in `SHOTS.main`.
- Captions sit at y ≈ 1390 to 1500, max 810 px wide.

## Good to know

- `render.py` uses the graphics card (Direct3D). Add `--software` if the picture looks wrong; it is about 7× slower.
- Each reel's `frames/` folder is about 250 MB. It can be deleted after the MP4 is approved (it is needed for `--range`).
- The default voice is edge-tts `en-US-AndrewNeural`, read a paragraph at a time so it flows. Its licence for
  commercial use is unclear; use `--engine kokoro` (local, Apache-2.0) or swap the `synth()` function in `voice.py`. Anything that returns audio plus word timings will do.
- No logos or screenshots of real products are used. App windows are our own mock-ups; product names appear as plain text only.
- The page needs internet while rendering (Three.js and the fonts come from CDNs).

## Music and sound effects

`python reels/kit2/audio.py` synthesises a music bed and sound effects into `reels/kit2/sfx/` with numpy only (no
downloads, no licences). `python solo.py reel ...` runs it for you the first time. A reel lists its hits in `sfx.json`
(or `window.SFX` in the scene); see the docstring of `kit/render.py`.

Quick try: `python solo.py reel reels/pawn-shop-demo --stills 1,6,12` (stills) or `python solo.py reel reels/pawn-shop-demo --contact` (full MP4).
The demo has word timings but no voice audio, so it renders with music and effects only.
