// Solo Stack reel kit: reusable low poly props. All are original, generic shapes: no logos.
import { THREE, BRAND, PAL, box, cyl, ico, mesh, mat, group, panel, roundRect, clamp, lerp, ease, rnd } from "./stage.js";

const MONO = '"JetBrains Mono", monospace', DISPLAY = '"Bricolage Grotesque", sans-serif';

// ---- a hanging price tag on a string. tag.userData: {pivot, string, tagG}
// update with hangingTag.update(t, cutTime): swings, then falls once cut.
export function hangingTag(parent, { x = .48, top = 3.3, length = 1.42, z = .1, lines = ["SUBSCRIPTION", "/ MONTH"], color = PAL.coral } = {}) {
  const pivot = group(parent, x, top, z);
  const string = cyl(.006, .006, length, 4, BRAND.ink, pivot, 0, -length / 2, 0, false);
  const tagG = group(pivot, 0, -length, 0);
  const body = box(.5, .3, .03, color, tagG, 0, -.17, 0);
  const face = panel(.48, .28, 700, (c, w, h) => {
    c.fillStyle = color; c.fillRect(0, 0, w, h);
    c.strokeStyle = BRAND.ink; c.lineWidth = 8; roundRect(c, 10, 10, w - 20, h - 20, 16); c.stroke();
    c.fillStyle = BRAND.ink; c.textAlign = "center"; c.textBaseline = "middle";
    c.font = `800 46px ${DISPLAY}`; c.fillText(lines[0], w / 2, h * .42);
    c.font = `700 30px ${MONO}`; c.fillText(lines[1] || "", w / 2, h * .72);
  }, tagG);
  face.position.set(0, -.17, .017);
  cyl(.02, .02, .034, 8, BRAND.paper, tagG, 0, -.05, 0, false).rotation.x = Math.PI / 2;   // eyelet
  function update(t, cutTime = 1e9) {
    const swing = Math.sin(t * 2.3) * .1 + Math.sin(t * 3.7) * .03;
    if (t < cutTime) {
      pivot.rotation.z = swing; string.scale.y = 1; string.position.y = -length / 2; tagG.position.set(0, -length, 0); tagG.rotation.set(0, Math.sin(t * 1.6) * .25, 0); tagG.visible = true; string.visible = true;
    } else {
      const d = t - cutTime;
      // the cut string springs up and away; the tag drops and tumbles
      const keep = .28; string.scale.y = lerp(keep, .001, ease(d / .5)); string.position.y = -length * string.scale.y / 2; string.visible = d < .5;
      pivot.rotation.z = Math.sin(cutTime * 2.3) * .1 * Math.max(0, 1 - d * 2);
      tagG.position.set(d * .25, -length - 4.2 * d * d, 0); tagG.rotation.set(d * 3, d * 2.2, d * -4); tagG.visible = d < 1.2;
    }
  }
  return { pivot, tagG, update };
}

// ---- scissors that snap shut at `snip`
export function scissors(parent, x, y, z, s = 1) {
  const g = group(parent, x, y, z); g.scale.setScalar(s);
  const blades = [1, -1].map(side => {
    const b = group(g);
    box(.2, .022, .008, PAL.steel, b, .1, 0, side * .005, false);
    const ring = mesh(new THREE.TorusGeometry(.035, .012, 5, 8), BRAND.ink, b, -.06, side * -.03, 0, false);
    return b;
  });
  function update(t, appear, snip) {
    const k = clamp((t - appear) / .25) * clamp((snip + .45 - t) / .2);
    g.visible = k > 0; g.scale.setScalar(Math.max(.001, k) * s);
    const open = t < snip - .12 ? .45 + Math.sin(t * 9) * .08 : lerp(.45, .02, ease((t - (snip - .12)) / .1));
    blades[0].rotation.z = open; blades[1].rotation.z = -open;
  }
  return { g, update };
}

// ---- a little landscape used as the demo picture (sky, sun, hills, a caption block)
export function drawPicture(c, x, y, w, h, { sky = 1, sun = 1, hills = 1, text = 1, warm = 0, checker = false, bright = 0 } = {}) {
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  if (checker) { const s = h / 9; for (let i = 0; i < 16; i++) for (let j = 0; j < 9; j++) { c.fillStyle = (i + j) % 2 ? "#D9D9D9" : "#F4F4F4"; c.fillRect(x + i * s, y + j * s, s + 1, s + 1); } }
  if (sky > 0) {
    c.globalAlpha = sky; const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, warm ? "#FF9E6B" : "#8CCBF0"); g.addColorStop(1, warm ? "#FFE0A3" : "#DDF2FB");
    c.fillStyle = g; c.fillRect(x, y, w, h); c.globalAlpha = 1;
  }
  if (sun > 0) { c.globalAlpha = sun; c.fillStyle = warm ? "#FFF1C4" : PAL.sun; c.beginPath(); c.arc(x + w * .72, y + h * .3, h * .13, 0, 7); c.fill(); c.globalAlpha = 1; }
  if (hills > 0) {
    c.globalAlpha = hills;
    c.fillStyle = "#6FAE8B"; c.beginPath(); c.moveTo(x, y + h); c.lineTo(x + w * .3, y + h * .42); c.lineTo(x + w * .62, y + h); c.fill();
    c.fillStyle = "#4E8F74"; c.beginPath(); c.moveTo(x + w * .3, y + h); c.lineTo(x + w * .66, y + h * .55); c.lineTo(x + w, y + h); c.fill();
    c.fillStyle = "#F6FBF8"; c.beginPath(); c.moveTo(x + w * .3, y + h * .42); c.lineTo(x + w * .245, y + h * .53); c.lineTo(x + w * .36, y + h * .53); c.fill();
    c.globalAlpha = 1;
  }
  if (text > 0) { c.globalAlpha = text; c.fillStyle = BRAND.ink; c.fillRect(x + w * .07, y + h * .1, w * .36, h * .15); c.fillStyle = BRAND.lime; c.font = `800 ${h * .1}px ${DISPLAY}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("HELLO", x + w * .25, y + h * .18); c.globalAlpha = 1; }
  if (bright > 0) { c.fillStyle = `rgba(255,255,255,${bright * .22})`; c.fillRect(x, y, w, h); }
  c.restore();
}

// ---- a generic app window (our own mock-up, not a copy of any real app)
// draw(c, area, state): paint the working area; area = {x, y, w, h}
export function appWindow(parent, { w = .86, h = .6, title = "untitled.psd", tools = 7, sideTitle = "LAYERS", sideRows = ["TEXT", "SUN", "HILLS", "SKY"], draw } = {}) {
  const g = group(parent);
  box(w + .03, h + .03, .03, BRAND.ink, g, 0, 0, -.018);
  const PX = 900;
  const paint = (c, W, H, state = {}) => {
    c.fillStyle = "#2B2E36"; c.fillRect(0, 0, W, H);
    c.fillStyle = "#1C1E24"; c.fillRect(0, 0, W, 46);
    ["#FF8A6B", "#FFD166", "#8FD9B6"].forEach((col, i) => { c.fillStyle = col; c.beginPath(); c.arc(26 + i * 26, 23, 8, 0, 7); c.fill(); });
    c.fillStyle = "#B9BDC7"; c.font = `700 20px ${MONO}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(state.title || title, W / 2, 24);
    // tool strip
    c.fillStyle = "#23262D"; c.fillRect(0, 46, 58, H - 46);
    for (let i = 0; i < tools; i++) {
      const y = 62 + i * 46; c.strokeStyle = i === (state.tool ?? 0) ? BRAND.lime : "#8C919C"; c.lineWidth = 3;
      if (i % 3 === 0) c.strokeRect(17, y, 24, 24); else if (i % 3 === 1) { c.beginPath(); c.arc(29, y + 12, 12, 0, 7); c.stroke(); } else { c.beginPath(); c.moveTo(17, y + 24); c.lineTo(41, y); c.stroke(); }
    }
    // side panel
    const sx = W - 176; c.fillStyle = "#23262D"; c.fillRect(sx, 46, 176, H - 46);
    c.fillStyle = "#B9BDC7"; c.font = `700 18px ${MONO}`; c.textAlign = "left"; c.fillText(sideTitle, sx + 14, 72);
    sideRows.forEach((r, i) => {
      const y = 92 + i * 56, on = i === (state.row ?? -1);
      c.fillStyle = on ? "#3B4A1A" : "#2F333C"; c.fillRect(sx + 10, y, 156, 48);
      if (on) { c.strokeStyle = BRAND.lime; c.lineWidth = 3; c.strokeRect(sx + 10, y, 156, 48); }
      c.fillStyle = ["#141414", PAL.sun, "#6FAE8B", "#8CCBF0"][i % 4]; c.fillRect(sx + 18, y + 8, 40, 32);
      c.fillStyle = "#E6E8EC"; c.font = `700 17px ${MONO}`; c.fillText(r, sx + 68, y + 25);
    });
    const area = { x: 58 + 22, y: 46 + 22, w: W - 58 - 176 - 44, h: H - 46 - 44 };
    c.fillStyle = "#1C1E24"; c.fillRect(58, 46, W - 58 - 176, H - 46);
    (draw || ((cc, a) => drawPicture(cc, a.x, a.y, a.w, a.h)))(c, area, state);
  };
  const face = panel(w, h, PX, (c, W, H) => paint(c, W, H), g); face.position.z = .001;
  const redraw = state => face.userData.redraw((c, W, H) => paint(c, W, H, state));
  return { g, redraw };
}

// ---- a stack of see-through layers that can fan out. layers: [draw(c,w,h), ...] back to front
export function layerStack(parent, layers, { w = .52, h = .37, names = [] } = {}) {
  const g = group(parent);
  const sheets = layers.map((draw, i) => {
    const s = group(g);
    const p = panel(w, h, 900, (c, W, H) => {
      c.fillStyle = "rgba(255,255,255,.16)"; c.fillRect(0, 0, W, H);
      draw(c, W, H);
      c.strokeStyle = BRAND.ink; c.lineWidth = 8; c.strokeRect(4, 4, W - 8, H - 8);
      if (names[i]) { c.fillStyle = BRAND.ink; c.fillRect(0, H - 50, names[i].length * 19 + 34, 50); c.fillStyle = BRAND.paper; c.font = `700 28px ${MONO}`; c.textBaseline = "middle"; c.textAlign = "left"; c.fillText(names[i], 16, H - 24); }
    }, s, { transparent: true });
    p.material.depthWrite = false; p.renderOrder = 10 + i;
    const glow = mesh(new THREE.PlaneGeometry(w + .04, h + .04), new THREE.MeshBasicMaterial({ color: BRAND.lime, transparent: true, opacity: 0, depthWrite: false }), s, 0, 0, -.004, false);
    glow.renderOrder = 9 + i;
    return { s, p, glow };
  });
  // fan: 0 stacked .. 1 fanned out.  active: index of the highlighted layer (or -1), lift: 0..1
  function update(fan, active = -1, lift = 0) {
    sheets.forEach(({ s, glow }, i) => {
      const o = i - (sheets.length - 1) / 2, a = i === active ? lift : 0;
      s.position.set(o * .13 * fan, o * .1 * fan + a * .05, o * .2 * fan + a * .06);
      s.scale.setScalar(1 + a * .08); glow.material.opacity = a * .45;
    });
  }
  return { g, sheets, update };
}

// ---- a file icon with a folded corner and a label such as ".PSD"
export function fileIcon(parent, label = ".PSD", color = PAL.blue) {
  const g = group(parent);
  box(.2, .26, .025, BRAND.paper, g, 0, 0, 0);
  const p = panel(.2, .26, 900, (c, W, H) => {
    c.fillStyle = BRAND.paper; c.fillRect(0, 0, W, H);
    c.fillStyle = "#D8D2C2"; c.beginPath(); c.moveTo(W - 56, 0); c.lineTo(W, 56); c.lineTo(W - 56, 56); c.fill();
    c.fillStyle = "#E9E2D2"; c.beginPath(); c.moveTo(W - 56, 0); c.lineTo(W, 0); c.lineTo(W, 56); c.fill();
    c.fillStyle = color; c.fillRect(0, H * .5, W, H * .3);
    c.fillStyle = BRAND.ink; c.font = `800 52px ${DISPLAY}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(label, W / 2, H * .655);
    c.strokeStyle = BRAND.ink; c.lineWidth = 8; c.strokeRect(4, 4, W - 8, H - 8);
  }, g); p.position.z = .014;
  return g;
}

// ---- wifi sign with a slash through it ("works offline")
export function wifiOff(parent) {
  const g = group(parent);
  const disc = cyl(.2, .2, .03, 10, BRAND.paper, g, 0, 0, -.02); disc.rotation.x = Math.PI / 2;
  const rim = mesh(new THREE.TorusGeometry(.2, .016, 5, 10), BRAND.ink, g, 0, 0, -.01, false);
  [.05, .095, .14].forEach(r => { const a = mesh(new THREE.TorusGeometry(r, .014, 5, 8, Math.PI * .56), BRAND.ink, g, 0, -.07, .01, false); a.rotation.z = Math.PI * .22; });
  ico(.02, 0, BRAND.ink, g, 0, -.07, .01, false);
  const slash = box(.36, .034, .02, PAL.coral, g, 0, 0, .03, false); slash.rotation.z = -Math.PI / 4;
  return g;
}

// ---- a burst of small gems flying outwards (stars, sparks). update(t, t0)
export function burst(parent, n = 12, color = BRAND.lime, size = .035) {
  const g = group(parent);
  const bits = Array.from({ length: n }, (_, i) => mesh(new THREE.OctahedronGeometry(size, 0), mat(color, { emissive: color, emissiveIntensity: .35 }), g, 0, 0, 0, false));
  function update(t, t0, reach = .55) {
    const d = t - t0; g.visible = d > 0 && d < 1.1;
    bits.forEach((b, i) => {
      const a = (i / n) * Math.PI * 2 + rnd(i) * .5, r = (1 - Math.pow(1 - clamp(d / .9), 3)) * reach * (.6 + rnd(i + 9) * .6);
      b.position.set(Math.cos(a) * r, Math.sin(a) * r + d * d * -.25, rnd(i + 3) * .2);
      b.rotation.set(d * 5 + i, d * 4, 0); b.scale.setScalar(Math.max(.001, clamp(d * 8) * clamp((1.1 - d) * 2.5)));
    });
  }
  return { g, update };
}

// ---- a keycap with a label ("CTRL", "J")
export function keycap(parent, label, w = .16) {
  const g = group(parent);
  box(w, .05, .13, BRAND.ink, g, 0, 0, 0); box(w - .03, .03, .1, "#3A3D45", g, 0, .035, 0);
  const p = panel(w - .03, .1, 900, (c, W, H) => { c.fillStyle = "#3A3D45"; c.fillRect(0, 0, W, H); c.fillStyle = BRAND.paper; c.font = `700 ${label.length > 2 ? 34 : 54}px ${MONO}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(label, W / 2, H / 2 + 3); }, g);
  p.rotation.x = -Math.PI / 2; p.position.y = .0505;
  return g;
}

// ---- traffic cone + a small sign on a post (for "the catch": alpha, beta, limits)
export function cone(parent) {
  const g = group(parent);
  box(.2, .02, .2, PAL.coral, g, 0, .01, 0);
  cyl(.02, .085, .26, 6, PAL.coral, g, 0, .15, 0);
  cyl(.048, .062, .05, 6, BRAND.paper, g, 0, .16, 0, false);
  return g;
}
export function sign(parent, text = "ALPHA", color = "#FFC93C") {
  const g = group(parent);
  cyl(.012, .012, .34, 5, BRAND.ink, g, 0, .17, 0);
  box(.36, .16, .02, color, g, 0, .38, 0);
  const p = panel(.34, .14, 900, (c, W, H) => { c.fillStyle = color; c.fillRect(0, 0, W, H); c.strokeStyle = BRAND.ink; c.lineWidth = 8; c.strokeRect(4, 4, W - 8, H - 8); c.fillStyle = BRAND.ink; c.font = `800 74px ${DISPLAY}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, W / 2, H / 2 + 4); }, g);
  p.position.set(0, .38, .011);
  return g;
}

// ---- a chat / comment bubble with a word in it
export function bubble(parent, text = "PROMPT", color = BRAND.lime) {
  const g = group(parent);
  box(.62, .28, .05, BRAND.ink, g, .012, -.012, -.02);
  box(.62, .28, .05, color, g, 0, 0, 0);
  const tail = mesh(new THREE.ConeGeometry(.06, .12, 4), color, g, -.2, -.17, 0); tail.rotation.z = Math.PI + .5;
  const p = panel(.6, .26, 900, (c, W, H) => { c.fillStyle = color; c.fillRect(0, 0, W, H); c.fillStyle = BRAND.ink; c.font = `800 120px ${DISPLAY}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, W / 2, H / 2 + 6); }, g);
  p.position.z = .026;
  return g;
}
