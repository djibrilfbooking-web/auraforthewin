import { STATUSES, REVENUE_STATUSES } from "./schema.js";
import { json, clip } from "./util.js";

const REV = "(" + REVENUE_STATUSES.map((s) => `'${s}'`).join(",") + ")";
const int = (v) => { const n = Number(v); return Number.isInteger(n) ? n : NaN; };

/* ---------- Tableau de bord ---------- */
async function dashboard(env, url) {
  const r = url.searchParams.get("range") || "30";
  const days = r === "all" ? 365 : Math.min(365, Math.max(7, int(r) || 30));
  const iso = (d) => d.toISOString().slice(0, 10);
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const from = (n) => { const d = new Date(today); d.setUTCDate(d.getUTCDate() - n); return iso(d); };
  const startRange = r === "all" ? "0000" : from(days - 1);

  const sumSince = (since) => env.DB.prepare(`SELECT COALESCE(SUM(total),0) AS rev, COUNT(*) AS n FROM orders WHERE status IN ${REV} AND created_at >= ?1`).bind(since);
  const [dToday, d7, d30, dAll, pending, statuses, series, top, low, stockStats, recent, inRange] = await env.DB.batch([
    sumSince(iso(today)), sumSince(from(6)), sumSince(from(29)), sumSince("0000"),
    env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM orders WHERE status = 'À vérifier'"),
    env.DB.prepare("SELECT status, COUNT(*) AS n FROM orders GROUP BY status"),
    env.DB.prepare(`SELECT substr(created_at,1,10) AS d, COUNT(*) AS n, COALESCE(SUM(CASE WHEN status IN ${REV} THEN total ELSE 0 END),0) AS rev
      FROM orders WHERE created_at >= ?1 AND status != 'Annulée' GROUP BY d`).bind(from(days - 1)),
    env.DB.prepare(`SELECT oi.product_id AS id, oi.name, SUM(oi.qty) AS qty, SUM(oi.qty*oi.price) AS rev FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.status IN ${REV} AND o.created_at >= ?1 GROUP BY oi.product_id, oi.name ORDER BY qty DESC, rev DESC LIMIT 8`).bind(startRange),
    env.DB.prepare(`SELECT p.id, p.name, v.size, v.stock FROM variants v JOIN products p ON p.id = v.product_id
      WHERE p.sort >= 0 AND p.active = 1 AND v.stock <= 3 ORDER BY v.stock, p.sort`),
    env.DB.prepare(`SELECT COALESCE(SUM(v.stock),0) AS units, COALESCE(SUM(v.stock*p.price),0) AS value FROM variants v JOIN products p ON p.id = v.product_id WHERE p.sort >= 0 AND p.active = 1`),
    env.DB.prepare("SELECT id, created_at, status, customer_name, total FROM orders ORDER BY created_at DESC LIMIT 6"),
    env.DB.prepare(`SELECT COALESCE(SUM(total),0) AS rev, COUNT(*) AS n, COALESCE(SUM((SELECT SUM(qty) FROM order_items WHERE order_id = orders.id)),0) AS units
      FROM orders WHERE status IN ${REV} AND created_at >= ?1`).bind(startRange)
  ]);

  const byDay = new Map(series.results.map((x) => [x.d, x]));
  const filled = [];
  for (let i = days - 1; i >= 0; i--) { const d = from(i); const x = byDay.get(d); filled.push({ d, n: x ? x.n : 0, rev: x ? x.rev : 0 }); }
  const rg = inRange.results[0];
  return json({
    ok: true, range: r === "all" ? "all" : days,
    kpi: {
      today: dToday.results[0], week: d7.results[0], month: d30.results[0], all: dAll.results[0],
      pending: pending.results[0],
      avgBasket: rg.n ? Math.round(rg.rev / rg.n) : 0, rangeRevenue: rg.rev, rangeOrders: rg.n, rangeUnits: rg.units
    },
    statuses: Object.fromEntries(statuses.results.map((s) => [s.status, s.n])),
    series: filled, top: top.results, lowStock: low.results, stockStats: stockStats.results[0], recent: recent.results
  });
}

/* ---------- Commandes ---------- */
function orderFilter(url) {
  const where = [], binds = [];
  const status = url.searchParams.get("status");
  if (status && status !== "all" && STATUSES.includes(status)) { binds.push(status); where.push(`status = ?${binds.length}`); }
  const q = clip(url.searchParams.get("q"), 60).replace(/[%_\\]/g, "\\$&");
  if (q) { binds.push(`%${q}%`); const n = binds.length; where.push(`(id LIKE ?${n} ESCAPE '\\' OR customer_name LIKE ?${n} ESCAPE '\\' OR phone LIKE ?${n} ESCAPE '\\' OR payer LIKE ?${n} ESCAPE '\\')`); }
  return { sql: where.length ? "WHERE " + where.join(" AND ") : "", binds };
}

async function listOrders(env, url) {
  const f = orderFilter(url);
  const limit = Math.min(500, Math.max(1, int(url.searchParams.get("limit")) || 200));
  const [orders, items] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM orders ${f.sql} ORDER BY created_at DESC LIMIT ${limit}`).bind(...f.binds),
    env.DB.prepare(`SELECT order_id, product_id, name, size, qty, price FROM order_items WHERE order_id IN (SELECT id FROM orders ${f.sql} ORDER BY created_at DESC LIMIT ${limit}) ORDER BY id`).bind(...f.binds)
  ]);
  const by = {};
  items.results.forEach((i) => (by[i.order_id] = by[i.order_id] || []).push(i));
  const rcp = await env.DB.prepare(`SELECT order_id FROM receipts WHERE order_id IN (SELECT id FROM orders ${f.sql} ORDER BY created_at DESC LIMIT ${limit})`).bind(...f.binds).all();
  const has = new Set(rcp.results.map((r) => r.order_id));
  return json({ ok: true, orders: orders.results.map((o) => ({ ...o, has_receipt: has.has(o.id), items: by[o.id] || [] })) });
}

async function getReceipt(env, id) {
  const r = await env.DB.prepare("SELECT data FROM receipts WHERE order_id = ?1").bind(id).first();
  const mm = r && /^data:(image\/[a-z]+);base64,(.+)$/.exec(r.data);
  if (!mm) return new Response("Aucun reçu", { status: 404 });
  const bin = Uint8Array.from(atob(mm[2]), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { "Content-Type": mm[1], "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

async function setStatus(env, id, to, session) {
  if (!STATUSES.includes(to)) return json({ ok: false, error: "invalid", message: "Statut inconnu." }, 400);
  const order = await env.DB.prepare("SELECT status, paid_at FROM orders WHERE id = ?1").bind(id).first();
  if (!order) return json({ ok: false, error: "not_found" }, 404);
  if (order.status === to) return json({ ok: true, unchanged: true });
  const items = (await env.DB.prepare("SELECT product_id, size, qty FROM order_items WHERE order_id = ?1").bind(id).all()).results;
  const now = new Date().toISOString();
  const paidAt = order.paid_at || (REVENUE_STATUSES.includes(to) ? now : null);
  const st = [env.DB.prepare("UPDATE orders SET status = ?2, updated_at = ?3, paid_at = ?4 WHERE id = ?1").bind(id, to, now, paidAt)];
  const cancelling = to === "Annulée" && order.status !== "Annulée";
  const reviving = order.status === "Annulée" && to !== "Annulée";
  if (cancelling || reviving) {
    const sign = cancelling ? 1 : -1;
    items.forEach((i) => {
      st.push(env.DB.prepare("UPDATE variants SET stock = stock + ?3 WHERE product_id = ?1 AND size = ?2").bind(i.product_id, i.size, sign * i.qty));
      st.push(env.DB.prepare("INSERT INTO stock_log (ts, product_id, size, delta, reason, order_id, actor) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
        .bind(now, i.product_id, i.size, sign * i.qty, cancelling ? "Commande annulée (stock remis)" : "Commande réactivée", id, session.u));
    });
  }
  try { await env.DB.batch(st); } catch (e) {
    if (/CHECK/i.test(String(e.message))) return json({ ok: false, error: "stock", message: "Stock insuffisant pour réactiver cette commande." }, 409);
    throw e;
  }
  return json({ ok: true });
}

/* ---------- Stock et prix ---------- */
async function listStock(env) {
  const [prods, vars] = await env.DB.batch([
    env.DB.prepare("SELECT id, name, category, price, active FROM products WHERE sort >= 0 ORDER BY sort"),
    env.DB.prepare("SELECT v.product_id, v.size, v.stock, COALESCE((SELECT SUM(oi.qty) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = v.product_id AND oi.size = v.size AND o.status != 'Annulée'),0) AS sold FROM variants v")
  ]);
  const by = {};
  vars.results.forEach((v) => (by[v.product_id] = by[v.product_id] || []).push({ size: v.size, stock: v.stock, sold: v.sold }));
  return json({ ok: true, products: prods.results.map((p) => ({ ...p, active: !!p.active, variants: by[p.id] || [] })) });
}

async function adjustStock(env, b, session) {
  const id = clip(b.product_id, 80), size = clip(b.size, 40);
  const v = await env.DB.prepare("SELECT stock FROM variants WHERE product_id = ?1 AND size = ?2").bind(id, size).first();
  if (!v) return json({ ok: false, error: "not_found" }, 404);
  let delta;
  if (b.set !== undefined) { const n = int(b.set); if (!(n >= 0 && n <= 100000)) return json({ ok: false, error: "invalid", message: "Quantité invalide." }, 400); delta = n - v.stock; }
  else { delta = int(b.delta); if (!Number.isFinite(delta) || Math.abs(delta) > 100000) return json({ ok: false, error: "invalid" }, 400); }
  if (delta === 0) return json({ ok: true, stock: v.stock });
  try {
    await env.DB.batch([
      env.DB.prepare("UPDATE variants SET stock = stock + ?3 WHERE product_id = ?1 AND size = ?2").bind(id, size, delta),
      env.DB.prepare("INSERT INTO stock_log (ts, product_id, size, delta, reason, actor) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
        .bind(new Date().toISOString(), id, size, delta, clip(b.reason, 80) || "Ajustement admin", session.u)
    ]);
  } catch (e) {
    if (/CHECK/i.test(String(e.message))) return json({ ok: false, error: "invalid", message: "Le stock ne peut pas être négatif." }, 400);
    throw e;
  }
  const now = await env.DB.prepare("SELECT stock FROM variants WHERE product_id = ?1 AND size = ?2").bind(id, size).first();
  return json({ ok: true, stock: now.stock });
}

async function updateProduct(env, b) {
  const id = clip(b.id, 80);
  const p = await env.DB.prepare("SELECT id FROM products WHERE id = ?1 AND sort >= 0").bind(id).first();
  if (!p) return json({ ok: false, error: "not_found" }, 404);
  if (b.price !== undefined) {
    const n = int(b.price);
    if (!(n >= 0 && n <= 10000000)) return json({ ok: false, error: "invalid", message: "Prix invalide." }, 400);
    await env.DB.prepare("UPDATE products SET price = ?2 WHERE id = ?1").bind(id, n).run();
  }
  if (b.active !== undefined) await env.DB.prepare("UPDATE products SET active = ?2 WHERE id = ?1").bind(id, b.active ? 1 : 0).run();
  return json({ ok: true });
}

async function stockLog(env, url) {
  const limit = Math.min(300, Math.max(1, int(url.searchParams.get("limit")) || 100));
  const r = await env.DB.prepare(`SELECT l.ts, l.product_id, COALESCE(p.name, l.product_id) AS name, l.size, l.delta, l.reason, l.order_id, l.actor
    FROM stock_log l LEFT JOIN products p ON p.id = l.product_id ORDER BY l.id DESC LIMIT ${limit}`).all();
  return json({ ok: true, log: r.results });
}

/* ---------- Export CSV (Excel) ---------- */
const csvCell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
async function exportCsv(env, url) {
  const f = orderFilter(url);
  const [orders, items] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM orders ${f.sql} ORDER BY created_at DESC`).bind(...f.binds),
    env.DB.prepare(`SELECT order_id, name, size, qty FROM order_items ORDER BY id`)
  ]);
  const by = {};
  items.results.forEach((i) => (by[i.order_id] = by[i.order_id] || []).push(`${i.name} ${i.size} x${i.qty}`));
  const head = ["Commande", "Date", "Statut", "Nom", "Téléphone", "Email", "Mode", "Ville", "Adresse", "Articles", "Sous-total", "Livraison", "Total", "Wave", "Note client", "Alertes", "Note admin"];
  const rows = orders.results.map((o) => [o.id, o.created_at.replace("T", " ").slice(0, 19), o.status, o.customer_name, o.phone, o.email, o.mode, o.city, o.address, (by[o.id] || []).join(" ; "), o.subtotal, o.shipping, o.total, o.payer, o.note, o.flags, o.admin_note]);
  const body = "\ufeff" + [head, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n");
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="commandes-auraforthewin-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" } });
}

export async function handleAdmin(request, env, url, session) {
  const path = url.pathname.replace("/api/admin", "");
  const m = request.method;
  const rc = path.match(/^\/orders\/(AFW-[A-Z0-9]+)\/receipt$/);
  if (rc && m === "GET") return getReceipt(env, rc[1]);
  let body = {};
  if (m === "POST") { try { body = await request.json(); } catch (e) {} }

  if (path === "/dashboard" && m === "GET") return dashboard(env, url);
  if (path === "/orders" && m === "GET") return listOrders(env, url);
  if (path === "/export.csv" && m === "GET") return exportCsv(env, url);
  const om = path.match(/^\/orders\/(AFW-[A-Z0-9]+)\/(status|note)$/);
  if (om && m === "POST") {
    if (om[2] === "status") return setStatus(env, om[1], String(body.status || ""), session);
    await env.DB.prepare("UPDATE orders SET admin_note = ?2, updated_at = ?3 WHERE id = ?1").bind(om[1], clip(body.note, 500), new Date().toISOString()).run();
    return json({ ok: true });
  }
  if (path === "/stock" && m === "GET") return listStock(env);
  if (path === "/stock" && m === "POST") return adjustStock(env, body, session);
  if (path === "/product" && m === "POST") return updateProduct(env, body);
  if (path === "/log" && m === "GET") return stockLog(env, url);
  return json({ ok: false, error: "not_found" }, 404);
}
