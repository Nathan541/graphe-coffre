// Assemble plugin/main.js et plugin/styles.css à partir de src/ (aucune dépendance) : node build.js
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const engine = fs.readFileSync(path.join(root, "src", "neuron-graph.js"), "utf8");
const plugin = fs.readFileSync(path.join(root, "src", "plugin.js"), "utf8");
const header = "/* Graphe du coffre : fichier assemblé par build.js à partir de src/. Ne pas modifier à la main. */\n";
// Le moteur est enfermé dans une fonction : il expose NeuronGraph sans toucher à module.exports.
const wrapped = `const NeuronGraph = (function () {\n  var module;\n  var self = {};\n${engine}\n  return self.NeuronGraph;\n})();\n`;
fs.writeFileSync(path.join(root, "plugin", "main.js"), header + wrapped + "\n" + plugin);

global.window = {};
global.self = {};
delete require.cache[require.resolve("./src/neuron-graph.js")];
const NG = require("./src/neuron-graph.js");
const viewCss = `
.graphe-coffre-content { padding: 0 !important; overflow: hidden; position: relative; }
.graphe-coffre-stage { position: absolute; inset: 0; outline: none; }
/* Page ouverte par-dessus le graphe : elle s'avance à peine, comme posée devant lui. */
.graphe-page-entree .view-content, .graphe-page-entree .view-header { animation: graphe-page-entree .24s cubic-bezier(.2, .8, .2, 1); }
@keyframes graphe-page-entree { from { opacity: 0; transform: scale(.985); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .graphe-page-entree .view-content, .graphe-page-entree .view-header { animation: none; } }
/* Fichier ou dossier qui a le clavier dans l'explorateur : contour d'accentuation, au lieu du gris d'Obsidian, proche du fond actif. */
body:not(.is-phone) .workspace-leaf.mod-active .tree-item-self:is(.nav-file-title, .nav-folder-title).has-focus { box-shadow: 0 0 0 2px var(--interactive-accent); }
/* Page d'un fichier qui n'est pas une note, ou d'un dossier sans note : mêmes largeur, marges et titre qu'une note. */
.graphe-page { overflow-y: auto; padding: var(--file-margins, 32px); }
.graphe-page-feuille { max-width: var(--file-line-width, 700px); margin: 0 auto; }
.graphe-page-type { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: var(--font-ui-small, 13px); color: var(--text-muted); }
.graphe-page-chemin { color: var(--text-faint); }
.graphe-page-feuille .graphe-page-titre { margin: 6px 0 0; font-family: var(--inline-title-font, inherit); font-size: var(--inline-title-size, 1.8em); font-weight: var(--inline-title-weight, 700); line-height: var(--inline-title-line-height, 1.2); color: var(--inline-title-color, var(--text-normal)); overflow-wrap: anywhere; }
.graphe-page-resume { margin: 12px 0 0; color: var(--text-muted); line-height: var(--line-height-normal, 1.5); }
.graphe-page-feuille .graphe-page-ouvrir { margin-top: 20px; }
.graphe-page-liste { display: flex; flex-direction: column; margin: 20px -10px 0; }
.graphe-page-liste .graphe-page-ligne { display: flex; align-items: center; justify-content: flex-start; gap: 10px; width: 100%; height: auto; min-height: 34px; padding: 6px 10px; font-size: var(--font-text-size, 16px); text-align: left; white-space: normal; overflow-wrap: anywhere; color: var(--text-normal); background: none; border: 0; border-radius: var(--radius-s, 4px); box-shadow: none; cursor: pointer; }
.graphe-page-liste .graphe-page-ligne:hover { background: var(--background-modifier-hover); }
.graphe-page-icone { display: inline-flex; flex: none; color: var(--text-muted); }
/* Mobile, graphe affiché : en-tête et zone de statut de la couleur du fond du graphe. */
body.is-mobile.graphe-coffre-chrome,
body.is-mobile.graphe-coffre-chrome .app-container,
body.is-mobile.graphe-coffre-chrome .horizontal-main-container,
body.is-mobile.graphe-coffre-chrome .workspace,
body.is-mobile.graphe-coffre-chrome .workspace-split.mod-root,
body.is-mobile.graphe-coffre-chrome .workspace-split.mod-root .workspace-tabs,
body.is-mobile.graphe-coffre-chrome .workspace-split.mod-root .workspace-tab-container,
body.is-mobile.graphe-coffre-chrome .workspace-split.mod-root .workspace-leaf:has(> .workspace-leaf-content[data-type="graphe-coffre-view"]),
body.is-mobile.graphe-coffre-chrome .workspace-leaf-content[data-type="graphe-coffre-view"],
body.is-mobile.graphe-coffre-chrome .workspace-leaf-content[data-type="graphe-coffre-view"] .view-header { background-color: var(--graphe-coffre-bg) !important; }
body.is-mobile.graphe-coffre-chrome .workspace-leaf-content[data-type="graphe-coffre-view"] .view-header { border-bottom-color: transparent !important; box-shadow: none !important; }
body.is-mobile.graphe-coffre-chrome-dark .workspace-leaf-content[data-type="graphe-coffre-view"] .view-header { color: #dadada; --icon-color: #dadada; }
`;
fs.writeFileSync(path.join(root, "plugin", "styles.css"), `/* Graphe du coffre : généré par build.js */\n${NG.CSS.trim()}\n${viewCss}`);
console.log("plugin/main.js et plugin/styles.css assemblés");
