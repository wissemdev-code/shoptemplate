# Boutique e-commerce (template)

Template de boutique en ligne développé avec Vite, avec catalogue, panier, gestion des stocks, parcours de commande et affichage responsive.

> Projet d'entraînement. Les produits, prix, stocks, délais et images sont des exemples. Le paiement n'est pas branché et le site ne doit pas être mis en ligne pour la vente en l'état.

## Fonctionnalités

- Catalogue et fiches produits
- Panier (ajout, modification, suppression, total)
- Gestion des stocks
- Parcours de commande jusqu'à l'étape de paiement
- Affichage responsive (mobile, tablette, ordinateur)

## Structure du projet

- `src/` : code de l'application
- `public/` : fichiers statiques (images, icônes)
- `server/` et `shared/` : API et logique partagée
- `tests/` : tests automatisés
- `docs/` : documentation

## Prérequis

- Node.js 22.13 ou plus récent
- npm

## Installation

```bash
npm install
```

Copie `.env.example` en `.env` si tu dois configurer des variables d'environnement. Ne commite jamais ton `.env`.

## Lancer en local

```bash
npm run dev
```

Le site est accessible sur l'adresse affichée dans le terminal (généralement http://localhost:5173).

## Pistes d'amélioration

- Rendre le nom de la boutique, les couleurs et les produits configurables
- Brancher un prestataire de paiement (Stripe, PayPal)
- Ajouter les pages légales (mentions légales, CGV, politique de retour)
## Identité et SEO

Nom de travail : **Myrte & Mousse**. Signature : **« Grandir, à son rythme. »** Le nom, le domaine et la disponibilité de marque restent à vérifier. Le site comprend des métadonnées par page, des textes alternatifs, des URL lisibles, des données structurées `WebSite` et un `robots.txt` provisoire. Aucun domaine canonique ni sitemap n’est publié sans domaine de production confirmé.
