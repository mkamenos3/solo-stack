// Kit v2 on-screen text: kinetic captions that build word by word with the voice, monospace chips pinned to
// 3D objects, a "the maths" equation card, a series tag and the end card (COMMENT NUMBERS + PART 2).
// Text sits in the top band (y 220-620) and never in Instagram's bottom UI zone (last ~420 px).
import { THREE, clamp, back, outCubic, prog, ease, P } from "./diorama.js";

const css = `
#ov{position:absolute;inset:0;pointer-events:none;font-family:'Bricolage Grotesque',sans-serif;color:#fff}
#ov .series{position:absolute;top:130px;left:0;right:0;text-align:center;font:700 28px 'JetBrains Mono',monospace;letter-spacing:5px;color:rgba(255,255,255,.72)}
#ov .cap{position:absolute;left:70px;right:70px;top:230px;text-align:center;font-weight:800;font-size:88px;line-height:1.04;letter-spacing:-1px;text-shadow:0 4px 22px rgba(0,0,0,.35)}
#ov .cap span{display:inline-block;white-space:pre}
#ov .cap .hl{color:${P.orange}}
#ov .chip{position:absolute;transform:translate(-50%,-50%);font:700 30px 'JetBrains Mono',monospace;letter-spacing:2px;color:${P.ink};background:#fff;padding:10px 18px;border-radius:14px;white-space:nowrap;box-shadow:0 8px 24px rgba(0,0,0,.18)}
#ov .chip.dark{background:${P.ink};color:#fff}
#ov .chip.orange{background:${P.orange};color:#fff}
#ov .maths{position:absolute;left:80px;right:80px;top:620px;background:#fff;color:${P.ink};border-radius:36px;padding:34px 40px;box-shadow:0 20px 60px rgba(0,0,0,.25);text-align:center}
#ov .maths .k{font:700 30px 'JetBrains Mono',monospace;letter-spacing:5px;color:${P.orange}}
#ov .maths .eq{font-weight:800;font-size:92px;letter-spacing:-2px;margin-top:8px;line-height:1.05}
#ov .maths .sub{font:700 30px 'JetBrains Mono',monospace;color:#7b8a8c;margin-top:12px}
#ov .end{position:absolute;left:40px;right:40px;top:330px;text-align:center}
#ov .end .c1{display:inline-block;font:700 32px 'JetBrains Mono',monospace;letter-spacing:5px;color:#fff;background:rgba(10,40,45,.45);padding:10px 22px;border-radius:30px}
#ov .end .c2{display:inline-block;margin-top:18px;font-weight:800;font-size:92px;white-space:nowrap;letter-spacing:-2px;background:${P.orange};box-shadow:0 18px 50px rgba(0,0,0,.3);color:#fff;padding:6px 44px 14px;border-radius:40px}
#ov .end .c3{margin-top:28px;font-weight:800;font-size:56px}
#ov .end .c3 b{color:${P.orange}}
`;
const isMoney = s => /[$%€£]|\d/.test(s) || /^(free|zero|never|half|double|million|billion|thousand|hundred)/i.test(s);

export function createOverlay({ series = "HOW IT MAKES MONEY · 01", stage } = {}) {
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const ov = document.createElement("div"); ov.id = "ov"; document.body.appendChild(ov);
  const el = (cls, html = "", parent = ov) => { const d = document.createElement("div"); d.className = cls; d.innerHTML = html; parent.appendChild(d); return d; };
  const seriesEl = el("series", series);

  // ---- captions from voice.json words: groups of up to 4 words / 20 chars, split at punctuation and pauses
  const cap = el("cap");
  let groups = [], key = -1, spans = [];
  function setWords(words, maxWords = 4, maxChars = 20) {
    groups = []; let cur = [];
    words.forEach((w, i) => {
      cur.push(w); const next = words[i + 1];
      const endMark = /[.,:;!?]$/.test(w.show || w.text), pause = next && next.t - (w.t + w.d) > .22;
      const chars = cur.reduce((n, x) => n + (x.show || x.text).length + 1, 0), nextLen = next ? (next.show || next.text).length : 0;
      if (!next || endMark || pause || cur.length >= maxWords || chars + nextLen > maxChars) { groups.push(cur); cur = []; }
    });
  }
  // vt = seconds since the voice started; hide = true while another card owns the top band
  function captions(vt, hide = false) {
    const gi = groups.findIndex((g, i) => vt >= g[0].t - .05 && vt < (groups[i + 1] ? groups[i + 1][0].t - .05 : g.at(-1).t + g.at(-1).d + .6));
    if (gi < 0 || hide) { cap.style.opacity = 0; return; }
    const g = groups[gi];
    if (gi !== key) { key = gi; cap.innerHTML = ""; spans = g.map(w => { const s = document.createElement("span"); const txt = w.show || w.text; s.textContent = txt + " "; if (isMoney(txt)) s.className = "hl"; cap.appendChild(s); return [s, w]; }); }
    cap.style.opacity = 1;
    spans.forEach(([s, w]) => { const k = prog(vt, w.t - .04, .22); s.style.opacity = clamp(k * 3); s.style.transform = `translateY(${(1 - outCubic(k)) * 36}px) scale(${.75 + .25 * back(k)})`; });
  }

  // ---- chips pinned to a 3D point (projected every frame)
  const v = new THREE.Vector3();
  function chip(text, cls = "") { const d = el("chip " + cls, text); d.style.opacity = 0; return d; }
  function showChip(d, t, a, b, pos, dy = -60) {
    const w = clamp((t - a) / .35), o = clamp((b - t) / .25), on = t >= a && t < b;
    d.style.display = on ? "block" : "none"; if (!on) return;
    v.set(...pos).project(stage.cam);
    const x = (v.x + 1) / 2 * stage.width, y = (1 - v.y) / 2 * stage.height + dy;
    d.style.left = x + "px"; d.style.top = y + "px"; d.style.opacity = Math.min(w * 2, o);
    d.style.transform = `translate(-50%,-50%) scale(${(.6 + .4 * back(w)) * (o < 1 ? .9 + .1 * o : 1)})`;
  }

  // ---- "the maths" card: parts = [[text, appearTime], ...]; result counts up
  const maths = el("maths", `<div class="k">THE MATHS</div><div class="eq"></div><div class="sub"></div>`); maths.style.display = "none";
  function showMaths(t, a, b, parts, sub = "") {
    const on = t >= a && t < b; maths.style.display = on ? "block" : "none"; if (!on) return;
    const k = back(prog(t, a, .45)), o = clamp((b - t) / .3);
    maths.style.transform = `translateY(${(1 - k) * 80}px) scale(${.85 + .15 * k})`; maths.style.opacity = Math.min(clamp((t - a) / .2), o);
    maths.querySelector(".eq").innerHTML = parts.map(([txt, ta, count]) => {
      if (t < ta) return "";
      const kk = prog(t, ta, .3);
      if (count) { let [pre, n, post, dur = 1] = count; n = Number(count[1]); const dec = String(count[1]).includes(".") ? String(count[1]).split(".")[1].length : 0; const v = n * outCubic(prog(t, ta, dur)); txt = `${pre}${dec ? v.toFixed(dec) : Math.round(v).toLocaleString("en-US")}${post}`; }
      return `<span style="display:inline-block;opacity:${clamp(kk * 3)};transform:scale(${.6 + .4 * back(kk)});color:${count ? P.orange : "inherit"}">${txt}</span>`;
    }).join(" ");
    maths.querySelector(".sub").textContent = sub;
  }

  // ---- end card
  const end = el("end", `<div class="c1">WANT THE FULL NUMBERS?</div><div class="c2">COMMENT "NUMBERS"</div><div class="c3"></div>`); end.style.display = "none";
  function showEnd(t, a, next = "") {
    const on = t >= a; end.style.display = on ? "block" : "none"; if (!on) return;
    end.querySelector(".c3").innerHTML = next ? `Part 2: <b>${next}</b> →` : "";
    [...end.children].forEach((c, i) => { const k = prog(t, a + i * .25, .4); c.style.opacity = clamp(k * 2.5); c.style.transform = `scale(${.7 + .3 * back(k)})`; });
    const c2 = end.querySelector(".c2"); c2.style.transform += ` rotate(${Math.sin(t * 5) * 1.2}deg)`;
  }
  return { ov, seriesEl, setWords, captions, chip, showChip, showMaths, showEnd };
}
