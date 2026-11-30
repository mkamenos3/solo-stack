"""Synthesise the kit2 music bed and sound effects with numpy only (no downloads, no licences to worry about).

Usage (from the repo root):
  python reels/kit2/audio.py            writes reels/kit2/sfx/*.wav (44.1 kHz, 16-bit, stereo)

Everything is deterministic (fixed seeds), so re-running gives byte-identical files.

Files:
  music.wav   57.6 s seamless loop, 100 BPM, F major, Fmaj7 - C/E - Dm7 - Bbmaj7 (I-V-vi-IV), electric piano,
              round sub bass, soft kick/snare/hat, gentle sidechain pumping, warm low-pass. Peak -14 dBFS.
  whoosh.wav  filtered noise sweep, 0.45 s       pop.wav    bubbly pop, 0.12 s
  tick.wav    soft counter tick, 0.04 s          cash.wav   bright register ding, 0.6 s
  thud.wav    soft landing, 0.2 s                swish.wav  short upward swish for text, 0.25 s
  (SFX peak at -6 dBFS; set their loudness per hit with "gain" in sfx.json.)

How a reel uses them (read by reels/kit/render.py when it encodes):
  <reel>/sfx.json    a list of hits, times in video seconds:
      [{"t": 0.25, "sfx": "whoosh", "gain": 0.8}, {"t": 1.5, "sfx": "pop"}, ...]
      "sfx" is a name in reels/kit2/sfx/ (no .wav) or a .wav path relative to the reel folder; "gain" 0..1 (default 1).
  <reel>/music.json  {"file": "../kit2/sfx/music.wav", "gain": 0.5}   (path relative to the reel folder)
      Optional. If sfx.json exists and music.json does not, the default bed (kit2/sfx/music.wav, gain 0.5) is used.
      {"file": null} turns the music off. The bed is looped/trimmed to the video, fades in 0.3 s / out 1.2 s, and is
      ducked under voice.wav with sidechaincompress. Final mix: amix -> loudnorm I=-16 TP=-1.5.
  A reel folder with neither file encodes exactly as before (voice only).
"""
import wave
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parent / "sfx"
TAU = 2 * np.pi


# ---------- helpers ----------

def db(x):
    return 10 ** (x / 20)


def t_axis(dur):
    return np.arange(int(round(dur * SR))) / SR


def midi_hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def fft_filter(x, lp=None, hp=None, order=2, circular=False):
    """Zero-phase Butterworth-shaped magnitude filter in the frequency domain.
    circular=True treats the signal as a loop (perfect for the music bed); otherwise it is zero-padded."""
    n = len(x)
    pad = 0 if circular else min(n, SR // 2)
    X = np.fft.rfft(np.concatenate([x, np.zeros(pad)]))
    f = np.fft.rfftfreq(n + pad, 1 / SR)
    g = np.ones_like(f)
    if lp:
        g /= np.sqrt(1 + (f / lp) ** (2 * order))
    if hp:
        with np.errstate(divide="ignore"):
            g /= np.sqrt(1 + (hp / np.maximum(f, 1e-9)) ** (2 * order))
    return np.fft.irfft(X * g, n + pad)[:n]


def svf(x, fc, q=0.7):
    """Topology-preserving state-variable filter with a per-sample cutoff (for sweeps). Returns (lp, bp, hp)."""
    fc = np.broadcast_to(np.asarray(fc, float), x.shape)
    g = np.tan(np.pi * np.clip(fc, 20, SR * 0.45) / SR)
    k = 1 / q
    lp, bp, hp = np.zeros_like(x), np.zeros_like(x), np.zeros_like(x)
    s1 = s2 = 0.0
    for i in range(len(x)):
        gi = g[i]
        h = (x[i] - (k + gi) * s1 - s2) / (1 + k * gi + gi * gi)
        b = gi * h + s1
        l = gi * b + s2
        s1, s2 = gi * h + b, gi * b + l
        lp[i], bp[i], hp[i] = l, b, h
    return lp, bp, hp


def adsr(n, a=0.005, r=0.01):
    """Linear attack and release ramps over an n-sample note (avoids clicks)."""
    e = np.ones(n)
    na, nr = min(n, int(a * SR)), min(n, int(r * SR))
    if na:
        e[:na] = np.linspace(0, 1, na)
    if nr:
        e[-nr:] *= np.linspace(1, 0, nr)
    return e


def write(name, y, peak_db):
    y = np.asarray(y, float)
    if y.ndim == 1:
        y = np.stack([y, y], 1)
    y = y - y.mean(0)
    y *= db(peak_db) / np.abs(y).max()
    pcm = np.round(y * 32767).astype("<i2")
    OUT.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    print(f"{name}.wav  {len(y) / SR:.2f}s  peak {peak_db} dBFS")


# ---------- music bed ----------

BPM = 100
STEP = 60 / BPM / 4            # one 16th note
BAR = STEP * 16
BARS = 24                      # 24 bars at 100 BPM = 57.6 s, a whole number of 4-bar cycles -> clean loop
SWING = 0.18                   # delay of off-beat 16ths, as a fraction of a step

# Fmaj7, C/E (add9), Dm7, Bbmaj7: close voicings around middle C, bass roots in octave 2
CHORDS = [
    ([53, 57, 60, 64], 41),    # Fmaj7   F A C E   / F
    ([52, 55, 60, 62], 36),    # Cadd9   E G C D   / C
    ([53, 57, 60, 62], 38),    # Dm7     F A C D   / D
    ([53, 57, 58, 62], 34),    # Bbmaj7  F A Bb D  / Bb
]


def step_time(bar, step):
    return bar * BAR + step * STEP + (SWING * STEP if step % 2 else 0)


def epiano(f, dur, vel):
    """Soft electric piano: FM tine with a decaying index, plus a gentle body partial."""
    t = t_axis(dur + 0.6)
    idx = 1.1 * np.exp(-t / 0.18)
    body = np.sin(TAU * f * t + idx * np.sin(TAU * f * t))
    tine = 0.12 * np.sin(TAU * f * 4.0 * t) * np.exp(-t / 0.05)
    y = (body + tine) * np.exp(-t / 1.4)
    rel = np.ones_like(t)
    n_on = int(dur * SR)
    rel[n_on:] = np.exp(-(t[n_on:] - dur) / 0.12)
    return y * rel * adsr(len(t), 0.004, 0.02) * vel


def pluck(f, vel):
    t = t_axis(0.5)
    y = np.sin(TAU * f * t) + 0.25 * np.sin(TAU * 2 * f * t) * np.exp(-t / 0.04)
    return y * np.exp(-t / 0.16) * adsr(len(t), 0.002, 0.03) * vel


def sub(f, dur, vel):
    t = t_axis(dur + 0.08)
    y = np.sin(TAU * f * t) + 0.22 * np.sin(TAU * 2 * f * t) + 0.06 * np.sin(TAU * 3 * f * t)  # harmonics so phones hear it
    env = np.minimum(1, t / 0.012) * np.where(t < dur, 1, np.exp(-(t - dur) / 0.025))
    return y * env * adsr(len(t), 0.0, 0.01) * vel


def kick(vel):
    t = t_axis(0.35)
    f = 48 + 75 * np.exp(-t / 0.035)
    ph = TAU * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t / 0.13) * adsr(len(t), 0.001, 0.02) * vel


def snare(rng, vel):
    t = t_axis(0.25)
    noise = fft_filter(rng.standard_normal(len(t)), lp=5000, hp=900)
    tone = np.sin(TAU * 185 * t) * np.exp(-t / 0.04)
    y = 0.55 * noise * np.exp(-t / 0.07) + 0.6 * tone
    return y * adsr(len(t), 0.001, 0.02) * vel


def hat(rng, vel, length=0.05):
    t = t_axis(length + 0.03)
    y = fft_filter(rng.standard_normal(len(t)), hp=7000, lp=12000) * np.exp(-t / (length / 3))
    return y * adsr(len(t), 0.0005, 0.01) * vel


def music():
    rng = np.random.default_rng(1234)
    L = int(round(BARS * BAR * SR))
    tail = int(2 * SR)
    keys = np.zeros(L + tail)
    bass = np.zeros(L + tail)
    arp = np.zeros(L + tail)
    drums = np.zeros(L + tail)
    hats = np.zeros(L + tail)

    def add(buf, at, y):
        i = int(round(at * SR))
        buf[i:i + len(y)] += y[: len(buf) - i]

    for bar in range(BARS):
        notes, root = CHORDS[bar % 4]
        # keys: three gentle stabs per bar, a little humanised
        for step, length, vel in [(0, 6, 0.9), (6, 4, 0.55), (10, 6, 0.7)]:
            for k, m in enumerate(notes):
                add(keys, step_time(bar, step) + k * 0.006 + rng.uniform(0, 0.004),
                    epiano(midi_hz(m), length * STEP, vel * rng.uniform(0.9, 1.0)))
        # bass
        for step, length, vel in [(0, 5, 1.0), (7, 2, 0.6), (10, 5, 0.85)]:
            add(bass, step_time(bar, step), sub(midi_hz(root), length * STEP, vel))
        # drums: kick 1 and "and of 3", snare 2 and 4, swung 8th hats
        for step in (0, 10):
            add(drums, step_time(bar, step), kick(1.0 if step == 0 else 0.8))
        for step in (4, 12):
            add(drums, step_time(bar, step), snare(rng, 0.42))
        for step in range(0, 16, 2):
            add(hats, step_time(bar, step), hat(rng, 0.22 if step % 4 == 0 else 0.14))
        add(hats, step_time(bar, 15), hat(rng, 0.08))
        # soft pluck arpeggio of chord tones an octave up, on the middle and last sections
        if 8 <= bar < 16 or 20 <= bar < 24:
            pattern = [0, 2, 1, 3, None, 2, None, 1] if bar % 2 == 0 else [3, None, 2, 1, None, 0, 2, None]
            for j, k in enumerate(pattern):
                if k is not None:
                    add(arp, step_time(bar, j * 2), pluck(midi_hz(notes[k] + 12), 0.5 if j % 2 == 0 else 0.35))

    # wrap the tail into the start: the file loops without a seam
    def loop(buf):
        out = buf[:L].copy()
        out[:tail] += buf[L:]
        return out

    keys, bass, arp, drums, hats = map(loop, (keys, bass, arp, drums, hats))

    # sidechain-style pump: dip on every kick (and lightly on every beat), recover over ~180 ms
    t = np.arange(L) / SR
    pump = np.ones(L)
    for bar in range(BARS):
        for step, depth in [(0, 0.45), (4, 0.2), (8, 0.2), (10, 0.4), (12, 0.2)]:
            t0 = step_time(bar, step)
            d = (t - t0) % (BARS * BAR)
            pump -= depth * np.exp(-d / 0.18) * (d < 0.8)
    pump = np.clip(pump, 0.35, 1)

    keys = fft_filter(keys, lp=3200, circular=True)
    arp = fft_filter(arp, lp=4500, circular=True)
    bass = fft_filter(bass, lp=600, circular=True)

    def roll(x, ms):  # small Haas offset for width (circular, keeps the loop clean)
        return np.roll(x, int(ms * SR / 1000))

    left = 0.6 * keys * pump + 0.45 * bass * pump + 0.18 * arp * pump + 0.6 * drums + 1.0 * hats
    right = 0.6 * roll(keys, 11) * pump + 0.45 * bass * pump + 0.18 * roll(arp, 17) * pump + 0.6 * drums + 1.0 * roll(hats, 4)
    mix = np.stack([left, right], 1)
    mix = np.stack([fft_filter(c, lp=7000, hp=32, circular=True) for c in mix.T], 1)  # warmth + no rumble
    mix = np.tanh(mix / np.abs(mix).max() * 1.2) / np.tanh(1.2)                        # very light glue
    return mix


# ---------- sound effects ----------

def whoosh():
    rng = np.random.default_rng(11)
    t = t_axis(0.45)
    u = t / t[-1]
    fc = 350 + 2600 * np.sin(np.pi * u ** 0.8) ** 2           # sweeps up then back down
    _, bp, _ = svf(rng.standard_normal(len(t)), fc, q=1.4)
    env = np.sin(np.pi * u ** 0.7) ** 2
    y = bp * env
    return np.stack([y, np.roll(y, int(0.006 * SR)) * 0.9], 1)


def pop():
    t = t_axis(0.12)
    f = 380 + 900 * (1 - np.exp(-t / 0.012))                  # quick upward glide = bubble
    y = np.sin(TAU * np.cumsum(f) / SR) * np.exp(-t / 0.028)
    y += 0.25 * np.sin(TAU * np.cumsum(2 * f) / SR) * np.exp(-t / 0.012)
    return y * adsr(len(t), 0.001, 0.015)


def tick():
    rng = np.random.default_rng(22)
    t = t_axis(0.04)
    y = np.sin(TAU * 2350 * t) * np.exp(-t / 0.006)
    y += 0.35 * fft_filter(rng.standard_normal(len(t)), hp=3000, lp=9000) * np.exp(-t / 0.002)
    return fft_filter(y, lp=6000) * adsr(len(t), 0.0005, 0.005)


def cash():
    rng = np.random.default_rng(33)
    t = t_axis(0.6)
    y = np.zeros_like(t)
    # bell: two bright notes (C7 then E7 a hair later), slightly inharmonic partials
    for start, f0, amp in [(0.0, 2093.0, 1.0), (0.055, 2637.0, 0.85)]:
        tt = np.clip(t - start, 0, None)
        on = t >= start
        for ratio, a, tau in [(1.0, 1.0, 0.32), (2.76, 0.28, 0.09), (5.4, 0.1, 0.04), (0.5, 0.18, 0.25)]:
            y += on * amp * a * np.sin(TAU * f0 * ratio * tt) * np.exp(-tt / tau)
    # "cha" of the drawer: a short bright noise burst
    y += 0.45 * fft_filter(rng.standard_normal(len(t)), hp=3500, lp=9000) * np.exp(-t / 0.018)
    y = fft_filter(y, lp=9000) * adsr(len(t), 0.001, 0.06)
    return np.stack([y, np.roll(y, int(0.008 * SR))], 1)


def thud():
    rng = np.random.default_rng(44)
    t = t_axis(0.2)
    f = 52 + 70 * np.exp(-t / 0.03)
    y = np.sin(TAU * np.cumsum(f) / SR) * np.exp(-t / 0.06)
    y += 0.25 * fft_filter(rng.standard_normal(len(t)), lp=700) * np.exp(-t / 0.02)
    return y * adsr(len(t), 0.002, 0.03)


def swish():
    rng = np.random.default_rng(55)
    t = t_axis(0.25)
    u = t / t[-1]
    fc = 900 * (7 ** u)                                         # 900 Hz -> 6.3 kHz, upward
    _, bp, hp = svf(rng.standard_normal(len(t)), fc, q=1.1)
    env = (u ** 1.5) * np.exp(-((u - 0.7) / 0.35) ** 2) * (1 - u) ** 0.3
    y = (0.8 * bp + 0.2 * hp) * env
    return np.stack([np.roll(y, int(0.004 * SR)), y], 1)


def main():
    write("music", music(), -14)
    for name, fn in [("whoosh", whoosh), ("pop", pop), ("tick", tick), ("cash", cash), ("thud", thud), ("swish", swish)]:
        write(name, fn(), -6)


if __name__ == "__main__":
    main()
