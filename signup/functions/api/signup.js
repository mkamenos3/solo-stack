// POST /api/signup  (form: name, email, consent, kit, website = honeypot)
// Stores the person as unverified in Supabase and emails them a confirm link (via Resend). Never reveals the download.
import { KITS, site, randomToken, sha256, rpc, go, esc } from "../../lib.js";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function onRequestPost({ request, env }) {
  const f = await request.formData();
  const kit = String(f.get("kit") || "");
  const name = String(f.get("name") || "").trim().slice(0, 80);
  const email = String(f.get("email") || "").trim().toLowerCase();
  const back = KITS[kit] ? `/${kit}` : "/";
  if (f.get("website")) return go(`/check-email?kit=${encodeURIComponent(kit)}`);   // bots fill the hidden field
  if (!KITS[kit] || !name || !EMAIL_RE.test(email) || email.length > 254 || f.get("consent") !== "on") {
    return go(`${back}?error=1`);
  }

  const token = randomToken();
  const state = await rpc(env, "signup_start", {
    p_name: name, p_email: email, p_kit: kit, p_consent: true, p_token_hash: await sha256(token),
  });
  if (state === "wait") return go(`/check-email?kit=${encodeURIComponent(kit)}`);

  const k = KITS[kit];
  const SITE = site(env), FROM = env.EMAIL_FROM, BRAND = esc(env.BRAND_NAME || "");
  const link = `${SITE}/api/verify?t=${token}`;
  const first = esc(name.split(/\s+/)[0]);
  const html = `<!doctype html><html><body style="margin:0;background:#F4F1EA;font-family:Arial,Helvetica,sans-serif;color:#141414">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
  <p style="font:700 12px/1 monospace;letter-spacing:.08em;text-transform:uppercase;margin:0 0 18px">${BRAND}</p>
  <h1 style="font-size:26px;line-height:1.15;margin:0 0 14px">Hi ${first}, confirm your email to get the ${esc(k.name)}</h1>
  <p style="font-size:16px;line-height:1.5;margin:0 0 24px">One tap and the download opens.</p>
  <a href="${link}" style="display:inline-block;background:#FF7A45;color:#141414;border:3px solid #141414;padding:14px 22px;font-weight:700;font-size:16px;text-decoration:none">Confirm and download →</a>
  <p style="font-size:13px;line-height:1.5;color:#6B675E;margin:28px 0 0">If the button doesn't work, open this link:<br><a href="${link}" style="color:#141414;word-break:break-all">${link}</a></p>
  <p style="font-size:13px;line-height:1.5;color:#6B675E;margin:18px 0 0">You asked for this on ${SITE.replace("https://", "")}. If it wasn't you, ignore this email and nothing happens.</p>
</div></body></html>`;
  const text = `Hi ${name.split(/\s+/)[0]},\n\nConfirm your email to get the ${k.name}:\n${link}\n\nIf it wasn't you, ignore this email.\n\n${env.BRAND_NAME || ""}`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [email], subject: `Confirm your email to get the ${k.name}`, html, text }),
  });
  if (!res.ok) {
    console.log("resend failed", res.status, (await res.text()).slice(0, 200));
    return go(`${back}?error=2`);
  }
  return go(`/check-email?kit=${encodeURIComponent(kit)}`);
}
