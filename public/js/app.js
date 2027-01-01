/* ============================================================
   AURAFORTHEWIN — noyau partagé : panier, en-tête, tiroir, animations
   ============================================================ */
(function () {
  "use strict";
  const CFG = window.AFW_CONFIG;
  const PRODUCTS = window.AFW_PRODUCTS;
  const KEY = "afw_cart_v1";
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const fmt = (n) => new Intl.NumberFormat("fr-FR").format(n).replace(/ | /g, " ") + " " + CFG.currency;
  const byId = (id) => PRODUCTS.find((p) => p.id === id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- STOCK et PRIX (lus depuis la base de données de la boutique) ---------- */
  const Stock = {
    data: null,
    ready: null,
    load() {
      if (!CFG.api) { this.ready = Promise.resolve(null); return this.ready; }
      const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const to = ctl && setTimeout(() => ctl.abort(), 7000);
      let priceChanged = false;
      this.ready = fetch(CFG.api + "/stock?t=" + Date.now(), ctl ? { signal: ctl.signal, cache: "no-store" } : { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => {
          if (j && j.ok && j.stock) {
            this.data = j.stock;
            Object.keys(j.prices || {}).forEach((id) => {
              const p = byId(id), n = Number(j.prices[id]);
              if (p && n >= 0 && p.price !== n) { p.price = n; priceChanged = true; }
            });
          }
          return this.data;
        })
        .catch(() => this.data)
        .then((d) => {
          clearTimeout(to);
          document.dispatchEvent(new CustomEvent("afw:stock"));
          if (priceChanged) document.dispatchEvent(new CustomEvent("afw:prices"));
          return d;
        });
      return this.ready;
    },
    /* quantité disponible ; Infinity = pas de limite connue (le site reste utilisable si le tableau ne répond pas) */
    avail(id, size) {
      if (!this.data || !this.data[id] || !(size in this.data[id])) return Infinity;
      return Math.max(0, Number(this.data[id][size]) || 0);
    }
  };

  /* ---------- PANIER ---------- */
  const Cart = {
    items: [],
    load() {
      try { this.items = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { this.items = []; }
      this.items = this.items.filter((i) => byId(i.id));
    },
    save() { try { localStorage.setItem(KEY, JSON.stringify(this.items)); } catch (e) {} },
    /* renvoie false si le stock est épuisé ou déjà tout dans le panier */
    add(id, size, qty = 1) {
      const line = this.items.find((i) => i.id === id && i.size === size);
      const max = Math.min(10, Stock.avail(id, size));
      const have = line ? line.qty : 0;
      const next = Math.min(max, have + qty);
      if (next <= have) { toast(max === 0 ? "Désolé, cet article est épuisé dans cette taille" : `Stock limité : ${max} disponible${max > 1 ? "s" : ""} dans cette taille`); return false; }
      if (next < have + qty) toast(`Stock limité : ${max} disponible${max > 1 ? "s" : ""} dans cette taille`);
      if (line) line.qty = next; else this.items.push({ id, size, qty: next });
      this.changed();
      return true;
    },
    setQty(id, size, qty) {
      const line = this.items.find((i) => i.id === id && i.size === size);
      if (!line) return;
      line.qty = qty;
      if (line.qty <= 0) this.items = this.items.filter((i) => i !== line);
      line.qty = Math.min(10, line.qty);
      this.changed();
    },
    remove(id, size) { this.items = this.items.filter((i) => !(i.id === id && i.size === size)); this.changed(); },
    clear() { this.items = []; this.changed(); },
    count() { return this.items.reduce((n, i) => n + i.qty, 0); },
    subtotal() { return this.items.reduce((s, i) => s + byId(i.id).price * i.qty, 0); },
    total() { return this.items.length ? this.subtotal() + (CFG.shippingFee || 0) : 0; },
    changed() { this.save(); renderCart(); document.dispatchEvent(new CustomEvent("afw:cart")); }
  };

  /* ---------- CHROME (en-tête, tiroir, pied de page) ---------- */
  const isHome = !!document.body.dataset.home;
  const home = isHome ? "" : "index.html";

  function injectChrome() {
    const social = [
      CFG.instagram && `<a href="${esc(CFG.instagram)}" target="_blank" rel="noopener">Instagram</a>`,
      CFG.tiktok && `<a href="${esc(CFG.tiktok)}" target="_blank" rel="noopener">TikTok</a>`,
      CFG.whatsapp && `<a href="https://wa.me/${esc(CFG.whatsapp)}" target="_blank" rel="noopener">WhatsApp</a>`,
      CFG.email && `<a href="mailto:${esc(CFG.email)}">Email</a>`
    ].filter(Boolean).join("");

    document.body.insertAdjacentHTML("afterbegin", `
      <div class="loader" id="loader" aria-hidden="true">
        <img src="img/logo-white.svg" alt="" class="loader__logo">
        <div class="loader__bar"><span></span></div>
      </div>
      <div class="grain" aria-hidden="true"></div>
      <div class="cursor" id="cursor" aria-hidden="true"></div>
      <div class="announce"><div class="announce__track">
        ${Array(8).fill('<span>LIVRAISON AU SÉNÉGAL</span><i>✦</i><span>PAIEMENT SÉCURISÉ PAR WAVE</span><i>✦</i><span>NOUVELLE COLLECTION</span><i>✦</i>').join("")}
      </div></div>
      <header class="header" id="header">
        <nav class="header__nav" aria-label="Navigation principale">
          <a href="${home}#boutique" class="link-u">Boutique</a>
          <a href="${home}#univers" class="link-u">Univers</a>
          <a href="${home}#commander" class="link-u">Commander</a>
        </nav>
        <a href="${isHome ? "#top" : "index.html"}" class="header__logo" aria-label="AURAFORTHEWIN — accueil">
          <img src="img/logo-white.svg" alt="AURAFORTHEWIN">
        </a>
        <button class="cart-btn" id="cartBtn" aria-label="Ouvrir le panier">
          <span class="cart-btn__label">Panier</span>
          <span class="cart-btn__count" id="cartCount">0</span>
        </button>
      </header>

      <div class="overlay" id="overlay"></div>
      <aside class="drawer" id="drawer" aria-label="Panier" aria-hidden="true">
        <div class="drawer__head">
          <h2>PANIER <small id="drawerCount"></small></h2>
          <button class="icon-btn" id="drawerClose" aria-label="Fermer le panier">✕</button>
        </div>
        <div class="drawer__body" id="drawerBody"></div>
        <div class="drawer__foot" id="drawerFoot"></div>
      </aside>
      <div class="toast" id="toast" role="status" aria-live="polite"></div>
    `);

    document.body.insertAdjacentHTML("beforeend", `
      <footer class="footer">
        <div class="footer__big wm" role="img" aria-label="AURAFORTHEWIN"></div>
        <div class="footer__about">
          <img src="img/logo-white.svg" alt="AURAFORTHEWIN" class="footer__logo">
          <div class="footer__text">
            <h3><span class="wm wm--h3" role="img" aria-label="AURAFORTHEWIN"></span><span>(AFTW)</span></h3>
            <p>Lancée en 2025 au Sénégal, AURAFORTHEWIN est née d'une envie simple : proposer du streetwear qui a du caractère, sans en faire trop. L'idée derrière le nom ? Ce n'est pas juste le vêtement qui compte, c'est la prestance et l'assurance que tu as en le portant.</p>
            <p>Entre coupes minimalistes et détails soignés, chaque pièce est pensée pour le quotidien — pour ceux qui avancent avec détermination, restent vrais et n'ont pas besoin de crier pour se faire remarquer.</p>
            <p class="footer__slogan">AURAFORTHEWIN. L'allure fait la différence.</p>
          </div>
        </div>
        <div class="footer__row">
          <div class="footer__col">
            <h4>Boutique</h4>
            <a href="${home}#boutique">Tous les articles</a>
            <a href="${home}#commander">Comment commander</a>
            <a href="checkout.html">Paiement</a>
          </div>
          <div class="footer__col">
            <h4>Paiement</h4>
            <span>Wave — scan du QR code</span>
            <span>Livraison au Sénégal</span>
          </div>
          ${social ? `<div class="footer__col"><h4>Suivre</h4>${social}</div>` : ""}
        </div>
        <div class="footer__legal">© ${new Date().getFullYear()} AURAFORTHEWIN — EST. 2025</div>
      </footer>
    `);
  }

  /* ---------- RENDU DU PANIER ---------- */
  function renderCart() {
    const count = Cart.count();
    const cc = $("#cartCount");
    if (cc) {
      cc.textContent = count;
      cc.classList.toggle("has", count > 0);
      cc.classList.remove("bump"); void cc.offsetWidth; if (count) cc.classList.add("bump");
    }
    const dc = $("#drawerCount");
    if (dc) dc.textContent = count ? `(${count})` : "";
    const body = $("#drawerBody"), foot = $("#drawerFoot");
    if (!body) return;

    if (!Cart.items.length) {
      body.innerHTML = `<div class="empty"><img src="img/logo-black.svg" alt="" class="empty__logo"><p>Ton panier est vide.</p><a class="btn btn--line" href="${home}#boutique" data-close>Voir la collection</a></div>`;
      foot.innerHTML = "";
      return;
    }
    body.innerHTML = Cart.items.map((i) => {
      const p = byId(i.id);
      return `<article class="line" data-id="${i.id}" data-size="${esc(i.size)}">
        <a class="line__img" href="produit.html?id=${p.id}"><img src="${p.images[0]}" alt="${esc(p.name)}"></a>
        <div class="line__info">
          <a class="line__name" href="produit.html?id=${p.id}">${esc(p.name)}</a>
          <span class="line__meta">Taille : ${esc(i.size)}</span>
          <div class="qty" role="group" aria-label="Quantité">
            <button data-act="dec" aria-label="Moins">−</button><span>${i.qty}</span><button data-act="inc" aria-label="Plus">+</button>
          </div>
        </div>
        <div class="line__side">
          <span class="line__price">${fmt(p.price * i.qty)}</span>
          <button class="line__rm" data-act="rm">Retirer</button>
        </div>
      </article>`;
    }).join("");
    foot.innerHTML = `
      <div class="sum"><span>Sous-total</span><strong>${fmt(Cart.subtotal())}</strong></div>
      <p class="drawer__note">Livraison : frais confirmés avec toi après la commande.</p>
      <a href="checkout.html" class="btn btn--solid btn--block">Passer au paiement →</a>`;
  }

  function openDrawer() {
    $("#drawer").classList.add("open"); $("#overlay").classList.add("show");
    $("#drawer").setAttribute("aria-hidden", "false"); document.body.classList.add("lock");
  }
  function closeDrawer() {
    $("#drawer").classList.remove("open"); $("#overlay").classList.remove("show");
    $("#drawer").setAttribute("aria-hidden", "true"); document.body.classList.remove("lock");
  }

  let toastT;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2200);
  }

  function bindChrome() {
    $("#cartBtn").addEventListener("click", openDrawer);
    $("#drawerClose").addEventListener("click", closeDrawer);
    $("#overlay").addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
    $("#drawer").addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) return closeDrawer();
      const btn = e.target.closest("[data-act]"); if (!btn) return;
      const line = btn.closest(".line"); const id = line.dataset.id, size = line.dataset.size;
      const cur = Cart.items.find((i) => i.id === id && i.size === size);
      if (btn.dataset.act === "inc") {
        if (cur.qty + 1 > Math.min(10, Stock.avail(id, size))) return toast("Stock limité pour cette taille");
        Cart.setQty(id, size, cur.qty + 1);
      }
      if (btn.dataset.act === "dec") Cart.setQty(id, size, cur.qty - 1);
      if (btn.dataset.act === "rm") Cart.remove(id, size);
    });
    const header = $("#header");
    const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 40);
    onScroll(); window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("storage", (e) => { if (e.key === KEY) { Cart.load(); renderCart(); } });
  }

  /* ---------- ANIMATIONS ---------- */
  function loader() {
    const l = $("#loader"); if (!l) return;
    const done = () => { l.classList.add("done"); document.body.classList.add("ready"); setTimeout(() => l.remove(), 900); };
    if (reduce || sessionStorage.getItem("afw_seen")) { l.remove(); document.body.classList.add("ready"); return; }
    try { sessionStorage.setItem("afw_seen", "1"); } catch (e) {}
    setTimeout(done, 1300);
  }

  function reveal() {
    const els = $$("[data-reveal]");
    if (reduce || !("IntersectionObserver" in window)) { els.forEach((e) => e.classList.add("in")); return; }
    const io = new IntersectionObserver((ents) => {
      ents.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
    els.forEach((e) => io.observe(e));
  }

  function splitText() {
    $$("[data-split]").forEach((el) => {
      const txt = el.textContent; el.setAttribute("aria-label", txt); el.textContent = "";
      [...txt].forEach((ch, i) => {
        const s = document.createElement("span"); s.className = "ch"; s.setAttribute("aria-hidden", "true");
        s.style.setProperty("--i", i); s.textContent = ch === " " ? " " : ch; el.appendChild(s);
      });
    });
  }

  function cursor() {
    const c = $("#cursor");
    if (!c || reduce || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) { c && c.remove(); return; }
    let x = 0, y = 0, tx = 0, ty = 0;
    window.addEventListener("mousemove", (e) => { tx = e.clientX; ty = e.clientY; c.classList.add("on"); }, { passive: true });
    (function loop() { x += (tx - x) * 0.2; y += (ty - y) * 0.2; c.style.transform = `translate(${x}px,${y}px)`; requestAnimationFrame(loop); })();
    document.addEventListener("mouseover", (e) => c.classList.toggle("hover", !!e.target.closest("a,button,.card,select,input,label")));
  }

  function magnetic() {
    if (reduce || !window.matchMedia("(hover: hover)").matches) return;
    $$("[data-magnetic]").forEach((el) => {
      el.addEventListener("mousemove", (e) => {
        const r = el.getBoundingClientRect();
        el.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.18}px,${(e.clientY - r.top - r.height / 2) * 0.28}px)`;
      });
      el.addEventListener("mouseleave", () => (el.style.transform = ""));
    });
  }

  function tilt(scope = document) {
    if (reduce || !window.matchMedia("(hover: hover)").matches) return;
    $$("[data-tilt]", scope).forEach((el) => {
      if (el._tilt) return; el._tilt = true;
      el.addEventListener("mousemove", (e) => {
        const r = el.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
        el.style.setProperty("--rx", (-py * 7).toFixed(2) + "deg"); el.style.setProperty("--ry", (px * 9).toFixed(2) + "deg");
      });
      el.addEventListener("mouseleave", () => { el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg"); });
    });
  }

  /* ---------- INIT ---------- */
  Cart.load();
  Stock.load();
  document.addEventListener("afw:prices", () => { renderCart(); document.dispatchEvent(new CustomEvent("afw:cart")); });
  injectChrome();
  bindChrome();
  renderCart();
  splitText();
  loader();
  cursor();
  document.addEventListener("DOMContentLoaded", () => {});
  window.addEventListener("load", () => { reveal(); magnetic(); tilt(); });

  window.AFW = { Cart, Stock, fmt, byId, esc, toast, openDrawer, closeDrawer, reveal, tilt, magnetic, CFG, PRODUCTS, reduce, $, $$ };
})();
