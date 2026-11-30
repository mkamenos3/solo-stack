// Kit v2: soft isometric diorama style (chosen in the Nov 2026 style shoot-out, style 1).
// Floating island scenes, orthographic camera that never stops moving, smooth pastel shapes, soft shadows,
// money "pills" hanging on strings, count-up numbers, stacking bills, coins that fly along paths.
// Everything is a pure function of time t (no Math.random), so any frame renders on its own.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
export { THREE };

await Promise.all([document.fonts.load("800 92px 'Bricolage Grotesque'"), document.fonts.load("700 40px 'JetBrains Mono'")]);

// ---------- palette ----------
export const P = {
  bgTop: "#2B7A80", bgBottom: "#164A52",
  floor: "#F3E3C7", earth: "#C98F6B", earth2: "#A8705A", grass: "#9ED08E",
  wall: "#F7EEDD", wall2: "#EADCC3", trim: "#D9B98C", wood: "#C79A6B",
  orange: "#FF8A3D", white: "#FFFFFF", ink: "#1E3B40", dark: "#3A4250", screen: "#8FD9F5",
  mint: "#8FB9A8", blue: "#6C8EBF", pink: "#F28B82", coral: "#E07A5F", sky: "#7FB6F5", yellow: "#FFD166",
  gold: "#F2C14E", cash: "#7BC47F", skin: "#F1C6A1", skin2: "#C98E6B", hair: "#3B2F2A", hair2: "#7A4E2D",
  leaf: "#6FBF73", pot: "#E07A5F", rug: "#E8A0A0", glass: "#CFEFFF", road: "#5B6770", lilac: "#B9A8F0",
};

// ---------- maths ----------
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const ease = x => { x = clamp(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
export const outCubic = x => 1 - Math.pow(1 - clamp(x), 3);
export const back = (x, c = 1.9) => { x = clamp(x); return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
export const prog = (t, a, d) => clamp((t - a) / d);
export const rnd = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
// in/out window: k = pop progress (with overshoot), o = opacity. Hides at 0.
export function win(t, a, b = 1e9, tin = .45, tout = .3) {
  const i = clamp((t - a) / tin), o = clamp((b - t) / tout);
  return { k: back(i) * (o < 1 ? ease(o) : 1), o: clamp(i * 2.5) * o, on: t >= a && t < b, age: t - a };
}
// damped swing after landing + tiny idle sway, so nothing is ever completely still
export const swing = (age, amp = .35, k = 2.4, w = 6.5, t = 0, seed = 0) => (age < 0 ? 0 : amp * Math.exp(-k * age) * Math.sin(w * age)) + Math.sin(t * 1.4 + seed) * .025;
// squash & stretch after a landing at time a (returns y scale; use 1/sqrt for x/z)
export const squash = (t, a, amt = .25) => t < a ? 1 : 1 + Math.exp(-8 * (t - a)) * Math.sin((t - a) * 30) * amt;
export function pop(obj, k, base = 1) { obj.visible = k > .001; obj.scale.setScalar(Math.max(.0001, k) * base); }

// ---------- stage ----------
export function createStage({ width = 1080, height = 1920, bg = [P.bgTop, P.bgBottom] } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(width, height);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  document.body.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const bgc = document.createElement("canvas"); bgc.width = 4; bgc.height = 512;
  const paintBg = ([a, b]) => { const c = bgc.getContext("2d"), g = c.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, 4, 512); };
  paintBg(bg);
  scene.background = new THREE.CanvasTexture(bgc); scene.background.colorSpace = THREE.SRGBColorSpace;
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .35;
  const hemi = new THREE.HemisphereLight("#fff6ea", "#5d8f93", 1.6); scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff1dc", 2.2);
  sun.position.set(-6, 12, 7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 50 });
  sun.shadow.radius = 8; sun.shadow.blurSamples = 16; sun.shadow.bias = -.0004;
  scene.add(sun); scene.add(sun.target);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 200);
  const stage = { renderer, scene, cam, sun, hemi, width, height, render: () => renderer.render(scene, cam), setBg: c => { paintBg(c); scene.background.needsUpdate = true; } };
  // view({target:[x,y,z], az, el, size, offsetY}) — isometric-ish orthographic view. size = visible height in world units.
  stage.view = ({ target = [0, 1.5, 0], az = .7, el = .56, size = 11, offsetY = 0 }) => {
    const [x, y, z] = target;
    cam.position.set(x + Math.sin(az) * Math.cos(el) * 40, y + Math.sin(el) * 40, z + Math.cos(az) * Math.cos(el) * 40);
    cam.lookAt(x, y, z);
    const h = size / 2, w = h * width / height;
    Object.assign(cam, { left: -w, right: w, top: h * (1 + offsetY), bottom: -h * (1 - offsetY) }); cam.updateProjectionMatrix();
    sun.position.set(x - 6, y + 12, z + 7); sun.target.position.set(x, y, z);
  };
  return stage;
}

// camera keys: [{t, target, az, el, size, offsetY}], eased between keys; drift keeps it moving even on a hold
export function cameraAt(t, keys, { drift = 1 } = {}) {
  let i = 0; while (i < keys.length - 1 && t >= keys[i + 1].t) i++;
  const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)];
  // the camera travels during the `move` seconds that end at the next key (default: up to 1.2 s)
  const m = b === a ? 1 : (b.move ?? Math.min(1.2, b.t - a.t));
  const kk = b === a ? 0 : ease((t - (b.t - m)) / m);
  const L = (p, d) => lerp(a[p] ?? d, b[p] ?? a[p] ?? d, kk);
  const tg = [0, 1, 2].map(j => lerp((a.target || [0, 1.5, 0])[j], (b.target || a.target || [0, 1.5, 0])[j], kk));
  return { target: tg, az: L("az", .7) + Math.sin(t * .35) * .08 * drift + t * .012 * drift, el: L("el", .56) + Math.sin(t * .27) * .02 * drift, size: L("size", 11) * (1 - .012 * Math.sin(t * .5) * drift), offsetY: L("offsetY", 0) };
}

// ---------- materials + meshes ----------
const mats = new Map();
export function mat(color, kind = "base") {
  const key = color + kind; if (mats.has(key)) return mats.get(key);
  let m;
  if (kind === "metal") m = new THREE.MeshStandardMaterial({ color, metalness: .55, roughness: .32 });
  else if (kind === "glass") m = new THREE.MeshStandardMaterial({ color, transparent: true, opacity: .4, roughness: .1 });
  else if (kind === "glow") m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .6, roughness: .6 });
  else m = new THREE.MeshStandardMaterial({ color, roughness: .78, metalness: 0 });
  mats.set(key, m); return m;
}
const ROUND = .09;
function add(geo, color, kind, parent, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, typeof color === "string" ? mat(color, kind) : color);
  m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true;
  if (parent) parent.add(m); return m;
}
export const G = (p, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); if (p) p.add(g); return g; };
export const rb = (w, h, d, c, p, x, y, z, r = ROUND, kind) => add(new RoundedBoxGeometry(w, h, d, 4, Math.min(r, Math.min(w, h, d) / 2 - .002)), c, kind, p, x, y, z);
export const sph = (r, c, p, x, y, z, kind) => add(new THREE.SphereGeometry(r, 32, 20), c, kind, p, x, y, z);
export const cap = (r, l, c, p, x, y, z, kind) => add(new THREE.CapsuleGeometry(r, l, 8, 24), c, kind, p, x, y, z);
export const cyl = (r1, r2, h, c, p, x, y, z, kind, seg = 32) => add(new THREE.CylinderGeometry(r1, r2, h, seg), c, kind, p, x, y, z);
export const tor = (r, tube, c, p, x, y, z, kind) => add(new THREE.TorusGeometry(r, tube, 14, 36), c, kind, p, x, y, z);
export const cone = (r, h, c, p, x, y, z, kind) => add(new THREE.ConeGeometry(r, h, 32), c, kind, p, x, y, z);

// ---------- canvas text ----------
export function canvasTex(w, h, draw) {
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d"); draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  tex.redraw = fn => { ctx.clearRect(0, 0, w, h); fn(ctx, w, h); tex.needsUpdate = true; };
  return tex;
}
export const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
// a flat text plane (sign, label on a wall). draw(ctx,w,h) or {text, bg, fg}
export function textPlane(wWorld, hWorld, opts, parent, x = 0, y = 0, z = 0) {
  const ppu = 260, W = Math.round(wWorld * ppu), H = Math.round(hWorld * ppu);
  const draw = typeof opts === "function" ? opts : (c, w, h) => {
    if (opts.bg) { c.fillStyle = opts.bg; rr(c, 0, 0, w, h, opts.radius ?? h / 2); c.fill(); }
    c.fillStyle = opts.fg || P.ink; c.font = `${opts.mono ? "700" : "800"} ${opts.size || h * .62}px ${opts.mono ? "'JetBrains Mono'" : "'Bricolage Grotesque'"}`;
    c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(opts.text, w / 2, h / 2 + h * .04);
  };
  const tex = canvasTex(W, H, draw);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(wWorld, hWorld), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
  m.position.set(x, y, z); if (parent) parent.add(m);
  m.userData.tex = tex; return m;
}

// ---------- builders ----------
// floating island: grass/floor top + two earth layers underneath
export function island(parent, w = 6.4, d = 5.2, { top = P.floor, earth = P.earth, earth2 = P.earth2, x = 0, z = 0 } = {}) {
  const g = G(parent, x, 0, z);
  rb(w, .5, d, top, g, 0, -.25, 0, .2);
  rb(w - .4, .7, d - .4, earth, g, 0, -.75, 0, .3);
  rb(w - 1.2, .5, d - 1.2, earth2, g, 0, -1.25, 0, .25);
  return g;
}
// island in/out: rises from below with overshoot, sinks + shrinks when leaving
export function islandMotion(g, t, a, b = 1e9) {
  const i = back(prog(t, a, .8), 1.3), o = ease(prog(t, b - .7, .7));
  g.visible = t > a - .01 && t < b + .01;
  // arrives from lower right, leaves to lower left, so two islands never sit inside each other
  g.position.x = lerp(7, 0, i) - o * 9;
  g.position.y = lerp(-10, 0, i) - o * 8;
  g.rotation.y = (1 - i) * -.5 + o * .5;
}
// two cutaway walls
export function walls(parent, w = 6.4, d = 5.2, h = 2.8, c = P.wall, c2 = P.wall2) {
  const g = G(parent);
  rb(w, h, .22, c, g, 0, h / 2, -d / 2 + .11); rb(.22, h, d, c2, g, -w / 2 + .11, h / 2, 0);
  rb(w, .14, .3, P.trim, g, 0, h + .06, -d / 2 + .15);
  return g;
}
// a rounded "pawn" person: body capsule + head + hair, with idle breathing, blink, head turn and an arm
export function person(parent, { body = P.blue, skin = P.skin, hair = P.hair, x = 0, z = 0, ry = 0, scale = 1, face = true } = {}) {
  const g = G(parent, x, 0, z); g.rotation.y = ry; g.scale.setScalar(scale);
  cap(.36, .8, body, g, 0, 1.25, 0);
  const head = sph(.3, skin, g, 0, 2.2, 0);
  sph(.31, hair, head, 0, .08, -.04).scale.set(1, .7, 1);
  const eyes = face ? [sph(.04, P.dark, head, -.1, .02, .27), sph(.04, P.dark, head, .1, .02, .27)] : [];
  const armR = G(g, .34, 1.62, 0); cap(.09, .45, body, armR, 0, -.3, 0);
  const armL = G(g, -.34, 1.62, 0); cap(.09, .45, body, armL, 0, -.3, 0);
  const seed = x * 3.1 + z * 1.7;
  return {
    g, head, armR, armL,
    update(t, { look = 0, wave = 0, reach = 0, nod = 0 } = {}) {
      g.position.y = Math.sin(t * 2.3 + seed) * .02;
      head.rotation.y = look + Math.sin(t * 1.1 + seed) * .15; head.rotation.x = Math.sin(t * 3 + seed) * .04 + nod * Math.sin(t * 9) * .12;
      const bl = (((t + seed) % 2.9) + 2.9) % 2.9 < .12 ? .1 : 1; eyes.forEach(e => e.scale.y = bl);
      armR.rotation.z = .12 + wave * (2.4 + Math.sin(t * 10) * .3); armR.rotation.x = -reach * 1.3;
      armL.rotation.z = -.12;
    },
  };
}
// money pill hanging on a string from the top of the frame. set(text) to change, update(t) animates.
export function pill(parent, { text = "$0", tag = "", bg = P.orange, fg = P.white, w = 1.9, x = 0, y = 2, z = 0, scale = 1.2 } = {}) {
  const g = G(parent); g.scale.setScalar(scale);
  cyl(.012, .012, 8, P.white, g, 0, -4, 0).castShadow = false;
  const body = rb(w, .62, .14, bg, g, 0, -8.31, 0, .3);
  const tex = canvasTex(Math.round(w * 330), 200, () => {});
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w * .95, .58), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
  face.position.set(0, -8.31, .075); g.add(face);
  let last = null;
  const set = s => { if (s === last) return; last = s; tex.redraw((c, W, H) => { c.fillStyle = fg; c.font = `800 ${s.length > 6 ? 100 : 120}px 'Bricolage Grotesque'`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(s, W / 2, H / 2 + 6); }); };
  set(text);
  if (tag) { const tp = textPlane(w * .9, .26, { text: tag, fg: P.white, mono: true, size: 44 }, g, 0, -7.82, .08); tp.renderOrder = 2; }
  const restY = y + 8.31 * scale;
  return {
    g, set, body,
    // a = drop-in time, b = leave time
    update(t, a, b = 1e9) {
      const k = back(prog(t, a, .55), 1.4), o = ease(prog(t, b - .4, .4));
      g.position.set(x, lerp(restY + 9, restY, k) + o * 12, z);
      g.rotation.z = swing(t - a - .3, .35, 2.4, 6.5, t, x);
      g.visible = t > a - .05 && t < b + .05;
    },
  };
}
// stack of bills that drop in one by one (squash on landing)
export function bills(parent, n = 6, { x = 0, y = 1.2, z = 0, color = P.cash, gap = .22 } = {}) {
  const arr = [...Array(n)].map(() => rb(.62, .05, .32, color, parent, 0, 0, 0, .02));
  return {
    arr,
    update(t, a, b = 1e9) {
      arr.forEach((m, i) => {
        const s = a + i * gap, k = prog(t, s, .35), o = ease(prog(t, b - .3, .3));
        m.visible = t > s && t < b + .01;
        m.position.set(x + (i % 2) * .05, lerp(y + 1.3, y + i * .055, outCubic(k)), z + (i % 3) * .02);
        const sq = squash(t, s + .35); m.scale.set((1 - o) / Math.sqrt(sq), (1 - o) * sq + .0001, (1 - o) / Math.sqrt(sq)); m.rotation.y = i % 2 ? .12 : -.08;
      });
    },
  };
}
// coins flying along a curve from A to B, one after another (money flow)
export function coinFlow(parent, from, to, { n = 6, arc = 1.6, color = P.gold, r = .16 } = {}) {
  const coins = [...Array(n)].map(() => { const c = cyl(r, r, .05, color, parent, 0, 0, 0, "metal"); c.castShadow = false; return c; });
  const A = new THREE.Vector3(...from), Bv = new THREE.Vector3(...to);
  return {
    coins,
    // flows between a and b, each coin takes dur seconds, spawning every gap
    update(t, a, b, { dur = .8, gap = .18 } = {}) {
      coins.forEach((c, i) => {
        const cycle = n * gap, local = t - a - i * gap; const age = ((local % Math.max(cycle, dur)) + Math.max(cycle, dur)) % Math.max(cycle, dur);
        const k = clamp(age / dur), on = t > a + i * gap && t < b && k < 1;
        c.visible = on; if (!on) return;
        c.position.lerpVectors(A, Bv, ease(k)); c.position.y += Math.sin(k * Math.PI) * arc;
        c.rotation.set(Math.PI / 2 + t * 4, 0, t * 6 + i);
      });
    },
  };
}
// a ring/clock that fills (e.g. "30 DAYS"), as a wall disc
// fmt(f) -> big text for fill f (0..1, already scaled by `to`); to = where the ring stops (1 = full, .345 = a third)
export function ringClock(parent, { r = .7, label = "DAYS", max = 30, color = P.orange, x = 0, y = 2, z = 0, ry = 0, to = 1, fmt = null } = {}) {
  const tex = canvasTex(512, 512, () => {});
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 64), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
  m.position.set(x, y, z); m.rotation.y = ry; parent.add(m);
  let last = -1;
  return {
    m,
    update(t, a, fillDur = 2, b = 1e9) {
      const k = back(prog(t, a, .45)), o = ease(prog(t, b - .3, .3)); m.visible = t > a - .05 && t < b; m.scale.setScalar(Math.max(.001, k * (1 - o)));
      const f = outCubic(prog(t, a + .2, fillDur)) * to; if (Math.abs(f - last) < .003) return; last = f;
      tex.redraw((c, w, h) => {
        c.fillStyle = "#fff"; c.beginPath(); c.arc(w / 2, h / 2, 250, 0, 7); c.fill();
        c.strokeStyle = "#EFE6D6"; c.lineWidth = 34; c.beginPath(); c.arc(w / 2, h / 2, 200, 0, 7); c.stroke();
        c.strokeStyle = color; c.lineCap = "round"; c.beginPath(); c.arc(w / 2, h / 2, 200, -Math.PI / 2, -Math.PI / 2 + Math.max(.01, f) * Math.PI * 2); c.stroke();
        c.fillStyle = P.ink; c.textAlign = "center"; c.font = "800 150px 'Bricolage Grotesque'"; const big = fmt ? fmt(f) : String(Math.round(f * max)); c.font = `800 ${big.length > 3 ? 112 : 150}px 'Bricolage Grotesque'`; c.fillText(big, w / 2, h / 2 + 40);
        c.font = "700 44px 'JetBrains Mono'"; c.fillText(label, w / 2, h / 2 + 110);
      });
    },
  };
}
// 3D bar chart: bars rise to values (0..1)
export function bars(parent, values, { colors = [P.orange, P.mint, P.sky, P.pink], w = .55, gap = .25, h = 2.4, x = 0, z = 0 } = {}) {
  const g = G(parent, x, 0, z);
  const list = values.map((v, i) => { const m = rb(w, 1, w, colors[i % colors.length], g, (i - (values.length - 1) / 2) * (w + gap), 0, 0, .08); return { m, v }; });
  return {
    g, list,
    update(t, a, stagger = .15) { list.forEach(({ m, v }, i) => { const k = back(prog(t, a + i * stagger, .6), 1.2); const hh = Math.max(.001, v * h * k); m.scale.y = hh; m.position.y = hh / 2; m.visible = t > a + i * stagger; }); },
  };
}
// floating coins orbiting an island (ambient motion)
export function orbitCoins(parent, { n = 7, rx = 4, rz = 3.4, y = 1.2 } = {}) {
  const coins = [...Array(n)].map(() => { const c = cyl(.16, .16, .04, P.gold, parent, 0, 0, 0, "metal"); c.castShadow = false; return c; });
  return { update(t) { coins.forEach((c, i) => { const a = i / n * Math.PI * 2 + t * .35; c.position.set(Math.cos(a) * rx, y + Math.sin(t * 1.5 + i) * .35 + (i % 3) * .5, Math.sin(a) * rz); c.rotation.set(Math.PI / 2 + Math.sin(t + i) * .5, 0, t * 2 + i); }); } };
}
// simple potted plant (sways)
export function plant(parent, x, z, s = 1) {
  const g = G(parent, x, 0, z); g.scale.setScalar(s); cyl(.22, .17, .4, P.pot, g, 0, .2, 0);
  for (const [px, py, pz, r] of [[0, .62, 0, .26], [-.15, .5, .1, .18], [.16, .52, -.06, .2]]) sph(r, P.leaf, g, px, py, pz);
  return { g, update: t => { g.rotation.z = Math.sin(t * 1.7 + x) * .03; } };
}

// ---------- render loop contract (same as kit/reel.js) ----------
export { loadVoice, start } from "../kit/reel.js";
