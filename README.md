# Graphe du coffre

Module Obsidian qui affiche le coffre en graphe 3D : filaments courbes multicolores qui ondulent, nœuds lumineux, rotation lente, bascule 2D / 3D. Fonctionne sur ordinateur et sur mobile, en WebGL pur, sans bibliothèque.

## Lecture du graphe

- Le centre blanc est le coffre. Chaque dossier de premier niveau a sa couleur (spectre arc-en-ciel) et forme une gerbe.
- Les dossiers et les notes sont reliés par l'arborescence. Les liens `[[ ]]` entre notes sont des filaments qui traversent les gerbes.
- Les petits filaments ondulants autour des nœuds sont décoratifs. Leur nombre augmente avec le nombre de liens de la note.
- `Index du coffre.md` (module « Index du coffre ») est exclu.

## Utilisation

- Ouvrir : icône en orbite dans la barre latérale, ou commande « Graphe du coffre : Ouvrir le graphe du coffre ».
- Tourner : glisser. Zoomer : molette ou pincement. En 2D, glisser déplace la vue.
- Toucher ou cliquer un nœud : ses voisins ressortent et une fiche apparaît. « Ouvrir », ou un second toucher, ouvre la note dans un nouvel onglet.
- « Passer en 2D / 3D » et « Figer / Animer » en haut de la vue.
- Le graphe se met à jour tout seul après une création, une suppression, un renommage ou un changement de liens.

## Structure

- `src/neuron-graph.js` : moteur de rendu (disposition, filaments, shaders, gestes). Utilisable seul dans une page web.
- `src/plugin.js` : la vue Obsidian.
- `build.js` : assemble `plugin/main.js` et `plugin/styles.css` (`npm run build`, aucune dépendance).
- `prototype/` : page de démonstration (`node prototype/serve.js`, puis http://localhost:8765/) et essai du module assemblé (`plugin-test.html`).

## Installation

Copier `plugin/manifest.json`, `plugin/main.js` et `plugin/styles.css` dans `<coffre>/.obsidian/plugins/graphe-coffre/`, puis activer « Graphe du coffre » dans Réglages, Modules complémentaires.

## Tests

`npm test` (Node 20 ou plus).
