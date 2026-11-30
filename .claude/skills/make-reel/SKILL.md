---
name: make-reel
description: Script, voice and render a 9:16 Instagram reel with the code-only 3D reel kit in reels/. Use when the user says "/make-reel <idea>", "make a reel about X", or asks to turn a post into a short video.
---

# Make a reel

Reels are rendered entirely in code: a Three.js diorama scene (`reels/kit2/`), word-synced captions and an optional
voiceover. `reels/pawn-shop-demo/` is the worked example; `reels/kit2/template-scene.html` is a full 2-island scene to copy.

1. **Script.** Write a 25-45 s voiceover: result in the first second, fast steps, "Comment <KEYWORD> ..." at the end.
   Get the user's OK. Save it as `reels/<name>/script.txt` (one blank line between paragraphs).
2. **Voice.** `python reels/kit/voice.py reels/<name>` writes `voice.wav/mp3/json` (word timings). The default engine is
   edge-tts; check its terms before commercial use, or pass `--engine kokoro` (local, Apache-2.0; see the docstring).
3. **Scene.** Copy `reels/kit2/template-scene.html` to `reels/<name>/scene.html`. Change the cues (`cue("word")`),
   text, props and camera. Everything is a function of time `t`; never use `Math.random()` (use `rnd(i)`).
4. **Stills first.** `python solo.py reel reels/<name> --stills 1,5,10,20` and look at each still. Fix, repeat.
5. **Render.** `python solo.py reel reels/<name> --contact` writes `reels/<name>/<name>.mp4` and a contact sheet.
6. **Queue it (optional).** Add an entry to `comment-bot/reels.json` (schema in `comment-bot/README.md`), copy the MP4 to
   `site/media/reels/`, deploy the site, and set `REELS_START` in `comment-bot/wrangler.toml`. Ask before deploying.

Label AI voices where the platform asks for it. Don't use real logos or screenshots of real products.
