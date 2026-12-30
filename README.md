# Graphe du coffre

Module Obsidian qui affiche le coffre en graphe 3D : filaments blancs, lumières qui circulent entre les pages, poussière d’espace, rotation lente, fond du thème Obsidian, bascule 2D / 3D. Fonctionne sur ordinateur et sur mobile, en WebGL pur, sans bibliothèque.

## Lecture du graphe

- Les dossiers de premier niveau qui contiennent au moins un fichier sont répartis autour du centre sans se chevaucher.
- Chaque dossier de premier niveau a sa couleur et forme une gerbe, signalée par un grand numéro (« 01 ») et son titre en dessous. Le bloc grandit et rétrécit avec le zoom.
- Palette unique pour le graphe, la légende et sa jauge : `#d7370f`, `#fff15a`, `#ef74db`, `#162afb`, `#63f1ff`, `#50f471` (d'après la série « Neurones » de Colorpong). La jauge est proportionnelle au nombre de fichiers de chaque dossier (nombre au survol). Un dossier de premier niveau sans aucun fichier n'apparaît ni dans la légende, ni dans le graphe.
- Une sphère de poussière très fine entoure le graphe. L'intérieur reste dégagé, le reste de la poussière flotte à l'extérieur. Curseurs « Intensité des poussières » et « Quantité de poussières » (×0 à ×4 chacun), partie « Univers ».
- Les dossiers et les notes sont reliés par l'arborescence. Les liens `[[ ]]` entre notes, ceux du contenu des pages comme ceux des propriétés, sont des filaments qui traversent les gerbes.
- Les liens des PDF et des images (par exemple les personnes indiquées dans leurs propriétés) sont lus dans `Index du coffre.json`, tenu à jour par le module « Index du coffre », et dessinés comme ceux des notes. Le graphe les relit à chaque mise à jour de cet index.
- Toutes les liaisons sont blanches (de la couleur du texte sur un fond clair). Celles entre pages et fichiers (liens, propriétés, PDF et images) sont plus présentes que celles de l'arborescence. Une longue liaison s'atténue en son milieu, et celles d'une page très reliée sont plus fines, pour que l'ensemble reste lisible. Le curseur « Liaisons entre pages » (partie « Liens » des réglages) règle leur opacité, indépendamment de « Opacité » qui ne concerne que l'arborescence. À 0, elles ne sont plus dessinées. « Épaisseur des liaisons » règle la finesse de toutes les liaisons, de ×0,2 (très fines, presque effacées) à ×4, en pixels de l'écran, la même à tous les zooms.
- Une petite lumière blanche parcourt chaque lien entre deux pages, de celle qui cite vers celle qui est citée : une page qui a un rétrolien reçoit donc des lumières. Curseurs « Intensité des lumières » (0 pour les éteindre) et « Taille des lumières » (partie « Liens »). « Figer » les arrête.
- En option, éteints par défaut : des halos rouges et orange, petits ronds de lumière discrets au loin derrière la sphère, le plus présent en haut à droite, leur cœur clair tourné vers le graphe. Leur dégradé vient de « Static Radial Gradient » de [Paper Shaders](https://shaders.paper.design) (licence Apache 2.0, voir `third-party/paper-shaders`). Ils suivent le zoom sans jamais quitter l'écran, les plus lointains moins vite, et le graphe passe devant. Curseurs « Intensité des halos » (0 = éteints), « Nombre de halos » et « Taille des halos », partie « Univers ».
- Noms affichés, indépendants du zoom : en vue d'ensemble, les dossiers de premier niveau ; dossier ouvert, son contenu direct (sous-dossiers, notes et fichiers). Le nœud survolé ou sélectionné est toujours nommé. Les noms ne se chevauchent pas : chacun prend l'une des huit places autour de son point, par ordre d'importance (survol, sélection, dossiers de premier niveau, dossiers, puis notes les plus reliées), et s'écarte s'il n'y a plus de place, un trait fin le reliant alors à son point. Un nom trop long est coupé par « … » (nom complet au survol). Taille minimale 10 px.
- Hiérarchie des noms : tous de la couleur du titre sous les numéros ; échelle de ratio 1,25 selon la profondeur dans l'arborescence (titre du dossier de premier niveau 16 px à la vue de départ, puis 12,8, 10,2 et 8,2 px ; un fichier est 0,85 fois plus petit qu'un dossier du même niveau), tous les noms d'une gerbe grossissant ensemble au zoom.
- Tous les dossiers ont leur point et leur nom (réglage « Noms affichés : Dossiers »), sous-dossiers compris, même vides, reliés à leur dossier parent.
- La racine du coffre et les fichiers `Index du coffre.md` et `Index du coffre.json` (module « Index du coffre ») ne sont pas dessinés. Ils restent visibles dans l'explorateur de fichiers. Les autres fichiers posés à la racine sont des points neutres, sans groupe dans la légende.

## Utilisation

- Ouvrir : icône en orbite dans la barre latérale, ou commande « Graphe du coffre : Ouvrir le graphe du coffre ».
- Tourner : glisser. Zoomer : molette ou pincement. En 2D, glisser déplace la vue.
- Toucher ou cliquer un nom de la légende : focus sur ce dossier (caméra centrée sur ses nœuds, le reste atténué). Un second toucher sur le même nom, ou un toucher dans le vide, revient à la vue d'ensemble.
- Toucher ou cliquer un dossier dans l'explorateur de fichiers d'Obsidian : le graphe passe au premier plan, centré sur ce dossier, sous-dossiers compris. Sur ordinateur, le dossier reste entouré dans l'explorateur et garde le clavier. Si « Index du coffre » le permet, ses propriétés s'affichent dans son panneau. Toucher le vide de l'explorateur, hors de tout dossier ou fichier, affiche la vue d'ensemble du coffre. La flèche de l'explorateur ne fait que déplier ou replier.
- Page d'un dossier (ordinateur) : clic droit sur le dossier dans l'explorateur, « Ouvrir la page du dossier ». C'est la note du même nom qu'il contient, sinon une page qui liste son contenu (fichiers du plus récemment modifié au plus ancien).
- Cliquer un fichier dans l'explorateur (ordinateur) : sa page s'ouvre en plein écran par-dessus le graphe, dans un onglet créé une fois puis réutilisé, et le graphe se centre derrière elle sur ce fichier. Le clavier reste sur le fichier, entouré dans l'explorateur : les touches le visent lui (Supprimer, Entrée pour renommer, flèches), pas le texte de la page. Un clic dans la page y met le curseur et retire le contour. Cmd, Ctrl, Maj ou Alt gardent le comportement habituel d'Obsidian, de même que le mobile.
- PDF, image et tout fichier qu'Obsidian sait afficher : ouvert directement, comme une note.
- Fichier d'une autre application (Google Sheets, Docs, Slides, Figma, etc.) : au lieu de quitter Obsidian, une page s'affiche comme pour une note, avec son nom, son résumé et un bouton qui ouvre le fichier (dans Google pour un fichier Google, sinon dans l'application de l'ordinateur).
- Dossier ouvert : son nom (précédé de son numéro pour un dossier de premier niveau) s'affiche en haut à droite, en glissant depuis le nom touché. Toucher ce titre remonte d'un niveau.
- Toucher ou cliquer un point-dossier dans le graphe : focus sur ce dossier, et l'explorateur de fichiers révèle le même dossier (parents dépliés, dossier déplié, défilement jusqu'à lui ; barre latérale rouverte sur ordinateur).
- Échap, depuis une page qui recouvre le graphe, depuis le graphe ou depuis l'explorateur de fichiers : ferme les réglages s'ils sont ouverts, sinon ramène au graphe à la vue par défaut (vue globale avec de l'air autour du graphe, focus et sélection levés, zoom et inclinaison d'origine). Dans un champ de saisie, un menu ou une fenêtre d'Obsidian, Échap garde son rôle habituel.
- Cmd+F, où que soit le clavier : même effet qu'Échap, puis le curseur se place dans la barre de recherche (module « Recherche Évazion », sinon la recherche d'Obsidian). Le module pose ce raccourci une seule fois, il se change ensuite dans Réglages, Raccourcis clavier (« Revenir au graphe et rechercher »). La recherche dans la note reste dans son menu « ••• ».
- Supprimer, devant le graphe (fichier sélectionné) ou quand un fichier ou un dossier est entouré dans l'explorateur : l'élément va à la corbeille, sans confirmation. Un dossier part avec tout son contenu, et un message dit combien d'éléments. Un dossier de premier niveau n'est jamais supprimé ainsi, sauf s'il est vide, et un dossier ouvert dans le graphe n'est pas visé. Quand le curseur est dans la page, la touche efface du texte comme d'habitude.
- Nouvelle note (Cmd+N, bouton d'Obsidian, iPhone) : créée dans le dossier « Inbox » (ou « Boîte de réception ») de la racine, avec ou sans numéro devant. Le module règle pour cela l'emplacement des nouvelles notes d'Obsidian, et le suit si le dossier change de nom. Un autre dossier choisi dans les réglages est respecté.
- Note écrite sur un autre appareil et arrivée à la racine, ou dans un autre dossier de premier niveau appelé « inbox » : le module la déplace dans la boîte de réception, sur ordinateur, dès qu'elle n'est plus ni ouverte ni modifiée depuis deux minutes. Les notes déjà à la racine à l'installation, et celles qu'on y déplace à la main, y restent.
- Clic droit sur un fichier ou un dossier de l'explorateur, « Révéler dans le graphique » (à côté de « Révéler dans le Finder ») : le graphe passe au premier plan, centré sur cet élément. Un élément archivé et masqué fait réapparaître les archives.
- Menu « ••• » en haut d'une page, « Ouvrir dans le graphe » : le graphe passe au premier plan, centré sur cette page (sur ordinateur, la page s'affiche aussi dans le panneau à droite du graphe).
- Toucher ou cliquer une note ou un fichier dans le graphe : la caméra se centre dessus et s'en approche, ses voisins ressortent, et la page s'affiche dans le panneau à droite du graphe (sur mobile, dans un nouvel onglet). Le bouton « Ouvrir » de la fiche fait de même.
- « Afficher les archives » ou « Masquer les archives » : les éléments dont la propriété `état` vaut `Archivé` sont masqués par défaut. Le bouton n'existe qu'avec le module « Index du coffre » 0.19.0 ou plus, et agit aussi sur l'explorateur de fichiers.
- « Passer en 2D / 3D », « Figer / Animer » et « Réglages » en haut de la vue sur ordinateur, et dans le menu « ••• » de l'onglet (seul accès sur mobile, où les boutons sont masqués et la légende remontée au-dessus de la barre de navigation).
- Réglages (enregistrés dans `data.json` du module) : fond (Gris Claude, Crépuscule, Nuit, Noir pur, thème Obsidian) et assombrissement, courbure, ondulation, opacité et épaisseur des liens, taille des nœuds, noms affichés, espacement, répulsion hiérarchique (0 % = forme compacte ; à 100 % un sous-dossier est 3 fois plus loin de son parent et un fichier 2 fois plus loin de son dossier, le graphe s'agrandissant au lieu de se tasser ; 30 % par défaut), lumières, halos (éteints par défaut), intensité et quantité des poussières, sphère et sa distance, rotation automatique, légende.
- Le graphe se met à jour tout seul après une création, une suppression, un renommage ou un changement de liens. Le dossier ouvert, le fichier sélectionné et le cadrage restent alors en place.

## Structure

- `src/neuron-graph.js` : moteur de rendu (disposition, filaments, shaders, gestes). Utilisable seul dans une page web.
- `src/plugin.js` : la vue Obsidian, la page des fichiers et des dossiers, les clics de l'explorateur. Pour un autre module : `app.plugins.plugins["graphe-coffre"].returnToGraph()` ramène au graphe en vue globale, `graph.getSelected()` donne l'élément sélectionné.
- `build.js` : assemble `plugin/main.js` et `plugin/styles.css` (`npm run build`, aucune dépendance).
- `prototype/` : page de démonstration (`node prototype/serve.js`, puis http://localhost:8765/) et essai du module assemblé (`plugin-test.html`).

## Installation

Depuis la version 0.18.0, les anciennes valeurs d'opacité des liens ne sont pas reprises : elles étaient réglées pour des liens colorés.

Copier `plugin/manifest.json`, `plugin/main.js` et `plugin/styles.css` dans `<coffre>/.obsidian/plugins/graphe-coffre/`, puis activer « Graphe du coffre » dans Réglages, Modules complémentaires.

## Tests

`npm test` (Node 20 ou plus).
