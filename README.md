# Myrte & Mousse

Boutique de prévisualisation en français autour du bouturage, du rempotage et des accessoires de soin des plantes d’intérieur. Le catalogue et les prix sont des hypothèses de travail : le site ne doit pas être présenté comme ouvert à la vente avant validation des fournisseurs, des visuels, du stock et du cadre légal.

## Démarrer en local

Prérequis : Node.js 22.13+ et npm.

```powershell
npm install
npm run dev
```

Le front Vite est disponible sur `http://localhost:5173`, l’API Express sur `http://localhost:3001`. Le panier et les favoris sont conservés dans le stockage local du navigateur. Les stocks inconnus restent affichés comme « à confirmer ».

```powershell
npm test
npm run lint
npm run build
```

`npm start` démarre l’API et sert également `dist` après un build.

## Données et commandes

Le catalogue unique est `shared/products.json`. Ne le mettez à jour qu’après avoir vérifié l’offre fournisseur et les caractéristiques réelles de chaque SKU.

Les stocks sont initialisés à `NULL` (inconnus), jamais artificiellement positifs. Après réception et comptage physique du stock, une quantité peut être fixée ainsi :

```powershell
npm run inventory:set -- glass-propagation-station style-b1 12
```

Répéter pour chaque variante vérifiée. Le serveur réserve les unités dans SQLite avant de demander une session de paiement et les remet à disposition après échec de création ou expiration de la session Stripe.

## Paiement et livraison

Copier `.env.example` vers `.env`, puis renseigner les vraies valeurs côté serveur. Les paramètres obligatoires pour activer le checkout sont :

- `STRIPE_SECRET_KEY` et `STRIPE_WEBHOOK_SECRET` (clés Stripe secrètes, jamais préfixées `VITE_`).
- `STRIPE_AUTOMATIC_TAX=true` après configuration de Stripe Tax pour les pays desservis.
- `PUBLIC_SITE_URL` avec l’URL réelle du site.
- `STORE_READY=true` uniquement après validation des produits, des photos, des obligations légales et des paramètres commerciaux.
- `SHIPPING_FLAT_CENTS`, `SHIPPING_FREE_FROM_CENTS` et `SHIPPING_COUNTRIES` après validation des coûts et des destinations.

Configurer Stripe Tax et le webhook Stripe vers `/api/stripe/webhook` pour les événements `checkout.session.completed`, `checkout.session.async_payment_succeeded` et `checkout.session.expired`. Vérifier ensuite une commande de test de bout en bout. L’état « payé » n’est écrit qu’après vérification Stripe ou signature valide du webhook.

Le checkout renvoie explicitement une erreur `503` tant que les paramètres requis ne sont pas présents. Les commandes et leurs lignes sont conservées dans `data/store.sqlite`; protéger la base et ses sauvegardes comme des données personnelles et opérationnelles. Aucun compte client ni console d’administration des commandes n’est fourni dans cette première version.

Les promotions ne fonctionnent que si `PROMO_CODE` et `PROMO_PERCENT` sont définis côté serveur; le pourcentage est limité à 50 %. La newsletter n’enregistre aucune adresse. Le formulaire contact prépare un message dans l’application de messagerie, uniquement après définition de `VITE_PUBLIC_CONTACT_EMAIL` au build.

## Avant toute mise en ligne

Voir [l’étude de marché et le sourcing](./docs/recherche-marche-et-sourcing.md) et compléter au minimum :

- les références exactes, fournisseurs, factures, coûts rendus, délais, échantillons et niveaux de stock;
- les photos réelles et les autorisations écrites des vendeurs, avec crédits et sources traçables;
- les prix TTC, taxes, politique de livraison/retour, service client et adresse de retour;
- toutes les mentions légales et CGV; remplacer chaque champ `[À COMPLÉTER]`;
- la notice de confidentialité, le médiateur, les informations de l’entreprise et les coordonnées réelles;
- la configuration Stripe en mode test, les webhooks, les pays autorisés et le domaine HTTPS;
- le domaine, la disponibilité du nom auprès de l’INPI et les comptes de communication.

Les pages légales actuellement présentes sont des trames explicites, pas un avis juridique ni des conditions contractuelles prêtes à publier. Les photos dans `public/images` sont des images végétales d’ambiance, jamais des photos des références vendues.

## Identité et SEO

Nom de travail : **Myrte & Mousse**. Signature : **« Grandir, à son rythme. »** Le nom, le domaine et la disponibilité de marque restent à vérifier. Le site comprend des métadonnées par page, des textes alternatifs, des URL lisibles, des données structurées `WebSite` et un `robots.txt` provisoire. Aucun domaine canonique ni sitemap n’est publié sans domaine de production confirmé.
