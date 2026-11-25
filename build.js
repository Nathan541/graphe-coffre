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
`;
fs.writeFileSync(path.join(root, "plugin", "styles.css"), `/* Graphe du coffre : généré par build.js */\n${NG.CSS.trim()}\n${viewCss}`);
console.log("plugin/main.js et plugin/styles.css assemblés");
