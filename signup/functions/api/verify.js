// GET /api/verify?t=<token>  (the link in the confirm email)
// Marks the sign-up as verified and sends the person to their kit's download page.
import { KITS, sha256, rpc, go } from "../../lib.js";

export async function onRequestGet({ request, env }) {
  const t = new URL(request.url).searchParams.get("t") || "";
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(t)) return go("/link-expired");
  const kit = await rpc(env, "signup_verify", { p_token_hash: await sha256(t) });
  if (!kit || !KITS[kit]) return go("/link-expired");
  return go(KITS[kit].download);
}
