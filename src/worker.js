import { ensureInit } from "./schema.js";
import { authConfigured, checkCredentials, makeSession, readSession, sessionCookie, clearCookie } from "./auth.js";
import { notifyOrder } from "./email.js";
import { handleAdmin } from "./admin.js";
import { json, clip } from "./util.js";


async function rateLimited(db, key, max, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  const r = await db.prepare("SELECT COUNT(*) AS n FROM rate_limit WHERE key = ?1 AND ts > ?2").bind(key, now - windowSec).first();
  if (r.n >= max) return true;
  await db.batch([
    db.prepare("INSERT INTO rate_limit (key, ts) VALUES (?1, ?2)").bind(key, now),
    db.prepare("DELETE FROM rate_limit WHERE ts < ?1").bind(now - 86400)
  ]);
  return false;
}

/* ---------- Stock + prix publics (lus par la boutique) ---------- */
async function publicStock(env) {
  const [prods, vars] = await Promise.all([
    env.DB.prepare("SELECT id, price, active FROM products WHERE sort >= 0").all(),
    env.DB.prepare("SELECT product_id, size, stock FROM variants").all()
  ]);
  const active = {}, prices = {}, stock = {};
  prods.results.forEach((p) => { active[p.id] = !!p.active; prices[p.id] = p.price; stock[p.id] = {}; });
  vars.results.forEach((v) => { if (stock[v.product_id]) stock[v.product_id][v.size] = active[v.product_id] ? v.stock : 0; });
  return { ok: true, stock, prices };
}

/* ---------- Nouvelle commande ---------- */
async function createOrder(request, env, ctx) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  if (await rateLimited(env.DB, "order:" + ip, 8, 600)) return json({ ok: false, error: "rate" }, 429);

  let raw = await request.text();
  if (raw.length > 20000) return json({ ok: false, error: "invalid", message: "Commande trop grosse." }, 400);
  let b; try { b = JSON.parse(raw); } catch (e) { return json({ ok: false, error: "invalid" }, 400); }

  const c = b.customer || {};
  const name = clip(c.name, 80), phone = clip(c.phone, 30).replace(/[^\d+ ()-]/g, ""), email = clip(c.email, 120);
  const mode = c.mode === "retrait" ? "retrait" : "livraison";
  const city = clip(c.city, 120), address = clip(c.address, 200), note = clip(c.note, 500), payer = clip(b.payer, 80);
  const bad = (m) => json({ ok: false, error: "invalid", message: m }, 400);
  if (name.length < 3) return bad("Nom invalide.");
  if (phone.replace(/\D/g, "").length < 9) return bad("Numéro invalide.");
  if (email && !/^\S+@\S+\.\S+$/.test(email)) return bad("Email invalide.");
  if (mode === "livraison" && (city.length < 2 || address.length < 4)) return bad("Adresse de livraison incomplète.");
  if (payer.length < 2) return bad("Nom ou numéro Wave manquant.");

  // lignes : fusion des doublons, quantités bornées
  const map = new Map();
  for (const it of Array.isArray(b.items) ? b.items.slice(0, 30) : []) {
    const qty = Math.floor(Number(it.qty));
    if (!it || !it.id || !it.size || !(qty >= 1 && qty <= 20)) return bad("Panier invalide.");
    const k = it.id + "\u0000" + it.size;
    map.set(k, { id: String(it.id), size: String(it.size), qty: Math.min(20, (map.get(k)?.qty || 0) + qty) });
  }
  if (!map.size) return bad("Panier vide.");
  const lines = [...map.values()];

  // prix et stock lus côté serveur (jamais ceux du navigateur)
  const rows = await env.DB.batch(lines.map((l) => env.DB.prepare(
    "SELECT p.id, p.name, p.price, p.active, v.stock FROM products p JOIN variants v ON v.product_id = p.id WHERE p.id = ?1 AND v.size = ?2 AND p.sort >= 0").bind(l.id, l.size)));
  const items = [], short = [];
  for (let i = 0; i < lines.length; i++) {
    const r = rows[i].results[0];
    if (!r || !r.active) return bad("Un article de ton panier n'est plus disponible.");
    if (r.stock < lines[i].qty) short.push({ id: r.id, size: lines[i].size, available: r.stock });
    items.push({ product_id: r.id, name: r.name, size: lines[i].size, qty: lines[i].qty, price: r.price });
  }
  if (short.length) return json({ ok: false, error: "stock", short }, 409);

  const shipping = Math.max(0, Number(env.SHIPPING_FEE) || 0);
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
  const total = subtotal + shipping;
  const fee = Math.ceil(total * WAVE_FEE_PCT / 100); // frais Wave payés par le client
  const toPay = total + fee;
  const receipt = String(b.receipt || "");
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(receipt) || receipt.length > 700000) return bad("Ajoute la capture de ton reçu Wave (image).");
  const clientTotal = Number.isFinite(Number(b.total)) ? Math.round(Number(b.total)) : null;
  const flags = clientTotal !== null && clientTotal !== toPay ? `TOTAL DIFFÉRENT : le client a vu ${clientTotal} FCFA, le site calcule ${toPay} FCFA` : "";
  const id = /^AFW-[A-Z0-9]{5,12}$/.test(String(b.id)) ? String(b.id) : "AFW-" + crypto.randomUUID().replace(/-/g, "").slice(0, 7).toUpperCase();
  const now = new Date().toISOString();

  const st = [
    env.DB.prepare(`INSERT INTO orders (id, created_at, updated_at, status, customer_name, phone, email, mode, city, address, note, payer, method, subtotal, shipping, total, client_total, flags, fee)
      VALUES (?1, ?2, ?2, 'À vérifier', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'Wave', ?11, ?12, ?13, ?14, ?15, ?16)`)
      .bind(id, now, name, phone, email, mode, city, address, note, payer, subtotal, shipping, total, clientTotal, flags, fee),
    env.DB.prepare("INSERT INTO receipts (order_id, data) VALUES (?1, ?2)").bind(id, receipt)
  ];
  items.forEach((i) => {
    st.push(env.DB.prepare("INSERT INTO order_items (order_id, product_id, name, size, qty, price) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(id, i.product_id, i.name, i.size, i.qty, i.price));
    st.push(env.DB.prepare("UPDATE variants SET stock = stock - ?3 WHERE product_id = ?1 AND size = ?2").bind(i.product_id, i.size, i.qty));
    st.push(env.DB.prepare("INSERT INTO stock_log (ts, product_id, size, delta, reason, order_id, actor) VALUES (?1, ?2, ?3, ?4, 'Commande', ?5, 'client')").bind(now, i.product_id, i.size, -i.qty, id));
  });

  try {
    await env.DB.batch(st); // tout ou rien : si un stock devient négatif (CHECK), rien n'est enregistré
  } catch (e) {
    const m = String((e && e.message) || e);
    if (/UNIQUE|PRIMARY KEY/i.test(m)) return json({ ok: true, id, duplicate: true });
    if (/CHECK/i.test(m)) return json({ ok: false, error: "stock", short: [] }, 409);
    console.log("Commande refusée :", m);
    return json({ ok: false, error: "server" }, 500);
  }

  const order = { id, total, fee, toPay, customer_name: name, phone, email, mode, city, address, note, payer, flags };
  ctx.waitUntil(notifyOrder(env, order, items));
  return json({ ok: true, id, total: toPay });
}

/* ---------- Connexion admin ---------- */
async function login(request, env) {
  if (!authConfigured(env)) return json({ ok: false, error: "config", message: "Identifiants non configurés sur Cloudflare." }, 500);
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const key = "login:" + ip;
  const now = Math.floor(Date.now() / 1000);
  const fails = await env.DB.prepare("SELECT COUNT(*) AS n FROM rate_limit WHERE key = ?1 AND ts > ?2").bind(key, now - 900).first();
  if (fails.n >= 5) return json({ ok: false, error: "locked", message: "Trop d'essais. Réessaie dans 15 minutes." }, 429);
  let b = {}; try { b = await request.json(); } catch (e) {}
  const ok = await checkCredentials(env, String(b.user || "").slice(0, 100), String(b.password || "").slice(0, 200));
  if (!ok) {
    await env.DB.prepare("INSERT INTO rate_limit (key, ts) VALUES (?1, ?2)").bind(key, now).run();
    await new Promise((r) => setTimeout(r, 600));
    return json({ ok: false, error: "bad", message: "Nom d'utilisateur ou mot de passe incorrect." }, 401);
  }
  await env.DB.prepare("DELETE FROM rate_limit WHERE key = ?1").bind(key).run();
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(await makeSession(env, env.ADMIN_USER)) });
}

const WAVE_FEE_PCT = 1; // % de frais Wave ajoutés au montant à payer

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);

    try {
      await ensureInit(env, url.origin);

      if (path === "/api/stock" && request.method === "GET") return json(await publicStock(env));

      if (path === "/api/order" && request.method === "POST") {
        const o = request.headers.get("Origin");
        if (o && o !== url.origin) return json({ ok: false, error: "origin" }, 403);
        return await createOrder(request, env, ctx);
      }

      if (path.startsWith("/api/admin/")) {
        // protection contre les requêtes venant d'un autre site
        if (request.method !== "GET") {
          const o = request.headers.get("Origin");
          if ((o && o !== url.origin) || request.headers.get("X-Requested-With") !== "afw") return json({ ok: false, error: "origin" }, 403);
        }
        if (path === "/api/admin/login" && request.method === "POST") return await login(request, env);
        if (path === "/api/admin/logout" && request.method === "POST") return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
        const session = await readSession(env, request);
        if (!session) return json({ ok: false, error: "auth" }, 401);
        if (path === "/api/admin/me") return json({ ok: true, user: session.u });
        return await handleAdmin(request, env, url, session);
      }
      return json({ ok: false, error: "not_found" }, 404);
    } catch (e) {
      console.log("Erreur serveur :", e && (e.stack || e.message || e));
      return json({ ok: false, error: "server" }, 500);
    }
  }
};
