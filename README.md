# AURAFORTHEWIN — boutique + admin

Un seul projet Cloudflare :
- **la boutique** (dossier `public/`) à l'adresse du site ;
- **l'API** (`src/`) : enregistre les commandes, gère le stock et les prix dans une base D1, envoie l'email ;
- **l'admin** à l'adresse `/admin/` : tableau de bord, commandes à valider, stock, journal, export Excel.

## Modifier le site plus tard
- Photos / noms / tailles / prix de départ : `public/js/products.js` (+ images dans `public/img/`).
  Les nouveaux articles apparaissent tout seuls dans le stock (10 pièces par taille au départ).
- Les prix et stocks se changent ensuite directement dans l'admin.
- Chaque modification enregistrée sur GitHub met le site à jour automatiquement.

## Sécurité
- Identifiants admin = secrets Cloudflare (jamais dans le code). 5 mauvais essais = blocage 15 min.
- Session de 8 h, cookie protégé. Prix et stock recalculés côté serveur pour chaque commande.
