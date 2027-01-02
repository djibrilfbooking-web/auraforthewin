/* ============================================================
   AURAFORTHEWIN — CONFIGURATION DE LA BOUTIQUE
   Modifie ce fichier pour brancher tes vrais contacts.
   ============================================================ */
window.AFW_CONFIG = {
  brand: "AURAFORTHEWIN",
  currency: "FCFA",

  /* Lien de paiement Wave marchand (lu depuis ton QR code).
     Le montant de la commande est ajouté automatiquement (?amount=...). */
  waveLink: "https://pay.wave.com/m/M_sn_2hz2S1hg7LDm/c/sn/",

  /* Frais Wave (en %) ajoutés au montant : le client paie prix + frais (ex. 10 000 → 10 100). */
  waveFeePct: 1,

  /* Ton numéro WhatsApp pour recevoir les commandes, au format international
     sans + ni espaces. Exemple : "221771234567". Laisse vide pour désactiver. */
  whatsapp: "221767895651",

  /* Lien Instagram / TikTok (laisse vide pour masquer) */
  instagram: "https://www.instagram.com/auraforthewin",
  tiktok: "",

  /* Email de contact (laisse vide pour masquer) */
  email: "",

  /* Adresse de l'API de la boutique (même site). Elle enregistre les commandes, lit le stock et les prix. */
  api: "/api",

  /* Frais de livraison fixes (0 = gratuits / à confirmer par message) */
  shippingFee: 0
};
