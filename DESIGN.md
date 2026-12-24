# DESIGN.md — Viamap · HubPerso (`@google`)

Référence unique de style partagée pour **Viamap** (compatible **Tailwind CSS v4 `@theme`**, **tweakcn**, **Google Stitch** et agents de code).

## 1. Principes visuels
- **Mode sombre par défaut (`#0F1012`)**, avec bascule mode clair (`#F6F8FC`).
- **Cartes plates sobres** : les cartes reposent sur `--bg` avec un fond `--surface` (`#181A1E`), rayon `20px`, **sans bordure lourde ni empilement de cartes bordées**. Au survol interactif, la surface passe doucement à `--surface-elevated` (`#22252B`) en `180ms`.
- **Séparateurs fins (`1px solid var(--divider)`)** : utilisés à l’intérieur des listes et groupes pour séparer les lignes, plutôt que des sous-boîtes répétitives.
- **Zéro couleur codée en dur** : toutes les surfaces, textes et états sémantiques consomment les variables CSS centrales définies dans `src/index.css` et `tokens.json`.

## 2. Palette `@google`
| Rôle | Sombre (défaut) | Clair | Teinte (`12%` sombre / `10%` clair) |
| --- | --- | --- | --- |
| Fond (`--bg`) | `#0F1012` | `#F6F8FC` | — |
| Cartes (`--surface`) | `#181A1E` | `#FFFFFF` | — |
| Survol / Élevé (`--surface-2`) | `#22252B` | `#EEF2F7` | — |
| Texte principal (`--tx`) | `#E3E3E3` | `#1F1F1F` | — |
| Texte secondaire (`--tx-2`) | `#C4C7C5` | `#444746` | — |
| Texte discret (`--tx-3`) | `#8E918F` | `#5F6368` | — |
| Séparateur (`--divider` / `--border`) | `rgba(255,255,255,0.08)` | `rgba(0,0,0,0.08)` | — |
| Accent (`--accent` / `--blue`) | `#A8C7FA` | `#0B57D0` | `rgba(168,199,250,0.12)` |
| Positif (`--positive` / `--green`) | `#81C995` | `#137333` | `rgba(129,201,149,0.12)` |
| Alerte (`--alert` / `--red`) | `#F28B82` | `#B3261E` | `rgba(242,139,130,0.12)` |
| Attention (`--warning` / `--amber`) | `#FDD663` | `#9A6700` | `rgba(253,214,99,0.12)` |

## 3. Typographie & chiffres
- **Titres** : `Plus Jakarta Sans`, graisse `700`, crénage `-0.02em`, `text-wrap: balance`.
- **Corps & interfaces** : `Roboto`, graisses `400 / 500`, `15px / 1.55`, antialiasing soigné.
- **Chiffres, prix `$ CAD`, heures et distances** : `font-variant-numeric: tabular-nums` systématique.
- **Code / identifiants techniques** : police monospace système sur fond `--accent-tint` (`--r-inner`).

## 4. Géométrie Material 3 (3 rayons stricts)
- **Interne (`--r-inner`)** : `12px` — champs, filtres, miniatures, callouts.
- **Cartes (`--r-card`)** : `20px` — cartes, blocs KPI, panneaux, modales.
- **Pastilles & CTA (`--r-pill`)** : `999px` — boutons principaux, indicateurs d’étapes numérotés (`28px`), pastilles d’état.

## 5. Mouvement
- **Courbe unique** : `cubic-bezier(0.22, 1, 0.36, 1)`.
- **Micro-interactions** : `180ms` (fond, couleur, léger recul au clic).
- **Apparition discrète** : `settleIn` (`translateY(8px) → 0`, `420ms`, `opacity: 1` garanti).
- **Accessibilité** : respect strict de `prefers-reduced-motion: reduce`.
