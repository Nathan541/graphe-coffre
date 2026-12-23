// Module Obsidian « Graphe du coffre » : vue 3D / 2D du coffre avec le moteur NeuronGraph.
// Ce fichier est assemblé avec src/neuron-graph.js par build.js (NeuronGraph est défini avant).
"use strict";

const obsidian = require("obsidian");

const VIEW_TYPE = "graphe-coffre-view";
const EXCLUDED = new Set(["Index du coffre.md"]);
const REFRESH_DELAY_MS = 1500;
// Index écrit par le module « Index du coffre ». Les notes, les PDF et les images décrits dans
// « Métadonnées des fichiers.json » y ont leurs liens sortants (venus de leurs propriétés, ex. personnes).
const INDEX_JSON = "Index du coffre.json";

// Archives (propriété « état » = « Archivé ») : le module « Index du coffre » 0.19.0 ou plus sait lesquelles
// sont masquées. Sans lui, le graphe montre tout et n'a pas de bouton.
const ARCHIVES_EVENT = "index-coffre:archives";
function archivesApi(app) {
  const p = app.plugins && app.plugins.plugins && app.plugins.plugins["index-coffre"];
  return (p && p.api && p.api.archives) || null;
}

// Lit « Index du coffre.json » et renvoie Map(chemin du fichier → [chemins liés]) pour les notes et
// les autres fichiers. Map vide si l'index est absent ou illisible (le graphe reste utilisable).
async function readIndexFileLinks(app) {
  const out = new Map();
  const file = app.vault.getAbstractFileByPath(INDEX_JSON);
  if (!(file instanceof obsidian.TFile)) return out;
  try {
    const data = JSON.parse(await app.vault.cachedRead(file));
    for (const f of ((data && data.autres_fichiers) || []).concat((data && data.notes) || [])) {
      if (!f || !f.chemin || !Array.isArray(f.liens_sortants) || !f.liens_sortants.length) continue;
      out.set(f.chemin, f.liens_sortants.filter((p) => typeof p === "string"));
    }
  } catch (err) {
    console.warn("[Graphe du coffre] Lecture de l'index impossible :", err);
  }
  return out;
}

// Liens d'une note : ceux du contenu de la page et ceux de ses propriétés, lues dans « Index du coffre.json »
// (propriétés gardées dans le JSON) ou dans l'en-tête YAML s'il existe encore.
// Liens d'un autre fichier (PDF, image…) : ceux que lui donne « Index du coffre.json ».
function noteLinks(app, file, fileLinks) {
  const out = new Set();
  const add = (path) => {
    if (path && path !== file.path && !EXCLUDED.has(path)) out.add(path);
  };
  for (const path of (fileLinks && fileLinks.get(file.path)) || []) add(path);
  if (file.extension !== "md") return Array.from(out);
  // Liens résolus par Obsidian (contenu et, selon la version, propriétés).
  const resolved = (app.metadataCache.resolvedLinks || {})[file.path] || {};
  for (const path of Object.keys(resolved)) add(path);
  // Liens des propriétés, ajoutés explicitement pour les versions d'Obsidian qui ne les résolvent pas.
  const cache = app.metadataCache.getFileCache(file);
  const list = (cache && cache.frontmatterLinks) || [];
  for (const l of list) {
    const dest = l && l.link ? app.metadataCache.getFirstLinkpathDest(l.link, file.path) : null;
    if (dest) add(dest.path);
  }
  return Array.from(out);
}

// Fichiers du coffre et leurs liens, au format attendu par NeuronGraph.buildGraphFromFiles.
function collectVaultFiles(app, fileLinks) {
  const files = [];
  const archives = archivesApi(app);
  const hidden = (path) => !!archives && archives.estMasque(path);
  for (const file of app.vault.getFiles()) {
    if (EXCLUDED.has(file.path) || hidden(file.path)) continue;
    const links = noteLinks(app, file, fileLinks);
    links.sort();
    files.push({ path: file.path, links, kind: file.extension === "md" ? "note" : "file" });
  }
  // Dossiers vides, ou dont tout le contenu est masqué : sans fichier, ils n'apparaîtraient pas ; on les ajoute
  // pour qu'ils aient leur point.
  const all = app.vault.getAllLoadedFiles ? app.vault.getAllLoadedFiles() : [];
  for (const f of all) {
    if (!f || !Array.isArray(f.children) || !f.path || f.path === "/") continue;
    if (hidden(f.path)) continue;
    if (f.children.every((c) => hidden(c.path))) files.push({ path: f.path, links: [], kind: "folder" });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return files;
}

function signature(files) {
  return files.map((f) => `${f.path}>${f.links.join("|")}`).join("\n");
}

class GraphView extends obsidian.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.graph = null;
    this.lastSignature = null;
  }
  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return "Graphe du coffre";
  }
  getIcon() {
    return "orbit";
  }
  async onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass("graphe-coffre-content");
    this.stage = this.contentEl.createDiv({ cls: "graphe-coffre-stage" });
    this.render();
  }
  async onClose() {
    if (this.graph) this.graph.destroy();
    this.graph = null;
    this.background = null;
    this.plugin.syncChrome();
  }

  // Menu « ••• » de l'onglet : les actions du graphe, seul accès sur mobile où les boutons sont masqués.
  onPaneMenu(menu, source) {
    if (super.onPaneMenu) super.onPaneMenu(menu, source);
    const g = this.graph;
    if (!g) return;
    menu.addItem((item) => item.setTitle(g.isFlat() ? "Passer en 3D" : "Passer en 2D").setIcon(g.isFlat() ? "box" : "square").onClick(() => g.toggleFlat()));
    menu.addItem((item) => item.setTitle(g.isMoving() ? "Figer" : "Animer").setIcon(g.isMoving() ? "pause" : "play").onClick(() => g.toggleMotion()));
    const archives = archivesApi(this.app);
    if (archives) menu.addItem((item) => item.setTitle(archives.affichees ? "Masquer les archives" : "Afficher les archives").setIcon("archive").onClick(() => archives.afficher()));
    menu.addItem((item) => item.setTitle("Réglages du graphe").setIcon("settings").onClick(() => g.toggleSettings(true)));
  }
  onEscape() {
    const g = this.graph;
    if (!g) return true;
    if (g.isSettingsOpen && g.isSettingsOpen()) g.toggleSettings(false);
    else if (g.resetView) g.resetView();
    return false;
  }
  render() {
    const app = this.app;
    const archives = archivesApi(app);
    const shown = archives ? archives.affichees : null;
    if (this.graph && this.graph.setArchives) this.graph.setArchives(shown);
    const files = collectVaultFiles(app, this.plugin.fileLinks);
    const sig = signature(files);
    if (this.graph && sig === this.lastSignature) return;
    this.lastSignature = sig;
    const name = app.vault.getName();
    const data = NeuronGraph.buildGraphFromFiles(files, { rootLabel: name });
    if (this.graph) {
      this.graph.setGraph(data);
      return;
    }
    this.graph = NeuronGraph.createNeuronGraph(this.stage, data, {
      seed: NeuronGraph._internals.hashString(name),
      title: name,
      settings: this.plugin.settings,
      onSettingsChange: (next) => this.plugin.saveSettings(next),
      onOpen: (node) => this.plugin.openBeside(node.path, this.leaf),
      onSelect: (node) => this.plugin.openBeside(node.path, this.leaf),
      onFolder: (node) => this.plugin.revealFolder(node.path),
      archivesShown: shown,
      onArchives: () => {
        const api = archivesApi(app);
        if (api) api.afficher();
      },
      onBackground: (bg) => {
        this.background = bg;
        this.plugin.syncChrome();
      }
    });
  }
}

class GrapheCoffrePlugin extends obsidian.Plugin {
  async onload() {
    this.timer = null;
    this.sideLeaf = null;
    this.saveTimer = null;
    this.fileLinks = new Map();
    const stored = await this.loadData();
    this.settings = NeuronGraph.sanitizeSettings(stored && stored.settings);
    this.registerView(VIEW_TYPE, (leaf) => new GraphView(leaf, this));
    this.addRibbonIcon("orbit", "Graphe du coffre", () => this.activateView());
    this.addCommand({ id: "ouvrir", name: "Ouvrir le graphe du coffre", callback: () => this.activateView() });
    // Menu « ••• » en haut d'une page : « Ouvrir dans le graphe » centre le graphe sur cette page.
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file, source) => {
      if (source !== "more-options" || !(file instanceof obsidian.TFile)) return;
      menu.addItem((item) => item.setTitle("Ouvrir dans le graphe").setIcon("orbit").onClick(() => this.openInGraph(file.path)));
    }));
    this.app.workspace.onLayoutReady(() => {
      const refresh = () => this.scheduleRefresh();
      this.registerEvent(this.app.vault.on("create", refresh));
      this.registerEvent(this.app.vault.on("delete", refresh));
      this.registerEvent(this.app.vault.on("rename", refresh));
      this.registerEvent(this.app.metadataCache.on("resolved", refresh));
      // Liens des propriétés (notes, PDF, images) : relus dans « Index du coffre.json » à chaque mise à jour de l'index.
      const onIndex = (f) => {
        if (f && f.path === INDEX_JSON) this.loadFileLinks();
      };
      this.registerEvent(this.app.vault.on("modify", onIndex));
      this.registerEvent(this.app.vault.on("create", onIndex));
      this.loadFileLinks();
      // Archives affichées, masquées ou changées : le graphe suit tout de suite.
      this.registerEvent(this.app.workspace.on(ARCHIVES_EVENT, () => this.renderViews()));
      // Vérifié tout de suite puis une fois l'affichage posé (l'onglet change avant d'être dessiné).
      const chrome = () => {
        this.syncChrome();
        window.setTimeout(() => this.syncChrome(), 120);
      };
      this.registerEvent(this.app.workspace.on("active-leaf-change", chrome));
      this.registerEvent(this.app.workspace.on("layout-change", chrome));
      chrome();
    });
    // Clic sur un dossier dans l'explorateur de fichiers : le graphe ouvert fait le focus dessus.
    if (typeof document !== "undefined") {
      this.registerDomEvent(document, "click", (ev) => this.onExplorerClick(ev), true);
      this.registerDomEvent(document, "keydown", (ev) => this.onKeyDown(ev), true);
    }
  }

  // Explorateur de fichiers :
  // - clic sur un dossier : le graphe s'ouvre (ou revient au premier plan) centré sur ce dossier ;
  // - clic dans le vide de l'explorateur, hors de tout dossier ou fichier : vue d'ensemble du coffre.
  // - clic sur un fichier : la page s'affiche à côté du graphe, centré sur elle.
  // La flèche qui déplie ou replie un dossier garde son seul rôle.
  onExplorerClick(ev) {
    const target = ev.target;
    if (!target || !target.closest) return;
    const explorer = target.closest(".nav-files-container");
    if (!explorer) return;
    if (target.closest(".nav-folder-collapse-indicator, .collapse-icon")) return;
    const title = target.closest(".nav-folder-title");
    const path = title ? title.getAttribute("data-path") : null;
    if (title && path && path !== "/") return this.showFolder(path);
    // Clic simple sur un fichier (ordinateur) : la page s'ouvre à côté du graphe, centré sur elle.
    // Cmd, Ctrl, Maj, Alt, un renommage en cours ou le mobile gardent le comportement d'Obsidian.
    const fileTitle = target.closest(".nav-file-title");
    if (fileTitle) {
      const isMobile = obsidian.Platform && obsidian.Platform.isMobile;
      const filePath = fileTitle.getAttribute("data-path");
      if (isMobile || !filePath || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      if (target.closest("input, textarea, [contenteditable='true']")) return;
      ev.preventDefault();
      ev.stopPropagation();
      return this.showFile(filePath);
    }
    if (title || !target.closest(".tree-item-self, .nav-file-title")) return this.showFolder("");
  }

  // Ouvre ou ramène le graphe, le centre sur le fichier, et affiche la page dans le panneau d'à côté.
  async showFile(path) {
    let view = this.visibleGraphViews()[0];
    if (!view) {
      const leaf = await this.activateView();
      for (let tries = 0; tries < 20; tries++) {
        if (leaf && leaf.view instanceof GraphView && leaf.view.graph) {
          view = leaf.view;
          break;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      }
    }
    if (view && view.graph && view.graph.selectPath) view.graph.selectPath(path);
    await this.openBeside(path, view ? view.leaf : null);
  }

  // Menu « ••• » d'une page. Ordinateur : comme un clic dans l'explorateur (graphe centré sur la
  // page, page à côté). Mobile : le graphe passe au premier plan, centré sur la page, sans rouvrir
  // la page dans un nouvel onglet qui le recouvrirait.
  async openInGraph(path) {
    // Page archivée et masquée : les archives s'affichent, sinon elle n'aurait pas de point dans le graphe.
    const archives = archivesApi(this.app);
    if (archives && archives.estMasque(path)) archives.afficher(true);
    const isMobile = obsidian.Platform && obsidian.Platform.isMobile;
    if (!isMobile) return this.showFile(path);
    const leaf = await this.activateView();
    if (leaf && this.app.workspace.setActiveLeaf) this.app.workspace.setActiveLeaf(leaf, { focus: true });
    for (let tries = 0; tries < 20; tries++) {
      const view = leaf && leaf.view;
      if (view instanceof GraphView && view.graph) {
        if (view.graph.selectPath) view.graph.selectPath(path);
        break;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    this.syncChrome();
  }

  // Panneau de lecture à côté du graphe, natif d'Obsidian : un partage vertical créé une fois,
  // puis réutilisé à chaque clic. Sur mobile, la page s'ouvre dans un nouvel onglet.
  async openBeside(path, graphLeaf) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof obsidian.TFile)) return;
    const ws = this.app.workspace;
    const isMobile = obsidian.Platform && obsidian.Platform.isMobile;
    if (isMobile || !graphLeaf) {
      // Le nouvel onglet devient l'onglet actif : sans cela, le graphe restait « actif » sur mobile
      // et sa couleur de fond recouvrait la page ouverte (contenu tout noir sur iPhone).
      const leaf = ws.getLeaf(true);
      await leaf.openFile(file, { active: true });
      if (ws.setActiveLeaf) ws.setActiveLeaf(leaf, { focus: true });
      this.syncChrome();
      return;
    }
    let side = this.sideLeaf;
    let alive = false;
    if (side && side !== graphLeaf) ws.iterateAllLeaves((l) => { if (l === side) alive = true; });
    if (!alive) {
      side = ws.createLeafBySplit(graphLeaf, "vertical");
      this.sideLeaf = side;
    }
    await side.openFile(file, { active: true });
  }

  // Ouvre ou ramène le graphe, puis applique le focus (chemin vide : vue d'ensemble). Un second
  // clic sur le même dossier garde le focus.
  async showFolder(path) {
    const visible = this.visibleGraphViews();
    if (visible.length > 0) {
      for (const view of visible) view.graph.focusFolder(path, true);
      return;
    }
    const leaf = await this.activateView();
    const isMobile = obsidian.Platform && obsidian.Platform.isMobile;
    if (isMobile && this.app.workspace.leftSplit && this.app.workspace.leftSplit.collapse) this.app.workspace.leftSplit.collapse();
    // Onglet tout juste créé : on laisse au graphe le temps de se construire.
    for (let tries = 0; tries < 20; tries++) {
      const view = leaf && leaf.view;
      if (view instanceof GraphView && view.graph) {
        view.graph.focusFolder(path, true);
        return;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
  }

  // Échap : ferme les réglages s'ils sont ouverts, sinon remet la vue par défaut. Pris en compte
  // quand le clavier est dans le graphe, dans l'explorateur de fichiers (après un clic sur un
  // dossier) ou nulle part en particulier ; jamais dans une note, un champ ou une fenêtre modale.
  onKeyDown(ev) {
    if (!ev || ev.key !== "Escape" || ev.defaultPrevented || ev.isComposing) return;
    const doc = typeof document !== "undefined" ? document : null;
    if (doc && doc.querySelector && doc.querySelector(".modal-container, .suggestion-container, .menu")) return;
    const target = ev.target;
    const views = this.visibleGraphViews();
    if (!views.length) return;
    const inGraph = (v) => !!(target && v.containerEl && v.containerEl.contains && v.containerEl.contains(target));
    const inExplorer = !!(target && target.closest && target.closest(".nav-files-container, .workspace-leaf-content[data-type='file-explorer']"));
    const isBody = !target || (doc && (target === doc.body || target === doc.documentElement));
    let handled = false;
    for (const view of views) {
      if (!(inGraph(view) || inExplorer || isBody)) continue;
      const g = view.graph;
      const busy = (g.isSettingsOpen && g.isSettingsOpen()) || (g.hasFocus && g.hasFocus()) || inGraph(view);
      if (!busy) continue;
      view.onEscape();
      handled = true;
    }
    if (handled) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }

  // Graphe → explorateur : déplie les parents et le dossier, le met en évidence et y fait défiler.
  // Aucun clic n'est simulé dans l'explorateur, donc pas d'aller-retour avec onExplorerClick.
  revealFolder(path) {
    const ws = this.app.workspace;
    const folder = this.app.vault.getAbstractFileByPath(path);
    const leaf = ws.getLeavesOfType("file-explorer")[0];
    if (!folder || !leaf || !leaf.view) return false;
    const view = leaf.view;
    const isMobile = obsidian.Platform && obsidian.Platform.isMobile;
    // Sur ordinateur, la barre latérale masquée est rouverte. Sur mobile, le tiroir resterait par-dessus
    // le graphe : l'explorateur est seulement préparé, prêt quand on l'ouvre.
    if (!isMobile && ws.leftSplit && ws.leftSplit.collapsed && ws.leftSplit.expand) ws.leftSplit.expand();
    // revealInFolder ouvrirait le tiroir sur mobile : là, les parents sont dépliés un à un.
    if (!isMobile && typeof view.revealInFolder === "function") view.revealInFolder(folder);
    const parts = path.split("/");
    for (let k = 1; k < parts.length; k++) {
      const parent = view.fileItems && view.fileItems[parts.slice(0, k).join("/")];
      if (parent && typeof parent.setCollapsed === "function") parent.setCollapsed(false);
    }
    const item = view.fileItems && view.fileItems[path];
    if (item) {
      if (typeof item.setCollapsed === "function") item.setCollapsed(false);
      if (view.tree && typeof view.tree.setFocusedItem === "function") view.tree.setFocusedItem(item, true);
      const el = item.selfEl;
      if (el && el.scrollIntoView) el.scrollIntoView({ block: "center" });
    }
    return true;
  }

  visibleGraphViews() {
    const out = [];
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      const view = leaf.view;
      if (!(view instanceof GraphView) || !view.graph || !view.graph.focusFolder) continue;
      const el = view.contentEl;
      if (el && el.isConnected !== false && el.clientWidth > 0 && el.clientHeight > 0) out.push(view);
    }
    return out;
  }


  // Mobile : tant que le graphe est la vue affichée, l'en-tête d'Obsidian et la zone de statut
  // prennent la couleur de son fond (classe et variable posées sur <body>, styles dans styles.css).
  syncChrome() {
    const body = typeof document !== "undefined" ? document.body : null;
    if (!body || !body.classList) return;
    const ws = this.app.workspace;
    const isMobile = (obsidian.Platform && obsidian.Platform.isMobile) || body.classList.contains("is-mobile");
    const active = ws.getActiveViewOfType ? ws.getActiveViewOfType(GraphView) : null;
    // Le graphe doit aussi être réellement affiché : un onglet masqué derrière une note ne colore rien.
    const shown = active && active.contentEl && active.contentEl.isConnected !== false && active.contentEl.clientWidth > 0;
    const view = shown ? active : null;
    const bg = isMobile && view && view.background;
    body.classList.toggle("graphe-coffre-chrome", !!bg);
    body.classList.toggle("graphe-coffre-chrome-dark", !!(bg && bg.dark));
    if (bg) body.style.setProperty("--graphe-coffre-bg", bg.color);
    else body.style.removeProperty("--graphe-coffre-bg");
  }

  onunload() {
    const body = typeof document !== "undefined" ? document.body : null;
    if (body && body.classList) {
      body.classList.remove("graphe-coffre-chrome", "graphe-coffre-chrome-dark");
      body.style.removeProperty("--graphe-coffre-bg");
    }
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.saveData({ settings: this.settings });
    }
  }

  // Réglages du panneau : enregistrés dans data.json du module, après une courte pause
  // (un curseur qu'on fait glisser n'écrit qu'une fois).
  saveSettings(next) {
    this.settings = NeuronGraph.sanitizeSettings(next);
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      this.saveData({ settings: this.settings });
    }, 600);
  }

  // Relit les liens des notes et des autres fichiers dans l'index, puis redessine le graphe s'ils ont changé.
  async loadFileLinks() {
    const next = await readIndexFileLinks(this.app);
    const key = (m) => Array.from(m.entries()).map(([p, l]) => `${p}>${l.join("|")}`).sort().join("\n");
    if (key(next) === key(this.fileLinks || new Map())) return;
    this.fileLinks = next;
    this.scheduleRefresh();
  }

  scheduleRefresh() {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.renderViews();
    }, REFRESH_DELAY_MS);
  }
  renderViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof GraphView && leaf.view.stage) leaf.view.render();
    }
  }

  async activateView() {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE);
    if (existing.length > 0) {
      this.app.workspace.revealLeaf(existing[0]);
      return existing[0];
    }
    const leaf = this.app.workspace.getLeaf(true);
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
    return leaf;
  }

  // Ouvre une note ou un fichier dans un nouvel onglet (un fichier Google s'ouvre alors dans Google).
  async openPath(path) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof obsidian.TFile)) return;
    await this.app.workspace.getLeaf(true).openFile(file);
  }
}

module.exports = GrapheCoffrePlugin;
module.exports.default = GrapheCoffrePlugin;
module.exports.__internals = { VIEW_TYPE, collectVaultFiles, signature, GraphView, NeuronGraph };
