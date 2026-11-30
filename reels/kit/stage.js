// Solo Stack reel kit: low poly stage, host character, props and camera.
// Everything is a pure function of time t, so any frame can be rendered on its own.
import * as THREE from "three";
export { THREE };

export const BRAND = { paper: "#F2EFE6", ink: "#141414", lime: "#D4FF3A", muted: "#6B675E", card: "#FFFFFF" };
export const PAL = {
  wall: "#E9E2D2", floor: "#D8CDB9", wood: "#E3BE8F", woodDark: "#B98E5E", sky: "#BFE3F2", cloud: "#FFFFFF",
  skin: "#E9B78E", skinDark: "#D49C72", hair: "#2B2420", lilac: "#B9A8F0", coral: "#FF8A6B", mint: "#8FD9B6",
  blue: "#7FB6F5", sun: "#FFD166", leaf: "#6FBF73", pot: "#E07A5F", grey: "#9B978D", steel: "#C9CDD3",
};

// ---------- small maths ----------
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const ease = x => { x = clamp(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
export const outCubic = x => 1 - Math.pow(1 - clamp(x), 3);
export const back = x => { x = clamp(x); const c = 1.70158; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
// span(t, start, end): {k: pop-in progress 0..1 (with overshoot via back()), o: opacity, on: bool}
export function span(t, a, b = 1e9, tin = .4, tout = .25) {
  const inn = clamp((t - a) / tin), out = clamp((b - t) / tout);
  return { k: back(inn) * (out < 1 ? ease(out) : 1), o: clamp(inn * 2.5) * out, on: t >= a && t < b, age: t - a };
}
// deterministic pseudo-random 0..1 from an integer
export const rnd = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// ---------- materials + meshes ----------
const mats = new Map();
export function mat(color, extra = {}) {
  const key = color + JSON.stringify(extra);
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: .92, metalness: 0, flatShading: true, ...extra }));
  return mats.get(key);
}
export function mesh(geo, color, parent, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, typeof color === "string" ? mat(color) : color);
  m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}
export const box = (w, h, d, c, p, x, y, z, s) => mesh(new THREE.BoxGeometry(w, h, d), c, p, x, y, z, s);
export const cyl = (rt, rb, h, seg, c, p, x, y, z, s) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), c, p, x, y, z, s);
export const ico = (r, detail, c, p, x, y, z, s) => mesh(new THREE.IcosahedronGeometry(r, detail), c, p, x, y, z, s);
export function group(parent, x = 0, y = 0, z = 0) { const g = new THREE.Group(); g.position.set(x, y, z); if (parent) parent.add(g); return g; }

// A flat panel whose face is drawn with the 2D canvas API (for labels, screens, tags).
// draw(ctx, w, h) paints it. Returns a mesh; call mesh.userData.redraw(fn) to repaint.
export function panel(wWorld, hWorld, pxPerUnit, draw, parent, { transparent = false, lit = false, doubleSide = true } = {}) {
  const cv = document.createElement("canvas");
  cv.width = Math.round(wWorld * pxPerUnit); cv.height = Math.round(hWorld * pxPerUnit);
  const ctx = cv.getContext("2d");
  draw(ctx, cv.width, cv.height);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const M = lit ? THREE.MeshStandardMaterial : THREE.MeshBasicMaterial;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(wWorld, hWorld), new M({ map: tex, transparent, side: doubleSide ? THREE.DoubleSide : THREE.FrontSide, ...(lit ? { roughness: .9 } : {}) }));
  m.userData.redraw = fn => { ctx.clearRect(0, 0, cv.width, cv.height); fn(ctx, cv.width, cv.height); tex.needsUpdate = true; };
  if (parent) parent.add(m);
  return m;
}
export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
// pop(obj, k): scale an object in/out. k from span().k; hides it at 0.
export function pop(obj, k, base = 1) { obj.visible = k > .001; obj.scale.setScalar(Math.max(.0001, k) * base); }

// ---------- the stage ----------
export function createStage({ width = 1080, height = 1920 } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(width, height);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PAL.wall);
  scene.fog = new THREE.Fog(PAL.wall, 9, 22);
  const camera = new THREE.PerspectiveCamera(36, width / height, .1, 60);

  const hemi = new THREE.HemisphereLight("#fffaf0", "#cdbfa8", 1.25); scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff4e2", 1.9);
  sun.position.set(-2.6, 5, 4.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 4, bottom: -1, near: .5, far: 16 });
  sun.shadow.radius = 5; sun.shadow.bias = -.0006;
  scene.add(sun);
  const fill = new THREE.DirectionalLight("#cfe6ff", .45); fill.position.set(3, 2, 3); scene.add(fill);

  // room
  const room = group(scene);
  const floor = mesh(new THREE.PlaneGeometry(14, 10), PAL.floor, room, 0, 0, 1); floor.rotation.x = -Math.PI / 2;
  box(14, 6, .1, PAL.wall, room, 0, 3, -1.75);
  box(14, .16, .06, "#D5CBB8", room, 0, .08, -1.68);                         // skirting board
  // window, upper right
  const win = group(room, .62, 2.22, -1.69);
  box(.92, 1.08, .06, BRAND.paper, win, 0, 0, 0);
  box(.8, .96, .04, PAL.sky, win, 0, 0, .02, false);
  box(.8, .035, .05, BRAND.paper, win, 0, 0, .04, false); box(.035, .96, .05, BRAND.paper, win, 0, 0, .04, false);
  for (const [x, y, s] of [[-.16, .2, 1], [.2, -.14, .75]]) { ico(.09 * s, 0, PAL.cloud, win, x, y, .035, false); ico(.07 * s, 0, PAL.cloud, win, x + .1 * s, y - .01, .035, false); }
  box(1.0, .05, .14, BRAND.paper, win, 0, -.56, .06);
  // shelf, upper left
  const shelf = group(room, -.6, 2.3, -1.6);
  box(.86, .04, .2, PAL.woodDark, shelf, 0, 0, 0);
  [[-.33, .2, PAL.coral], [-.26, .24, PAL.blue], [-.19, .18, BRAND.lime], [-.12, .22, PAL.lilac]].forEach(([x, h, c]) => box(.055, h, .14, c, shelf, x, .02 + h / 2, 0));
  cyl(.06, .05, .09, 6, PAL.pot, shelf, .2, .065, 0); ico(.085, 0, PAL.leaf, shelf, .2, .18, 0);
  // framed print between
  const art = group(room, -.62, 1.62, -1.69);
  box(.42, .52, .03, BRAND.ink, art, 0, 0, 0); box(.36, .46, .02, BRAND.paper, art, 0, 0, .012, false);
  cyl(.09, .09, .02, 6, BRAND.lime, art, 0, .05, .03, false).rotation.x = Math.PI / 2;

  // desk (the host stands behind it)
  const desk = group(scene, 0, 0, .62);
  box(2.3, .06, .78, PAL.wood, desk, 0, .97, 0);
  box(2.2, .86, .04, "#EFE7D6", desk, 0, .51, .33);                          // front panel: calm area behind captions
  for (const x of [-.55, .55]) { box(.98, .3, .02, "#E6DCC8", desk, x, .72, .352, false); box(.98, .34, .02, "#E6DCC8", desk, x, .36, .352, false); box(.2, .025, .03, PAL.woodDark, desk, x, .72, .37, false); box(.2, .025, .03, PAL.woodDark, desk, x, .36, .37, false); }
  for (const x of [-1.08, 1.08]) box(.06, .94, .7, PAL.woodDark, desk, x, .47, 0);
  // laptop, seen from behind
  const laptop = group(desk, -.3, 1.0, .02);
  box(.44, .02, .3, PAL.steel, laptop, 0, .01, .0);
  const lid = group(laptop, 0, .02, .15); lid.rotation.x = .22;
  box(.44, .29, .016, PAL.steel, lid, 0, .145, 0);
  cyl(.035, .035, .012, 6, BRAND.lime, lid, 0, .15, .012, false).rotation.x = Math.PI / 2;
  // mug + plant
  const mug = group(desk, -.86, 1.0, .1); cyl(.05, .042, .1, 7, PAL.coral, mug, 0, .05, 0); box(.02, .05, .012, PAL.coral, mug, .06, .05, 0);
  const plant = group(desk, .9, 1.0, -.12); cyl(.075, .058, .12, 6, PAL.pot, plant, 0, .06, 0);
  [[0, .22, 0, .1], [-.07, .17, .02, .075], [.07, .18, -.02, .08]].forEach(([x, y, z, r]) => ico(r, 0, PAL.leaf, plant, x, y, z));

  return { renderer, scene, camera, sun, hemi, fill, room, desk, laptop, width, height, render: () => renderer.render(scene, camera) };
}

// ---------- camera rig ----------
// keys: [{t, pos:[x,y,z], look:[x,y,z], fov?, ease?: seconds (omit = hard cut), push?: 0.05}]
// Between keys the camera slowly pushes towards its target so no shot is ever static.
export const SHOTS = {
  main: { pos: [0, 1.66, 4.7], look: [0, 1.7, 0], fov: 36 },           // host on the left, prop zone on the right
  host: { pos: [-.45, 1.72, 3.9], look: [-.3, 1.74, 0], fov: 34 },    // closer on the host
  prop: { pos: [.4, 1.66, 3.9], look: [.2, 1.64, .1], fov: 36 },     // two-shot: host at the left edge, prop large
  wide: { pos: [0, 1.75, 6.4], look: [0, 1.62, 0], fov: 36 },
};
export function cameraAt(camera, keys, t) {
  let i = 0; while (i + 1 < keys.length && keys[i + 1].t <= t) i++;
  const state = (k, tt) => {
    const next = keys[keys.indexOf(k) + 1];
    const len = (next ? next.t : k.t + 6) - k.t;
    const p = clamp((tt - k.t) / Math.max(len, .01)) * (k.push ?? .05);
    const pos = new THREE.Vector3(...k.pos), look = new THREE.Vector3(...k.look);
    pos.lerp(look, p);
    return { pos, look, fov: k.fov ?? 36 };
  };
  let s = state(keys[i], t);
  if (keys[i].ease && i > 0) {
    const k = ease((t - keys[i].t) / keys[i].ease);
    if (k < 1) { const a = state(keys[i - 1], keys[i].t); s = { pos: a.pos.lerp(s.pos, k), look: a.look.lerp(s.look, k), fov: lerp(a.fov, s.fov, k) }; }
  }
  camera.position.copy(s.pos); camera.fov = s.fov; camera.updateProjectionMatrix(); camera.lookAt(s.look);
}

// The host stands at HOST_X; props float at PROP (right of the host, between host and desk).
export const HOST_X = -.32;
export const PROP = new THREE.Vector3(.37, 1.58, .1);

// ---------- the host ----------
// Faces +z (the camera). "L" is the arm on screen-right (+x), "R" the arm on screen-left (-x).
// Arm angles: sx<0 lifts the arm forward, sz lifts it sideways (+ for L, - for R), ex<0 bends the elbow forward.
export const POSES = {
  rest:    { L: { sx: .05, sz: .13, sy: 0, ex: -.25 }, R: { sx: .05, sz: -.13, sy: 0, ex: -.25 }, head: [0, 0, 0], brow: 0 },
  type:    { L: { sx: -.55, sz: -.12, sy: 0, ex: -1.25 }, R: { sx: -.55, sz: .12, sy: 0, ex: -1.25 }, head: [.22, 0, 0], brow: 0 },
  wave:    { L: { sx: 0, sz: 2.5, sy: 0, ex: -.5, wave: 1 }, R: { sx: .05, sz: -.13, sy: 0, ex: -.25 }, head: [0, 0, .06], brow: .5 },
  present: { L: { sx: -.5, sz: .75, sy: -.4, ex: -.7 }, R: { sx: .05, sz: -.13, sy: 0, ex: -.3 }, head: [0, .32, 0], brow: .3 },   // open hand towards the prop zone
  pointUp: { L: { sx: -.9, sz: 1.5, sy: 0, ex: -.5 }, R: { sx: .05, sz: -.13, sy: 0, ex: -.25 }, head: [-.2, .35, 0], brow: .5 },
  reach:   { L: { sx: -.35, sz: 1.95, sy: 0, ex: -.2 }, R: { sx: .05, sz: -.13, sy: 0, ex: -.25 }, head: [-.22, .38, 0], brow: -.2 }, // arm up and out (snip, grab)
  shrug:   { L: { sx: -.25, sz: .55, sy: -1.2, ex: -1.5 }, R: { sx: -.25, sz: -.55, sy: 1.2, ex: -1.5 }, head: [0, 0, .1], brow: .7 },
  palms:   { L: { sx: -.75, sz: .25, sy: -.5, ex: -1.15 }, R: { sx: -.75, sz: -.25, sy: .5, ex: -1.15 }, head: [.06, 0, 0], brow: -.5 },  // both hands up, "to be honest"
  count:   { L: { sx: -.9, sz: .3, sy: -.3, ex: -1.6 }, R: { sx: .05, sz: -.13, sy: 0, ex: -.3 }, head: [0, .12, 0], brow: 0 },       // one hand up, listing things
  thumbs:  { L: { sx: -.95, sz: .35, sy: -.2, ex: -1.3 }, R: { sx: -.95, sz: -.35, sy: .2, ex: -1.3 }, head: [-.05, 0, 0], brow: .8 },
  think:   { L: { sx: .05, sz: .13, sy: 0, ex: -.25 }, R: { sx: -.5, sz: -.1, sy: .9, ex: -2.3 }, head: [.05, -.2, -.08], brow: -.6 },
  lookUp:  { L: { sx: .05, sz: .13, sy: 0, ex: -.25 }, R: { sx: .05, sz: -.13, sy: 0, ex: -.25 }, head: [-.3, .36, 0], brow: -.5 },
  pointCam:{ L: { sx: .05, sz: .13, sy: 0, ex: -.25 }, R: { sx: -1.35, sz: -.1, sy: 0, ex: -.2 }, head: [0, 0, 0], brow: .5 },
};
const mixArm = (a, b, k) => ({ sx: lerp(a.sx, b.sx, k), sz: lerp(a.sz, b.sz, k), sy: lerp(a.sy, b.sy, k), ex: lerp(a.ex, b.ex, k), wave: lerp(a.wave || 0, b.wave || 0, k) });
export const mixPose = (a, b, k) => ({ L: mixArm(a.L, b.L, k), R: mixArm(a.R, b.R, k), head: a.head.map((v, i) => lerp(v, b.head[i], k)), brow: lerp(a.brow, b.brow, k) });
// gestures: [[time, "poseName"], ...] in time order. Returns the blended pose at t.
export function poseAt(gestures, t, blend = .38) {
  let i = 0; while (i + 1 < gestures.length && gestures[i + 1][0] <= t) i++;
  const cur = POSES[gestures[i][1]];
  if (i === 0) return cur;
  // blend from wherever the previous gesture had got to
  const prevEnd = i >= 2 ? mixPose(POSES[gestures[i - 2][1]], POSES[gestures[i - 1][1]], ease((gestures[i][0] - gestures[i - 1][0]) / blend)) : POSES[gestures[i - 1][1]];
  return mixPose(prevEnd, cur, ease((t - gestures[i][0]) / blend));
}

export function createHost(parent, { hoodie = BRAND.lime, trim = BRAND.ink, skin = PAL.skin, hair = PAL.hair } = {}) {
  const root = group(parent);
  const body = group(root, 0, .95, 0);                                         // hips
  for (const s of [-1, 1]) { box(.15, .86, .17, "#3A3F4B", root, s * .1, .47, 0); box(.17, .08, .26, BRAND.paper, root, s * .1, .04, .04); }
  const chest = group(body);
  cyl(.215, .255, .56, 7, hoodie, chest, 0, .29, 0);                           // torso
  cyl(.19, .22, .08, 7, hoodie, chest, 0, .6, 0);                              // shoulders cap
  box(.26, .13, .03, trim, chest, 0, .12, .235);                               // pocket
  for (const s of [-1, 1]) box(.014, .16, .014, BRAND.paper, chest, s * .05, .45, .225, false);   // drawstrings
  const hood = cyl(.2, .16, .12, 7, hoodie, chest, 0, .63, -.06); hood.rotation.x = -.35;

  const neck = group(chest, 0, .64, 0);
  cyl(.06, .07, .1, 6, PAL.skinDark, neck, 0, .03, 0);
  const head = group(neck, 0, .26, 0);
  const skull = ico(.215, 1, skin, head, 0, 0, 0); skull.scale.set(.96, 1.06, .96);
  // hair: a few faceted chunks
  const hairG = group(head);
  const h1 = ico(.2, 0, hair, hairG, 0, .1, -.04); h1.scale.set(1.12, .78, 1.12);
  const h2 = ico(.13, 0, hair, hairG, .07, .2, .1); h2.scale.set(1.25, .6, 1); h2.rotation.z = -.35;      // quiff
  const h3 = ico(.12, 0, hair, hairG, -.1, .15, .06); h3.scale.set(1, .6, 1);
  ico(.15, 0, hair, hairG, 0, -.02, -.13).scale.set(1.2, 1.1, .8);
  for (const s of [-1, 1]) ico(.045, 0, PAL.skinDark, head, s * .205, -.02, 0);                             // ears
  // face
  const face = group(head, 0, 0, .195);
  const eyes = [-1, 1].map(s => {
    const e = group(face, s * .078, .02, 0);
    const ball = mesh(new THREE.SphereGeometry(.03, 8, 6), new THREE.MeshBasicMaterial({ color: BRAND.ink }), e); ball.scale.set(.85, 1.15, .4); ball.castShadow = false;
    mesh(new THREE.SphereGeometry(.009, 6, 4), new THREE.MeshBasicMaterial({ color: "#fff" }), e, .008, .012, .012, false);
    return e;
  });
  const brows = [-1, 1].map(s => box(.062, .014, .012, hair, face, s * .078, .075, .008, false));
  const nose = mesh(new THREE.ConeGeometry(.022, .05, 4), PAL.skinDark, face, 0, -.03, .02, false); nose.rotation.x = Math.PI / 2 - .5;
  const mouth = mesh(new THREE.BoxGeometry(.075, .014, .012), new THREE.MeshBasicMaterial({ color: "#5A2A27" }), face, 0, -.098, -.004, false);
  const smileL = mesh(new THREE.BoxGeometry(.022, .012, .012), new THREE.MeshBasicMaterial({ color: "#5A2A27" }), face, .044, -.09, -.008, false); smileL.rotation.z = .6;
  const smileR = mesh(new THREE.BoxGeometry(.022, .012, .012), new THREE.MeshBasicMaterial({ color: "#5A2A27" }), face, -.044, -.09, -.008, false); smileR.rotation.z = -.6;
  for (const s of [-1, 1]) mesh(new THREE.CircleGeometry(.026, 6), new THREE.MeshBasicMaterial({ color: "#F39C8A", transparent: true, opacity: .55 }), face, s * .125, -.05, -.02, false);

  // arms: shoulder -> upper arm -> elbow -> forearm -> wrist -> hand
  function arm(side) {
    const shoulder = group(chest, side * .255, .575, 0);
    cyl(.068, .06, .3, 6, hoodie, shoulder, 0, -.15, 0);
    ico(.07, 0, hoodie, shoulder, 0, 0, 0);
    const elbow = group(shoulder, 0, -.3, 0);
    cyl(.058, .052, .26, 6, hoodie, elbow, 0, -.13, 0);
    cyl(.058, .058, .04, 6, trim, elbow, 0, -.25, 0);                           // cuff
    const wrist = group(elbow, 0, -.28, 0);
    const hand = ico(.058, 0, skin, wrist, 0, -.035, 0); hand.scale.set(.85, 1.1, .7);
    box(.02, .05, .03, skin, wrist, side * -.045, -.02, .02);                   // thumb
    return { shoulder, elbow, wrist };
  }
  const L = arm(1), R = arm(-1);

  // update(t, pose, amp): amp = voice loudness 0..1 for this frame
  function update(t, pose, amp = 0) {
    const breathe = Math.sin(t * 2.1) * .006;
    body.position.y = .95 + breathe + amp * .004;
    chest.rotation.z = Math.sin(t * .9) * .012; chest.rotation.y = Math.sin(t * .7 + 1) * .03 + pose.head[1] * .25;
    for (const [a, p, s] of [[L, pose.L, 1], [R, pose.R, -1]]) {
      const talk = amp * .05;
      a.shoulder.rotation.set(p.sx + Math.sin(t * 1.7 + s) * .02 - talk, p.sy, p.sz + Math.sin(t * 1.3 + s * 2) * .015);
      a.elbow.rotation.set(p.ex - talk * 2, 0, p.wave ? Math.sin(t * 11) * .38 * p.wave * s : 0);
      a.wrist.rotation.set(Math.sin(t * 2.3 + s) * .06, 0, 0);
    }
    neck.rotation.set(pose.head[0] + Math.sin(t * 1.9) * .02 + amp * .05, pose.head[1] * .75 + Math.sin(t * 1.1) * .05, pose.head[2] + Math.sin(t * .8) * .02);
    // blink: about every 3.1 s, deterministic
    const bt = (t + .4) % 3.1, blink = bt < .12 ? 1 - Math.abs(bt - .06) / .06 : 0;
    eyes.forEach(e => e.scale.y = 1 - blink * .9);
    brows.forEach((b, i) => { b.position.y = .075 + pose.brow * .014; b.rotation.z = (i ? 1 : -1) * (pose.brow < 0 ? pose.brow * .35 : pose.brow * .08); });
    // lip-sync: mouth opens with loudness; corners make a small smile when quiet
    mouth.scale.set(1 - amp * .25, 1 + amp * 5.5, 1); mouth.position.y = -.098 - amp * .012;
    const sm = 1 - clamp(amp * 2.5); smileL.visible = smileR.visible = sm > .3;
  }
  return { root, body, chest, neck, head, L, R, update };
}
