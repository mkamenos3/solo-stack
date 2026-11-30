// Solo Stack reel kit: on-screen text (hook, repo card, feature cards, the catch, end card, captions).
// Styles are in overlay.css. Every element is driven by time: call the setters each frame.
import { clamp, back, ease } from "./stage.js";

export function createOverlay({ series = "YOUR BRAND", episode = "", handle = "@your_handle" } = {}) {
  const ui = document.createElement("div"); ui.className = "ui"; document.body.appendChild(ui);
  const els = {};
  function add(id, cls, html) { const e = document.createElement("div"); e.className = cls; e.innerHTML = html; ui.appendChild(e); els[id] = e; return e; }

  // show(id, s, from): s is a span() result. from: "left" | "up" | "scale" | "drop"
  function show(id, s, from = "scale") {
    const e = typeof id === "string" ? els[id] : id;
    if (!e) return;
    e.style.opacity = s.o;
    const k = s.k;
    e.style.transform = from === "left" ? `translateX(${(1 - k) * -90}px)` : from === "up" ? `translateY(${(1 - k) * 50}px)`
      : from === "drop" ? `translateY(${(1 - k) * -70}px) rotate(${(1 - k) * -4}deg)` : `scale(${.6 + .4 * k})`;
  }

  add("tag", "tag", `■ ${series}${episode ? ` <b>${episode}</b>` : ""}`);

  // hook(lines): array of strings; prefix a line with "*" to give it the lime highlight
  function hook(lines) { add("hook", "hook", lines.map(l => `<span class="${l[0] === "*" ? "hl" : ""}">${l.replace(/^\*/, "")}</span>`).join("<br>")); }
  // each hook line pops in `stagger` seconds after the last
  function showHook(t, a, b, stagger = .28) {
    const e = els.hook; if (!e) return;
    const out = clamp((b - t) / .25);
    e.style.opacity = t >= a ? out : 0;
    e.style.transform = `translateY(${(1 - ease(out)) * -40}px)`;
    [...e.querySelectorAll("span")].forEach((sp, i) => {
      const k = back((t - a - i * stagger) / .34);
      sp.style.opacity = clamp((t - a - i * stagger) / .12);
      sp.style.transform = `translateY(${(1 - k) * 46}px) rotate(${(1 - k) * 3 - (i % 2 ? .8 : -.8)}deg)`;
    });
  }

  // repo({kicker, name, chips:[["text","lime"|""], ...]})
  function repo({ kicker = "FREE ON GITHUB", name, chips = [] }) {
    add("repo", "repo", `<div class="kicker">${kicker}</div><div class="name">${name}</div><div class="chips">${chips.map(([t, c]) => `<span class="chip ${c || ""}">${t}</span>`).join("")}</div>`);
    const nameEl = els.repo.querySelector(".name");               // shrink long names to fit
    let size = 112; while (nameEl.scrollWidth > 808 && size > 60) { size -= 4; nameEl.style.fontSize = size + "px"; }
  }
  // chipTimes: when each chip appears (absolute seconds)
  function showRepo(t, a, b, chipTimes = []) {
    const out = clamp((b - t) / .25), k = back((t - a) / .4);
    const e = els.repo; if (!e) return;
    e.style.opacity = clamp((t - a) / .15) * out; e.style.transform = `scale(${.7 + .3 * k}) rotate(${(1 - k) * -3}deg)`;
    [...e.querySelectorAll(".chip")].forEach((c, i) => {
      const ct = chipTimes[i] ?? a + .3 + i * .25, ck = back((t - ct) / .3);
      c.style.opacity = clamp((t - ct) / .1); c.style.transform = `scale(${.5 + .5 * ck})`; c.style.display = "inline-block";
    });
  }

  // features(["LAYERS + MASKS", ...]) up to three
  function features(list) { list.forEach((txt, i) => add("f" + (i + 1), `feat f${i + 1}`, `<div class="n">${i + 1}</div><div class="t">${txt}</div>`)); }
  function showFeature(i, t, a, b) {
    const e = els["f" + i]; if (!e) return;
    const out = clamp((b - t) / .22 - (i - 1) * .25), k = back((t - a) / .38);
    e.style.opacity = clamp((t - a) / .12) * clamp(out); e.style.transform = `translateX(${(1 - k) * -120}px) rotate(${(1 - k) * -2}deg)`;
  }

  // rows of small chips to the right of the host's head. row(1, [["WINDOWS",""],["MAC",""]])
  function row(n, chips) { add("r" + n, `row r${n}`, chips.map(([t, c]) => `<span class="chip ${c || ""}">${t}</span>`).join("")); els["r" + n].style.opacity = 1; }
  function showRow(n, t, times, b) {
    const e = els["r" + n]; if (!e) return;
    const out = clamp((b - t) / .2);
    [...e.children].forEach((c, i) => { const k = back((t - times[i]) / .3); c.style.opacity = clamp((t - times[i]) / .1) * out; c.style.transform = `scale(${.5 + .5 * k}) translateY(${(1 - out) * 20}px)`; });
  }

  // theCatch(["EARLY ALPHA", ...])
  function theCatch(lines, title = "THE CATCH") { add("catch", "catch", `<div class="in"><div class="title">${title}</div><ul>${lines.map(l => `<li>${l}</li>`).join("")}</ul></div>`); }
  function showCatch(t, a, b, lineTimes) {
    const e = els.catch; if (!e) return;
    const out = clamp((b - t) / .25), k = back((t - a) / .42);
    e.style.opacity = clamp((t - a) / .12) * out; e.style.transform = `translateY(${(1 - k) * -80}px) rotate(${(1 - k) * -5 - 1.2}deg)`;
    [...e.querySelectorAll("li")].forEach((li, i) => { const lk = ease((t - lineTimes[i]) / .3); li.style.opacity = lk; li.style.transform = `translateX(${(1 - lk) * -30}px)`; });
  }

  // endCard(): COMMENT "PROMPT"
  function endCard({ verb = "COMMENT", word = "PROMPT", sub = "I'LL DM IT TO YOU" } = {}) {
    add("end", "end", `<div class="l1">${verb}</div><br><div class="l2">“${word}”</div><br><div class="l3">${sub} · <b>${handle}</b></div>`);
  }
  function showEnd(t, a) {
    const e = els.end; if (!e) return;
    e.style.opacity = t >= a ? 1 : 0;
    [...e.querySelectorAll("div")].forEach((d, i) => {
      const k = back((t - a - i * .22) / .36);
      d.style.opacity = clamp((t - a - i * .22) / .1);
      const pulse = i === 1 ? 1 + Math.sin(Math.max(0, t - a - .6) * 5) * .025 : 1;
      d.style.transform = `scale(${(.6 + .4 * k) * pulse}) rotate(${i === 1 ? -2 : 0}deg)`; d.style.transformOrigin = "0 50%";
    });
  }

  // captions: 2-4 word chunks, split at punctuation and pauses; the spoken word is lime
  let groups = [];
  const cap = add("cap", "cap", `<span class="pill"></span>`), pill = cap.querySelector(".pill");
  let capKey = -1;
  function setWords(words, maxWords = 3, maxChars = 22) {
    groups = []; let cur = [];
    words.forEach((w, i) => {
      cur.push(w);
      const next = words[i + 1];
      const endMark = /[.,:;!?]$/.test(w.show || w.text);
      const pause = next && next.t - (w.t + w.d) > .22;
      const chars = cur.reduce((n, x) => n + (x.show || x.text).length + 1, 0);
      const nextLen = next ? (next.show || next.text).length : 0;
      if (!next || endMark || pause || cur.length >= maxWords || chars + nextLen > maxChars) { groups.push(cur); cur = []; }
    });
  }
  // vt = time since the voice started
  function captions(vt) {
    const gi = groups.findIndex((g, i) => vt >= g[0].t - .06 && vt < (groups[i + 1] ? groups[i + 1][0].t - .06 : g.at(-1).t + g.at(-1).d + .5));
    if (gi < 0) { cap.style.opacity = 0; capKey = -1; return; }
    const g = groups[gi];
    if (gi !== capKey) { pill.innerHTML = g.map(w => `<span class="w">${w.show || w.text}</span>`).join(" "); capKey = gi; }
    [...pill.children].forEach((el, i) => { const w = g[i]; el.className = "w" + (vt >= w.t - .03 ? (vt < w.t + w.d + .04 ? " now" : " said") : ""); });
    const k = back((vt - g[0].t + .06) / .16);
    cap.style.opacity = 1; cap.style.transform = `scale(${.88 + .12 * k})`;
  }

  return { ui, els, add, show, hook, showHook, repo, showRepo, features, showFeature, row, showRow, theCatch, showCatch, endCard, showEnd, setWords, captions };
}
