// Solo Stack reel kit: loads the voice, gives you word cues, and wires the page to the renderer.
// The renderer (render.py) waits for window.READY, reads window.DURATION, then calls window.setTime(t) per frame.
import { clamp } from "./stage.js";

const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// loadVoice({lead, tail}): lead = seconds before the voice starts, tail = seconds held after it ends
export async function loadVoice({ url = "voice.json", lead = .45, tail = 1.6 } = {}) {
  const voice = await (await fetch(url)).json();
  const VO = lead;
  // cue("layers")      -> video time when the first word starting with "layers" is spoken
  // cue("no", 3)       -> the third such word;  cue("free", 1, -.2) -> 0.2 s before it
  function cue(word, nth = 1, offset = 0) {
    const key = norm(word); let n = 0;
    for (const w of voice.words) if (norm(w.text).startsWith(key) && ++n === nth) return VO + w.t + offset;
    throw new Error(`cue not found: "${word}" #${nth}`);
  }
  // sentence(i) -> video time when sentence i (0-based) starts; sentenceEnd(i) when it ends
  const sentence = (i, offset = 0) => VO + voice.sentences[i].t + offset;
  const sentenceEnd = (i, offset = 0) => VO + voice.sentences[i].t + voice.sentences[i].d + offset;
  // amp(t) -> voice loudness 0..1 at video time t (drives the mouth)
  const amp = t => { const i = Math.floor((t - VO) * voice.fps); return i >= 0 && i < voice.amp.length ? voice.amp[i] : 0; };
  return { voice, VO, DURATION: VO + voice.duration + tail, cue, sentence, sentenceEnd, amp };
}

// start(duration, frameFn): registers the frame function and tells the renderer the page is ready.
export async function start(duration, frameFn, { voStart = .45 } = {}) {
  await document.fonts.ready;
  window.DURATION = duration; window.VO_START = voStart;
  window.setTime = t => frameFn(clamp(t, 0, duration));
  window.setTime(0);
  window.READY = true;
  // open the page with ?play to preview it in real time in a browser
  if (location.search.includes("play")) {
    const audio = new Audio("voice.wav"); const t0 = performance.now();
    setTimeout(() => audio.play().catch(() => {}), voStart * 1000);
    const loop = () => { const t = (performance.now() - t0) / 1000; if (t < duration) { window.setTime(t); requestAnimationFrame(loop); } };
    loop();
  }
}

// make sure canvas-drawn labels can use the brand fonts before any panel() is drawn
export async function loadFonts() {
  await Promise.all([
    document.fonts.load('800 80px "Bricolage Grotesque"'), document.fonts.load('700 40px "JetBrains Mono"'),
  ]);
}
