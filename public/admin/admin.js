(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => new Intl.NumberFormat("fr-FR").format(Math.round(n || 0)).replace(/[\u202f\u00a0]/g, " ") + " FCFA";
  const STATUS = ["À vérifier", "Payée", "Expédiée", "Livrée", "Annulée"];
  const ST_CLASS = { "À vérifier": "st-av", "Payée": "st-pa", "Expédiée": "st-ex", "Livrée": "st-li", "Annulée": "st-an" };
  const IMG = {};
  (window.AFW_PRODUCTS || []).forEach((p) => (IMG[p.id] = "/" + p.images[0]));

  const app = $("#app");
  const S = { tab: "dash", range: "30", filter: "À vérifier", q: "", openOrder: null, orders: [], pending: null, user: "", poll: null };

  /* ---------- outils ---------- */
  let toastT;
  function toast(msg, bad) {
    const t = $("#toast"); t.textContent = msg; t.className = "on" + (bad ? " bad" : "");
    clearTimeout(toastT); toastT = setTimeout(() => (t.className = ""), 3200);
  }
  async function api(path, opts = {}) {
    const o = { credentials: "same-origin", cache: "no-store", headers: {}, ...opts };
    if (o.body && typeof o.body !== "string") { o.method = o.method || "POST"; o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(o.body); }
    if (o.method && o.method !== "GET") o.headers["X-Requested-With"] = "afw";
    const r = await fetch("/api/admin" + path, o);
    if (r.status === 401 && path !== "/login") { showLogin(); throw new Error("auth"); }
    const j = await r.json().catch(() => ({ ok: false }));
    if (!r.ok || j.ok === false) { const e = new Error(j.message || j.error || "Erreur"); e.data = j; throw e; }
    return j;
  }
  const fail = (e) => { if (e.message !== "auth") toast(e.message === "server" ? "Erreur du serveur, réessaie." : e.message, true); };
  const fmtDate = (iso) => { const d = new Date(iso); return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" }) + " " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); };
  const waLink = (phone) => { let d = String(phone).replace(/\D/g, ""); if (d.length === 9) d = "221" + d; return "https://wa.me/" + d; };

  function beep() {
    try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.setValueAtTime(.12, a.currentTime); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + .5); o.start(); o.stop(a.currentTime + .5); } catch (e) {}
  }

  /* ---------- connexion ---------- */
  function showLogin(msg) {
    clearInterval(S.poll); document.title = "AURAFORTHEWIN — Admin";
    app.innerHTML = `<div class="login"><form class="login__box" id="lf" autocomplete="on">
      <img src="../img/logo-white.svg" alt="">
      <h1><span class="wm" role="img" aria-label="AURAFORTHEWIN"></span></h1><p class="sub">Espace admin</p>
      <label for="u">Nom d'utilisateur</label><input id="u" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      <label for="p">Mot de passe</label><input id="p" name="password" type="password" autocomplete="current-password" required>
      <div class="err" id="le">${esc(msg || "")}</div>
      <button type="submit">Se connecter</button></form></div>`;
    $("#lf").addEventListener("submit", async (e) => {
      e.preventDefault(); const b = $("#lf button"); b.disabled = true; $("#le").textContent = "";
      try { await api("/login", { body: { user: $("#u").value.trim(), password: $("#p").value } }); await start(); }
      catch (er) { $("#le").textContent = er.message === "Failed to fetch" ? "Connexion impossible." : er.message; b.disabled = false; $("#p").value = ""; $("#p").focus(); }
    });
    $("#u").focus();
  }

  /* ---------- structure ---------- */
  function shell() {
    app.innerHTML = `<header class="top"><div class="top__in">
      <div class="top__brand"><img src="../img/logo-white.svg" alt=""><span class="wm" role="img" aria-label="AURAFORTHEWIN"></span></div><div class="top__sp"></div>
      <span class="top__user">${esc(S.user)}</span><button class="btn btn--ghost btn--sm" id="out">Déconnexion</button></div>
      <nav class="tabs" id="tabs">
        <button class="tab" data-tab="dash">Tableau de bord</button>
        <button class="tab" data-tab="orders">Commandes <b id="tabN" hidden></b></button>
        <button class="tab" data-tab="stock">Stock</button>
        <button class="tab" data-tab="log">Journal</button></nav></header><main id="main"></main>`;
    $("#out").addEventListener("click", async () => { try { await api("/logout", { method: "POST", body: {} }); } catch (e) {} showLogin(); });
    $("#tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) go(b.dataset.tab); });
  }
  function go(tab) {
    S.tab = tab;
    $$(".tab").forEach((t) => t.classList.toggle("on", t.dataset.tab === tab));
    ({ dash: viewDash, orders: viewOrders, stock: viewStock, log: viewLog })[tab]();
  }
  function setPending(n) {
    const b = $("#tabN"); if (!b) return;
    b.hidden = !n; b.textContent = n; b.classList.toggle("hot", n > 0);
    document.title = (n ? `(${n}) ` : "") + "AURAFORTHEWIN — Admin";
  }

  /* ---------- tableau de bord ---------- */
  async function viewDash() {
    const m = $("#main"); if (!$("#dashRoot")) m.innerHTML = `<div id="dashRoot"><p class="empty">Chargement…</p></div>`;
    let d; try { d = await api("/dashboard?range=" + S.range); } catch (e) { return fail(e); }
    if (S.tab !== "dash") return;
    setPending(d.kpi.pending.n); S.pending = d.kpi.pending.n;
    const k = d.kpi, st = d.statuses;
    const maxRev = Math.max(1, ...d.series.map((x) => x.rev));
    const W = 720, H = 220, pl = 6, pb = 24, bw = (W - pl) / d.series.length;
    const step = Math.ceil(d.series.length / 8);
    const bars = d.series.map((x, i) => {
      const h = Math.max(x.rev ? 3 : 0, (x.rev / maxRev) * (H - pb - 10)), xx = pl + i * bw;
      return `<rect class="bar" x="${(xx + bw * .12).toFixed(1)}" y="${(H - pb - h).toFixed(1)}" width="${(bw * .76).toFixed(1)}" height="${h.toFixed(1)}"><title>${esc(x.d)} — ${esc(money(x.rev))} · ${x.n} commande${x.n > 1 ? "s" : ""}</title></rect>` +
        (i % step === 0 ? `<text x="${(xx + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(x.d.slice(8) + "/" + x.d.slice(5, 7))}</text>` : "");
    }).join("");
    const topMax = Math.max(1, ...d.top.map((t) => t.qty));
    $("#dashRoot").innerHTML = `
      <div class="grid kpis">
        <div class="card kpi alert ${k.pending.n ? "" : "zero"}" id="goPending"><h3 style="color:inherit;opacity:.7">À valider</h3><div class="v">${k.pending.n}<small>commande${k.pending.n > 1 ? "s" : ""}</small></div><div class="s">${k.pending.n ? money(k.pending.total) + " en attente de vérification Wave" : "Rien à valider pour l'instant"}</div></div>
        <div class="card kpi"><h3>Aujourd'hui</h3><div class="v">${money(k.today.rev)}</div><div class="s">${k.today.n} commande${k.today.n > 1 ? "s" : ""} payée${k.today.n > 1 ? "s" : ""}</div></div>
        <div class="card kpi"><h3>7 derniers jours</h3><div class="v">${money(k.week.rev)}</div><div class="s">${k.week.n} commande${k.week.n > 1 ? "s" : ""}</div></div>
        <div class="card kpi"><h3>30 derniers jours</h3><div class="v">${money(k.month.rev)}</div><div class="s">${k.month.n} commande${k.month.n > 1 ? "s" : ""}</div></div>
        <div class="card kpi"><h3>Chiffre d'affaires total</h3><div class="v">${money(k.all.rev)}</div><div class="s">${k.all.n} commande${k.all.n > 1 ? "s" : ""} payée${k.all.n > 1 ? "s" : ""}</div></div>
      </div>
      <div class="grid two">
        <div class="card"><div class="range" id="range">${[["7", "7 jours"], ["30", "30 jours"], ["90", "90 jours"]].map(([v, l]) => `<button class="chip ${String(d.range) === v ? "on" : ""}" data-r="${v}">${l}</button>`).join("")}</div>
          <h3>Chiffre d'affaires par jour (commandes payées)</h3>
          <svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Chiffre d'affaires par jour"><line x1="0" x2="${W}" y1="${H - pb}" y2="${H - pb}"/>${bars}</svg>
          <div class="grid" style="grid-template-columns:repeat(3,1fr);margin-top:12px;font-size:14px">
            <div><h3>CA sur la période</h3><b>${money(k.rangeRevenue)}</b></div>
            <div><h3>Panier moyen</h3><b>${money(k.avgBasket)}</b></div>
            <div><h3>Pièces vendues</h3><b>${k.rangeUnits}</b></div></div></div>
        <div class="card"><h3>Commandes par statut</h3><ul class="list">${STATUS.map((s) => `<li><span class="badge ${ST_CLASS[s]}">${s}</span><b>${st[s] || 0}</b></li>`).join("")}</ul></div>
      </div>
      <div class="grid two--eq" style="margin-top:14px">
        <div class="card"><h3>Articles les plus vendus</h3>${d.top.length ? `<ul class="list">${d.top.map((t) => `<li style="display:block"><div style="display:flex;justify-content:space-between;gap:10px"><span>${esc(t.name)}</span><b>${t.qty} · ${money(t.rev)}</b></div><div class="bar" style="width:${Math.max(4, (t.qty / topMax) * 100)}%"></div></li>`).join("")}</ul>` : `<p class="empty">Pas encore de vente payée sur cette période.</p>`}</div>
        <div class="card"><h3>Stock bas ou épuisé</h3>${d.lowStock.length ? `<ul class="list">${d.lowStock.map((l) => `<li><span>${esc(l.name)} — ${esc(l.size)}</span><span class="badge ${l.stock === 0 ? "out" : "low"}">${l.stock === 0 ? "Épuisé" : "Reste " + l.stock}</span></li>`).join("")}</ul>` : `<p class="empty">Tout le stock est confortable.</p>`}
          <p class="mono" style="font-size:12px;color:var(--mute);margin:12px 0 0">${d.stockStats.units} pièces en stock · valeur ${money(d.stockStats.value)}</p></div>
      </div>
      <div class="card" style="margin-top:14px"><h3>Dernières commandes</h3>${d.recent.length ? `<ul class="list">${d.recent.map((o) => `<li data-order="${esc(o.id)}" style="cursor:pointer"><span><b class="mono">${esc(o.id)}</b> · ${esc(o.customer_name)}<br><small class="mono" style="color:var(--mute)">${esc(fmtDate(o.created_at))}</small></span><span style="text-align:right"><b>${money(o.total)}</b><br><span class="badge ${ST_CLASS[o.status]}">${o.status}</span></span></li>`).join("")}</ul>` : `<p class="empty">Aucune commande pour le moment.</p>`}</div>`;
    $("#goPending").addEventListener("click", () => { if (k.pending.n) { S.filter = "À vérifier"; go("orders"); } });
    $("#range").addEventListener("click", (e) => { const b = e.target.closest("[data-r]"); if (b) { S.range = b.dataset.r; viewDash(); } });
    $$("[data-order]").forEach((li) => li.addEventListener("click", () => { S.filter = "all"; S.openOrder = li.dataset.order; go("orders"); }));
  }

  /* ---------- commandes ---------- */
  async function viewOrders() {
    const m = $("#main");
    m.innerHTML = `<h2>Commandes</h2><div class="bar-tools"><div class="range" id="filt" style="margin:0;flex-wrap:wrap"></div>
      <input type="search" id="q" placeholder="Rechercher (nom, numéro, référence…)" value="${esc(S.q)}">
      <a class="btn btn--line btn--sm" id="csv" href="/api/admin/export.csv">Exporter (Excel)</a></div><div id="olist"><p class="empty">Chargement…</p></div>`;
    let t; $("#q").addEventListener("input", (e) => { S.q = e.target.value; clearTimeout(t); t = setTimeout(loadOrders, 250); });
    $("#filt").addEventListener("click", (e) => { const b = e.target.closest("[data-f]"); if (b) { S.filter = b.dataset.f; S.openOrder = null; loadOrders(); } });
    loadOrders();
  }
  async function loadOrders() {
    let all, list;
    try {
      const qs = (s) => `/orders?status=${encodeURIComponent(s)}&q=${encodeURIComponent(S.q)}&limit=300`;
      [all, list] = await Promise.all([api(`/orders?status=all&limit=500`), api(qs(S.filter))]);
    } catch (e) { return fail(e); }
    if (S.tab !== "orders") return;
    S.orders = list.orders;
    const counts = {}; all.orders.forEach((o) => (counts[o.status] = (counts[o.status] || 0) + 1));
    setPending(counts["À vérifier"] || 0); S.pending = counts["À vérifier"] || 0;
    $("#filt").innerHTML = [["all", "Toutes", all.orders.length], ...STATUS.map((s) => [s, s, counts[s] || 0])].map(([v, l, n]) => `<button class="chip ${S.filter === v ? "on" : ""}" data-f="${esc(v)}">${esc(l)}<sup>${n}</sup></button>`).join("");
    $("#csv").href = `/api/admin/export.csv?status=${encodeURIComponent(S.filter)}&q=${encodeURIComponent(S.q)}`;
    $("#olist").innerHTML = S.orders.length ? S.orders.map(orderHtml).join("") : `<p class="empty">Aucune commande ${S.filter === "À vérifier" ? "à valider" : "ici"}.</p>`;
    if (S.openOrder) { const el = $(`[data-oid="${S.openOrder}"]`); if (el) { $(".order__body", el).hidden = false; el.scrollIntoView({ block: "nearest" }); } }
  }
  function orderHtml(o) {
    const open = S.openOrder === o.id;
    const next = { "À vérifier": ["Payée", "Valider le paiement"], "Payée": ["Expédiée", "Marquer expédiée"], "Expédiée": ["Livrée", "Marquer livrée"] }[o.status];
    return `<article class="order" data-oid="${esc(o.id)}">
      <div class="order__head" data-toggle><div><div class="order__id">${esc(o.id)}</div><div class="order__date">${esc(fmtDate(o.created_at))}</div></div>
        <div class="order__who"><b>${esc(o.customer_name)}</b><span>${o.items.reduce((s, i) => s + i.qty, 0)} pièce(s) · ${esc(o.mode === "retrait" ? "Retrait" : o.city || "Livraison")}</span></div>
        <div class="order__tot">${money(o.total)}</div><div><span class="badge ${ST_CLASS[o.status]}">${o.status}</span></div></div>
      <div class="order__body" ${open ? "" : "hidden"}>
        <div>${o.flags ? `<p class="flag">⚠ ${esc(o.flags)}</p>` : ""}
          <table>${o.items.map((i) => `<tr><td>${esc(i.name)}<br><small class="mono" style="color:var(--mute)">Taille ${esc(i.size)} × ${i.qty}</small></td><td>${money(i.price * i.qty)}</td></tr>`).join("")}
            ${o.shipping ? `<tr><td>Livraison</td><td>${money(o.shipping)}</td></tr>` : ""}<tr><td><b>Total commande</b></td><td><b>${money(o.total)}</b></td></tr>
            ${o.fee ? `<tr><td>Frais Wave (payés par le client)</td><td>${money(o.fee)}</td></tr><tr><td><b>Reçu sur Wave</b></td><td><b>${money(o.total + o.fee)}</b></td></tr>` : ""}</table>
          <div class="actions">
            ${next ? `<button class="btn btn--ok" data-set="${next[0]}">${next[1]}</button>` : ""}
            ${o.status === "Annulée" ? `<button class="btn" data-set="À vérifier">Réactiver</button>` : `<button class="btn btn--bad" data-set="Annulée" data-confirm="Annuler la commande ${esc(o.id)} ? Le stock sera remis.">Annuler</button>`}
            <a class="btn btn--line" href="${esc(waLink(o.phone))}" target="_blank" rel="noopener">WhatsApp client</a>
          </div></div>
        <div class="kv"><div><b>Client</b>${esc(o.customer_name)}</div><div><b>Téléphone</b>${esc(o.phone)}</div>${o.email ? `<div><b>Email</b>${esc(o.email)}</div>` : ""}
          <div><b>Réception</b>${o.mode === "retrait" ? "Retrait" : esc(o.address + ", " + o.city)}</div>
          <div><b>Wave (nom)</b>${esc(o.payer)}</div>${o.has_receipt ? `<div><b>Reçu Wave</b><a href="/api/admin/orders/${encodeURIComponent(o.id)}/receipt" target="_blank" rel="noopener"><img src="/api/admin/orders/${encodeURIComponent(o.id)}/receipt" alt="Reçu Wave" loading="lazy" style="max-width:220px;border:1px solid var(--line,#333);border-radius:6px;margin-top:4px"></a></div>` : ""}${o.note ? `<div><b>Note client</b>${esc(o.note)}</div>` : ""}
          <div><b>Note interne</b></div><textarea data-note placeholder="Visible seulement par toi">${esc(o.admin_note || "")}</textarea>
          <button class="btn btn--line btn--sm" data-savenote style="margin-top:6px">Enregistrer la note</button></div></div></article>`;
  }

  /* ---------- stock ---------- */
  async function viewStock() {
    const m = $("#main"); m.innerHTML = `<h2>Stock et prix</h2><div id="slist"><p class="empty">Chargement…</p></div>`;
    let d; try { d = await api("/stock"); } catch (e) { return fail(e); }
    if (S.tab !== "stock") return;
    $("#slist").innerHTML = d.products.map((p) => `<div class="card prod" data-pid="${esc(p.id)}" style="${p.active ? "" : "opacity:.6"}">
      <div class="prod__img">${IMG[p.id] ? `<img src="${esc(IMG[p.id])}" alt="">` : ""}</div>
      <div><div class="prod__top"><b>${esc(p.name)}</b>
        <label class="switch"><input type="checkbox" data-active ${p.active ? "checked" : ""}> En vente</label>
        <span class="switch">Prix <input class="price" type="number" min="0" step="500" value="${p.price}" data-price> FCFA <button class="btn btn--line btn--sm" data-saveprice>OK</button></span></div>
        ${p.variants.map((v) => `<div class="var" data-size="${esc(v.size)}"><b class="mono">${esc(v.size)}</b>
          <span><span class="badge ${v.stock === 0 ? "out" : v.stock <= 3 ? "low" : "good"}" data-badge>${v.stock === 0 ? "Épuisé" : v.stock <= 3 ? "Stock bas" : "En stock"}</span></span>
          <span class="sold">${v.sold} vendu${v.sold > 1 ? "s" : ""}</span>
          <div class="qty"><button data-d="-1" aria-label="Retirer 1">−</button><input type="number" min="0" value="${v.stock}" data-stock aria-label="Stock ${esc(v.size)}"><button data-d="1" aria-label="Ajouter 1">+</button></div></div>`).join("")}
      </div></div>`).join("");
  }
  async function saveStock(row, body) {
    const pid = row.closest("[data-pid]").dataset.pid;
    try {
      const r = await api("/stock", { body: { product_id: pid, size: row.dataset.size, ...body } });
      const inp = $("[data-stock]", row), b = $("[data-badge]", row); inp.value = r.stock;
      b.className = "badge " + (r.stock === 0 ? "out" : r.stock <= 3 ? "low" : "good"); b.textContent = r.stock === 0 ? "Épuisé" : r.stock <= 3 ? "Stock bas" : "En stock";
      toast("Stock enregistré");
    } catch (e) { fail(e); viewStock(); }
  }

  /* ---------- journal ---------- */
  async function viewLog() {
    const m = $("#main"); m.innerHTML = `<h2>Journal du stock</h2><div id="llist"><p class="empty">Chargement…</p></div>`;
    let d; try { d = await api("/log?limit=200"); } catch (e) { return fail(e); }
    if (S.tab !== "log") return;
    $("#llist").innerHTML = d.log.length ? `<div class="scroll"><table class="log"><thead><tr><th>Date</th><th>Article</th><th>Taille</th><th>Mouvement</th><th>Raison</th><th>Par</th></tr></thead><tbody>${d.log.map((l) =>
      `<tr><td class="mono">${esc(fmtDate(l.ts))}</td><td>${esc(l.name)}</td><td>${esc(l.size)}</td><td class="mono ${l.delta > 0 ? "pos" : "neg"}">${l.delta > 0 ? "+" : ""}${l.delta}</td><td>${esc(l.reason || "")}${l.order_id ? ` <span class="mono">${esc(l.order_id)}</span>` : ""}</td><td>${esc(l.actor || "")}</td></tr>`).join("")}</tbody></table></div>` : `<p class="empty">Aucun mouvement pour le moment.</p>`;
  }

  /* ---------- événements ---------- */
  document.addEventListener("click", async (e) => {
    const t = e.target;
    const head = t.closest("[data-toggle]");
    if (head) { const o = head.parentElement; const body = $(".order__body", o); body.hidden = !body.hidden; S.openOrder = body.hidden ? null : o.dataset.oid; return; }
    const setBtn = t.closest("[data-set]");
    if (setBtn) {
      if (setBtn.dataset.confirm && !confirm(setBtn.dataset.confirm)) return;
      const id = setBtn.closest("[data-oid]").dataset.oid; setBtn.disabled = true;
      try { await api(`/orders/${id}/status`, { body: { status: setBtn.dataset.set } }); toast("Commande mise à jour : " + setBtn.dataset.set); S.openOrder = id; loadOrders(); } catch (er) { fail(er); setBtn.disabled = false; }
      return;
    }
    const sn = t.closest("[data-savenote]");
    if (sn) { const o = sn.closest("[data-oid]"); try { await api(`/orders/${o.dataset.oid}/note`, { body: { note: $("[data-note]", o).value } }); toast("Note enregistrée"); } catch (er) { fail(er); } return; }
    const dbtn = t.closest("[data-d]");
    if (dbtn) { const row = dbtn.closest(".var"); const cur = +$("[data-stock]", row).value || 0; if (+dbtn.dataset.d < 0 && cur <= 0) return; saveStock(row, { delta: +dbtn.dataset.d, reason: "Ajustement admin" }); return; }
    const sp = t.closest("[data-saveprice]");
    if (sp) { const card = sp.closest("[data-pid]"); try { await api("/product", { body: { id: card.dataset.pid, price: +$("[data-price]", card).value } }); toast("Prix enregistré (visible sur la boutique)"); } catch (er) { fail(er); } return; }
  });
  document.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.matches("[data-stock]")) { const v = parseInt(t.value, 10); if (!(v >= 0)) { toast("Quantité invalide", true); return viewStock(); } saveStock(t.closest(".var"), { set: v, reason: "Stock corrigé" }); }
    if (t.matches("[data-active]")) { const card = t.closest("[data-pid]"); try { await api("/product", { body: { id: card.dataset.pid, active: t.checked } }); card.style.opacity = t.checked ? "" : ".6"; toast(t.checked ? "Article remis en vente" : "Article retiré de la vente"); } catch (er) { fail(er); t.checked = !t.checked; } }
  });

  /* ---------- nouvelles commandes : alerte toutes les 30 s ---------- */
  async function poll() {
    try {
      const d = await api("/dashboard?range=7");
      const n = d.kpi.pending.n;
      if (S.pending !== null && n > S.pending) { toast(`Nouvelle commande à valider (${n})`); beep(); if (S.tab === "orders") loadOrders(); }
      S.pending = n; setPending(n);
      if (S.tab === "dash") viewDash();
    } catch (e) {}
  }

  async function start() {
    try { const me = await api("/me"); S.user = me.user; } catch (e) { return showLogin(); }
    shell(); S.pending = null; go("dash");
    clearInterval(S.poll); S.poll = setInterval(poll, 30000);
  }
  start();
})();
