(function () {
  "use strict";
  const { Cart, Stock, fmt, byId, esc, toast, CFG, $, $$ } = window.AFW;
  document.body.classList.add("ready");

  const form = $("#step1");
  const steps = { 1: $("#step1"), 2: $("#step2"), 3: $("#step3") };
  let data = null;
  let placed = false;

  /* ---------- Récapitulatif ---------- */
  function renderSummary(items, total, sub) {
    $("#sumLines").innerHTML = items.map((i) => {
      const p = byId(i.id);
      return `<div class="sline"><div class="sline__img"><img src="${p.images[0]}" alt=""><span>${i.qty}</span></div>
        <div class="sline__info"><b>${esc(p.name)}</b><small>Taille : ${esc(i.size)}</small></div>
        <span class="sline__price">${fmt(p.price * i.qty)}</span></div>`;
    }).join("");
    $("#sumSub").textContent = fmt(sub);
    $("#sumShip").textContent = CFG.shippingFee ? fmt(CFG.shippingFee) : "Confirmée avec toi";
    const fee = total - sub - (CFG.shippingFee || 0);
    $("#sumFeeRow").hidden = !(fee > 0);
    $("#sumFee").textContent = fmt(fee);
    $("#sumTotal").textContent = fmt(total);
  }

  function refresh() {
    const has = Cart.items.length > 0;
    $("#empty").hidden = has || placed;
    $("#coGrid").hidden = !has && !placed;
    $("#stepper").hidden = !has && !placed;
    if (has) renderSummary(Cart.items, Cart.total(), Cart.subtotal());
    if (steps[2].classList.contains("on")) $("#waveAmount").textContent = fmt(Cart.total());
  }
  document.addEventListener("afw:cart", () => { if (!placed) refresh(); });
  refresh();

  /* ---------- Stock : on revérifie juste avant de payer ---------- */
  async function reconcile() {
    await Stock.load();
    const msgs = [];
    Cart.items.slice().forEach((i) => {
      const p = byId(i.id), a = Stock.avail(i.id, i.size);
      if (a >= i.qty) return;
      if (a === 0) { Cart.remove(i.id, i.size); msgs.push(`${p.name} (${i.size}) vient d'être épuisé : retiré de ton panier.`); }
      else { Cart.setQty(i.id, i.size, a); msgs.push(`${p.name} (${i.size}) : il n'en reste que ${a}, quantité ajustée.`); }
    });
    const box = $("#stockWarn");
    box.hidden = msgs.length === 0;
    box.innerHTML = msgs.length ? "<b>Stock mis à jour</b>" + msgs.map((m) => `<p>${esc(m)}</p>`).join("") : "";
    if (msgs.length) refresh();
    return msgs;
  }

  /* ---------- Navigation d'étapes ---------- */
  function go(n) {
    Object.entries(steps).forEach(([k, el]) => el.classList.toggle("on", +k === n));
    $$("#stepper li").forEach((li) => {
      const s = +li.dataset.s; li.classList.toggle("on", s === n); li.classList.toggle("ok", s < n);
    });
    window.scrollTo({ top: Math.max(0, $("#stepper").getBoundingClientRect().top + window.scrollY - 100), behavior: window.AFW.reduce ? "auto" : "smooth" });
  }

  /* ---------- Étape 1 : validation ---------- */
  const mode = () => form.mode.value;
  $$('input[name="mode"]').forEach((r) => r.addEventListener("change", () => {
    const retrait = mode() === "retrait";
    $("#addrFields").classList.toggle("is-hidden", retrait);
    form.city.required = form.address.required = !retrait;
  }));

  function setErr(input, bad) {
    const em = input.closest(".field").querySelector(".err");
    input.classList.toggle("invalid", bad); if (em) em.hidden = !bad; return bad;
  }
  const digits = (s) => s.replace(/\D/g, "");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!Cart.items.length) return;
    if ((await reconcile()).length) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    let bad = false, first = null;
    const check = (el, cond) => { if (setErr(el, cond)) { bad = true; first = first || el; } };
    check(form.name, form.name.value.trim().length < 3);
    check(form.phone, digits(form.phone.value).length < 9);
    check(form.email, form.email.value.trim() !== "" && !/^\S+@\S+\.\S+$/.test(form.email.value.trim()));
    if (mode() === "livraison") {
      check(form.city, form.city.value.trim().length < 2);
      check(form.address, form.address.value.trim().length < 4);
    }
    if (bad) { first.focus(); return; }

    data = {
      name: form.name.value.trim(), phone: form.phone.value.trim(), email: form.email.value.trim(),
      mode: mode(), city: form.city.value.trim(), address: form.address.value.trim(), note: form.note.value.trim()
    };
    const total = Cart.total();
    $("#waveAmount").textContent = fmt(total);
    const link = CFG.waveLink ? CFG.waveLink + (CFG.waveLink.includes("?") ? "&" : "?") + "amount=" + total : "#";
    $("#waveLink").href = link;
    /* QR code généré pour CE montant : le client n'a rien à saisir */
    try {
      const qr = qrcode(0, "M"); qr.addData(link); qr.make();
      $("#waveQr").src = qr.createDataURL(8, 2);
    } catch (e) {}
    resetReceipt();
    go(2);
  });
  $$("input,textarea", form).forEach((el) => el.addEventListener("input", () => { if (el.classList.contains("invalid")) setErr(el, false); }));

  /* ---------- Étape 2 : Wave ---------- */
  $("#back1").addEventListener("click", () => go(1));
  $("#copyAmt").addEventListener("click", async () => {
    const v = String(Cart.total());
    try { await navigator.clipboard.writeText(v); } catch (e) {
      const t = document.createElement("textarea"); t.value = v; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (_) {} t.remove();
    }
    const b = $("#copyAmt"); b.textContent = "Copié ✓"; toast("Montant copié : " + v); setTimeout(() => (b.textContent = "Copier"), 1800);
  });
  /* reçu : capture compressée (JPEG) ; la confirmation n'est possible qu'avec un reçu */
  let receiptData = "";
  function syncConfirm() { $("#confirm").disabled = !(receiptData && $("#payer").value.trim().length >= 2); }
  function resetReceipt() { receiptData = ""; $("#receipt").value = ""; $("#receiptPrev").hidden = true; syncConfirm(); }
  $("#receipt").addEventListener("change", (e) => {
    const f = e.target.files[0]; receiptData = ""; $("#paidErr").hidden = true;
    if (!f || !/^image\//.test(f.type)) { $("#receiptPrev").hidden = true; syncConfirm(); return; }
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => {
      const k = Math.min(1, 1100 / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      receiptData = c.toDataURL("image/jpeg", 0.72); URL.revokeObjectURL(url);
      $("#receiptPrev").src = receiptData; $("#receiptPrev").hidden = false; syncConfirm();
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast("Image illisible, essaie une autre capture."); syncConfirm(); };
    img.src = url;
  });
  $("#payer").addEventListener("input", () => { setErr($("#payer"), false); syncConfirm(); });

  let busy = false;
  $("#confirm").addEventListener("click", async () => {
    if (busy || placed) return;
    const payer = $("#payer"); let bad = false;
    if (setErr(payer, payer.value.trim().length < 2)) bad = true;
    if (!receiptData) { $("#paidErr").hidden = false; bad = true; }
    if (bad) return;
    busy = true;
    const btn = $("#confirm"); btn.disabled = true;
    const msgs = await reconcile();
    if (msgs.length) { btn.disabled = false; busy = false; go(1); return; }
    await placeOrder(payer.value.trim());
    if (!placed) { btn.disabled = false; busy = false; }
  });

  /* ---------- Commande ---------- */
  function orderRef() {
    return "AFW-" + Date.now().toString(36).toUpperCase().slice(-5) + Math.random().toString(36).toUpperCase().slice(2, 4);
  }

  function waMessage(o) {
    const lines = o.items.map((i) => `• ${i.name} — ${i.size} × ${i.qty} = ${fmt(i.price * i.qty)}`);
    return [
      `Bonjour AURAFORTHEWIN, nouvelle commande ${o.id}`, "",
      ...lines, "",
      `Total payé via Wave : ${fmt(o.total)}`,
      `Wave (nom/numéro) : ${o.payer}`, "",
      `Nom : ${o.customer.name}`, `Tél : ${o.customer.phone}`,
      o.customer.mode === "retrait" ? "Réception : retrait" : `Livraison : ${o.customer.address}, ${o.customer.city}`,
      o.customer.note ? `Note : ${o.customer.note}` : ""
    ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  }

  async function placeOrder(payer) {
    const items = Cart.items.map((i) => { const p = byId(i.id); return { id: p.id, name: p.name, size: i.size, qty: i.qty, price: p.price }; });
    const order = { id: orderRef(), date: new Date().toISOString(), items, subtotal: Cart.subtotal(), shipping: CFG.shippingFee || 0, fee: Cart.fee(), total: Cart.total(), payer, method: "Wave", customer: data, receipt: receiptData };

    try {
      const all = JSON.parse(localStorage.getItem("afw_orders") || "[]"); all.push({ ...order, receipt: undefined });
      localStorage.setItem("afw_orders", JSON.stringify(all));
    } catch (e) {}

    /* envoi à la boutique : le serveur recalcule les prix, vérifie le stock et enregistre la commande */
    if (CFG.api) {
      try {
        const r = await fetch(CFG.api + "/order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(order) });
        const j = await r.json().catch(() => null);
        if (r.status === 409 || (j && j.error === "stock")) {
          await reconcile();
          toast("Un article vient de se vendre : vérifie ton panier.");
          go(1); return;
        }
        if (r.status === 400 && j && j.message) { toast(j.message); go(1); return; }
        if (r.status === 429) { toast("Trop de tentatives, réessaie dans quelques minutes."); return; }
        /* autre erreur serveur : on confirme quand même, la commande part aussi par WhatsApp */
      } catch (e) { /* réseau coupé : même chose */ }
    }

    placed = true;
    renderSummary(order.items.map((i) => ({ id: i.id, size: i.size, qty: i.qty })), order.total, order.subtotal);
    $("#orderId").textContent = order.id;
    $("#doneTel").textContent = data.phone;

    const acts = $("#doneActions");
    if (CFG.whatsapp) {
      const url = `https://wa.me/${CFG.whatsapp}?text=${encodeURIComponent(waMessage(order))}`;
      acts.innerHTML = `<a class="btn btn--wave btn--block" href="${url}" target="_blank" rel="noopener">Envoyer ma commande sur WhatsApp</a>
        <p class="done__hint">Recommandé : ça accélère la vérification de ton paiement.</p>`;
    } else acts.innerHTML = "";

    Cart.clear();
    $("#summary").classList.add("summary--done");
    go(3);
  }
})();
