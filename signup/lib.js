// Shared helpers for the sign-up functions in functions/api/ (kept outside functions/ so it is not a route).
import KITS from "./kits.generated.json";

export { KITS };

// Set these as Cloudflare Pages environment variables (Settings -> Environment variables):
//   SITE_URL   https://your-site.example   (no trailing slash)
//   EMAIL_FROM "Your Brand <hello@your-domain.example>"  (a sender on a domain verified in Resend)
//   BRAND_NAME Your Brand
// Secrets: RESEND_API_KEY, SUPABASE_URL, SUPABASE_KEY (the publishable/anon key; see schema.sql).
export const site = (env) => String(env.SITE_URL || "").replace(/\/$/, "");

export function randomToken() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// Call a Supabase SQL function with the public key. The table itself is closed to this key;
// only signup_start and signup_verify are allowed.
export async function rpc(env, fn, args) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_KEY, Authorization: `Bearer ${env.SUPABASE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`supabase ${fn} ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

export const go = (path) => new Response(null, { status: 303, headers: { Location: path } });

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
