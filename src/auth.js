/* Connexion admin : nom d'utilisateur + mot de passe (secrets Cloudflare), cookie de session signé. */

const enc = new TextEncoder();
const SESSION_SECONDS = 8 * 3600;
export const COOKIE = "afw_admin";

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export const authConfigured = (env) => !!(env.ADMIN_USER && env.ADMIN_PASSWORD && env.SESSION_SECRET && env.SESSION_SECRET.length >= 16);

/* Comparaison à temps constant (on passe par un HMAC pour que la longueur ne fuite pas). */
export async function checkCredentials(env, user, pass) {
  const s = env.SESSION_SECRET;
  const [u1, u2, p1, p2] = await Promise.all([
    hmac(s, "u:" + user), hmac(s, "u:" + env.ADMIN_USER),
    hmac(s, "p:" + pass), hmac(s, "p:" + env.ADMIN_PASSWORD)
  ]);
  const okU = same(u1, u2), okP = same(p1, p2);
  return okU && okP;
}

export async function makeSession(env, user) {
  const payload = b64u(enc.encode(JSON.stringify({ u: user, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS })));
  const sig = b64u(await hmac(env.SESSION_SECRET, "s:" + payload));
  return `${payload}.${sig}`;
}

export async function readSession(env, request) {
  if (!authConfigured(env)) return null;
  const m = (request.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + COOKIE + "=([^;]+)"));
  if (!m) return null;
  const [payload, sig] = m[1].split(".");
  if (!payload || !sig) return null;
  try {
    const good = await hmac(env.SESSION_SECRET, "s:" + payload);
    if (!same(good, unb64u(sig))) return null;
    const data = JSON.parse(new TextDecoder().decode(unb64u(payload)));
    if (!data.exp || data.exp < Date.now() / 1000) return null;
    return data;
  } catch (e) { return null; }
}

export const sessionCookie = (token) => `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}`;
export const clearCookie = () => `${COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`;
