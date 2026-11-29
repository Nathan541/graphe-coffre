// Module Obsidian « Graphe du coffre » : vue 3D / 2D du coffre avec le moteur NeuronGraph.
// Ce fichier est assemblé avec src/neuron-graph.js par build.js (NeuronGraph est défini avant).
"use strict";

const obsidian = require("obsidian");

const VIEW_TYPE = "graphe-coffre-view";
const EXCLUDED = new Set(["Index du coffre.md"]);
const REFRESH_DELAY_MS = 1500;

// Fichiers du coffre et liens résolus, au format attendu par NeuronGraph.buildGraphFromFiles.
function collectVaultFiles(app) {
  const resolved = app.metadataCache.resolvedLinks || {};
  const files = [];
  for (const file of app.vault.getFiles()) {
    if (EXCLUDED.has(file.path)) continue;
    const links = Object.keys(resolved[file.path] || {}).filter((p) => p !== file.path && !EXCLUDED.has(p));
    links.sort();
    files.push({ path: file.path, links, kind: file.extension === "md" ? "note" : "file" });
  }
  // Dossiers vides : sans fichier, ils n'apparaîtraient pas ; on les ajoute pour qu'ils aient leur point.
  const all = app.vault.getAllLoadedFiles ? app.vault.getAllLoadedFiles() : [];
  for (const f of all) {
    if (!f || !Array.isArray(f.children) || !f.path || f.path === "/") continue;
    if (f.children.length === 0) files.push({ path: f.path, links: [], kind: "folder" });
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
  }

  // Menu « ••• » de l'onglet : les actions du graphe, seul accès sur mobile où les boutons sont masqués.
  onPaneMenu(menu, source) {
    if (super.onPaneMenu) super.onPaneMenu(menu, source);
    const g = this.graph;
    if (!g) return;
    menu.addItem((item) => item.setTitle(g.isFlat() ? "Passer en 3D" : "Passer en 2D").setIcon(g.isFlat() ? "box" : "square").onClick(() => g.toggleFlat()));
    menu.addItem((item) => item.setTitle(g.isMoving() ? "Figer" : "Animer").setIcon(g.isMoving() ? "pause" : "play").onClick(() => g.toggleMotion()));
    menu.addItem((item) => item.setTitle("Réglages du graphe").setIcon("settings").onClick(() => g.toggleSettings(true)));
  }
  render() {
    const app = this.app;
    const files = collectVaultFiles(app);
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
      onOpen: (node) => this.plugin.openPath(node.path)
    });
  }
}

class GrapheCoffrePlugin extends obsidian.Plugin {
  async onload() {
    this.timer = null;
    this.saveTimer = null;
    const stored = await this.loadData();
    this.settings = NeuronGraph.sanitizeSettings(stored && stored.settings);
    this.registerView(VIEW_TYPE, (leaf) => new GraphView(leaf, this));
    this.addRibbonIcon("orbit", "Graphe du coffre", () => this.activateView());
    this.addCommand({ id: "ouvrir", name: "Ouvrir le graphe du coffre", callback: () => this.activateView() });
    this.app.workspace.onLayoutReady(() => {
      const refresh = () => this.scheduleRefresh();
      this.registerEvent(this.app.vault.on("create", refresh));
      this.registerEvent(this.app.vault.on("delete", refresh));
      this.registerEvent(this.app.vault.on("rename", refresh));
      this.registerEvent(this.app.metadataCache.on("resolved", refresh));
    });
    // Clic sur un dossier dans l'explorateur de fichiers : le graphe ouvert fait le focus dessus.
    if (typeof document !== "undefined") this.registerDomEvent(document, "click", (ev) => this.onExplorerClick(ev), true);
  }

  // Clic sur un dossier : le graphe s'ouvre (ou revient au premier plan) centré sur ce dossier.
  // La flèche qui déplie ou replie le dossier garde son seul rôle.
  onExplorerClick(ev) {
    const target = ev.target;
    if (!target || !target.closest) return;
    if (target.closest(".nav-folder-collapse-indicator, .collapse-icon")) return;
    const title = target.closest(".nav-folder-title");
    if (!title) return;
    const path = title.getAttribute("data-path");
    // La racine du coffre (« / ») n'est pas un dossier du graphe : elle ramène à la vue d'ensemble.
    if (!path || path === "/") {
      this.focusFolder("");
      return;
    }
    return this.showFolder(path);
  }

  // Graphe déjà visible : un second clic sur le même dossier annule le focus. Sinon le graphe est
  // ouvert ou ramené au premier plan, et le focus est toujours appliqué.
  async showFolder(path) {
    const visible = this.visibleGraphViews();
    if (visible.length > 0) {
      for (const view of visible) view.graph.focusFolder(path);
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

  focusFolder(path) {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof GraphView && view.graph && view.graph.focusFolder) view.graph.focusFolder(path);
    }
  }

  onunload() {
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

  scheduleRefresh() {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
        if (leaf.view instanceof GraphView) leaf.view.render();
      }
    }, REFRESH_DELAY_MS);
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
