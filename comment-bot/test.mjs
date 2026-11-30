// Mock test for the comment bot: fake Instagram API + fake KV + fixture rules/reels. Run: node comment-bot/test.mjs
import assert from "node:assert/strict";
import worker, { matchRule, run, _setData } from "./src/index.js";

const SITE = "https://example.com";
const reel = (day, name) => ({
  day, name, video_url: `${SITE}/media/reels/day${day}.mp4`,
  caption: `Day ${day}: ${name}. Comment PROMPT and I'll send you the prompt.`,
  keyword: "PROMPT", public_reply: "Sent! Check your DMs 📩",
  first_comment: "👇 Comment PROMPT and I'll DM you the install prompt.",
  story_url: `${SITE}/media/reels/day${day}-story.jpg`,
  dm: `Here's the prompt for ${name} 👇`,
});
_setData({
  rules: { default: [
    { keyword: "PROMPTS", public_reply: "Sent! Check your DMs 📩", dm: `Here's your free Prompt Pack 👇
${SITE}/prompts` },
    { keyword: "REPOS", public_reply: "Sent! Check your DMs 📩", dm: `Here's your free Repo Pack 👇
${SITE}/repos` },
  ], by_media: {} },
  reels: [reel(1, "Demo Tool"), reel(2, "Second Tool")],
});

const OWN_ID = "17841400000000001";
const NOW = Date.parse("2026-11-01T12:00:00Z");
const igTime = (msAgo) => new Date(NOW - msAgo).toISOString().replace(/\.\d+Z$/, "+0000");
const H = 3600_000, D = 24 * H;

function fakeKV(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    m, ttl: {},
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async put(k, v, o) { m.set(k, String(v)); if (o?.expirationTtl) this.ttl[k] = o.expirationTtl; },
  };
}

// Fake graph.instagram.com. Records every call so the test can count POSTs.
function fakeInstagram({ comments, refreshFails = false }) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url), method = init.method || "GET";
    calls.push({ method, path: u.pathname, params: Object.fromEntries(u.searchParams), body: init.body, auth: init.headers?.Authorization });
    const ok = (b) => new Response(JSON.stringify(b), { status: 200 });
    const p = u.pathname;
    if (p === `/v26.0/${OWN_ID}` && method === "GET") return ok({ id: OWN_ID, username: "acmestudio" });
    if (p === `/v26.0/${OWN_ID}/media`) return ok({ data: [
      { id: "m1", timestamp: igTime(2 * D), permalink: "https://instagram.com/p/m1" },
      { id: "m_old", timestamp: igTime(40 * D), permalink: "https://instagram.com/p/old" },
    ] });
    if (p === "/v26.0/m1/comments" && !u.searchParams.get("after"))
      return ok({ data: comments.slice(0, 3), paging: { next: "https://graph.instagram.com/v26.0/m1/comments?after=X&access_token=SECRET" } });
    if (p === "/v26.0/m1/comments") return ok({ data: comments.slice(3) });
    if (p === "/v26.0/m_old/comments") throw new Error("should not read comments on old media");
    if (p === `/v26.0/${OWN_ID}/messages` && method === "POST") return ok({ recipient_id: "x", message_id: "mid" });
    if (/^\/v26\.0\/\w+\/replies$/.test(p) && method === "POST") return ok({ id: "r1" });
    if (p === "/refresh_access_token") {
      if (refreshFails) return new Response(JSON.stringify({ error: { code: 190, message: "bad token" } }), { status: 400 });
      return ok({ access_token: "NEW_TOKEN", token_type: "bearer", expires_in: 5184000 });
    }
    return new Response(JSON.stringify({ error: { message: `unmocked ${method} ${p}` } }), { status: 404 });
  };
  return calls;
}

const comments = [
  { id: "c_match", text: "Repos please!", timestamp: igTime(1 * H), from: { id: "u1", username: "alice" } },
  { id: "c_own", text: "REPOS link in bio", timestamp: igTime(1 * H), from: { id: OWN_ID, username: "acmestudio" } },
  { id: "c_reposting", text: "reposting this", timestamp: igTime(1 * H), from: { id: "u2", username: "bob" } },
  { id: "c_old", text: "REPOS", timestamp: igTime(8 * D), from: { id: "u3", username: "carol" } },
  { id: "c_own_name", text: "prompts", timestamp: igTime(1 * H), username: "AcmeStudio" }, // own, by username only
];

const env = (kv, extra = {}) => ({ STATE: kv, IG_TOKEN: "ENV_TOKEN", IG_USER_ID: OWN_ID, DRY_RUN: "false", ...extra });
const posts = (calls) => calls.filter((c) => c.method === "POST");
const event = { scheduledTime: NOW };
let passed = 0;
const silent = async (fn) => { const l = console.log, e = console.error; console.log = console.error = () => {}; try { await fn(); } finally { console.log = l; console.error = e; } };
const check = (name, fn) => { fn(); console.log("ok -", name); passed++; };

// Keyword matching
check("whole-word, case-insensitive matching", () => {
  assert.equal(matchRule("repos!")?.keyword, "REPOS");
  assert.equal(matchRule("Repos please")?.keyword, "REPOS");
  assert.equal(matchRule("can I get the PROMPTS?")?.keyword, "PROMPTS");
  assert.equal(matchRule("reposting"), null);
  assert.equal(matchRule("prepos"), null);
});

// Run 1: one matching comment -> one DM + one public reply, DM first
const kv = fakeKV({ token_refreshed_at: String(NOW - 1 * D) });
let calls = fakeInstagram({ comments });
await worker.scheduled(event, env(kv), {});
check("matching comment -> 1 DM then 1 public reply", () => {
  const p = posts(calls);
  assert.equal(p.length, 2, JSON.stringify(p));
  assert.equal(p[0].path, `/v26.0/${OWN_ID}/messages`);
  const dm = JSON.parse(p[0].body);
  assert.deepEqual(dm.recipient, { comment_id: "c_match" });
  assert.match(dm.message.text, /https:\/\/example\.com/);
  assert.equal(p[1].path, "/v26.0/c_match/replies");
  assert.ok(p[1].params.message.startsWith("Sent!"));
  assert.equal(p[0].auth, "Bearer ENV_TOKEN");
});
check("own, 'reposting' and >7-day comments ignored; old media skipped", () => {
  const touched = posts(calls).map((c) => c.path + JSON.stringify(c.body || ""));
  for (const id of ["c_own", "c_reposting", "c_old", "c_own_name"]) assert.ok(!touched.some((t) => t.includes(id)), id);
  assert.ok(!calls.some((c) => c.path.includes("m_old/comments")));
});
check("paging.next followed", () => assert.ok(calls.some((c) => c.params.after === "X")));
check("dedupe key written with ~10 day TTL", () => {
  assert.ok(kv.m.has("c:c_match"));
  assert.equal(kv.ttl["c:c_match"], 864000);
});
check("status saved, no token refresh yet", () => {
  const s = JSON.parse(kv.m.get("status"));
  assert.equal(s.handled_last_run, 1);
  assert.equal(s.last_error, null);
  assert.ok(!calls.some((c) => c.path === "/refresh_access_token"));
});

// Run 2: same comments -> nothing sent
calls = fakeInstagram({ comments });
await worker.scheduled(event, env(kv), {});
check("second run sends nothing (dedupe)", () => assert.equal(posts(calls).length, 0));

// /health
const health = await (await worker.fetch(new Request("https://bot.example/health"), env(kv))).json();
check("/health returns status without secrets", () => {
  assert.deepEqual(Object.keys(health).sort(), ["handled_last_run", "last_error", "last_run", "ok", "reels"]);
  assert.equal(health.ok, true);
  assert.equal(health.handled_last_run, 0);
  assert.ok(!JSON.stringify(health).includes("TOKEN"));
});
const nf = await worker.fetch(new Request("https://bot.example/"), env(kv));
check("other paths 404", () => assert.equal(nf.status, 404));

// DRY_RUN: logs only, no POSTs, no dedupe writes
const kvDry = fakeKV({ token_refreshed_at: String(NOW - 1 * D) });
calls = fakeInstagram({ comments });
const log = console.log; const logged = []; console.log = (...a) => logged.push(a.join(" "));
await worker.scheduled(event, env(kvDry, { DRY_RUN: "true" }), {});
console.log = log;
check("DRY_RUN sends nothing", () => {
  assert.equal(posts(calls).length, 0);
  assert.ok(!kvDry.m.has("c:c_match"));
  assert.ok(logged.some((l) => l.includes("[DRY_RUN] would DM @alice")));
});

// Token refresh: token is 8 days old -> refresh, store in KV, use new token for the run
const kvTok = fakeKV({ token_refreshed_at: String(NOW - 8 * D) });
calls = fakeInstagram({ comments });
await worker.scheduled(event, env(kvTok), {});
check("weekly token refresh stores new token and uses it", () => {
  const r = calls.find((c) => c.path === "/refresh_access_token");
  assert.ok(r);
  assert.equal(r.params.grant_type, "ig_refresh_token");
  assert.equal(kvTok.m.get("token"), "NEW_TOKEN");
  assert.equal(kvTok.m.get("token_refreshed_at"), String(NOW));
  assert.equal(posts(calls)[0].auth, "Bearer NEW_TOKEN");
});
// Next run reads token from KV (not env) and doesn't refresh again
calls = fakeInstagram({ comments: [] });
await worker.scheduled(event, env(kvTok), {});
check("KV token preferred over env secret", () => {
  assert.ok(calls.every((c) => c.path === "/refresh_access_token" || c.auth === "Bearer NEW_TOKEN"));
  assert.ok(!calls.some((c) => c.path === "/refresh_access_token"));
});

// Failed refresh: error recorded (no token leaked), retry in ~1 day, run continues
const kvBad = fakeKV({ token_refreshed_at: String(NOW - 8 * D) });
calls = fakeInstagram({ comments, refreshFails: true });
const err = console.error; console.error = () => {};
await worker.scheduled(event, env(kvBad), {});
console.error = err;
check("failed refresh recorded, run still sends, no secrets in error", () => {
  const s = JSON.parse(kvBad.m.get("status"));
  assert.match(s.last_error, /token refresh failed/);
  assert.ok(!s.last_error.includes("ENV_TOKEN"));
  assert.equal(Number(kvBad.m.get("token_refreshed_at")), NOW - 6 * D);
  assert.equal(posts(calls).length, 2);
});

// Failed DM: marked as handled (no retry/double DM) and err:<id> recorded
const kvErr = fakeKV({ token_refreshed_at: String(NOW - 1 * D) });
calls = fakeInstagram({ comments });
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => (new URL(url).pathname.endsWith("/messages")
  ? new Response(JSON.stringify({ error: { code: 10, message: "outside window" } }), { status: 400 })
  : realFetch(url, init));
console.error = () => {};
await worker.scheduled(event, env(kvErr), {});
console.error = err;
check("failed DM -> err:<id> recorded, no public reply, still deduped", () => {
  assert.match(kvErr.m.get("err:c_match"), /outside window/);
  assert.ok(kvErr.m.has("c:c_match"));
  assert.ok(!calls.some((c) => c.path.endsWith("/replies")));
});

// Cap at 40 sends per run
const many = Array.from({ length: 60 }, (_, i) => ({ id: `cm${i}`, text: "REPOS", timestamp: igTime(H), from: { id: `u${i}`, username: `u${i}` } }));
const kvCap = fakeKV({ token_refreshed_at: String(NOW - 1 * D) });
calls = fakeInstagram({ comments: many });
await silent(() => worker.scheduled(event, env(kvCap), {}));
check("cap of 40 sends per run", () => assert.equal(posts(calls).filter((c) => c.path.endsWith("/messages")).length, 40));

// ---------- daily reel ----------
const REEL_EVENT = (ms) => ({ scheduledTime: ms, cron: "0 17 * * *" });
const DAY1 = Date.parse("2026-11-20T17:00:00Z");
const reelTime = () => new Date(DAY1 - H).toISOString().replace(/\.\d+Z$/, "+0000"); // 1 h before the reel slot

// Fake Instagram for reels: container processing finishes after `finishAfter` status checks.
function fakeReelInstagram({ finishAfter = 1, status = "FINISHED" } = {}) {
  const calls = []; let checks = 0, n = 0, published = 0;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url), method = init.method || "GET", p = u.pathname;
    calls.push({ method, path: p, params: Object.fromEntries(u.searchParams) });
    const ok = (b) => new Response(JSON.stringify(b), { status: 200 });
    if (p === `/v26.0/${OWN_ID}` && method === "GET") return ok({ id: OWN_ID, username: "acmestudio" });
    if (p === `/v26.0/${OWN_ID}/media` && method === "POST" && u.searchParams.get("media_type") === "STORIES") return ok({ id: "story1" });
    if (p === "/v26.0/story1") return ok({ status_code: "FINISHED" });
    if (p === `/v26.0/${OWN_ID}/media_publish` && u.searchParams.get("creation_id") === "story1") return ok({ id: "st1" });
    if (/^\/v26\.0\/reel\d+\/comments$/.test(p) && method === "POST") return ok({ id: "own_c" });
    if (p === `/v26.0/${OWN_ID}/media` && method === "POST") return ok({ id: `cont${++n}` });
    if (/^\/v26\.0\/cont\d+$/.test(p)) return ok({ status_code: ++checks > finishAfter ? status : "IN_PROGRESS" });
    if (p === `/v26.0/${OWN_ID}/media_publish`) { published = n; return ok({ id: `reel${n}` }); }
    if (p === `/v26.0/${OWN_ID}/media`) return ok({ data: published ? [{ id: `reel${n}`, timestamp: reelTime(), permalink: "x" }] : [] });
    if (/^\/v26\.0\/reel\d+\/comments$/.test(p)) return ok({ data: [
      { id: `c_prompt_${n}`, text: "Prompt please", timestamp: reelTime(), from: { id: "u9", username: "dan" } },
      { id: `c_repos_${n}`, text: "REPOS", timestamp: reelTime(), from: { id: "u8", username: "eve" } },
    ] });
    if (p === `/v26.0/${OWN_ID}/messages` && method === "POST") return ok({ message_id: "mid" });
    if (/\/replies$/.test(p) && method === "POST") return ok({ id: "r" });
    return new Response(JSON.stringify({ error: { message: `unmocked ${method} ${p}` } }), { status: 404 });
  };
  return calls;
}

// Not started: REELS_START empty -> no upload
let kvR = fakeKV({ token_refreshed_at: String(DAY1 - D) });
calls = fakeReelInstagram();
await silent(() => worker.scheduled(REEL_EVENT(DAY1), env(kvR, { REELS_START: "" }), {}));
check("no reel posted while REELS_START is empty", () => assert.ok(!calls.some((c) => c.method === "POST" && c.path.endsWith("/media"))));

// Before the start date -> nothing
calls = fakeReelInstagram();
await silent(() => worker.scheduled(REEL_EVENT(DAY1), env(kvR, { REELS_START: "2026-11-21" }), {}));
check("no reel posted before the start date", () => assert.ok(!calls.some((c) => c.method === "POST" && c.path.endsWith("/media"))));

// DRY_RUN -> logs, no upload
calls = fakeReelInstagram();
const logs = []; const l0 = console.log; console.log = (...a) => logs.push(a.join(" "));
await worker.scheduled(REEL_EVENT(DAY1), env(fakeKV({ token_refreshed_at: String(DAY1 - D) }), { REELS_START: "2026-11-20", DRY_RUN: "true" }), {});
console.log = l0;
check("DRY_RUN logs the reel and uploads nothing", () => {
  assert.ok(logs.some((x) => x.includes("[DRY_RUN] would post Day 1")));
  assert.ok(!calls.some((c) => c.method === "POST"));
});

// Live: day 1 container created at the reel cron with the right fields, published on the next run once FINISHED
kvR = fakeKV({ token_refreshed_at: String(DAY1 - D) });
const liveEnv = env(kvR, { REELS_START: "2026-11-20" });
calls = fakeReelInstagram({ finishAfter: 1 });
await silent(() => worker.scheduled(REEL_EVENT(DAY1), liveEnv, {}));
check("reel container created with REELS, video_url and caption", () => {
  const c = calls.find((x) => x.method === "POST" && x.path === `/v26.0/${OWN_ID}/media`);
  assert.equal(c.params.media_type, "REELS");
  assert.equal(c.params.video_url, "https://example.com/media/reels/day1.mp4");
  assert.match(c.params.caption, /Demo Tool/);
  assert.equal(c.params.share_to_feed, "true");
  assert.ok(!calls.some((x) => x.path.endsWith("/media_publish")), "not published while processing");
  assert.ok(kvR.m.get("reel_pending"));
});
await silent(() => worker.scheduled({ scheduledTime: DAY1 + 5 * 60_000, cron: "*/5 * * * *" }, liveEnv, {}));
check("published once processing finishes; queue advances", () => {
  assert.ok(calls.some((x) => x.path === `/v26.0/${OWN_ID}/media_publish` && x.params.creation_id === "cont1"));
  assert.equal(kvR.m.get("reel_posted:1"), "reel1");
  assert.equal(kvR.m.get("reel_next"), "1");
  assert.equal(kvR.m.get("reel_pending"), "");
});
check("after publishing: our first comment and the story card go up once", () => {
  const cm = calls.filter((x) => x.method === "POST" && /\/reel1\/comments$/.test(x.path));
  assert.equal(cm.length, 1);
  assert.match(cm[0].params.message, /PROMPT/);
  const st = calls.find((x) => x.method === "POST" && x.params.media_type === "STORIES");
  assert.equal(st.params.image_url, "https://example.com/media/reels/day1-story.jpg");
  assert.ok(calls.some((x) => x.path.endsWith("/media_publish") && x.params.creation_id === "story1"));
  assert.equal(kvR.m.get("reel_followup"), "");
});
check("PROMPT on the reel gets that reel's DM; REPOS on it is ignored", () => {
  const dms = calls.filter((x) => x.path.endsWith("/messages"));
  assert.equal(dms.length, 1);
  assert.ok(kvR.m.has("c:c_prompt_1"));
  assert.ok(!kvR.m.has("c:c_repos_1"));
});

// Same day again -> no second reel; next day -> Day 2
const before = calls.length;
await silent(() => worker.scheduled(REEL_EVENT(DAY1 + 60_000), liveEnv, {}));
check("only one reel per day", () => assert.ok(!calls.slice(before).some((c) => c.method === "POST" && c.path === `/v26.0/${OWN_ID}/media`)));
calls = fakeReelInstagram({ finishAfter: 0 });
await silent(() => worker.scheduled(REEL_EVENT(DAY1 + D), liveEnv, {}));
check("next day posts Day 2", () => {
  const c = calls.find((x) => x.method === "POST" && x.path === `/v26.0/${OWN_ID}/media`);
  assert.equal(c.params.video_url, "https://example.com/media/reels/day2.mp4");
  assert.equal(kvR.m.get("reel_posted:2"), "reel1");
});

// Processing error -> pending cleared, queue not advanced, error on /health
const kvE = fakeKV({ token_refreshed_at: String(DAY1 - D) });
const envE = env(kvE, { REELS_START: "2026-11-20" });
calls = fakeReelInstagram({ finishAfter: 0, status: "ERROR" });
await silent(() => worker.scheduled(REEL_EVENT(DAY1), envE, {}));
check("failed video: not advanced, retried tomorrow, error recorded", () => {
  assert.equal(kvE.m.get("reel_pending"), "");
  assert.ok(!kvE.m.has("reel_next"));
  assert.match(JSON.parse(kvE.m.get("status")).last_error, /Day 1 reel failed/);
});

// ---------- business-numbers reels: keyword NUMBERS ----------
// A posted Day 8 reel whose reels.json entry says keyword NUMBERS .
const numbersReels = [{
  day: 8, name: "Pawn Shop", video_url: "https://example.com/media/reels/day8.mp4", caption: "x",
  keyword: "NUMBERS", public_reply: "Sent! Check your DMs 📩",
  first_comment: "👇 Comment NUMBERS and I'll DM you the full breakdown.",
  dm: "Here are the numbers 👇\n\n💰 How a pawn shop makes money\nhttps://example.com/pawn-shop",
}];
const kvN = fakeKV({ token_refreshed_at: String(NOW - 1 * D), "reel:reel8": "8",
  reel_followup: JSON.stringify({ day: 8, media: "reel8", at: NOW, comment: false, story: "done", tries: 0 }) });
const numCalls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), method = init.method || "GET", p = u.pathname;
  numCalls.push({ method, path: p, params: Object.fromEntries(u.searchParams), body: init.body });
  const ok = (b) => new Response(JSON.stringify(b), { status: 200 });
  if (p === `/v26.0/${OWN_ID}` && method === "GET") return ok({ id: OWN_ID, username: "acmestudio" });
  if (p === `/v26.0/${OWN_ID}/media`) return ok({ data: [{ id: "reel8", timestamp: igTime(1 * H), permalink: "x" }] });
  if (p === "/v26.0/reel8/comments" && method === "POST") return ok({ id: "own_c8" });
  if (p === "/v26.0/reel8/comments") return ok({ data: [
    { id: "c_num", text: "Numbers please!", timestamp: igTime(1 * H), from: { id: "u20", username: "fay" } },
    { id: "c_old_kw", text: "PROMPT", timestamp: igTime(1 * H), from: { id: "u21", username: "gus" } },
    { id: "c_numberless", text: "numberless", timestamp: igTime(1 * H), from: { id: "u22", username: "hal" } },
  ] });
  if (p === `/v26.0/${OWN_ID}/messages` && method === "POST") return ok({ message_id: "mid" });
  if (/\/replies$/.test(p) && method === "POST") return ok({ id: "r" });
  return new Response(JSON.stringify({ error: { message: `unmocked ${method} ${p}` } }), { status: 404 });
};
await silent(() => run(env(kvN), NOW, { default: [] }, numbersReels));
check("NUMBERS on a numbers reel gets that reel's breakdown DM; PROMPT and 'numberless' don't", () => {
  const dms = numCalls.filter((x) => x.method === "POST" && x.path.endsWith("/messages"));
  assert.equal(dms.length, 1);
  const dm = JSON.parse(dms[0].body);
  assert.deepEqual(dm.recipient, { comment_id: "c_num" });
  assert.match(dm.message.text, /pawn-shop/);
  assert.ok(!kvN.m.has("c:c_old_kw") && !kvN.m.has("c:c_numberless"));
});
check("our first comment on a numbers reel asks for NUMBERS", () => {
  const cm = numCalls.filter((x) => x.method === "POST" && x.path === "/v26.0/reel8/comments");
  assert.equal(cm.length, 1);
  assert.match(cm[0].params.message, /Comment NUMBERS/);
});

console.log(`\nAll ${passed} checks passed.`);
