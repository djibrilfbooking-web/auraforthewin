/* Base de données (Cloudflare D1) : tables créées automatiquement au premier appel. */

export const STATUSES = ["À vérifier", "Payée", "Expédiée", "Livrée", "Annulée"];
export const REVENUE_STATUSES = ["Payée", "Expédiée", "Livrée"];
export const INITIAL_STOCK = 10;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT,
    price INTEGER NOT NULL CHECK (price >= 0),
    active INTEGER NOT NULL DEFAULT 1,
    sort INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS variants (
    product_id TEXT NOT NULL, size TEXT NOT NULL,
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    PRIMARY KEY (product_id, size))`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'À vérifier', paid_at TEXT,
    customer_name TEXT, phone TEXT, email TEXT, mode TEXT, city TEXT, address TEXT, note TEXT,
    payer TEXT, method TEXT DEFAULT 'Wave',
    subtotal INTEGER NOT NULL, shipping INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL,
    client_total INTEGER, flags TEXT DEFAULT '', admin_note TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, product_id TEXT NOT NULL,
    name TEXT NOT NULL, size TEXT NOT NULL, qty INTEGER NOT NULL, price INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS receipts (order_id TEXT PRIMARY KEY, data TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_items_order ON order_items (order_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_created ON orders (created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status)`,
  `CREATE TABLE IF NOT EXISTS stock_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, product_id TEXT, size TEXT,
    delta INTEGER NOT NULL, reason TEXT, order_id TEXT, actor TEXT)`,
  `CREATE TABLE IF NOT EXISTS rate_limit (key TEXT NOT NULL, ts INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_rl ON rate_limit (key, ts)`
];

let initPromise = null;

/* Crée les tables puis synchronise le catalogue (public/js/products.js) : nouveaux articles et
   nouvelles tailles ajoutés avec un stock de départ ; articles retirés du catalogue archivés.
   Les prix, stocks et activations modifiés dans l'admin ne sont jamais écrasés. */
export function ensureInit(env, origin) {
  if (!initPromise) {
    initPromise = (async () => {
      await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
      try { await env.DB.prepare("ALTER TABLE orders ADD COLUMN fee INTEGER NOT NULL DEFAULT 0").run(); } catch (e) { /* colonne déjà présente */ }
      const res = await env.ASSETS.fetch(new Request(origin + "/js/products.js"));
      const text = await res.text();
      const catalog = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
      const st = [];
      catalog.forEach((p, i) => {
        st.push(env.DB.prepare("INSERT OR IGNORE INTO products (id, name, category, price, active, sort) VALUES (?1, ?2, ?3, ?4, 1, ?5)")
          .bind(p.id, p.name, p.category, p.price, i));
        st.push(env.DB.prepare("UPDATE products SET name = ?2, category = ?3, sort = ?4 WHERE id = ?1").bind(p.id, p.name, p.category, i));
        p.sizes.forEach((sz) => st.push(env.DB.prepare("INSERT OR IGNORE INTO variants (product_id, size, stock) VALUES (?1, ?2, ?3)").bind(p.id, sz, INITIAL_STOCK)));
      });
      const ids = catalog.map((p) => p.id);
      st.push(env.DB.prepare(`UPDATE products SET sort = -1, active = 0 WHERE id NOT IN (${ids.map(() => "?").join(",")})`).bind(...ids));
      await env.DB.batch(st);
    })().catch((e) => { initPromise = null; throw e; });
  }
  return initPromise;
}
