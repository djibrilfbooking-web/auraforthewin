/* Email de notification à chaque commande (service Resend). */

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => new Intl.NumberFormat("fr-FR").format(n).replace(/[\u202f\u00a0]/g, " ") + " FCFA";

export async function notifyOrder(env, order, items) {
  if (!env.RESEND_API_KEY || !env.NOTIFY_EMAIL) { console.log("Email non configuré (RESEND_API_KEY / NOTIFY_EMAIL)"); return; }
  const lines = items.map((i) => `${i.name} — ${i.size} × ${i.qty} = ${money(i.price * i.qty)}`);
  const where = order.mode === "retrait" ? "Retrait" : `Livraison : ${order.address}, ${order.city}`;
  const admin = (env.SITE_URL || "").replace(/\/$/, "") + "/admin/";
  const warn = order.flags ? `⚠ ${order.flags}` : "";
  const text = [
    `Nouvelle commande ${order.id} — ${money(order.toPay)}`, "", ...lines, "",
    `Client : ${order.customer_name} — ${order.phone}${order.email ? " — " + order.email : ""}`,
    where, order.note ? `Note : ${order.note}` : "", `Wave (nom/numéro) : ${order.payer}`, warn, "",
    `À valider dans l'admin : ${admin}`
  ].filter((l) => l !== "").join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#111">
    <h2 style="margin:0 0 4px">Nouvelle commande ${esc(order.id)}</h2>
    <p style="font-size:22px;margin:0 0 16px"><b>${esc(money(order.toPay))}</b> — à vérifier</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">${items.map((i) => `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${esc(i.name)}<br><small style="color:#666">Taille ${esc(i.size)} × ${i.qty}</small></td><td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right">${esc(money(i.price * i.qty))}</td></tr>`).join("")}</table>
    <p style="font-size:14px;line-height:1.6"><b>${esc(order.customer_name)}</b><br>${esc(order.phone)}${order.email ? "<br>" + esc(order.email) : ""}<br>${esc(where)}${order.note ? "<br><i>" + esc(order.note) + "</i>" : ""}<br>Wave : ${esc(order.payer)}</p>
    ${warn ? `<p style="background:#fff3cd;padding:8px 10px;font-size:14px">${esc(warn)}</p>` : ""}
    <p><a href="${esc(admin)}" style="background:#000;color:#fff;padding:12px 18px;text-decoration:none;display:inline-block">Ouvrir l'admin</a></p></div>`;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "AURAFORTHEWIN <onboarding@resend.dev>", to: [env.NOTIFY_EMAIL], subject: `Nouvelle commande ${order.id} — ${money(order.toPay)}`, html, text })
    });
    if (!r.ok) console.log("Resend a refusé l'email :", r.status, await r.text());
  } catch (e) { console.log("Envoi email impossible :", e && e.message); }
}
