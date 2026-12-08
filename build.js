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
.graphe-coffre-stage { position: absolute; inset: 0; }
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
