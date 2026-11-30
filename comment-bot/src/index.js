// Solo Stack comment bot (Cloudflare Worker): "comment KEYWORD -> get a DM" for Instagram,
// plus an optional daily reel: one reel from reels.json is posted each day at REEL_CRON.
// Runs on a 5-minute cron. Secrets: IG_TOKEN. Vars: IG_USER_ID, DRY_RUN, REELS_START. KV: STATE.
import RULES from "../rules.json" with { type: "json" };
import REELS from "../reels.json" with { type: "json" };

// The bundled data; tests swap it out with _setData().
let DATA = { rules: RULES, reels: REELS };
export const _setData = (d) => { DATA = { ...DATA, ...d }; };

export const REEL_CRON = "0 17 * * *";   // 17:00 UTC; must match the second cron in wrangler.toml
const REEL_MAX_WAIT = 3 * 3600_000;       // give Instagram up to 3 h to process a video

// Two kinds of token work: an Instagram-login token ("IG…", graph.instagram.com, 60 days, refreshed weekly)
// or a Unified-login system-user token ("EAA…", graph.facebook.com, never expires). The host follows the token.
const API = "https://graph.instagram.com";
const FB_API = "https://graph.facebook.com";
export const apiFor = (token) => (String(token).startsWith("EAA") ? FB_API : API);
const VERSION = "v26.0";
const DAY = 86400_000;
const MEDIA_MAX_AGE = 30 * DAY;    // only look at posts from the last 30 days
const COMMENT_MAX_AGE = 7 * DAY;   // Instagram allows private replies only within 7 days
const DEDUPE_TTL_S = 10 * 86400;   // c:<id> keys expire after ~10 days
const REFRESH_EVERY = 7 * DAY;     // refresh the long-lived token weekly
const MAX_SENDS = 40;              // cap per run

// ---------- helpers ----------

// Instagram timestamps look like 2026-10-30T12:00:00+0000; make the offset ISO-friendly.
const ts = (s) => Date.parse(String(s).replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));

// rules.json is {default, by_media}: a published post's own rules, else the defaults. Plain arrays work too.
export const rulesFor = (rules, mediaId) =>
  Array.isArray(rules) ? rules : (rules.by_media?.[mediaId] || rules.default || []);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Whole-word, case-insensitive: "repos!" and "Repos please" match REPOS, "reposting" doesn't.
export function matchRule(text, rules = rulesFor(DATA.rules)) {
  for (const r of rules) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeRe(r.keyword)}(?=$|[^\\p{L}\\p{N}_])`, "iu");
    if (re.test(text || "")) return r;
  }
  return null;
}

// Error text without query strings (paging URLs can carry access_token).
const safePath = (url) => { try { return new URL(url).pathname; } catch { return "?"; } };

async function ig(token, pathOrUrl, { method = "GET", params, json } = {}) {
  const url = new URL(pathOrUrl.startsWith("http") ? pathOrUrl : `${apiFor(token)}/${VERSION}${pathOrUrl}`);
  if (url.origin !== API && url.origin !== FB_API) throw new Error(`refusing non-Instagram URL ${url.origin}`);
  if (params) for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const init = { method, headers: { Authorization: `Bearer ${token}` } };
  if (json) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(json); }
  const res = await fetch(url.toString(), init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    const e = body.error || {};
    throw new Error(`${method} ${safePath(url)} -> ${res.status} ${e.code ?? ""} ${e.message ?? ""}`.trim());
  }
  return body;
}

// Follow paging.next until done (or `stop(item)` says the rest is too old).
async function listAll(token, path, params, stop = () => false, maxPages = 10) {
  const out = [];
  let next = null;
  for (let page = 0; page < maxPages; page++) {
    const body = next ? await ig(token, next) : await ig(token, path, { params });
    for (const item of body.data || []) {
      if (stop(item)) return out;
      out.push(item);
    }
    next = body.paging?.next;
    if (!next) break;
  }
  return out;
}

async function getToken(env) {
  return (await env.STATE.get("token")) || env.IG_TOKEN;
}

// Weekly refresh of the 60-day token. Refresh needs the token to be >= 24h old,
// so on the very first run we just start the clock.
async function maybeRefreshToken(env, token, now) {
  if (apiFor(token) === FB_API) return token;   // system-user tokens never expire
  const last = Number(await env.STATE.get("token_refreshed_at")) || 0;
  if (!last) { await env.STATE.put("token_refreshed_at", String(now)); return token; }
  if (now - last < REFRESH_EVERY) return token;
  try {
    const body = await ig(token, `${API}/refresh_access_token`, {
      params: { grant_type: "ig_refresh_token", access_token: token },
    });
    if (!body.access_token) throw new Error("refresh returned no access_token");
    await env.STATE.put("token", body.access_token);
    await env.STATE.put("token_refreshed_at", String(now));
    console.log(`token refreshed, expires_in=${body.expires_in}`);
    return body.access_token;
  } catch (err) {
    // Try again in about a day rather than every 5 minutes.
    await env.STATE.put("token_refreshed_at", String(now - REFRESH_EVERY + DAY));
    throw new Error(`token refresh failed: ${err.message}`);
  }
}

async function ownUsername(env, token) {
  let name = await env.STATE.get("own_username");
  if (!name) {
    name = (await ig(token, `/${env.IG_USER_ID}`, { params: { fields: "username" } })).username || "";
    if (name) await env.STATE.put("own_username", name);
  }
  return name.toLowerCase();
}

// ---------- main run ----------

// ---------- daily reel ----------

// A reel we posted has KV key reel:<mediaId> = its day number; comments on it use that reel's own keyword rule
// (reels.json "keyword", e.g. PROMPT or NUMBERS).
async function reelRulesFor(env, mediaId, reels) {
  const day = await env.STATE.get(`reel:${mediaId}`);
  const r = day && reels.find((x) => String(x.day) === day);
  return r ? [{ keyword: r.keyword, public_reply: r.public_reply, dm: r.dm }] : null;
}

const utcDate = (ms) => new Date(ms).toISOString().slice(0, 10);

// Step 1, at REEL_CRON: create the Instagram video container for the next reel in the queue.
// Nothing is posted before REELS_START (YYYY-MM-DD), at most one reel is started per day,
// and a reel is never posted twice (reel_posted:<day>).
export async function startDailyReel(env, now, reels = DATA.reels) {
  const dry = String(env.DRY_RUN).toLowerCase() === "true";
  const today = utcDate(now);
  if (!env.REELS_START) return "reels not started: REELS_START is empty";
  if (today < env.REELS_START) return `reels start on ${env.REELS_START}`;
  if (await env.STATE.get("reel_pending")) return "a reel is still processing";
  if (await env.STATE.get(`reel_started:${today}`)) return "today's reel already started";
  let next = Number(await env.STATE.get("reel_next")) || 0;
  while (next < reels.length && await env.STATE.get(`reel_posted:${reels[next].day}`)) next++;
  if (next >= reels.length) return "reel queue is empty";
  const reel = reels[next];
  if (dry) {
    console.log(`[DRY_RUN] would post Day ${reel.day} (${reel.name}) from ${reel.video_url}`);
    return `dry run: Day ${reel.day}`;
  }
  const token = await getToken(env);
  await env.STATE.put(`reel_started:${today}`, String(reel.day), { expirationTtl: 3 * 86400 });
  const { id } = await ig(token, `/${env.IG_USER_ID}/media`, {
    method: "POST",
    params: { media_type: "REELS", video_url: reel.video_url, caption: reel.caption, share_to_feed: "true" },
  });
  await env.STATE.put("reel_pending", JSON.stringify({ day: reel.day, container: id, created: now }));
  console.log(`Day ${reel.day} container ${id} created`);
  return `Day ${reel.day} uploading`;
}

// Step 2, every run: when Instagram has finished processing the video, publish it.
export async function finishPendingReel(env, now, token) {
  const raw = await env.STATE.get("reel_pending");
  if (!raw) return null;
  const p = JSON.parse(raw);
  const { status_code } = await ig(token, `/${p.container}`, { params: { fields: "status_code" } });
  if (status_code === "FINISHED") {
    const { id } = await ig(token, `/${env.IG_USER_ID}/media_publish`, { method: "POST", params: { creation_id: p.container } });
    await env.STATE.put(`reel:${id}`, String(p.day));
    await env.STATE.put(`reel_posted:${p.day}`, id);
    await env.STATE.put("reel_next", String((Number(await env.STATE.get("reel_next")) || 0) + 1));
    await env.STATE.put("reel_last", JSON.stringify({ day: p.day, media: id, at: new Date(now).toISOString() }));
    await env.STATE.put("reel_pending", "");
    // right after it's live: our first comment (reels.json first_comment, e.g. "Comment NUMBERS…") and a story pointing to the reel
    await env.STATE.put("reel_followup", JSON.stringify({ day: p.day, media: id, at: now, comment: false, story: null, tries: 0 }));
    console.log(`Day ${p.day} published as ${id}`);
    return `Day ${p.day} published`;
  }
  if (status_code === "ERROR" || status_code === "EXPIRED" || now - p.created > REEL_MAX_WAIT) {
    await env.STATE.put("reel_pending", "");   // the same reel is tried again at tomorrow's slot
    throw new Error(`Day ${p.day} reel failed: status ${status_code}`);
  }
  return `Day ${p.day} processing (${status_code})`;
}

// After a reel goes live: post our first comment on it, then a story card (reels.json story_url).
// Each step is done once; failures are retried on the next runs, then given up after 6 tries or 2 hours.
export async function reelFollowups(env, now, token, reels = DATA.reels) {
  const raw = await env.STATE.get("reel_followup");
  if (!raw) return null;
  const f = JSON.parse(raw);
  const reel = reels.find((r) => r.day === f.day) || {};
  const done = [];
  try {
    if (!f.comment) {
      if (reel.first_comment) await ig(token, `/${f.media}/comments`, { method: "POST", params: { message: reel.first_comment } });
      f.comment = true; done.push("comment");
    }
    if (reel.story_url && f.story !== "done") {
      if (!f.story) {
        f.story = (await ig(token, `/${env.IG_USER_ID}/media`, { method: "POST", params: { media_type: "STORIES", image_url: reel.story_url } })).id;
      }
      const { status_code } = await ig(token, `/${f.story}`, { params: { fields: "status_code" } });
      if (status_code === "FINISHED") {
        await ig(token, `/${env.IG_USER_ID}/media_publish`, { method: "POST", params: { creation_id: f.story } });
        f.story = "done"; done.push("story");
      } else if (status_code === "ERROR" || status_code === "EXPIRED") {
        f.story = null; throw new Error(`story container ${status_code}`);
      }
    }
  } catch (err) {
    f.tries += 1;
    if (f.tries >= 6 || now - f.at > 2 * 3600_000) {
      await env.STATE.put("reel_followup", "");
      throw new Error(`Day ${f.day} follow-ups given up: ${err.message}`);
    }
    await env.STATE.put("reel_followup", JSON.stringify(f));
    throw new Error(`Day ${f.day} follow-up: ${err.message}`);
  }
  const finished = f.comment && (!reel.story_url || f.story === "done");
  await env.STATE.put("reel_followup", finished ? "" : JSON.stringify(f));
  if (done.length) console.log(`Day ${f.day} follow-ups: ${done.join(", ")}`);
  return finished ? "done" : "waiting";
}

export async function run(env, now = Date.now(), rules = DATA.rules, reels = DATA.reels) {
  const dry = String(env.DRY_RUN).toLowerCase() === "true";
  const errors = [];
  let handled = 0;
  let token = await getToken(env);
  if (!token) throw new Error("no token: set the IG_TOKEN secret");
  if (!env.IG_USER_ID) throw new Error("IG_USER_ID is not set");

  try { token = await maybeRefreshToken(env, token, now); }
  catch (err) { errors.push(err.message); }

  try { await finishPendingReel(env, now, token); }
  catch (err) { errors.push(err.message); }

  if (!dry) {
    try { await reelFollowups(env, now, token, reels); }
    catch (err) { errors.push(err.message); }
  }

  const me = await ownUsername(env, token);
  const media = await listAll(token, `/${env.IG_USER_ID}/media`,
    { fields: "id,timestamp,permalink", limit: "25" },
    (m) => now - ts(m.timestamp) > MEDIA_MAX_AGE, 4);

  outer:
  for (const m of media) {
    let comments;
    try {
      comments = await listAll(token, `/${m.id}/comments`,
        { fields: "id,text,timestamp,from,username", limit: "50" });
    } catch (err) { errors.push(err.message); continue; }

    for (const c of comments) {
      if (handled >= MAX_SENDS) break outer;
      const fromId = c.from?.id, user = (c.from?.username || c.username || "").toLowerCase();
      if (fromId === String(env.IG_USER_ID) || (me && user === me)) continue; // our own comment
      if (now - ts(c.timestamp) > COMMENT_MAX_AGE) continue;                 // too old to DM
      if (m.rules === undefined) m.rules = await reelRulesFor(env, m.id, reels) || rulesFor(rules, m.id);
      const rule = matchRule(c.text, m.rules);
      if (!rule) continue;
      if (await env.STATE.get(`c:${c.id}`)) continue;                        // already handled

      if (dry) {
        console.log(`[DRY_RUN] would DM @${user || "?"} (comment ${c.id}, ${rule.keyword}): ${JSON.stringify(rule.dm)}`);
        console.log(`[DRY_RUN] would reply publicly: ${JSON.stringify(rule.public_reply)}`);
        handled++;
        continue;
      }

      // Mark first, so a crash between here and the send can never cause a second DM.
      await env.STATE.put(`c:${c.id}`, String(now), { expirationTtl: DEDUPE_TTL_S });
      handled++;
      try {
        await ig(token, `/${env.IG_USER_ID}/messages`, {
          method: "POST",
          json: { recipient: { comment_id: c.id }, message: { text: rule.dm } },
        });
        if (rule.public_reply) {
          await ig(token, `/${c.id}/replies`, { method: "POST", params: { message: rule.public_reply } });
        }
        console.log(`sent ${rule.keyword} to @${user || "?"} (comment ${c.id})`);
      } catch (err) {
        errors.push(`comment ${c.id}: ${err.message}`);
        await env.STATE.put(`err:${c.id}`, err.message, { expirationTtl: DEDUPE_TTL_S });
      }
    }
  }
  return { handled, errors, dry };
}

async function saveStatus(env, now, result, fatal) {
  const last_error = fatal || result?.errors?.at(-1) || null;
  const status = { last_run: new Date(now).toISOString(), handled_last_run: result?.handled ?? 0, last_error };
  await env.STATE.put("status", JSON.stringify(status));
  if (last_error) console.error(last_error);
}

// Optional, once a day: a tiny query so a free Supabase project (the email sign-ups) never pauses for inactivity.
// Only runs when SUPABASE_URL and SUPABASE_KEY are set.
// It calls signup_verify with a hash that matches nothing, so it reads nothing and changes nothing.
export async function pingSupabase(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_KEY) return "skipped";
  try {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/signup_verify`, {
      method: "POST",
      headers: { apikey: env.SUPABASE_KEY, Authorization: `Bearer ${env.SUPABASE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token_hash: "keep-alive" }),
    });
    console.log(`supabase ping ${res.status}`);
    return res.status;
  } catch (err) {
    console.log(`supabase ping failed: ${err.message}`);
    return "failed";
  }
}

export default {
  async scheduled(event, env, ctx) {
    const now = event?.scheduledTime || Date.now();
    let reelError = null;
    if (event?.cron === REEL_CRON) {
      try { console.log(await startDailyReel(env, now)); }
      catch (err) { reelError = `daily reel: ${err.message}`; }
      ctx?.waitUntil?.(pingSupabase(env));
    }
    try {
      const result = await run(env, now);
      if (reelError) result.errors.push(reelError);
      await saveStatus(env, now, result, null);
    } catch (err) {
      await saveStatus(env, now, null, err.message);
    }
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      const s = JSON.parse((await env.STATE.get("status")) || "{}");
      const body = {
        ok: Boolean(s.last_run) && !s.last_error,
        last_run: s.last_run ?? null,
        handled_last_run: s.handled_last_run ?? 0,
        last_error: s.last_error ?? null,
        reels: {
          start: env.REELS_START || null,
          next: Number(await env.STATE.get("reel_next")) || 0,
          queued: DATA.reels.length,
          processing: Boolean(await env.STATE.get("reel_pending")),
          last: JSON.parse((await env.STATE.get("reel_last")) || "null"),
        },
      };
      return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
    }
    return new Response("Not found", { status: 404 });
  },
};
