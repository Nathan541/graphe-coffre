"use strict";
// Tests Node du module assemblé (plugin/main.js) avec un faux Obsidian. Le rendu WebGL est vérifié
// à part dans le navigateur (prototype/plugin-test.html).

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const { execFileSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
execFileSync(process.execPath, [path.join(ROOT, "build.js")]);

class TFile {
  constructor(p) {
    this.path = p;
    this.name = p.slice(p.lastIndexOf("/") + 1);
    const dot = this.name.lastIndexOf(".");
    this.extension = dot > 0 ? this.name.slice(dot + 1) : "";
    this.basename = dot > 0 ? this.name.slice(0, dot) : this.name;
  }
}
class Component {
  constructor() {
    this._events = [];
  }
  registerInterval(id) {
    id.unref();
  }
  registerEvent(ref) {
    this._events.push(ref);
  }
  registerDomEvent(el, type, cb) {
    this._dom = this._dom || [];
    this._dom.push({ el, type, cb });
  }
}
class Plugin extends Component {
  constructor(app) {
    super();
    this.app = app;
    this.views = {};
    this.commands = [];
    this.ribbons = [];
  }
  registerView(type, factory) {
    this.views[type] = factory;
  }
  async loadData() {
    return this.app.__data;
  }
  async saveData(d) {
    this.app.__data = d;
    this.app.__saves = (this.app.__saves || 0) + 1;
  }
  addCommand(c) {
    this.commands.push(c);
  }
  addRibbonIcon(icon, title, cb) {
    this.ribbons.push({ icon, title, cb });
  }
}
class ItemView extends Component {
  constructor(leaf) {
    super();
    this.leaf = leaf;
    this.app = leaf.app;
  }
}
class FileView extends ItemView {}
class Notice {}
const obsidian = { Plugin, ItemView, FileView, TFile, Notice };
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "obsidian") return obsidian;
  return originalLoad.call(this, request, parent, isMain);
};
globalThis.window = globalThis;

const Plugin_ = require(path.join(ROOT, "plugin", "main.js"));
const I = Plugin_.__internals;

// props : liens des propriétés (frontmatterLinks) par chemin de note, ex. { "a.md": ["B"] }.
function fakeApp(paths, resolved, props) {
  const files = paths.map((p) => new TFile(p));
  const opened = [];
  const handlers = {};
  const on = (name, cb) => {
    (handlers[name] = handlers[name] || []).push(cb);
    return { name };
  };
  return {
    opened,
    handlers,
    viewRegistry: { getTypeByExtension: (ext) => ({ md: "markdown", pdf: "pdf", png: "image" })[ext] },
    vault: {
      getFiles: () => files,
      getName: () => "coffre",
      getAbstractFileByPath: (p) => files.find((f) => f.path === p) || null,
      on
    },
    metadataCache: {
      resolvedLinks: resolved,
      on,
      getFileCache: (f) => (props && props[f.path] ? { frontmatterLinks: props[f.path].map((link) => ({ link })) } : {}),
      getFirstLinkpathDest: (link) => files.find((f) => f.path === link || f.path === `${link}.md` || f.basename === link) || null
    },
    workspace: {
      onLayoutReady: (cb) => cb(),
      on,
      getLeavesOfType: () => [],
      getLeaf: () => ({ openFile: async (f) => opened.push(f.path) })
    }
  };
}

test("le module s'exporte correctement et embarque le moteur", () => {
  assert.equal(typeof Plugin_, "function");
  assert.equal(typeof I.NeuronGraph.createNeuronGraph, "function");
  assert.equal(typeof I.NeuronGraph.buildGraphFromFiles, "function");
  assert.equal(I.VIEW_TYPE, "graphe-coffre-view");
});

test("collectVaultFiles : liens résolus, index exclu, ordre stable", () => {
  const app = fakeApp(["b.md", "a.md", "Index du coffre.md", "img.png", "P/x.md"], {
    "a.md": { "b.md": 1, "a.md": 1, "Index du coffre.md": 1 },
    "b.md": { "P/x.md": 2 },
    "Index du coffre.md": { "a.md": 1 }
  });
  app.vault.getFiles().push(new TFile("Index du coffre.json"));
  const files = I.collectVaultFiles(app);
  assert.deepEqual(files.map((f) => f.path), ["P/x.md", "a.md", "b.md", "img.png"]);
  assert.deepEqual(files.find((f) => f.path === "a.md").links, ["b.md"]);
  assert.equal(files.find((f) => f.path === "img.png").kind, "file");
  assert.equal(I.signature(files), I.signature(I.collectVaultFiles(app)));
});

test("collectVaultFiles : liens du contenu et des propriétés réunis, sans doublon", () => {
  const app = fakeApp(
    ["a.md", "b.md", "D/c.md", "Index du coffre.md", "img.png"],
    { "a.md": { "b.md": 1 } },
    { "a.md": ["b", "c", "Index du coffre", "absent", "a"], "img.png": ["b"] }
  );
  const files = I.collectVaultFiles(app);
  assert.deepEqual(files.find((f) => f.path === "a.md").links, ["D/c.md", "b.md"]);
  assert.deepEqual(files.find((f) => f.path === "img.png").links, [], "sans index, un fichier non Markdown n'a pas de lien");
});

test("collectVaultFiles : liens des PDF et images venus de « Index du coffre.json »", () => {
  const app = fakeApp(["a.md", "b.md", "img.png", "doc.pdf", "Index du coffre.md"], {});
  const fileLinks = new Map([
    ["img.png", ["b.md", "a.md", "b.md", "img.png", "Index du coffre.md"]],
    ["autre.png", ["a.md"]]
  ]);
  const files = I.collectVaultFiles(app, fileLinks);
  assert.deepEqual(files.find((f) => f.path === "img.png").links, ["a.md", "b.md"], "triés, sans doublon, ni lui-même ni l'index");
  assert.deepEqual(files.find((f) => f.path === "doc.pdf").links, []);
  assert.deepEqual(files.find((f) => f.path === "a.md").links, [], "les notes gardent leurs propres liens");
});

test("chargement : vue, commande, bouton, écoute des changements", async () => {
  const app = fakeApp(["a.md"], {});
  const plugin = new Plugin_(app);
  await plugin.onload();
  assert.ok(plugin.views[I.VIEW_TYPE]);
  assert.equal(plugin.commands[0].name, "Ouvrir le graphe du coffre");
  assert.equal(plugin.ribbons[0].title, "Graphe du coffre");
  assert.equal(app.handlers.resolved.length, 1, "resolved");
  assert.equal(app.handlers.delete.length, 2, "delete");
  // « rename » : mise à jour du graphe, plus suivi de la boîte de réception.
  assert.equal(app.handlers.rename.length, 3, "rename");
  // « create » : les mêmes, plus relecture de « Index du coffre.json » (0.14.0), comme « modify ».
  assert.equal(app.handlers.create.length, 3, "create");
  assert.equal(app.handlers.modify.length, 1, "modify");
  plugin.onunload();
});

// Onglet factice : note ouverte directement, ou page du module (setViewState).
function fakeLeaf(extra) {
  const leaf = {
    shown: [],
    containerEl: { clientWidth: 300, clientHeight: 300, contains: () => false },
    openFile: async (f) => leaf.shown.push(f.path),
    setViewState: async (v) => leaf.shown.push(`${v.type}:${v.state.file || v.state.folder}`),
    ...extra
  };
  return leaf;
}

test("page d'un élément : note, PDF et image tels quels, fichier d'une autre app et dossier sans note par leur page", async () => {
  const app = fakeApp(["P/P.md", "P/doc.gsheet", "P/img.png", "P/x.pdf", "P/m.fig"], {});
  // Un module peut déclarer les fichiers Google : ils quittent quand même Obsidian, donc page avec bouton.
  const known = app.viewRegistry.getTypeByExtension;
  app.viewRegistry.getTypeByExtension = (ext) => (ext === "gsheet" ? "google" : known(ext));
  const plugin = new Plugin_(app);
  const leaf = fakeLeaf();
  const get = app.vault.getAbstractFileByPath;
  await plugin.openPage(leaf, get("P/P.md"));
  await plugin.openPage(leaf, get("P/doc.gsheet"));
  await plugin.openPage(leaf, { path: "P", name: "P", children: [] });
  await plugin.openPage(leaf, { path: "Q", name: "Q", children: [] });
  for (const p of ["P/img.png", "P/x.pdf", "P/m.fig"]) await plugin.openPage(leaf, get(p));
  assert.deepEqual(leaf.shown, ["P/P.md", `${I.PAGE_TYPE}:P/doc.gsheet`, "P/P.md", `${I.PAGE_TYPE}:Q`, "P/img.png", "P/x.pdf", `${I.PAGE_TYPE}:P/m.fig`]);
});

test("bouton de la page d'un fichier : Google dans le navigateur, sinon Obsidian, sinon l'application du Mac", async () => {
  const app = fakeApp(["b.gsheet", "c.pdf", "d.fig"], {});
  app.vault.read = async () => JSON.stringify({ doc_id: "abc-12_Z" });
  const outside = [];
  app.openWithDefaultApp = (p) => outside.push(p);
  const plugin = new Plugin_(app);
  const leaf = fakeLeaf();
  const before = globalThis.open;
  globalThis.open = (url) => outside.push(url);
  try {
    for (const p of ["b.gsheet", "c.pdf", "d.fig"]) await plugin.openFileItself(app.vault.getAbstractFileByPath(p), leaf);
  } finally {
    globalThis.open = before;
  }
  assert.deepEqual(outside, ["https://docs.google.com/spreadsheets/d/abc-12_Z/edit", "d.fig"]);
  assert.deepEqual(leaf.shown, ["c.pdf"]);
  assert.equal(I.googleUrlFromStub('{"url":"https://exemple.com/x"}', { base: "" }), null, "adresse hors de Google refusée");
});

test("moteur : graphe construit à partir des fichiers", () => {
  const NG = I.NeuronGraph;
  const g = NG.buildGraphFromFiles(
    [
      { path: "1 Projets/A/A.md", links: ["2 Domaines/B.md", "2 Domaines/B.md"] },
      { path: "2 Domaines/B.md", links: ["1 Projets/A/A.md"] },
      { path: "racine.md", links: [] },
      { path: "img.png", links: [] }
    ],
    { rootLabel: "Coffre" }
  );
  assert.equal(g.nodes[0].kind, "root");
  assert.deepEqual(g.groups.map((x) => x.name), ["1 Projets", "2 Domaines"], "la racine n'est pas un groupe");
  assert.equal(g.nodes.find((n) => n.path === "racine.md").group, -1);
  assert.equal(g.edges.filter((e) => e.kind === "link").length, 1, "lien aller-retour compté une fois");
  const folders = g.nodes.filter((n) => n.kind === "folder").map((n) => n.path);
  assert.deepEqual(folders.sort(), ["1 Projets", "1 Projets/A", "2 Domaines"]);
  assert.equal(g.nodes.find((n) => n.path === "img.png").kind, "file");
  const layout = NG.layoutGraph(g, 3);
  assert.ok([...layout.positions].every(Number.isFinite));
  const again = NG.layoutGraph(g, 3);
  assert.deepEqual([...again.positions], [...layout.positions], "même coffre, même forme");
});

test("moteur : coffre vide ou avec un seul fichier", () => {
  const NG = I.NeuronGraph;
  for (const files of [[], [{ path: "seul.md", links: [] }]]) {
    const g = NG.buildGraphFromFiles(files, {});
    const layout = NG.layoutGraph(g, 1);
    assert.ok([...layout.positions].every(Number.isFinite));
  }
});

test("réglages : valeurs par défaut, lecture et enregistrement groupé", async () => {
  const NG = I.NeuronGraph;
  const app = fakeApp(["a.md"], {});
  const plugin = new Plugin_(app);
  await plugin.onload();
  assert.deepEqual(plugin.settings, NG.DEFAULT_SETTINGS);
  assert.equal(plugin.settings.background, "#131314");
  plugin.saveSettings({ ...plugin.settings, curvature: 0.3 });
  plugin.saveSettings({ ...plugin.settings, curvature: 0.4, inconnu: 1 });
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(app.__saves, 1, "une seule écriture");
  assert.equal(app.__data.settings.curvature, 0.4);
  assert.equal(app.__data.settings.inconnu, undefined);
  const again = new Plugin_(app);
  app.__data.settings.pageLinks = 0.05;
  await again.onload();
  assert.equal(again.settings.curvature, 0.4, "réglage relu au chargement");
  assert.equal(again.settings.pageLinks, 0.05);
  const old = new Plugin_(Object.assign(fakeApp([], {}), { __data: { settings: { curvature: 0.2, pageLinks: 0.05, linkOpacity: 0.1 } } }));
  await old.onload();
  assert.equal(old.settings.curvature, 0.2);
  assert.equal(old.settings.pageLinks, NG.DEFAULT_SETTINGS.pageLinks, "opacités d'avant les liaisons blanches oubliées");
  assert.equal(old.settings.linkOpacity, NG.DEFAULT_SETTINGS.linkOpacity);
  again.saveSettings({ ...again.settings, dust: 0.2 });
  again.onunload();
  assert.equal(app.__data.settings.dust, 0.2, "écrit aussi à la désactivation");
  plugin.onunload();
});

test("réglages : valeurs invalides ramenées aux bornes", () => {
  const NG = I.NeuronGraph;
  const s = NG.sanitizeSettings({ curvature: 5, background: "rouge", legend: "oui", sphereGap: -1 });
  assert.equal(s.curvature, 1);
  assert.equal(s.background, NG.DEFAULT_SETTINGS.background);
  assert.equal(s.legend, true);
  assert.equal(s.sphereGap, 0.02);
});

test("menu de l'onglet : actions du graphe", () => {
  const app = fakeApp(["a.md"], {});
  const plugin = new Plugin_(app);
  const view = new I.GraphView({ app }, plugin);
  const calls = [];
  let flat = false;
  let moving = true;
  view.graph = {
    isFlat: () => flat,
    isMoving: () => moving,
    toggleFlat: () => { calls.push("flat"); flat = !flat; },
    toggleMotion: () => { calls.push("motion"); moving = !moving; },
    toggleSettings: (open) => calls.push(`settings:${open}`)
  };
  const items = [];
  const menu = { addItem(cb) { const it = { setTitle(t) { this.title = t; return this; }, setIcon(i) { this.icon = i; return this; }, onClick(f) { this.click = f; return this; } }; cb(it); items.push(it); return this; } };
  view.onPaneMenu(menu, "more-options");
  assert.deepEqual(items.map((i) => i.title), ["Passer en 2D", "Figer", "Réglages du graphe"]);
  items.forEach((i) => i.click());
  assert.deepEqual(calls, ["flat", "motion", "settings:true"]);
  const again = [];
  view.onPaneMenu({ addItem(cb) { const it = { setTitle(t) { this.title = t; return this; }, setIcon() { return this; }, onClick() { return this; } }; cb(it); again.push(it.title); return this; } }, "more-options");
  assert.deepEqual(again, ["Passer en 3D", "Animer", "Réglages du graphe"]);
});

test("explorateur : dossier → graphe au premier plan centré dessus, sans page, vide → vue d'ensemble, graphe ramené si caché", async () => {
  globalThis.document = globalThis.document || {};
  const app = fakeApp(["P/A/x.md"], {});
  const folder = { path: "P/A", name: "A", children: [] };
  const get = app.vault.getAbstractFileByPath;
  app.vault.getAbstractFileByPath = (p) => (p === "P/A" ? folder : get(p));
  const shownProps = [];
  app.plugins = { plugins: { "index-coffre": { api: { montrer: (p) => shownProps.push(p) } } } };
  const plugin = new Plugin_(app);
  await plugin.onload();
  const over = [];
  plugin.openOver = async (target) => over.push(target.path);
  const view = new I.GraphView({ app }, plugin);
  const calls = [];
  let key = null;
  view.graph = { focusFolder: (p, force) => { calls.push([p, !!force]); key = p ? `dir:${p}` : null; }, getFocusKey: () => key };
  const kept = [];
  plugin.keepInExplorer = async (p) => kept.push(p);
  view.contentEl = { clientWidth: 0, clientHeight: 0 };
  app.workspace.getLeavesOfType = () => [{ view }];
  let revealed = 0;
  plugin.activateView = async () => {
    revealed++;
    return { view };
  };
  // hits : sélecteurs qui trouvent un ancêtre ; folder : chemin du dossier cliqué.
  const click = (hits, folder) => ({
    button: 0,
    target: {
      closest: (sel) => {
        if (sel === ".nav-folder-title") return folder ? { getAttribute: () => folder } : null;
        if (sel === ".nav-file-title") return hits.includes(sel) ? { getAttribute: () => null } : null;
        return hits.some((h) => sel.includes(h)) ? {} : null;
      }
    }
  });
  const inExplorer = ".nav-files-container";
  await plugin.onExplorerClick(click([inExplorer]));
  assert.equal(revealed, 1, "graphe caché : ramené au premier plan");
  view.contentEl = { clientWidth: 300, clientHeight: 300 };
  await plugin.onExplorerClick(click([inExplorer, ".tree-item-self"], "P/A"));
  await plugin.onExplorerClick(click([inExplorer]));
  await plugin.onExplorerClick(click([inExplorer, ".tree-item-self", ".nav-file-title"]));
  await plugin.onExplorerClick(click([inExplorer, ".collapse-icon"], "P/A"));
  await plugin.onExplorerClick(click([inExplorer, ".ms-mode"], "P/A"));
  await plugin.onExplorerClick({ ...click([inExplorer], "P/A"), metaKey: true });
  await plugin.onExplorerClick(click([], "P/A"));
  assert.equal(revealed, 2, "graphe au premier plan pour le dossier, déjà visible pour le vide");
  assert.deepEqual(calls, [["", true], ["P/A", true], ["", true]]);
  assert.deepEqual(over, [], "aucune page ouverte");
  assert.deepEqual(kept, ["P/A"], "le clavier reste sur le dossier dans l'explorateur");
  assert.deepEqual(shownProps, ["P/A"], "propriétés du dossier dans le panneau de droite");
  assert.equal(plugin._dom[0].type, "click");
  // La page du dossier reste disponible, par le clic droit.
  await plugin.openFolderPage("P/A");
  assert.deepEqual(over, ["P/A"]);
  assert.deepEqual(calls[calls.length - 1], ["P/A", true]);
  plugin.onunload();
});

test("explorateur : clic sur un fichier → graphe centré dessus, page en plein écran par-dessus", async () => {
  globalThis.document = globalThis.document || {};
  const app = fakeApp(["P/A/x.md", "P/y.gsheet"], {});
  const plugin = new Plugin_(app);
  await plugin.onload();
  const group = {};
  const graphLeaf = fakeLeaf({ app, parent: group });
  const view = new I.GraphView(graphLeaf, plugin);
  graphLeaf.view = view;
  const selected = [];
  view.graph = { focusFolder: () => {}, selectPath: (p) => selected.push(p) };
  view.contentEl = { clientWidth: 300, clientHeight: 300 };
  app.workspace.getLeavesOfType = () => [graphLeaf];
  const side = fakeLeaf({ parent: {}, detach: () => leaves.splice(leaves.indexOf(side), 1) });
  plugin.sideLeaf = side;
  const leaves = [graphLeaf, side];
  const active = [];
  let tabs = 0;
  app.workspace.iterateAllLeaves = (cb) => leaves.slice().forEach(cb);
  app.workspace.setActiveLeaf = (l) => active.push(l);
  app.workspace.getLeaf = (kind) => {
    tabs++;
    assert.equal(kind, "tab");
    assert.equal(active[active.length - 1], graphLeaf, "onglet créé dans le groupe du graphe");
    const leaf = fakeLeaf({ parent: group });
    leaves.push(leaf);
    return leaf;
  };
  let stopped = 0;
  const fileClick = (file, extra) => ({
    button: 0,
    preventDefault: () => {},
    stopPropagation: () => stopped++,
    ...extra,
    target: {
      closest: (sel) => {
        if (sel === ".nav-file-title") return { getAttribute: () => file };
        if (sel === ".nav-files-container") return {};
        return null;
      }
    }
  });
  await plugin.onExplorerClick(fileClick("P/A/x.md"));
  await plugin.onExplorerClick(fileClick("P/y.gsheet"));
  assert.deepEqual(selected, ["P/A/x.md", "P/y.gsheet"], "graphe centré sur le fichier");
  const page = plugin.pageLeaf;
  assert.deepEqual(page.shown, ["P/A/x.md", `${I.PAGE_TYPE}:P/y.gsheet`]);
  assert.equal(active[active.length - 1], page, "page au premier plan");
  assert.equal(tabs, 1, "onglet créé une fois puis réutilisé");
  assert.ok(!leaves.includes(side), "panneau de côté fermé : la page prend toute la place");
  assert.equal(stopped, 2);
  await plugin.onExplorerClick(fileClick("P/y.gsheet", { metaKey: true }));
  await plugin.onExplorerClick(fileClick("P/y.gsheet", { button: 1 }));
  assert.equal(selected.length, 2, "Cmd ou autre bouton : comportement d'Obsidian");
  // « Liens fichiers Google » ouvrirait le navigateur au même clic : celui-ci est marqué avant lui.
  const early = plugin._dom.find((d) => d.el === globalThis && d.type === "click");
  const marked = [];
  early.cb(fileClick("P/y.gsheet", { preventDefault: () => marked.push("gsheet") }));
  early.cb(fileClick("P/A/x.md", { preventDefault: () => marked.push("md") }));
  assert.deepEqual(marked, ["gsheet"]);
  plugin.onunload();
});

test("clic sur un point du graphe : page à côté, dans un panneau réutilisé, clavier hors de la note", async () => {
  const app = fakeApp(["P/x.md", "P/doc.pdf"], {});
  const plugin = new Plugin_(app);
  const graphLeaf = fakeLeaf();
  const leaves = [graphLeaf];
  let splits = 0;
  let blurred = 0;
  app.workspace.iterateAllLeaves = (cb) => leaves.forEach(cb);
  app.workspace.createLeafBySplit = (from, dir) => {
    splits++;
    assert.equal(from, graphLeaf);
    assert.equal(dir, "vertical");
    const leaf = fakeLeaf({ containerEl: { contains: () => true } });
    leaves.push(leaf);
    return leaf;
  };
  const doc = (globalThis.document = globalThis.document || {});
  doc.activeElement = { blur: () => blurred++ };
  await plugin.openBeside("P/x.md", graphLeaf);
  await plugin.openBeside("P/doc.pdf", graphLeaf);
  delete doc.activeElement;
  assert.deepEqual(plugin.sideLeaf.shown, ["P/x.md", "P/doc.pdf"]);
  assert.equal(splits, 1, "panneau créé une fois puis réutilisé");
  assert.equal(blurred, 2);
});

test("dossiers vides : un point chacun, rattaché à son dossier parent", () => {
  const app = fakeApp(["2 Domaines/Aréa/Santé.md"], {});
  app.vault.getAllLoadedFiles = () => [
    { path: "/", children: [1] },
    { path: "2 Domaines", children: [1, 2] },
    { path: "2 Domaines/Casquette", children: [] },
    { path: "2 Domaines/Aréa", children: [1] },
    { path: "2 Domaines/Aréa/Santé.md" }
  ];
  const files = I.collectVaultFiles(app);
  assert.deepEqual(files.map((f) => f.path), ["2 Domaines/Aréa/Santé.md", "2 Domaines/Casquette"]);
  const g = I.NeuronGraph.buildGraphFromFiles(files, { rootLabel: "c" });
  const casquette = g.nodes.find((n) => n.path === "2 Domaines/Casquette");
  assert.equal(casquette.kind, "folder");
  assert.equal(g.nodes[casquette.parent].path, "2 Domaines");
  assert.equal(casquette.group, g.nodes.find((n) => n.path === "2 Domaines").group);
  assert.ok(!g.nodes.some((n) => n.path === "2 Domaines/Casquette/_"));
  assert.equal(g.nodes.filter((n) => n.kind === "note").length, 1);
});

test("archives : masquées ou affichées selon « Index du coffre », et suivies dès qu'elles changent", async () => {
  const app = fakeApp(["P/A/vieux.md", "P/B/a.md", "P/B/b.md", "c.md"], { "c.md": { "P/A/vieux.md": 1, "P/B/a.md": 1 } });
  const dirs = { "P": ["P/A", "P/B"], "P/A": ["P/A/vieux.md"], "P/B": ["P/B/a.md", "P/B/b.md"] };
  app.vault.getAllLoadedFiles = () => Object.keys(dirs).map((path) => ({ path, children: dirs[path].map((p) => ({ path: p })) }));
  const paths = () => I.collectVaultFiles(app).map((f) => f.path);
  assert.equal(paths().length, 4, "sans le module d'index, tout est affiché");
  const state = { affichees: false, archived: ["P/A", "P/A/vieux.md", "P/B/a.md", "P/B/b.md"] };
  const api = {
    get affichees() {
      return state.affichees;
    },
    estMasque: (p) => !state.affichees && state.archived.includes(p),
    afficher: (on) => (state.affichees = on === undefined ? !state.affichees : on)
  };
  app.plugins = { plugins: { "index-coffre": { api: { archives: api } } } };
  assert.deepEqual(paths(), ["P/B", "c.md"], "un dossier actif dont tout le contenu est masqué garde son point");
  const plugin = new Plugin_(app);
  await plugin.onload();
  let drawn = 0;
  const view = plugin.views[I.VIEW_TYPE]({ app });
  Object.assign(view, { stage: {}, render: () => drawn++ });
  app.workspace.getLeavesOfType = () => [{ view }];
  app.handlers["index-coffre:archives"].forEach((cb) => cb());
  assert.equal(drawn, 1);
  api.afficher();
  assert.equal(paths().length, 4);
});

test("graphe → explorateur : le dossier touché est révélé et déplié", () => {
  const app = fakeApp(["P/A/x.md"], {});
  const plugin = new Plugin_(app);
  const calls = [];
  const folder = { path: "P/A", children: [] };
  app.vault.getAbstractFileByPath = (p) => (p === "P/A" ? folder : null);
  const item = { setCollapsed: (c) => calls.push(`collapsed:${c}`), selfEl: { scrollIntoView: () => calls.push("scroll") } };
  const explorer = {
    revealInFolder: (f) => calls.push(`reveal:${f.path}`),
    fileItems: { "P/A": item, P: { setCollapsed: (c) => calls.push(`parent:${c}`) } },
    tree: { setFocusedItem: () => calls.push("focus") }
  };
  app.workspace.leftSplit = { collapsed: true, expand: () => calls.push("expand") };
  app.workspace.getLeavesOfType = (t) => (t === "file-explorer" ? [{ view: explorer }] : []);
  assert.equal(plugin.revealFolder("P/A"), true);
  assert.deepEqual(calls, ["expand", "reveal:P/A", "parent:false", "collapsed:false", "focus", "scroll"]);
  assert.equal(plugin.revealFolder("absent"), false);
});

test("Échap : ferme les réglages, puis remet la vue par défaut", () => {
  const app = fakeApp(["a.md"], {});
  const plugin = new Plugin_(app);
  const view = new I.GraphView({ app }, plugin);
  const calls = [];
  let open = true;
  view.graph = { isSettingsOpen: () => open, toggleSettings: (o) => { calls.push(`settings:${o}`); open = o; }, resetView: () => calls.push("reset") };
  assert.equal(view.onEscape(), false);
  view.onEscape();
  assert.deepEqual(calls, ["settings:false", "reset"]);
});

test("Échap depuis l'explorateur pendant un focus dossier : vue par défaut", async () => {
  globalThis.document = globalThis.document || {};
  const app = fakeApp(["a.md"], {});
  const plugin = new Plugin_(app);
  const view = new I.GraphView({ app }, plugin);
  const calls = [];
  let focused = true;
  view.contentEl = { clientWidth: 300, clientHeight: 300 };
  view.containerEl = { contains: () => false };
  view.graph = { focusFolder() {}, hasFocus: () => focused, isSettingsOpen: () => false, toggleSettings() {}, resetView: () => { calls.push("reset"); focused = false; } };
  app.workspace.getLeavesOfType = () => [{ view }];
  app.workspace.iterateAllLeaves = () => {};
  let prevented = 0;
  const key = (inExplorer) => ({ key: "Escape", target: { closest: (sel) => (inExplorer && sel.includes("nav-files-container") ? {} : null) }, preventDefault: () => prevented++, stopPropagation() {} });
  plugin.onKeyDown(key(true));
  assert.deepEqual(calls, ["reset"]);
  assert.equal(prevented, 1);
  plugin.onKeyDown(key(true));
  assert.equal(prevented, 1, "rien à remettre : Échap laissé à Obsidian");
  focused = true;
  plugin.onKeyDown(key(false));
  assert.deepEqual(calls, ["reset"], "clavier dans une note : ignoré");
});

test("Échap depuis la page qui recouvre le graphe : retour en vue globale, champs et menus épargnés", async () => {
  const doc = (globalThis.document = globalThis.document || {});
  const app = fakeApp(["a.md"], {});
  const plugin = new Plugin_(app);
  const group = {};
  const graphLeaf = fakeLeaf({ app, parent: group });
  const view = new I.GraphView(graphLeaf, plugin);
  graphLeaf.view = view;
  view.contentEl = { clientWidth: 0, clientHeight: 0 };
  graphLeaf.containerEl.clientWidth = 0;
  const calls = [];
  view.graph = { focusFolder() {}, isSettingsOpen: () => false, resetView: () => calls.push("vue globale") };
  view.stage = { focus: () => calls.push("clavier") };
  const page = fakeLeaf({ parent: group, containerEl: { clientWidth: 300, clientHeight: 300, contains: () => true } });
  app.workspace.getLeavesOfType = () => [graphLeaf];
  app.workspace.iterateAllLeaves = (cb) => [graphLeaf, page].forEach(cb);
  app.workspace.revealLeaf = (l) => calls.push(l === graphLeaf ? "graphe devant" : "?");
  app.workspace.setActiveLeaf = () => {};
  let prevented = 0;
  const key = (sel) => ({ key: "Escape", target: { closest: (s) => (sel && s.includes(sel) ? {} : null) }, preventDefault: () => prevented++, stopPropagation() {} });
  assert.equal(plugin.pageOverGraph(), page);
  plugin.onKeyDown(key("input"));
  doc.querySelector = () => ({});
  plugin.onKeyDown(key(null));
  delete doc.querySelector;
  assert.equal(prevented, 0, "champ de saisie, menu ou fenêtre : Échap garde son rôle");
  plugin.onKeyDown(key(".cm-editor"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(prevented, 1);
  assert.deepEqual(calls, ["graphe devant", "vue globale", "clavier"]);
  page.parent = {};
  assert.equal(plugin.pageOverGraph(), null, "page d'un autre groupe : Échap laissé à Obsidian");
});

test("réglages : les noms ne dépendent plus du zoom, « Noms affichés » = Dossiers ou Aucun", () => {
  const NG = I.NeuronGraph;
  const items = NG.SETTINGS_SCHEMA.flatMap((sec) => sec.items);
  assert.ok(!items.some((it) => it.key === "labelReveal"), "apparition des noms par niveau retirée");
  assert.deepEqual(items.find((it) => it.key === "labels").options.map((o) => o[0]), ["dossiers", "aucune"]);
  // Anciennes valeurs enregistrées ignorées.
  assert.deepEqual(NG.sanitizeSettings({ labelReveal: [0.1, 2, 9, 3] }).labelReveal, []);
  assert.equal(NG.sanitizeSettings({ labels: "inconnu" }).labels, NG.DEFAULT_SETTINGS.labels);
  assert.equal(NG.sanitizeSettings({ labels: "aucune" }).labels, "aucune");
});

test("mobile : en-tête teinté seulement quand le graphe est la vue active", () => {
  const classes = new Set(["is-mobile"]);
  const props = {};
  globalThis.document = Object.assign(globalThis.document || {}, {
    body: {
      classList: { contains: (c) => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), remove: (...cs) => cs.forEach((c) => classes.delete(c)) },
      style: { setProperty: (k, v) => (props[k] = v), removeProperty: (k) => delete props[k] }
    }
  });
  const app = fakeApp(["a.md"], {});
  const plugin = new Plugin_(app);
  const view = new I.GraphView({ app }, plugin);
  view.background = { color: "rgb(19, 19, 20)", dark: true };
  view.contentEl = { clientWidth: 300 };
  let active = view;
  app.workspace.getActiveViewOfType = () => active;
  plugin.syncChrome();
  assert.ok(classes.has("graphe-coffre-chrome"));
  assert.equal(props["--graphe-coffre-bg"], "rgb(19, 19, 20)");
  view.contentEl = { clientWidth: 0 };
  plugin.syncChrome();
  assert.ok(!classes.has("graphe-coffre-chrome"), "graphe actif mais masqué derrière une note : rien n'est teinté");
  view.contentEl = { clientWidth: 300 };
  active = null;
  plugin.syncChrome();
  assert.ok(!classes.has("graphe-coffre-chrome"));
  assert.equal(props["--graphe-coffre-bg"], undefined);
  classes.delete("is-mobile");
  active = view;
  plugin.syncChrome();
  assert.ok(!classes.has("graphe-coffre-chrome"), "ordinateur : rien ne change");
});

test("mobile : la note ouverte depuis le graphe devient l'onglet actif", async () => {
  globalThis.document = globalThis.document || {};
  const app = fakeApp(["a.md"], {});
  const plugin = new Plugin_(app);
  const calls = [];
  const leaf = { openFile: async (f, o) => calls.push(["open", f.path, !!(o && o.active)]) };
  app.workspace.iterateAllLeaves = () => {};
  app.workspace.getLeaf = (split) => (calls.push(["leaf", split]), leaf);
  app.workspace.setActiveLeaf = (l, o) => calls.push(["active", l === leaf, !!(o && o.focus)]);
  let synced = 0;
  plugin.syncChrome = () => synced++;
  await plugin.openBeside("a.md", null);
  assert.deepEqual(calls, [["leaf", true], ["open", "a.md", true], ["active", true, true]]);
  assert.equal(synced, 1, "couleur du graphe recalculée après l'ouverture");
});

test("menu ••• d'une page : « Ouvrir dans le graphe »", async () => {
  globalThis.document = globalThis.document || {};
  const app = fakeApp(["P/a.md"], {});
  const plugin = new Plugin_(app);
  await plugin.onload();
  const shown = [];
  const target = new I.GraphView({ app }, plugin);
  target.graph = { selectPath: (p) => shown.push(`centré ${p}`) };
  plugin.activateView = async () => ({ view: target });
  plugin.openBeside = async (p) => shown.push(`à côté ${p}`);
  const menuFor = (source) => {
    const items = [];
    const menu = { addItem(cb) { const it = { setTitle(t) { this.title = t; return this; }, setIcon(i) { this.icon = i; return this; }, onClick(f) { this.click = f; return this; } }; cb(it); items.push(it); return this; } };
    app.handlers["file-menu"][0](menu, app.vault.getAbstractFileByPath("P/a.md"), source);
    return items;
  };
  assert.equal(menuFor("file-explorer-context-menu").length, 0, "seulement dans le menu ••• de la page");
  const items = menuFor("more-options");
  assert.deepEqual(items.map((i) => [i.title, i.icon]), [["Ouvrir dans le graphe", "orbit"]]);
  await items[0].click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(shown, ["centré P/a.md", "à côté P/a.md"], "ordinateur : graphe centré sur la page, page à côté");
  // Mobile : le graphe revient au premier plan, devient actif et se centre sur la page.
  obsidian.Platform = { isMobile: true };
  try {
    const view = new I.GraphView({ app }, plugin);
    const selected = [];
    view.graph = { selectPath: (p) => selected.push(p) };
    const leaf = { view };
    const calls = [];
    plugin.activateView = async () => (calls.push("activate"), leaf);
    app.workspace.setActiveLeaf = (l, o) => calls.push(["active", l === leaf, !!(o && o.focus)]);
    app.workspace.getLeaf = () => { throw new Error("aucun nouvel onglet sur mobile"); };
    let synced = 0;
    plugin.syncChrome = () => synced++;
    await plugin.openInGraph("P/a.md");
    assert.deepEqual(calls, ["activate", ["active", true, true]]);
    assert.deepEqual(selected, ["P/a.md"]);
    assert.equal(synced, 1);
    assert.equal(shown.length, 2, "mobile : pas de page à côté");
  } finally {
    delete obsidian.Platform;
  }
  plugin.onunload();
});

test("clic droit de l'explorateur : « Révéler dans le graphique », fichier, dossier et élément absent", async () => {
  globalThis.document = globalThis.document || {};
  const app = fakeApp(["P/a.md", "Index du coffre.json"], {});
  const folder = { path: "P", name: "P", children: [] };
  const plugin = new Plugin_(app);
  await plugin.onload();
  const calls = [];
  const view = new I.GraphView({ app }, plugin);
  let key = null;
  view.graph = {
    selectPath: (p) => (p === "P/a.md" ? !!calls.push(`fichier ${p}`) : false),
    focusFolder: (p, force) => { calls.push(`dossier ${p} ${force}`); key = `dir:${p}`; },
    getFocusKey: () => key
  };
  plugin.activateView = async () => (calls.push("graphe"), { view });
  plugin.openBeside = plugin.openOver = async () => calls.push("page");
  plugin.showProperties = (p) => calls.push(`propriétés ${p}`);
  const menuFor = (target, source) => {
    const items = [];
    const menu = { addItem(cb) { const it = { setSection(s) { this.section = s; return this; }, setTitle(t) { this.title = t; return this; }, setIcon(i) { this.icon = i; return this; }, onClick(f) { this.click = f; return this; } }; cb(it); items.push(it); return this; } };
    for (const handler of app.handlers["file-menu"]) handler(menu, target, source);
    return items;
  };
  const get = app.vault.getAbstractFileByPath;
  assert.deepEqual(menuFor(folder, "more-options"), [], "rien de neuf dans les autres menus");
  const [entry, ...rest] = menuFor(get("P/a.md"), "file-explorer-context-menu");
  assert.deepEqual([entry.section, entry.title, rest.length], ["system", "Révéler dans le graphique", 0]);
  assert.deepEqual(menuFor(folder, "file-explorer-context-menu").map((i) => i.title), ["Ouvrir la page du dossier", "Révéler dans le graphique"]);
  await entry.click();
  await plugin.revealInGraph(folder);
  assert.deepEqual(calls, ["graphe", "fichier P/a.md", "propriétés P/a.md", "graphe", "dossier P true", "propriétés P"], "graphe seul, sans page");
  calls.length = 0;
  await plugin.revealInGraph(get("Index du coffre.json"));
  assert.deepEqual(calls, ["graphe"], "élément absent du graphe : un message, rien d'autre");
  plugin.onunload();
});

test("disposition : la répulsion hiérarchique écarte les enfants de leur parent", () => {
  const NG = I.NeuronGraph;
  const files = [{ path: "0 Vide/.keep", kind: "folder", links: [] }, { path: "3 Vide", kind: "folder", links: [] }];
  for (let i = 0; i < 20; i++) files.push({ path: `2 Domaines/Méthode/m${i}.md`, links: [] });
  for (let i = 0; i < 20; i++) files.push({ path: `2 Domaines/Méthode/Tri de carte/t${i}.md`, links: [] });
  const g = NG.buildGraphFromFiles(files, { rootLabel: "c" });
  const idx = (p) => g.nodes.findIndex((n) => n.path === p);
  const top = idx("2 Domaines");
  const a = idx("2 Domaines/Méthode");
  const b = idx("2 Domaines/Méthode/Tri de carte");
  const f = idx("2 Domaines/Méthode/m0.md");
  const dist = (h) => {
    const P = NG.layoutGraph(g, 2, 1, h).positions;
    const d = (i, j) => Math.hypot(P[i * 3] - P[j * 3], P[i * 3 + 1] - P[j * 3 + 1], P[i * 3 + 2] - P[j * 3 + 2]);
    return { hub: d(0, top), folder: d(a, b), file: d(a, f), parent: d(top, a) };
  };
  const d0 = dist(0);
  const d1 = dist(1);
  // Le premier niveau ne bouge pas ; sous-dossier × 3, fichier × 2, plus loin de leur parent.
  assert.ok(Math.abs(d1.hub - d0.hub) < 1e-4);
  assert.ok(Math.abs(d1.folder / d0.folder - 3) < 1e-3, `${d1.folder / d0.folder}`);
  assert.ok(Math.abs(d1.file / d0.file - 2) < 1e-3, `${d1.file / d0.file}`);
  assert.ok(dist(0.5).folder > d0.folder && dist(0.5).folder < d1.folder);
  assert.equal(NG.sanitizeSettings({ hierarchy: 3 }).hierarchy, 1);
  assert.equal(NG.sanitizeSettings({ lightSize: 9 }).lightSize, 3);
  assert.equal(NG.sanitizeSettings({}).lightSize, 1, "taille des lumières d'origine");
  assert.equal(NG.sanitizeSettings({}).linkWidth, 1, "liaisons d'un pixel par défaut");
  assert.equal(NG.sanitizeSettings({ linkWidth: 0 }).linkWidth, 0.2);
  assert.equal(NG.sanitizeSettings({ linkWidth: 9 }).linkWidth, 4);
  assert.equal(NG.DEFAULT_SETTINGS.hierarchy, 0.3);
});

test("dossier de premier niveau vide : absent du graphe et de la légende, sous-dossier vide conservé", () => {
  const NG = I.NeuronGraph;
  const g = NG.buildGraphFromFiles([{ path: "inbox", kind: "folder" }, { path: "00 Inbox/a.md", links: [] }, { path: "00 Inbox/Vide", kind: "folder" }]);
  assert.deepEqual(g.groups.map((x) => x.name), ["00 Inbox"]);
  assert.ok(!g.nodes.some((n) => n.path === "inbox"));
  assert.ok(g.nodes.some((n) => n.path === "00 Inbox/Vide"));
});

// Coffre réduit aux dossiers de la racine et aux réglages d'Obsidian.
function configApp(folders, config) {
  const all = folders.map((p) => ({ path: p, children: [] }));
  return {
    config,
    vault: {
      getRoot: () => ({ path: "/", children: all }),
      getAbstractFileByPath: (p) => all.find((f) => f.path === p) || null,
      getConfig: (k) => config[k],
      setConfig: (k, v) => { config[k] = v; }
    }
  };
}

test("boîte de réception : dossier par défaut des nouvelles notes", () => {
  // Réglages d'origine d'Obsidian (iPhone) : note à la racine.
  let app = configApp(["00 Inbox", "01 Projets"], { newFileLocation: "root", attachmentFolderPath: "/" });
  assert.equal(I.applyInbox(app), true);
  assert.deepEqual(app.config, { newFileLocation: "folder", newFileFolderPath: "00 Inbox", attachmentFolderPath: "/" });

  // Dossier renommé hors d'Obsidian : le réglage suit, pièces jointes comprises.
  const old = "00 Boîte de réception";
  app = configApp(["00 Inbox"], { newFileLocation: "folder", newFileFolderPath: old, attachmentFolderPath: old });
  I.applyInbox(app);
  assert.deepEqual(app.config, { newFileLocation: "folder", newFileFolderPath: "00 Inbox", attachmentFolderPath: "00 Inbox" });

  // Ancien nom, accents décomposés comme sur un Mac.
  app = configApp([old.normalize("NFD")], { newFileLocation: "root" });
  I.applyInbox(app);
  assert.equal(app.config.newFileFolderPath, old.normalize("NFD"));

  // Autre dossier existant choisi par l'utilisateur : respecté.
  app = configApp(["00 Inbox", "01 Projets"], { newFileLocation: "folder", newFileFolderPath: "01 Projets" });
  I.applyInbox(app);
  assert.equal(app.config.newFileFolderPath, "01 Projets");

  // Pas de boîte de réception : rien ne change.
  app = configApp(["01 Projets"], { newFileLocation: "root" });
  assert.equal(I.applyInbox(app), false);
  assert.deepEqual(app.config, { newFileLocation: "root" });
});

test("notes arrivées à la racine : rangées dans la boîte de réception, une fois au repos", async () => {
  const app = fakeApp([], {});
  const root = { path: "/", children: [] };
  const dirs = {};
  for (const p of ["00 Inbox", "01 Projets", "inbox"]) root.children.push((dirs[p] = { path: p, children: [] }));
  const parentOf = (p) => (p.includes("/") ? dirs[p.slice(0, p.lastIndexOf("/"))] : root);
  const find = (p) => parentOf(p).children.find((f) => f.path === p) || null;
  const add = (p, mtime = 0) => {
    const file = Object.assign(new TFile(p), { stat: { mtime } });
    parentOf(p).children.push(file);
    return file;
  };
  const fire = (name, ...args) => (app.handlers[name] || []).forEach((cb) => cb(...args));
  const move = (file, to) => {
    const from = file.path;
    parentOf(from).children.splice(parentOf(from).children.indexOf(file), 1);
    Object.assign(file, new TFile(to));
    parentOf(to).children.push(file);
    fire("rename", file, from);
  };
  const open = new Set();
  app.vault.getRoot = () => root;
  app.vault.getAbstractFileByPath = find;
  app.fileManager = { renameFile: async (file, to) => move(file, to) };
  app.workspace.iterateAllLeaves = (cb) => open.forEach((file) => cb({ getViewState: () => ({ state: { file } }) }));
  add("Ancienne.md");
  add("Index du coffre.md");

  const start = async () => {
    const plugin = new Plugin_(app);
    await plugin.onload();
    return plugin;
  };
  let plugin = await start();
  assert.deepEqual(app.__data.keptNotes, ["Ancienne.md"], "déjà là à l'installation : laissée en place");
  plugin.onunload();

  // Note arrivée pendant qu'Obsidian était fermé, note dans l'autre dossier « inbox », fichier d'un autre type.
  const note = add("Test.md");
  add("inbox/Test.md");
  add("photo.png");
  add("00 Inbox/Idée.md");
  plugin = await start();
  const t0 = Date.now() + 1000;
  const rest = I.ARRIVAL_REST_MS;
  await plugin.sweepArrivals(t0);
  assert.ok(find("Test.md"), "pas avant le délai");
  note.stat.mtime = 5;
  open.add("inbox/Test.md");
  await plugin.sweepArrivals(t0 + rest);
  assert.ok(find("Test.md"), "modifiée entre-temps : le délai repart");
  assert.ok(find("inbox/Test.md"), "ouverte ici : elle attend");
  await plugin.sweepArrivals(t0 + 2 * rest);
  assert.equal(find("Test.md"), null);
  assert.ok(find("00 Inbox/Test.md"));
  open.clear();
  await plugin.sweepArrivals(t0 + 3 * rest);
  assert.ok(find("00 Inbox/Test 2.md"), "nom déjà pris : numéroté, rien n'est écrasé");
  assert.ok(find("Ancienne.md") && find("Index du coffre.md") && find("photo.png"));

  // Déplacée à la main à la racine : elle y reste, même après un redémarrage.
  move(find("00 Inbox/Idée.md"), "Idée.md");
  assert.deepEqual(app.__data.keptNotes, ["Ancienne.md", "Idée.md"]);
  plugin.onunload();
  plugin = await start();
  await plugin.sweepArrivals(t0 + 4 * rest);
  await plugin.sweepArrivals(t0 + 6 * rest);
  assert.ok(find("Idée.md"));
  fire("delete", find("Idée.md"));
  assert.deepEqual(app.__data.keptNotes, ["Ancienne.md"]);
  plugin.onunload();

  // Sur mobile, rien n'est déplacé ni relevé.
  obsidian.Platform = { isMobile: true };
  try {
    delete app.__data.keptNotes;
    const phone = new Plugin_(app);
    phone.watchArrivals();
    assert.equal(app.__data.keptNotes, undefined);
  } finally {
    delete obsidian.Platform;
  }
});

test("Cmd+F : raccourci posé une seule fois, puis graphe et barre de recherche", async () => {
  const app = fakeApp(["a.md"], {});
  const set = [];
  app.hotkeyManager = { setHotkeys: (id, keys) => set.push([id, keys]), save: async () => {} };
  const plugin = new Plugin_(app);
  await plugin.onload();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(set, [["graphe-coffre:rechercher", [{ modifiers: ["Mod"], key: "F" }]]]);
  assert.equal(app.__data.searchHotkey, true);
  plugin.onunload();
  const again = new Plugin_(app);
  await again.onload();
  assert.equal(set.length, 1, "raccourci changé par l'utilisateur : jamais remis");
  again.onunload();

  const calls = [];
  let known = true;
  again.returnToGraph = async () => calls.push("graphe");
  app.commands = { executeCommandById: (id) => { calls.push(id); return id !== "recherche-evazion:ouvrir" || known; } };
  await again.searchFromGraph();
  assert.deepEqual(calls, ["graphe", "recherche-evazion:ouvrir"]);
  known = false;
  calls.length = 0;
  await again.searchFromGraph();
  assert.deepEqual(calls, ["graphe", "recherche-evazion:ouvrir", "global-search:open"]);
});

test("Supprimer : corbeille pour le fichier sélectionné, clavier dans le graphe seulement", async () => {
  const doc = globalThis.document;
  const body = {};
  let modal = null;
  globalThis.document = { body, documentElement: {}, querySelector: () => modal };
  try {
    const app = fakeApp(["a.md", "P/doc.gdoc"], {});
    const trashed = [];
    let option = "system";
    app.vault.getConfig = () => option;
    app.vault.trash = async (f, system) => trashed.push(["ordinateur", f.path, system]);
    app.fileManager = { trashFile: async (f) => trashed.push(["réglage", f.path]) };
    const plugin = new Plugin_(app);
    const view = new I.GraphView({ app }, plugin);
    const inGraph = { closest: () => null };
    let selected = { kind: "note", path: "a.md" };
    view.contentEl = { clientWidth: 300, clientHeight: 300 };
    view.containerEl = { contains: (el) => el === inGraph };
    view.graph = { focusFolder() {}, getSelected: () => selected };
    app.workspace.getLeavesOfType = () => [{ view }];
    app.workspace.iterateAllLeaves = () => {};
    let stopped = 0;
    const press = (target, more) => plugin.onDeleteKey(Object.assign({ key: "Backspace", target, preventDefault: () => stopped++, stopPropagation() {} }, more));

    await press(inGraph);
    await press(inGraph, { key: "Delete", metaKey: true });
    assert.deepEqual(trashed, [["réglage", "a.md"], ["réglage", "a.md"]]);
    assert.equal(stopped, 2);

    // Réglage « suppression définitive » : corbeille quand même.
    option = "none";
    selected = { kind: "file", path: "P/doc.gdoc" };
    await press(body);
    assert.deepEqual(trashed.pop(), ["ordinateur", "P/doc.gdoc", true]);

    // Clavier nulle part : compté pour le graphe, sauf si le dernier clic était dans un autre panneau.
    const leaf = (graph) => ({ closest: () => ({ contains: (el) => graph && el === view.containerEl }) });
    option = "system";
    plugin.pressed = leaf(true);
    await press(body);
    assert.deepEqual(trashed.pop(), ["réglage", "P/doc.gdoc"]);
    plugin.pressed = leaf(false);
    trashed.length = 0;
    await press(body);
    assert.deepEqual(trashed, []);

    // Ignoré : note ou champ de saisie, fenêtre ouverte, dossier ou rien de sélectionné, touche maintenue.
    await press({ closest: () => null });
    await press({ closest: () => ({}) });
    await press(inGraph, { repeat: true });
    modal = {};
    await press(inGraph);
    modal = null;
    selected = { kind: "folder", path: "P" };
    await press(inGraph);
    selected = null;
    await press(inGraph);
    assert.deepEqual(trashed, []);
    assert.equal(stopped, 4);
  } finally {
    globalThis.document = doc;
  }
});

test("explorateur : Supprimer met aussi un dossier à la corbeille, jamais un dossier principal rempli", async () => {
  const doc = globalThis.document;
  globalThis.document = { body: {}, documentElement: {}, querySelector: () => null };
  try {
    const app = fakeApp(["P/c.md"], {});
    const folder = (path, children) => ({ path, name: path.split("/").pop(), children });
    const sub = folder("P/Sous", [new TFile("P/Sous/a.md"), folder("P/Sous/Fin", [new TFile("P/Sous/Fin/b.md")])]);
    const root = folder("P", [sub, new TFile("P/c.md")]);
    app.vault.getAbstractFileByPath = (p) => ({ P: root, "P/Sous": sub })[p] || null;
    const trashed = [];
    app.vault.getConfig = () => "system";
    app.fileManager = { trashFile: async (f) => trashed.push(f.path) };
    app.workspace.iterateAllLeaves = () => {};
    app.workspace.getLeavesOfType = () => [];
    const tree = { focusedItem: null, selectedDoms: new Set() };
    app.workspace.activeLeaf = { view: { getViewType: () => "file-explorer", tree } };
    const plugin = new Plugin_(app);
    const press = (path) => {
      tree.focusedItem = { file: { path } };
      return plugin.onDeleteKey({ key: "Backspace", target: globalThis.document.body, preventDefault() {}, stopPropagation() {} });
    };
    await press("P/Sous");
    assert.deepEqual(trashed, ["P/Sous"]);
    await press("P");
    assert.deepEqual(trashed, ["P/Sous"], "dossier principal rempli");
    root.children.length = 0;
    await press("P");
    assert.deepEqual(trashed, ["P/Sous", "P"], "dossier principal vide");
  } finally {
    globalThis.document = doc;
  }
});

test("explorateur : le fichier cliqué garde le clavier, Supprimer le vise, une page en cours d'écriture jamais", async () => {
  const doc = globalThis.document;
  const blurred = [];
  globalThis.document = { body: {}, documentElement: {}, querySelector: () => null, activeElement: { blur: () => blurred.push("page") } };
  try {
    const app = fakeApp(["a.md", "b.md"], {});
    const trashed = [];
    app.vault.getConfig = () => "system";
    app.fileManager = { trashFile: async (f) => trashed.push(f.path) };
    app.workspace.iterateAllLeaves = () => {};
    const item = (path) => ({ file: app.vault.getAbstractFileByPath(path) || { path } });
    const fileItems = { "a.md": item("a.md"), "b.md": item("b.md"), Dossier: item("Dossier") };
    const tree = { focusedItem: null, selectedDoms: new Set(), setFocusedItem(it) { this.focusedItem = it; } };
    const explorer = { view: { getViewType: () => "file-explorer", tree, fileItems } };
    const page = { view: { getViewType: () => "markdown" } };
    app.workspace.getLeavesOfType = (type) => (type === "file-explorer" ? [explorer] : []);
    app.workspace.setActiveLeaf = (leaf) => { app.workspace.activeLeaf = leaf; };
    const plugin = new Plugin_(app);
    plugin.showFile = async () => { app.workspace.activeLeaf = page; };
    let stopped = 0;
    const title = { getAttribute: () => "a.md" };
    const row = { closest: (sel) => (sel === ".nav-files-container" || sel === ".nav-file-title" ? title : null) };
    const click = () => {
      plugin.pressed = row;
      return plugin.onExplorerClick({ target: row, button: 0, preventDefault() {}, stopPropagation() {} });
    };
    const editor = { closest: (sel) => (sel.includes("contenteditable") ? {} : null) };
    const press = (key, target = globalThis.document.body, more) => plugin.onDeleteKey(Object.assign({ key, target, preventDefault: () => stopped++, stopPropagation() {} }, more));

    await click();
    assert.deepEqual(blurred, ["page"], "le curseur sort de la page");
    assert.equal(app.workspace.activeLeaf, explorer);
    assert.equal(tree.focusedItem, fileItems["a.md"], "fichier entouré");
    await press("Backspace");
    await press("Backspace", undefined, { metaKey: true });
    assert.deepEqual(trashed, ["a.md", "a.md"]);
    assert.equal(stopped, 2);

    // Flèches : le contour a changé de fichier, Supprimer aussi. La racine n'est jamais visée.
    tree.focusedItem = fileItems["b.md"];
    await press("Delete");
    assert.deepEqual(trashed.slice(2), ["b.md"]);
    tree.focusedItem = item("/");
    await press("Backspace");
    assert.deepEqual(trashed.length, 3);

    // Curseur dans la page (clic, ou renommage en cours), plusieurs éléments sélectionnés, Option + ⌫ : rien.
    await click();
    await press("Backspace", editor);
    app.workspace.activeLeaf = page;
    await press("Backspace");
    app.workspace.activeLeaf = explorer;
    await press("Backspace", undefined, { altKey: true });
    tree.selectedDoms.add(fileItems["b.md"]);
    await press("Backspace");
    tree.selectedDoms.clear();
    assert.equal(trashed.length, 3);
    assert.equal(stopped, 3);

    // Clic dans la page avant la fin de l'ouverture : le clavier lui reste.
    app.workspace.activeLeaf = null;
    const opening = click();
    plugin.pressed = editor;
    await opening;
    assert.equal(app.workspace.activeLeaf, page);

    // Touche maintenue pendant la suppression : arrêtée avant la page.
    plugin.trashing = true;
    await press("Backspace", editor, { repeat: true });
    assert.equal(stopped, 4);
    assert.equal(trashed.length, 3);
  } finally {
    globalThis.document = doc;
  }
});

test("halos : grandissent avec le zoom sans quitter l'écran, le cœur tourné vers le graphe", () => {
  const { haloDisc, HALOS } = I.NeuronGraph._internals;
  const schema = I.NeuronGraph.SETTINGS_SCHEMA.flatMap((section) => section.items);
  assert.equal(schema.find((item) => item.key === "haloCount").max, HALOS.length);
  assert.ok(HALOS[0].x > 0 && HALOS[0].y > 0);
  for (const [width, height] of [[1400, 880], [390, 780]]) {
    const fit = width < height ? 1.93 : 1;
    for (const halo of HALOS) {
      let previous = 0;
      for (const distance of [6, 4, 2.94, 2, 1, 0.3]) {
        const disc = haloDisc(halo, { width, height, shift: 0, focal: 2.365, unit: 1, overview: 2.94 * fit, distance: distance * fit, size: 1 });
        assert.ok(disc.x > 0 && disc.x < width && disc.y > 0 && disc.y < height);
        assert.equal(Math.sign(disc.x - width / 2), Math.sign(halo.x));
        assert.equal(Math.sign(disc.y - height / 2), Math.sign(halo.y));
        assert.equal(Math.sign(disc.focal[0]), -Math.sign(halo.x));
        assert.ok(disc.radius > previous);
        previous = disc.radius;
      }
    }
  }
});

test("poussières : intensité réglable à part de la quantité, halos éteints par défaut", () => {
  const { SETTINGS_SCHEMA, DEFAULT_SETTINGS, sanitizeSettings } = I.NeuronGraph;
  const item = SETTINGS_SCHEMA.flatMap((section) => section.items).find((x) => x.key === "dustLight");
  assert.deepEqual([item.min, item.max, DEFAULT_SETTINGS.dustLight, DEFAULT_SETTINGS.halo], [0, 4, 1, 0]);
  assert.equal(SETTINGS_SCHEMA.flatMap((section) => section.items).find((x) => x.key === "dust").max, 4);
  // Des réglages enregistrés avant la 0.25.0 gardent leur quantité et l'intensité d'origine.
  const old = sanitizeSettings({ dust: 0.4, halo: 0.15 });
  assert.deepEqual([old.dust, old.dustLight, old.halo], [0.4, 1, 0.15]);
  assert.equal(sanitizeSettings({ dustLight: 9 }).dustLight, 4);
});
