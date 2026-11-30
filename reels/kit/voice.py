"""Make a reel's voiceover from its script.txt.

Usage: python reels/kit/voice.py reels/my-reel [--engine edge|kokoro|qwen] [--rate +0%] [--voice NAME]

Engines (only synth() differs; the output files are the same for all three):
  edge    Microsoft Edge online voices via edge-tts (default). --voice en-US-AndrewNeural etc.
  kokoro  Kokoro-82M, local, Apache-2.0. --voice am_michael (default), am_fenrir, am_puck, ...
  qwen    Qwen3-TTS, local, Apache-2.0. --voice Ryan / Aiden (stock speakers, 0.6B model, default Ryan),
          or --voice design to describe a voice in words (--instruct "...", 1.7B model, slower).
  kokoro and qwen need the voice venv:  reels/kit/.venv-voice/Scripts/python.exe (Windows) or .venv-voice/bin/python reels/kit/voice.py ...
  They give no word timings, so faster-whisper listens to the audio and its word times are matched
  back onto the script's own words.

Each paragraph is read in one go, so the voice flows naturally across sentences (reading
sentence by sentence sounded choppy). Pauses longer than MAX_PAUSE inside a paragraph are shortened.

Writes into the reel folder:
  voice.wav   24 kHz mono, paragraphs joined with short gaps, long pauses shortened
  voice.mp3   the same audio as MP3
  voice.json  {fps, duration, amp:[loudness per video frame 0..1],
               words:[{t, d, text, show, s}], sentences:[{t, d, text, para}]}
              t = start in seconds, d = length, show = the word with its punctuation,
              s = sentence index.

script.txt: plain text. A blank line starts a new paragraph (slightly longer gap).
"""
import asyncio
import difflib
import json
import re
import subprocess
import sys
import wave
from pathlib import Path

import imageio_ffmpeg
import numpy as np

FPS = 30
RATE = 24000
GAP_PARAGRAPH = 0.38  # seconds of silence between paragraphs
MAX_PAUSE = 0.32      # longest pause kept inside a paragraph (between sentences)
VOICE = "en-US-AndrewNeural"  # American, warm and smooth
ENGINE_VOICE = {"edge": VOICE, "kokoro": "am_michael", "qwen": "Ryan"}
QWEN_INSTRUCT = ("Calm, confident American male documentary narrator in his thirties. Warm, slightly low voice, "
                 "natural conversational pace, clear diction, subtle intrigue, like a popular explainer video on social media.")
WHISPER_MODEL = "small.en"
DEFAULT_RATE = "+0%"
PAD = 0.04            # silence kept before/after each sentence
FF = imageio_ffmpeg.get_ffmpeg_exe()


def split_paragraphs(text: str) -> list[list[str]]:
    """-> [[sentence, ...] per paragraph]"""
    out = []
    for para in re.split(r"\n\s*\n", text.strip()):
        parts = [p for p in re.split(r"(?<=[.!?])\s+", " ".join(para.split())) if p]
        if parts:
            out.append(parts)
    return out


def norm(x: str) -> str:
    return re.sub(r"[^a-z0-9]", "", x.lower())


def split_words_by_sentence(sentences: list[str], words: list[dict]) -> list[list[dict]]:
    """Give each TTS word to its sentence by matching letters, so hyphens and merged words still line up."""
    groups, i = [], 0
    for k, sent in enumerate(sentences):
        target, got, g = len(norm(sent)), 0, []
        while i < len(words) and (got < target or k == len(sentences) - 1):
            g.append(words[i]); got += len(norm(words[i]["text"])); i += 1
        groups.append(g)
    return groups


def shorten_pauses(samples: np.ndarray, words: list[dict]) -> tuple[np.ndarray, list[dict]]:
    """Cut any silence between two words that is longer than MAX_PAUSE down to MAX_PAUSE."""
    cuts = []  # (start_sample, number_of_samples_removed)
    for a, b in zip(words, words[1:]):
        end, nxt = a["t"] + a["d"], b["t"]
        if nxt - end > MAX_PAUSE:
            cuts.append((int((end + MAX_PAUSE / 2) * RATE), int((nxt - end - MAX_PAUSE) * RATE)))
    if not cuts:
        return samples, words
    pieces, last = [], 0
    for start, n in cuts:
        pieces.append(samples[last:start]); last = start + n
    pieces.append(samples[last:])
    out = []
    for w in words:
        shift = sum(n for start, n in cuts if start < w["t"] * RATE) / RATE
        out.append({**w, "t": w["t"] - shift})
    return np.concatenate(pieces), out


def synth(text: str, voice: str, rate: str, tmp: Path, engine: str = "edge",
          instruct: str | None = None) -> tuple[np.ndarray, list[dict]]:
    """Speak one paragraph -> (int16 samples at 24 kHz, words [{t, d, text}] with times in seconds)."""
    if engine == "edge":
        return asyncio.run(synth_edge(text, voice, rate, tmp))
    speed = 1 + int(rate.strip("%")) / 100  # "+10%" -> 1.10
    if engine == "kokoro":
        audio, sr = synth_kokoro(text, voice, speed), 24000
        speed = 1.0  # kokoro already spoke at that speed
    elif engine == "qwen":
        audio, sr = synth_qwen(text, voice, instruct)
    else:
        raise SystemExit(f"unknown engine {engine!r} (edge, kokoro or qwen)")
    raw, wav = tmp / "raw.wav", tmp / "s.wav"
    with wave.open(str(raw), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes((np.clip(audio, -1, 1) * 32767).astype(np.int16).tobytes())
    tempo = ["-filter:a", f"atempo={speed:.3f}"] if abs(speed - 1) > 1e-3 else []
    subprocess.run([FF, "-y", "-i", str(raw), *tempo, "-ac", "1", "-ar", str(RATE), str(wav)], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with wave.open(str(wav)) as w:
        samples = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).copy()
    return samples, align_words(text, whisper_words(wav, text))


_models: dict = {}


def synth_kokoro(text: str, voice: str, speed: float) -> np.ndarray:
    if "kokoro" not in _models:
        from kokoro import KPipeline
        _models["kokoro"] = KPipeline(lang_code="a" if voice[:1] == "a" else "b", repo_id="hexgrad/Kokoro-82M")
    parts = [r.audio.numpy() for r in _models["kokoro"](text, voice=voice, speed=speed) if r.audio is not None]
    return np.concatenate(parts)


def synth_qwen(text: str, voice: str, instruct: str | None) -> tuple[np.ndarray, int]:
    import torch
    from qwen_tts import Qwen3TTSModel
    design = voice.lower() == "design"
    repo = "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign" if design else "Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice"
    if repo not in _models:
        gpu = torch.cuda.is_available()
        if not gpu:
            torch.set_num_threads(max(1, __import__("os").cpu_count() or 1))
        _models[repo] = Qwen3TTSModel.from_pretrained(repo, device_map="cuda:0" if gpu else "cpu",
                                                      dtype=torch.bfloat16 if gpu else torch.float32)
    torch.manual_seed(1234)  # same seed every paragraph keeps the delivery steady
    m = _models[repo]
    if design:  # note: the voice can drift a little between paragraphs; stock speakers stay identical
        wavs, sr = m.generate_voice_design(text=text, language="English", instruct=instruct or QWEN_INSTRUCT)
    else:
        wavs, sr = m.generate_custom_voice(text=text, language="English", speaker=voice, instruct=instruct)
    return np.asarray(wavs[0], dtype=np.float32), sr


def whisper_words(wav: Path, text: str) -> list[dict]:
    """faster-whisper word timestamps for the audio, as [{t, d, text}]."""
    if "whisper" not in _models:
        from faster_whisper import WhisperModel
        _models["whisper"] = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")
    pcm = subprocess.run([FF, "-i", str(wav), "-f", "f32le", "-ac", "1", "-ar", "16000", "-"], check=True,
                         capture_output=True).stdout  # decode with ffmpeg; skips PyAV version clashes
    segs, _ = _models["whisper"].transcribe(np.frombuffer(pcm, np.float32), language="en", word_timestamps=True,
                                            initial_prompt=text, condition_on_previous_text=False)
    return [{"t": w.start, "d": w.end - w.start, "text": w.word.strip()} for s in segs for w in s.words]


def align_words(text: str, heard: list[dict]) -> list[dict]:
    """Put whisper's times onto the script's own words (one entry per script word, same as edge).

    Matching is letter by letter, so "400" vs "four hundred" or a merged word only blurs the
    times of those few words. Script words whisper missed get times spread between their neighbours."""
    tokens = [t for t in text.split() if norm(t)]
    s_chars = [(k, c) for k, t in enumerate(tokens) for c in norm(t)]
    h_chars = []  # (char, time) with each heard word's time spread evenly over its letters
    for w in heard:
        n = norm(w["text"])
        for j, c in enumerate(n):
            h_chars.append((c, w["t"] + w["d"] * j / len(n), w["t"] + w["d"] * (j + 1) / len(n)))
    spans: list[list[float]] = [[] for _ in tokens]
    sm = difflib.SequenceMatcher(None, "".join(c for _, c in s_chars), "".join(c for c, *_ in h_chars), autojunk=False)
    for a, b, size in sm.get_matching_blocks():
        for i in range(size):
            _, t0, t1 = h_chars[b + i]
            spans[s_chars[a + i][0]] += [t0, t1]
    times = [(min(s), max(s)) if s else None for s in spans]
    end = heard[-1]["t"] + heard[-1]["d"] if heard else 0.5 * len(tokens)
    out, k = [], 0
    while k < len(tokens):  # fill runs of unmatched words between known neighbours, by letter count
        if times[k]:
            out.append(times[k]); k += 1; continue
        j = k
        while j < len(tokens) and not times[j]:
            j += 1
        lo = out[-1][1] if out else 0.0
        hi = times[j][0] if j < len(tokens) else max(end, lo + 0.25 * (j - k))
        lens = [len(norm(tokens[i])) for i in range(k, j)]
        pos = lo
        for n in lens:
            step = (hi - lo) * n / sum(lens)
            out.append((pos, pos + step)); pos += step
        k = j
    for i in range(1, len(out)):  # keep words in order and non-overlapping
        if out[i][0] < out[i - 1][1]:
            out[i] = (out[i - 1][1], max(out[i][1], out[i - 1][1]))
    return [{"t": round(a, 3), "d": round(max(b - a, 0.05), 3), "text": re.sub(r"^\W+|\W+$", "", tok) or tok}
            for tok, (a, b) in zip(tokens, out)]


async def synth_edge(sentence: str, voice: str, rate: str, tmp: Path) -> tuple[np.ndarray, list[dict]]:
    import edge_tts
    # The free TTS service often drops a request ("No audio was received"); retry with a growing wait.
    for attempt in range(8):
        words, audio = [], bytearray()
        try:
            comm = edge_tts.Communicate(sentence, voice, rate=rate, boundary="WordBoundary")
            async for chunk in comm.stream():
                if chunk["type"] == "audio":
                    audio += chunk["data"]
                elif chunk["type"] == "WordBoundary":
                    words.append({"t": chunk["offset"] / 1e7, "d": chunk["duration"] / 1e7, "text": chunk["text"]})
            break
        except edge_tts.exceptions.NoAudioReceived:
            if attempt == 7:
                raise
            await asyncio.sleep(2 + 3 * attempt)
    mp3, wav = tmp / "s.mp3", tmp / "s.wav"
    mp3.write_bytes(audio)
    subprocess.run([FF, "-y", "-i", str(mp3), "-ac", "1", "-ar", str(RATE), str(wav)], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with wave.open(str(wav)) as w:
        samples = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).copy()
    return samples, words


def trim(samples: np.ndarray, words: list[dict]) -> tuple[np.ndarray, list[dict]]:
    """Cut the silence the TTS puts before and after a sentence; shift word times to match."""
    level = np.abs(samples.astype(np.float32))
    loud = np.where(level > 350)[0]
    if len(loud) == 0:
        return samples, words
    a = max(0, loud[0] - int(PAD * RATE))
    b = min(len(samples), loud[-1] + int((PAD + 0.05) * RATE))
    if words:  # never cut into a word the TTS says has started / is still going
        a = min(a, max(0, int((words[0]["t"] - 0.02) * RATE)))
        b = max(b, min(len(samples), int((words[-1]["t"] + words[-1]["d"]) * RATE)))
    shift = a / RATE
    return samples[a:b], [{**w, "t": w["t"] - shift} for w in words]


def attach_punctuation(sentence: str, words: list[dict]) -> None:
    """The TTS returns bare words. Put the script's own spelling and punctuation back as `show`."""
    tokens = sentence.split()
    if len(tokens) == len(words):
        for w, tok in zip(words, tokens):
            w["show"] = tok
    else:  # counts differ (numbers, hyphens): keep the bare words, add the end mark
        for w in words:
            w["show"] = w["text"]
        if words and sentence[-1] in ".!?":
            words[-1]["show"] += sentence[-1]


def main() -> None:
    args = sys.argv[1:]
    reel = Path(args[0]).resolve()
    rate = args[args.index("--rate") + 1] if "--rate" in args else DEFAULT_RATE
    engine = args[args.index("--engine") + 1] if "--engine" in args else "edge"
    voice = args[args.index("--voice") + 1] if "--voice" in args else ENGINE_VOICE.get(engine, VOICE)
    instruct = args[args.index("--instruct") + 1] if "--instruct" in args else None
    tmp = reel / "_tmp"
    tmp.mkdir(exist_ok=True)

    audio = [np.zeros(int(0.05 * RATE), dtype=np.int16)]
    pos = 0.05
    all_words, sentences = [], []
    for p, para in enumerate(split_paragraphs((reel / "script.txt").read_text(encoding="utf-8"))):
        samples, words = trim(*synth(" ".join(para), voice, rate, tmp, engine, instruct))
        samples, words = shorten_pauses(samples, words)
        if p:
            audio.append(np.zeros(int(GAP_PARAGRAPH * RATE), dtype=np.int16))
            pos += GAP_PARAGRAPH
        for k, (sent, ws) in enumerate(zip(para, split_words_by_sentence(para, words))):
            attach_punctuation(sent, ws)
            si = len(sentences)
            if ws:
                t0, t1 = ws[0]["t"], ws[-1]["t"] + ws[-1]["d"]
            else:
                t0 = t1 = 0.0
            sentences.append({"t": round(pos + t0, 3), "d": round(t1 - t0, 3), "text": sent, "para": k == 0})
            for w in ws:
                all_words.append({"t": round(pos + w["t"], 3), "d": round(w["d"], 3), "text": w["text"], "show": w["show"], "s": si})
        audio.append(samples)
        pos += len(samples) / RATE
    audio.append(np.zeros(int(0.15 * RATE), dtype=np.int16))
    track = np.concatenate(audio)

    with wave.open(str(reel / "voice.wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(track.tobytes())
    subprocess.run([FF, "-y", "-i", str(reel / "voice.wav"), "-b:a", "128k", str(reel / "voice.mp3")], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    hop = RATE // FPS
    f = track.astype(np.float32)
    rms = np.array([np.sqrt(np.mean(f[i:i + hop] ** 2)) for i in range(0, len(f), hop)])
    level = np.clip(rms / (np.percentile(rms, 95) + 1e-6), 0, 1)
    amp = np.convolve(level, [0.25, 0.5, 0.25], mode="same")

    duration = len(track) / RATE
    (reel / "voice.json").write_text(json.dumps({
        "fps": FPS, "duration": round(duration, 3), "amp": [round(float(x), 3) for x in amp],
        "words": all_words, "sentences": sentences}), encoding="utf-8")
    for f_ in tmp.iterdir():
        f_.unlink()
    tmp.rmdir()
    print(f"{duration:.1f}s of audio, {len(all_words)} words, {len(sentences)} sentences, {engine} voice {voice} {rate}")
    for s_ in sentences:
        print(f"{s_['t']:6.2f}  {s_['text']}")


if __name__ == "__main__":
    main()
