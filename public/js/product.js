(function () {
  "use strict";
  const { Cart, Stock, fmt, esc, toast, PRODUCTS, $, $$ } = window.AFW;
  const id = new URLSearchParams(location.search).get("id");
  const p = PRODUCTS.find((x) => x.id === id);
  const root = $("#pdp");

  if (!p) {
    root.innerHTML = `<div class="notfound"><h1 class="h-xl">ARTICLE INTROUVABLE</h1><a class="btn btn--solid" href="index.html#boutique">Retour à la boutique</a></div>`;
    $(".more").remove();
    return;
  }

  document.title = `${p.name} — AURAFORTHEWIN`;
  $("#crumb").textContent = p.name;

  let size = p.sizes.length === 1 ? p.sizes[0] : null;
  let qty = 1;
  let cur = 0;

  root.innerHTML = `
    <div class="pdp__gallery">
      <div class="pdp__stage" id="stage" data-tilt>
        <span class="card__badge">${esc(p.badge)}</span>
        ${p.images.map((src, i) => `<img src="${src}" alt="${esc(p.name)} — ${(p.imageLabels || ["Face", "Dos"])[i].toLowerCase()}" class="${i === 0 ? "on" : ""}" data-i="${i}">`).join("")}
      </div>
      ${p.images.length > 1 ? `<div class="pdp__thumbs">${p.images.map((src, i) => `<button class="thumb ${i === 0 ? "on" : ""}" data-i="${i}" aria-label="Voir : ${(p.imageLabels || ["Face", "Dos"])[i].toLowerCase()}"><img src="${src}" alt=""><span>${(p.imageLabels || ["Face", "Dos"])[i].toUpperCase()}</span></button>`).join("")}</div>` : ""}
    </div>

    <div class="pdp__info">
      <p class="eyebrow">${esc(p.categoryLabel)} · AURAFORTHEWIN</p>
      <h1 class="pdp__title">${esc(p.name)}</h1>
      <p class="pdp__price">${fmt(p.price)}</p>
      <p class="pdp__desc">${esc(p.description)}</p>

      <div class="pdp__block">
        <div class="pdp__label"><span>Taille</span><em id="sizeErr" class="err" hidden>Choisis une taille</em></div>
        <div class="sizes" id="sizes" role="radiogroup" aria-label="Taille">
          ${p.sizes.map((s) => `<button type="button" role="radio" aria-checked="${s === size}" class="size ${s === size ? "on" : ""} ${p.sizes.length === 1 ? "size--wide" : ""}" data-size="${esc(s)}">${esc(s)}</button>`).join("")}
        </div>
      </div>

      <div class="pdp__block pdp__buy">
        <div class="qty qty--lg" role="group" aria-label="Quantité">
          <button id="qMinus" aria-label="Moins">−</button><span id="qVal">1</span><button id="qPlus" aria-label="Plus">+</button>
        </div>
        <button class="btn btn--solid btn--block" id="addBtn" data-magnetic><span>Ajouter au panier</span><b id="addTotal">${fmt(p.price)}</b></button>
      </div>
      <button class="btn btn--line btn--block" id="buyNow">Acheter maintenant</button>

      <p class="stocknote" id="stockNote" hidden></p>

      <ul class="pdp__perks">
        <li><span>✦</span> Paiement sécurisé par Wave (scan du QR code)</li>
        <li><span>✦</span> Livraison au Sénégal — frais confirmés avec toi</li>
        <li><span>✦</span> Une question ? Contacte-nous après ta commande</li>
      </ul>
    </div>`;

  const stage = $("#stage");
  function show(i) {
    cur = i;
    $$("#stage img").forEach((im) => im.classList.toggle("on", +im.dataset.i === i));
    $$(".thumb").forEach((t) => t.classList.toggle("on", +t.dataset.i === i));
  }
  $$(".thumb").forEach((t) => t.addEventListener("click", () => show(+t.dataset.i)));
  if (p.images.length > 1) stage.addEventListener("click", () => show((cur + 1) % p.images.length));

  const sizeBtns = $$(".size");
  $("#sizes").addEventListener("click", (e) => {
    const b = e.target.closest(".size"); if (!b) return;
    size = b.dataset.size;
    sizeBtns.forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); });
    $("#sizeErr").hidden = true; updateQty();
  });

  const maxQty = () => Math.max(1, Math.min(10, size ? Stock.avail(p.id, size) : 10));
  function updateQty() {
    qty = Math.min(qty, maxQty());
    $("#qVal").textContent = qty; $("#addTotal").textContent = fmt(p.price * qty);
    const a = size ? Stock.avail(p.id, size) : Infinity, note = $("#stockNote");
    if (a !== Infinity && a > 0 && a <= 5) { note.textContent = `Plus que ${a} en stock dans cette taille`; note.hidden = false; }
    else note.hidden = true;
  }
  $("#qMinus").addEventListener("click", () => { qty = Math.max(1, qty - 1); updateQty(); });
  $("#qPlus").addEventListener("click", () => {
    if (qty >= maxQty()) { toast(size ? "Stock limité pour cette taille" : "Choisis d'abord une taille"); return; }
    qty = Math.min(10, qty + 1); updateQty();
  });

  /* tailles épuisées */
  function applyStock() {
    sizeBtns.forEach((b) => {
      const out = Stock.avail(p.id, b.dataset.size) === 0;
      b.disabled = out; b.classList.toggle("is-out", out);
      if (out && size === b.dataset.size) { size = null; b.classList.remove("on"); b.setAttribute("aria-checked", "false"); }
    });
    const all = p.sizes.every((s) => Stock.avail(p.id, s) === 0);
    $("#addBtn").disabled = all; $("#buyNow").disabled = all;
    $("#addBtn span").textContent = all ? "Épuisé" : "Ajouter au panier";
    if (all) { $("#sizeErr").textContent = "Épuisé pour le moment"; $("#sizeErr").hidden = false; }
    updateQty();
  }
  document.addEventListener("afw:stock", applyStock);
  document.addEventListener("afw:prices", () => { const el = $(".pdp__price"); if (el) el.textContent = fmt(p.price); const t = $("#addTotal"); if (t) t.textContent = fmt(p.price * qty); });

  function ensureSize() {
    if (size) return true;
    const err = $("#sizeErr"); err.hidden = false;
    const s = $("#sizes"); s.classList.remove("shake"); void s.offsetWidth; s.classList.add("shake");
    return false;
  }

  $("#addBtn").addEventListener("click", () => {
    if (!ensureSize()) return;
    if (!Cart.add(p.id, size, qty)) return;
    const b = $("#addBtn"); b.classList.add("added");
    setTimeout(() => b.classList.remove("added"), 1200);
    toast(`${p.name} ajouté au panier`); window.AFW.openDrawer();
  });
  $("#buyNow").addEventListener("click", () => {
    if (!ensureSize()) return;
    if (Cart.add(p.id, size, qty)) location.href = "checkout.html";
  });

  /* À voir aussi */
  const others = PRODUCTS.filter((x) => x.id !== p.id).slice(0, 4);
  $("#more").innerHTML = others.map((o, i) => `
    <article class="card" style="--d:${i * 0.08}s" data-reveal>
      <a class="card__media" href="produit.html?id=${o.id}" data-tilt aria-label="${esc(o.name)}">
        <span class="card__badge">${esc(o.badge)}</span>
        <img class="card__img card__img--1" src="${o.images[0]}" alt="${esc(o.name)}" loading="lazy">
        ${o.images[1] ? `<img class="card__img card__img--2" src="${o.images[1]}" alt="" loading="lazy">` : ""}
        <span class="card__view">VOIR</span>
      </a>
      <div class="card__body"><div class="card__top">
        <h3 class="card__name"><a href="produit.html?id=${o.id}">${esc(o.name)}</a></h3>
        <span class="card__price">${fmt(o.price)}</span></div></div>
    </article>`).join("");
  applyStock();
  window.AFW.reveal(); window.AFW.tilt(); window.AFW.magnetic();
  document.body.classList.add("ready");
})();
