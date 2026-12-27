(function () {
  "use strict";
  const { Cart, Stock, fmt, esc, toast, PRODUCTS, reduce, $, $$ } = window.AFW;
  const grid = $("#grid");
  let filter = "all";

  function card(p, idx) {
    const single = p.sizes.length === 1;
    const sizes = p.sizes.map((s) => `<button type="button" class="qs" data-size="${esc(s)}">${esc(s)}</button>`).join("");
    return `<article class="card" data-id="${p.id}" data-cat="${p.category}" style="--d:${(idx % 3) * 0.08}s" data-reveal>
      <a class="card__media" href="produit.html?id=${p.id}" data-tilt aria-label="${esc(p.name)}">
        <span class="card__badge">${esc(p.badge)}</span>
        <img class="card__img card__img--1" src="${p.images[0]}" alt="${esc(p.name)}" loading="lazy">
        ${p.images[1] ? `<img class="card__img card__img--2" src="${p.images[1]}" alt="${esc(p.name)} — ${(p.imageLabels || ["Face", "Dos"])[1].toLowerCase()}" loading="lazy">` : ""}
        <span class="card__view">VOIR</span>
      </a>
      <div class="card__body">
        <div class="card__top">
          <h3 class="card__name"><a href="produit.html?id=${p.id}">${esc(p.name)}</a></h3>
          <span class="card__price">${fmt(p.price)}</span>
        </div>
        <p class="card__meta">${esc(p.categoryLabel)} · ${single ? "Taille standard" : p.sizes.join(" / ")}</p>
        <div class="quick">
          <button type="button" class="quick__btn" data-quick data-single="${single ? 1 : 0}">
            <span data-label="${single ? "Ajouter au panier" : "Ajout rapide"}">${single ? "Ajouter au panier" : "Ajout rapide"}</span><i>+</i>
          </button>
          ${single ? "" : `<div class="quick__sizes" aria-label="Choisir une taille">${sizes}</div>`}
        </div>
      </div>
    </article>`;
  }

  /* grise les tailles épuisées, sans re-dessiner la grille */
  function applyStock() {
    $$(".card", grid).forEach((card) => {
      const p = PRODUCTS.find((x) => x.id === card.dataset.id);
      const sold = p.sizes.every((s) => Stock.avail(p.id, s) === 0);
      card.classList.toggle("soldout", sold);
      const badge = card.querySelector(".card__badge"); if (badge) badge.textContent = sold ? "Épuisé" : p.badge;
      $$(".qs", card).forEach((b) => { const out = Stock.avail(p.id, b.dataset.size) === 0; b.disabled = out; b.classList.toggle("is-out", out); });
      const q = card.querySelector("[data-quick]"), lab = q && q.querySelector("[data-label]");
      if (q) { q.disabled = sold; if (lab) lab.textContent = sold ? "Épuisé" : lab.dataset.label; }
    });
  }
  document.addEventListener("afw:stock", applyStock);
  document.addEventListener("afw:prices", () => $$(".card", grid).forEach((c) => { const p = PRODUCTS.find((x) => x.id === c.dataset.id), el = c.querySelector(".card__price"); if (p && el) el.textContent = fmt(p.price); }));

  function render() {
    const list = PRODUCTS.filter((p) => filter === "all" || p.category === filter);
    grid.innerHTML = list.map(card).join("");
    applyStock();
    window.AFW.reveal(); window.AFW.tilt(grid);
    // les cartes déjà visibles apparaissent tout de suite
    requestAnimationFrame(() => $$(".card", grid).forEach((c, i) => setTimeout(() => c.classList.add("in"), 60 * i)));
  }

  $("#nAll").textContent = PRODUCTS.length;
  render();

  $("#filters").addEventListener("click", (e) => {
    const b = e.target.closest("[data-filter]"); if (!b) return;
    filter = b.dataset.filter;
    $$(".chip").forEach((c) => c.classList.toggle("active", c === b));
    grid.classList.add("swap");
    setTimeout(() => { render(); grid.classList.remove("swap"); }, reduce ? 0 : 220);
  });

  grid.addEventListener("click", (e) => {
    const card = e.target.closest(".card"); if (!card) return;
    const p = PRODUCTS.find((x) => x.id === card.dataset.id);

    const quick = e.target.closest("[data-quick]");
    if (quick) {
      if (quick.dataset.single === "1") {
        if (Cart.add(p.id, p.sizes[0])) { toast(`${p.name} ajouté au panier`); window.AFW.openDrawer(); }
      } else {
        const open = card.classList.toggle("quick-open");
        $$(".card.quick-open", grid).forEach((c) => { if (c !== card) c.classList.remove("quick-open"); });
        quick.setAttribute("aria-expanded", open);
      }
      return;
    }
    const qs = e.target.closest(".qs");
    if (qs) {
      card.classList.remove("quick-open");
      if (Cart.add(p.id, qs.dataset.size)) { toast(`${p.name} (${qs.dataset.size}) ajouté`); window.AFW.openDrawer(); }
    }
  });

  /* Parallaxe de la scène hero */
  const stage = $("#heroStage");
  if (stage && !reduce && window.matchMedia("(hover: hover)").matches) {
    const items = $$("[data-depth]", stage);
    let tx = 0, ty = 0, x = 0, y = 0;
    window.addEventListener("mousemove", (e) => {
      tx = e.clientX / window.innerWidth - 0.5; ty = e.clientY / window.innerHeight - 0.5;
    }, { passive: true });
    (function loop() {
      x += (tx - x) * 0.07; y += (ty - y) * 0.07;
      items.forEach((el) => { const d = +el.dataset.depth; el.style.setProperty("--px", (-x * d).toFixed(2) + "px"); el.style.setProperty("--py", (-y * d).toFixed(2) + "px"); });
      requestAnimationFrame(loop);
    })();
  }

  /* Texte fantôme du hero qui bouge au scroll */
  const g1 = $(".hero__ghost--1"), g2 = $(".hero__ghost--2");
  if (g1 && !reduce) {
    window.addEventListener("scroll", () => {
      const y = Math.min(window.scrollY, 900);
      g1.style.transform = `translateX(${y * -0.25}px)`; g2.style.transform = `translateX(${y * 0.2}px)`;
    }, { passive: true });
  }
})();
