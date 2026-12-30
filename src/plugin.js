// Module Obsidian « Graphe du coffre » : vue 3D / 2D du coffre avec le moteur NeuronGraph.
// Ce fichier est assemblé avec src/neuron-graph.js par build.js (NeuronGraph est défini avant).
"use strict";

const obsidian = require("obsidian");

const VIEW_TYPE = "graphe-coffre-view";
const PAGE_TYPE = "graphe-coffre-page";
const REFRESH_DELAY_MS = 1500;
const SEARCH_COMMAND = "graphe-coffre:rechercher";
// Index écrit par le module « Index du coffre ». Les notes, les PDF et les images décrits dans
// « Métadonnées des fichiers.json » y ont leurs liens sortants (venus de leurs propriétés, ex. personnes).
const INDEX_JSON = "Index du coffre.json";
// Fichiers absents du graphe (ils restent dans l'explorateur) : l'index du coffre, dans ses deux formats.
const EXCLUDED = new Set(["Index du coffre.md", INDEX_JSON]);
// Notes arrivées d'un autre appareil : vérifiées toutes les trente secondes, rangées après deux minutes sans changement.
const ARRIVAL_CHECK_MS = 30000;
const ARRIVAL_REST_MS = 120000;

// Archives (propriété « état » = « Archivé ») : le module « Index du coffre » 0.19.0 ou plus sait lesquelles
// sont masquées. Sans lui, le graphe montre tout et n'a pas de bouton.
const ARCHIVES_EVENT = "index-coffre:archives";
function indexApi(app) {
  const p = app.plugins && app.plugins.plugins && app.plugins.plugins["index-coffre"];
  return (p && p.api) || null;
}
function archivesApi(app) {
  const api = indexApi(app);
  return (api && api.archives) || null;
}

// Fichiers Google : sur le Mac, Google Drive n'en dépose que l'adresse (un petit fichier JSON).
const GOOGLE = {
  gdoc: { label: "Google Docs", icon: "file-text", base: "https://docs.google.com/document/d/" },
  gsheet: { label: "Google Sheets", icon: "table", base: "https://docs.google.com/spreadsheets/d/" },
  gslides: { label: "Google Slides", icon: "presentation", base: "https://docs.google.com/presentation/d/" },
  gform: { label: "Google Forms", icon: "list-checks", base: "https://docs.google.com/forms/d/" },
  gdraw: { label: "Google Drawings", icon: "pencil", base: "https://docs.google.com/drawings/d/" }
};
const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "avif", "bmp"]);
const extensionOf = (file) => String(file.extension || "").toLowerCase();

function googleUrlFromStub(text, info) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  if (typeof data.url === "string" && /^https:\/\/(docs|drive)\.google\.com\//.test(data.url)) return data.url;
  return typeof data.doc_id === "string" && /^[\w-]+$/.test(data.doc_id) ? `${info.base}${data.doc_id}/edit` : null;
}
// Adresse Google d'un fichier, ou null. Le module « Liens fichiers Google » la connaît parfois déjà.
async function googleUrl(app, file) {
  const info = GOOGLE[extensionOf(file)];
  if (!info) return null;
  const links = app.plugins && app.plugins.plugins && app.plugins.plugins["google-files-links"];
  const known = links && links.resolveUrlForPath ? links.resolveUrlForPath(file.path) : null;
  return known || googleUrlFromStub(await app.vault.read(file), info);
}
// Note d'un dossier : celle qui porte son nom, posée dedans (« Appli recettes/Appli recettes.md »).
function folderNote(app, folder) {
  const note = app.vault.getAbstractFileByPath(`${folder.path}/${folder.name}.md`);
  return note instanceof obsidian.TFile ? note : null;
}
const isFolder = (f) => !!f && Array.isArray(f.children);
// Fichiers et sous-dossiers d'un dossier, à tous les niveaux.
const countInside = (folder) => folder.children.reduce((n, f) => n + 1 + (isFolder(f) ? countInside(f) : 0), 0);
// Fichier qu'Obsidian affiche lui-même (note, PDF, image, son…). Les autres s'ouvrent dans une autre
// application, comme les fichiers Google, même quand un module déclare leur extension.
function shownByObsidian(app, file) {
  if (file.extension === "md") return true;
  const registry = app.viewRegistry;
  return !GOOGLE[extensionOf(file)] && !!registry && !!registry.getTypeByExtension(extensionOf(file));
}

// Boîte de réception : toute nouvelle note (Cmd+N, bouton « Nouvelle note », iPhone) y est créée. C'est le
// réglage d'Obsidian « Emplacement par défaut des nouvelles notes » que le module renseigne, car il n'est pas
// synchronisé sur l'iPhone et ne suit pas le dossier quand il change de nom.
const INBOX_NAMES = ["inbox", "boîte de réception"];

// Rang du nom dans INBOX_NAMES, numéro en tête ignoré (« 00 Inbox » → 0), -1 pour un autre dossier.
function inboxRank(path) {
  return INBOX_NAMES.indexOf(String(path || "").normalize("NFC").toLowerCase().replace(/^\d+\s+/, "").trim());
}

function findInbox(app) {
  const root = app.vault.getRoot ? app.vault.getRoot() : null;
  const found = ((root && root.children) || []).filter((f) => isFolder(f) && inboxRank(f.path) >= 0);
  found.sort((a, b) => inboxRank(a.path) - inboxRank(b.path) || (a.path < b.path ? -1 : 1));
  return found[0] || null;
}

// Un autre dossier existant, choisi dans les réglages d'Obsidian, est respecté.
function applyInbox(app) {
  const vault = app.vault;
  if (typeof vault.getConfig !== "function" || typeof vault.setConfig !== "function") return false;
  const inbox = findInbox(app);
  if (!inbox) return false;
  const chosen = vault.getConfig("newFileFolderPath");
  const other = vault.getConfig("newFileLocation") === "folder" && inboxRank(chosen) < 0 && !!vault.getAbstractFileByPath(chosen || "");
  if (!other) {
    vault.setConfig("newFileLocation", "folder");
    vault.setConfig("newFileFolderPath", inbox.path);
  }
  // Pièces jointes rangées dans la boîte de réception : même dossier, sinon Obsidian recréerait l'ancien.
  if (inboxRank(vault.getConfig("attachmentFolderPath")) >= 0) vault.setConfig("attachmentFolderPath", inbox.path);
  return true;
}

// Notes posées hors de la boîte de réception par un appareil qui ne connaît pas son nom : à la racine,
// ou dans un autre dossier de premier niveau appelé « inbox ».
function strayNotes(app) {
  const inbox = findInbox(app);
  if (!inbox) return [];
  const root = app.vault.getRoot();
  const others = root.children.filter((f) => isFolder(f) && f !== inbox && inboxRank(f.path) >= 0);
  return [root, ...others]
    .flatMap((folder) => folder.children || [])
    .filter((f) => !isFolder(f) && f.extension === "md" && !EXCLUDED.has(f.path));
}

// Premier chemin libre dans le dossier : « Titre.md », puis « Titre 2.md ».
function freePath(app, folder, file) {
  for (let i = 1; ; i++) {
    const path = `${folder.path}/${file.basename}${i > 1 ? ` ${i}` : ""}.${file.extension}`;
    if (!app.vault.getAbstractFileByPath(path)) return path;
  }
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
    // Reçoit le clavier au retour d'une page (Échap), pour que les touches suivantes visent le graphe.
    this.stage.tabIndex = -1;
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
  focusStage() {
    if (this.stage && this.stage.focus) this.stage.focus({ preventScroll: true });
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
      onFolder: (node) => {
        this.plugin.revealFolder(node.path);
        this.plugin.showProperties(node.path);
      },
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

// Page d'un élément qu'Obsidian n'affiche pas : un fichier d'une autre application (Google Sheets, Figma…)
// avec un bouton qui l'ouvre, ou un dossier sans note avec son contenu. C'est une vue de fichier : le panneau « Propriétés et
// rétroliens » la suit comme il suit une note.
class PageView extends obsidian.FileView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.allowNoFile = true;
    this.navigation = true;
    this.folderPath = null;
  }
  getViewType() {
    return PAGE_TYPE;
  }
  folder() {
    const f = this.folderPath ? this.app.vault.getAbstractFileByPath(this.folderPath) : null;
    return isFolder(f) ? f : null;
  }
  getDisplayText() {
    if (this.file) return this.file.basename;
    return this.folderPath ? this.folderPath.slice(this.folderPath.lastIndexOf("/") + 1) : "Page";
  }
  getIcon() {
    if (!this.file) return "folder";
    const google = GOOGLE[extensionOf(this.file)];
    return google ? google.icon : "file";
  }
  getState() {
    const state = super.getState() || {};
    if (!this.file && this.folderPath) state.folder = this.folderPath;
    return state;
  }
  async setState(state, result) {
    this.folderPath = (state && !state.file && state.folder) || null;
    await super.setState(state, result);
    this.draw();
  }
  async onOpen() {
    const redraw = () => this.draw();
    this.registerEvent(this.app.vault.on("create", redraw));
    this.registerEvent(this.app.vault.on("delete", redraw));
    this.registerEvent(this.app.vault.on("rename", (f, before) => {
      if (this.folderPath && isFolder(f) && (this.folderPath === before || this.folderPath.startsWith(`${before}/`))) this.folderPath = f.path + this.folderPath.slice(before.length);
      this.draw();
    }));
    this.registerEvent(this.app.workspace.on(ARCHIVES_EVENT, redraw));
  }
  async onUnloadFile() {
    this.contentEl.empty();
  }
  draw() {
    const root = this.contentEl;
    root.empty();
    root.addClass("graphe-page");
    // Obsidian écrit le titre de l'en-tête avant de connaître le dossier affiché.
    if (this.titleEl && !this.file) this.titleEl.textContent = this.getDisplayText();
    const folder = this.folder();
    if (!this.file && !folder) return;
    const target = this.file || folder;
    const sheet = root.createDiv({ cls: "graphe-page-feuille" });
    const parent = target.parent && target.parent.path && target.parent.path !== "/" ? target.parent.path.split("/").join(" / ") : "";
    const google = this.file ? GOOGLE[extensionOf(this.file)] : null;
    const kind = folder ? "Dossier" : google ? google.label : `Fichier ${String(this.file.extension || "").toUpperCase()}`.trim();
    const kicker = sheet.createDiv({ cls: "graphe-page-type" });
    kicker.createSpan({ text: kind });
    if (parent) kicker.createSpan({ cls: "graphe-page-chemin", text: parent });
    sheet.createEl("h1", { cls: "graphe-page-titre", text: this.getDisplayText() });
    if (folder) this.drawFolder(sheet, folder);
    else this.drawFile(sheet, this.file, google);
  }
  drawFile(sheet, file, google) {
    const api = indexApi(this.app);
    const props = (api && api.dansLeJson && api.dansLeJson(file.path)) || {};
    if (typeof props.resume === "string" && props.resume.trim()) sheet.createEl("p", { cls: "graphe-page-resume", text: props.resume });
    const button = sheet.createEl("button", { cls: "mod-cta graphe-page-ouvrir", text: google ? `Ouvrir dans ${google.label}` : "Ouvrir le fichier" });
    button.addEventListener("click", () => this.plugin.openFileItself(file, this.leaf));
  }
  drawFolder(sheet, folder) {
    const archives = archivesApi(this.app);
    const all = folder.children;
    const shown = all.filter((f) => !(archives && archives.estMasque(f.path)));
    const name = (f) => (isFolder(f) || f.extension !== "md" ? f.name : f.basename);
    // Comme dans l'explorateur : les dossiers par nom, puis les fichiers du plus récemment modifié au plus ancien.
    const changed = (f) => (!isFolder(f) && f.stat && f.stat.mtime) || 0;
    shown.sort((a, b) => isFolder(b) - isFolder(a) || changed(b) - changed(a) || name(a).localeCompare(name(b), "fr", { numeric: true, sensitivity: "base" }));
    const list = sheet.createDiv({ cls: "graphe-page-liste" });
    for (const f of shown) {
      const row = list.createEl("button", { cls: "graphe-page-ligne" });
      const icon = row.createSpan({ cls: "graphe-page-icone" });
      const google = isFolder(f) ? null : GOOGLE[extensionOf(f)];
      obsidian.setIcon(icon, isFolder(f) ? "folder" : google ? google.icon : IMAGES.has(extensionOf(f)) ? "image" : f.extension === "md" ? "file-text" : "file");
      row.createSpan({ text: name(f) });
      row.addEventListener("click", () => (isFolder(f) ? this.plugin.openFolderPage(f.path) : this.plugin.showFile(f.path)));
    }
    const masked = all.length - shown.length;
    if (!shown.length || masked) {
      const text = masked ? `${masked} ${masked > 1 ? "éléments archivés masqués" : "élément archivé masqué"}` : "Dossier vide";
      sheet.createEl("p", { cls: "graphe-page-resume", text });
    }
  }
}

class GrapheCoffrePlugin extends obsidian.Plugin {
  async onload() {
    this.timer = null;
    // Onglet des pages ouvertes par-dessus le graphe, et panneau de lecture à côté de lui.
    this.pageLeaf = null;
    this.sideLeaf = null;
    // Dernier élément cliqué : dit si l'on est devant le graphe quand rien n'a le clavier (onDeleteKey).
    this.pressed = null;
    this.trashing = false;
    this.saveTimer = null;
    this.fileLinks = new Map();
    const stored = await this.loadData();
    const saved = Object.assign({}, stored && stored.settings);
    // Opacités réglées pour les liaisons en couleur, avant la 0.18.0 : trop faibles pour du blanc.
    if (!(stored && stored.whiteLinks)) {
      delete saved.linkOpacity;
      delete saved.pageLinks;
    }
    this.settings = NeuronGraph.sanitizeSettings(saved);
    this.searchHotkey = !!(stored && stored.searchHotkey);
    // Notes de la racine laissées en place (null tant que rien n'a été relevé), et notes arrivées, en attente.
    this.keptNotes = stored && Array.isArray(stored.keptNotes) ? stored.keptNotes : null;
    this.arrivals = new Map();
    this.sweeping = false;
    this.registerView(VIEW_TYPE, (leaf) => new GraphView(leaf, this));
    this.registerView(PAGE_TYPE, (leaf) => new PageView(leaf, this));
    this.addRibbonIcon("orbit", "Graphe du coffre", () => this.activateView());
    this.addCommand({ id: "ouvrir", name: "Ouvrir le graphe du coffre", callback: () => this.activateView() });
    this.addCommand({ id: "rechercher", name: "Revenir au graphe et rechercher", callback: () => this.searchFromGraph() });
    // Menu « ••• » en haut d'une page : « Ouvrir dans le graphe » centre le graphe sur cette page.
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file, source) => {
      if (source !== "more-options" || !(file instanceof obsidian.TFile)) return;
      menu.addItem((item) => item.setTitle("Ouvrir dans le graphe").setIcon("orbit").onClick(() => this.openInGraph(file.path)));
    }));
    // Clic droit dans l'explorateur : l'entrée se range dans le groupe « system », avec « Révéler dans le Finder ».
    this.registerEvent(this.app.workspace.on("file-menu", (menu, target, source) => {
      if (source !== "file-explorer-context-menu") return;
      const isMobile = obsidian.Platform && obsidian.Platform.isMobile;
      if (isFolder(target) && !isMobile) menu.addItem((item) => item.setSection("open").setTitle("Ouvrir la page du dossier").setIcon("panel-top-open").onClick(() => this.openFolderPage(target.path)));
      menu.addItem((item) => item.setSection("system").setTitle("Révéler dans le graphique").setIcon("orbit").onClick(() => this.revealInGraph(target)));
    }));
    this.app.workspace.onLayoutReady(() => {
      this.recallLeaves();
      applyInbox(this.app);
      // Dossier arrivé après l'ouverture (iPhone) ou renommé.
      const onRootFolder = (f) => {
        if (isFolder(f) && !f.path.includes("/")) applyInbox(this.app);
      };
      this.registerEvent(this.app.vault.on("create", onRootFolder));
      this.registerEvent(this.app.vault.on("rename", onRootFolder));
      this.watchArrivals();
      this.claimSearchHotkey();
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
      // Fichier Google : le module « Liens fichiers Google » l'ouvrirait aussitôt dans le navigateur, au même
      // clic. Il laisse passer un clic déjà pris en charge : celui-ci est marqué avant qu'il ne le voie.
      this.registerDomEvent(window, "click", (ev) => {
        const path = this.explorerFile(ev);
        if (path && GOOGLE[path.slice(path.lastIndexOf(".") + 1).toLowerCase()]) ev.preventDefault();
      }, true);
      this.registerDomEvent(document, "keydown", (ev) => this.onKeyDown(ev), true);
      this.registerDomEvent(document, "keydown", (ev) => this.onDeleteKey(ev), true);
      this.registerDomEvent(document, "pointerdown", (ev) => { this.pressed = ev.target; }, true);
    }
  }

  // Explorateur de fichiers :
  // - clic sur un fichier : le graphe se centre dessus et sa page s'ouvre en plein écran, par-dessus le graphe ;
  // - clic sur un dossier : le graphe passe au premier plan, centré sur lui, sans ouvrir de page ;
  // - clic dans le vide de l'explorateur, hors de tout dossier ou fichier : vue d'ensemble du coffre.
  // La flèche qui déplie ou replie un dossier garde son seul rôle.
  onExplorerClick(ev) {
    const target = ev.target;
    if (!target || !target.closest) return;
    const explorer = target.closest(".nav-files-container");
    if (!explorer) return;
    if (target.closest(".nav-folder-collapse-indicator, .collapse-icon")) return;
    const title = target.closest(".nav-folder-title");
    const path = title ? title.getAttribute("data-path") : null;
    if (title && path && path !== "/") {
      // Renommage, sélection de plusieurs éléments (Cmd, Maj, module « Sélection multiple ») : rien ne s'ouvre.
      if (target.closest("input, textarea, [contenteditable='true'], .ms-mode") || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      return this.pickFolder(path);
    }
    // Clic simple sur un fichier (ordinateur) : la page s'ouvre par-dessus le graphe, centré sur elle.
    if (target.closest(".nav-file-title")) {
      const file = this.explorerFile(ev);
      if (!file) return;
      ev.preventDefault();
      ev.stopPropagation();
      return this.pickFile(file);
    }
    if (title || !target.closest(".tree-item-self, .nav-file-title")) return this.showFolder("");
  }

  // Chemin du fichier de l'explorateur visé par un clic simple, ou null. Cmd, Ctrl, Maj, Alt, un renommage en
  // cours ou le mobile gardent le comportement d'Obsidian.
  explorerFile(ev) {
    const target = ev.target;
    const title = target && target.closest && target.closest(".nav-files-container") ? target.closest(".nav-file-title") : null;
    const isMobile = obsidian.Platform && obsidian.Platform.isMobile;
    if (!title || isMobile || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return null;
    if (target.closest("input, textarea, [contenteditable='true']")) return null;
    return title.getAttribute("data-path") || null;
  }

  // Vue du graphe, ouverte au besoin dans un onglet d'arrière-plan, sans passer au premier plan.
  async graphView() {
    const visible = this.visibleGraphViews()[0];
    if (visible) return visible;
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = ws.getLeaf("tab");
      await leaf.setViewState({ type: VIEW_TYPE, active: false });
    }
    // Onglet jamais affiché depuis le démarrage : Obsidian n'a pas encore chargé sa vue.
    if (leaf.loadIfDeferred) await leaf.loadIfDeferred();
    for (let tries = 0; tries < 20; tries++) {
      if (leaf.view instanceof GraphView && leaf.view.graph) return leaf.view;
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    return null;
  }

  // Fichier cliqué dans l'explorateur : sa page s'ouvre, mais le clavier reste sur le fichier, entouré comme un
  // élément atteint avec Tab. C'est l'état prévu par Obsidian quand l'explorateur est le panneau actif : flèches,
  // Entrée (renommer) et Supprimer visent alors le fichier. Un clic dans la page y met le curseur et retire le contour.
  async pickFile(path) {
    const press = this.pressed;
    await this.showFile(path);
    await this.keepInExplorer(path, press);
  }

  // Dossier cliqué dans l'explorateur : même chose, avec le graphe centré sur lui à la place d'une page.
  async pickFolder(path) {
    const press = this.pressed;
    await this.showFolder(path);
    if (!(obsidian.Platform && obsidian.Platform.isMobile)) await this.keepInExplorer(path, press);
  }

  // Le clavier revient sur l'élément cliqué dans l'explorateur, sauf si autre chose a été cliqué entre-temps.
  async keepInExplorer(path, press) {
    const typing = document.activeElement;
    if (typing && typing.blur) typing.blur();
    // Obsidian annonce la page ouverte juste après : les autres panneaux (propriétés, plan) la suivent d'abord.
    await new Promise((resolve) => window.setTimeout(resolve, 20));
    if (this.pressed !== press) return;
    const ws = this.app.workspace;
    const leaf = ws.getLeavesOfType("file-explorer").find((l) => l.view && l.view.tree && l.view.fileItems && l.view.fileItems[path]);
    if (!leaf || typeof leaf.view.tree.setFocusedItem !== "function") return;
    ws.setActiveLeaf(leaf, { focus: true });
    leaf.view.tree.setFocusedItem(leaf.view.fileItems[path], false);
  }

  // Fichier choisi dans l'explorateur : le graphe se centre dessus, sa page s'ouvre par-dessus.
  async showFile(path) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof obsidian.TFile)) return;
    const view = await this.graphView();
    if (view && view.graph.selectPath) view.graph.selectPath(path);
    await this.openOver(file, view && view.leaf);
  }

  // Menu « ••• » d'une page. Ordinateur : graphe au premier plan, centré sur la page, et page à côté. Mobile : le graphe passe au premier plan, centré sur la page, sans rouvrir
  // la page dans un nouvel onglet qui le recouvrirait.
  async openInGraph(path) {
    // Page archivée et masquée : les archives s'affichent, sinon elle n'aurait pas de point dans le graphe.
    const archives = archivesApi(this.app);
    if (archives && archives.estMasque(path)) archives.afficher(true);
    const isMobile = obsidian.Platform && obsidian.Platform.isMobile;
    const leaf = await this.activateView();
    if (leaf && this.app.workspace.setActiveLeaf) this.app.workspace.setActiveLeaf(leaf, { focus: true });
    for (let tries = 0; tries < 20; tries++) {
      const view = leaf && leaf.view;
      if (view instanceof GraphView && view.graph) {
        if (view.graph.selectPath) view.graph.selectPath(path);
        if (!isMobile) await this.openBeside(path, leaf);
        break;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    this.syncChrome();
  }

  // Clic sur un dossier de l'explorateur, ou « Révéler dans le graphique » : le graphe seul, au premier plan,
  // centré sur l'élément.
  async revealInGraph(target) {
    const archives = archivesApi(this.app);
    if (archives && archives.estMasque(target.path)) archives.afficher(true);
    const ws = this.app.workspace;
    this.closeSide();
    const leaf = await this.activateView();
    if (leaf && ws.setActiveLeaf) ws.setActiveLeaf(leaf, { focus: true });
    if (obsidian.Platform && obsidian.Platform.isMobile && ws.leftSplit && ws.leftSplit.collapse) ws.leftSplit.collapse();
    // Le temps que l'onglet se crée, ou que les archives rejoignent le graphe.
    let found = false;
    for (let tries = 0; !found && tries < 30; tries++) {
      if (tries) await new Promise((resolve) => window.setTimeout(resolve, 50));
      const view = leaf && leaf.view;
      if (!(view instanceof GraphView) || !view.graph) continue;
      if (isFolder(target)) {
        view.graph.focusFolder(target.path, true);
        found = view.graph.getFocusKey() === `dir:${target.path}`;
      } else found = view.graph.selectPath(target.path);
      if (found) view.focusStage();
    }
    if (found) this.showProperties(target.path);
    else new obsidian.Notice(`« ${target.name} » n'apparaît pas dans le graphe.`);
    this.syncChrome();
  }

  // Affiche un élément dans un onglet : ce qu'Obsidian sait afficher (note, PDF, image…) tel quel, un fichier
  // d'une autre application par sa page (avec le bouton qui l'ouvre), un dossier par sa note s'il en a une,
  // sinon par la liste de son contenu.
  async openPage(leaf, target) {
    const file = isFolder(target) ? folderNote(this.app, target) : shownByObsidian(this.app, target) ? target : null;
    if (file) return leaf.openFile(file, { active: true });
    await leaf.setViewState({ type: PAGE_TYPE, active: true, state: isFolder(target) ? { folder: target.path } : { file: target.path } });
  }

  // Bouton de la page d'un fichier : Google dans le navigateur, le reste dans l'application du Mac (ou dans
  // Obsidian, si un module sait l'afficher depuis).
  async openFileItself(file, leaf) {
    if (GOOGLE[extensionOf(file)]) {
      const url = await googleUrl(this.app, file);
      if (url) window.open(url, "_blank");
      else new obsidian.Notice("Adresse Google introuvable pour ce fichier.");
      return;
    }
    if (shownByObsidian(this.app, file) || !this.app.openWithDefaultApp) await leaf.openFile(file, { active: true });
    else this.app.openWithDefaultApp(file.path);
  }

  isAlive(leaf) {
    let alive = false;
    if (leaf) this.app.workspace.iterateAllLeaves((l) => { if (l === leaf) alive = true; });
    return alive;
  }
  // Les deux onglets du module sont retrouvés après un redémarrage d'Obsidian, au lieu d'en créer d'autres.
  rememberLeaves() {
    if (this.app.saveLocalStorage) this.app.saveLocalStorage("graphe-coffre-onglets", { page: this.pageLeaf && this.pageLeaf.id, side: this.sideLeaf && this.sideLeaf.id });
  }
  recallLeaves() {
    const ws = this.app.workspace;
    const saved = this.app.loadLocalStorage && this.app.loadLocalStorage("graphe-coffre-onglets");
    const find = (id) => (id && ws.getLeafById && ws.getLeafById(id)) || null;
    if (saved) {
      this.pageLeaf = find(saved.page);
      this.sideLeaf = find(saved.side);
      return;
    }
    // Avant la 0.18.0, le panneau de lecture n'était pas retenu : c'est le seul onglet à côté du graphe.
    const graph = ws.getLeavesOfType(VIEW_TYPE)[0];
    const groups = (ws.rootSplit && ws.rootSplit.children) || [];
    const other = graph && groups.length === 2 ? groups.find((g) => g !== graph.parent) : null;
    if (other && groups.includes(graph.parent) && other.children && other.children.length === 1) this.sideLeaf = other.children[0];
  }

  // Page en plein écran par-dessus le graphe : un onglet du même groupe, créé une fois puis réutilisé.
  // Le graphe reste ouvert derrière, dans l'état où il est. Échap y ramène (returnToGraph).
  async openOver(target, graphLeaf) {
    const ws = this.app.workspace;
    if (!graphLeaf || (obsidian.Platform && obsidian.Platform.isMobile)) return this.openPage(ws.getLeaf(true), target);
    this.closeSide();
    let leaf = this.pageLeaf;
    if (!this.isAlive(leaf) || leaf.parent !== graphLeaf.parent || (leaf.getViewState && leaf.getViewState().pinned)) {
      // Le nouvel onglet se crée dans le groupe de l'onglet actif : celui du graphe.
      ws.setActiveLeaf(graphLeaf, { focus: false });
      leaf = ws.getLeaf("tab");
      this.pageLeaf = leaf;
      this.rememberLeaves();
    }
    const wasShown = this.isShown(leaf);
    await this.openPage(leaf, target);
    ws.setActiveLeaf(leaf, { focus: false });
    const el = leaf.containerEl;
    if (wasShown || !el || !el.classList) return;
    el.classList.add("graphe-page-entree");
    window.setTimeout(() => el.classList.remove("graphe-page-entree"), 260);
  }
  isShown(leaf) {
    const el = leaf && leaf.containerEl;
    return !!el && el.isConnected !== false && el.clientWidth > 0 && el.clientHeight > 0;
  }
  closeSide() {
    const side = this.sideLeaf;
    this.sideLeaf = null;
    if (this.isAlive(side) && !(side.getViewState && side.getViewState().pinned)) side.detach();
  }
  // Onglet qui recouvre le graphe : affiché dans le même groupe d'onglets que lui, qu'il vienne de l'explorateur,
  // d'un lien ou de la recherche. null si le graphe est visible, ou s'il est ouvert dans un autre groupe.
  pageOverGraph() {
    const ws = this.app.workspace;
    if (this.visibleGraphViews().length) return null;
    const groups = ws.getLeavesOfType(VIEW_TYPE).map((l) => l.parent).filter(Boolean);
    let page = null;
    if (groups.length) ws.iterateAllLeaves((l) => { if (!page && groups.includes(l.parent) && this.isShown(l)) page = l; });
    return page;
  }

  // Retour au graphe, d'où que l'on vienne : au premier plan, en vue globale, plus rien de sélectionné, et
  // le clavier dans le graphe.
  async returnToGraph() {
    this.closeSide();
    const leaf = await this.activateView();
    const view = leaf && leaf.view instanceof GraphView ? leaf.view : null;
    if (!view || !view.graph) return null;
    if (view.graph.isSettingsOpen && view.graph.isSettingsOpen()) view.graph.toggleSettings(false);
    view.graph.resetView();
    if (this.app.workspace.setActiveLeaf) this.app.workspace.setActiveLeaf(leaf, { focus: false });
    view.focusStage();
    return view;
  }

  // Panneau de droite du module « Index du coffre » : propriétés d'un dossier (si sa version le permet).
  showProperties(path) {
    const api = indexApi(this.app);
    if (api && typeof api.montrer === "function") api.montrer(path);
  }

  // Clic sur un point du graphe : page à côté de lui, dans un partage vertical créé une fois, puis réutilisé.
  // Sur mobile, elle s'ouvre dans un nouvel onglet.
  async openBeside(path, graphLeaf) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof obsidian.TFile)) return;
    const ws = this.app.workspace;
    const isMobile = obsidian.Platform && obsidian.Platform.isMobile;
    if (isMobile || !graphLeaf) {
      // Le nouvel onglet devient l'onglet actif : sans cela, le graphe restait « actif » sur mobile
      // et sa couleur de fond recouvrait la page ouverte (contenu tout noir sur iPhone).
      const leaf = ws.getLeaf(true);
      await this.openPage(leaf, file);
      if (ws.setActiveLeaf) ws.setActiveLeaf(leaf, { focus: true });
      this.syncChrome();
      return;
    }
    if (this.sideLeaf === graphLeaf || !this.isAlive(this.sideLeaf)) {
      this.sideLeaf = ws.createLeafBySplit(graphLeaf, "vertical");
      this.rememberLeaves();
    }
    await this.openPage(this.sideLeaf, file);
    // Le clavier quitte l'éditeur : sans cela, une touche tapée devant le graphe écrirait dans la note ouverte
    // à côté. Celle-ci reste l'onglet actif, suivi par le panneau « Propriétés et rétroliens ».
    const typing = typeof document !== "undefined" ? document.activeElement : null;
    const el = this.sideLeaf.containerEl;
    if (typing && typing.blur && el && el.contains && el.contains(typing)) typing.blur();
  }

  // Page d'un dossier (clic droit de l'explorateur, dossier d'une autre page de dossier) : par-dessus le graphe,
  // qui se centre derrière elle sur ce dossier.
  async openFolderPage(path) {
    const isMobile = obsidian.Platform && obsidian.Platform.isMobile;
    const folder = this.app.vault.getAbstractFileByPath(path);
    if (isMobile || !isFolder(folder)) return this.showFolder(path);
    const view = await this.graphView();
    if (view) view.graph.focusFolder(path, true);
    await this.openOver(folder, view && view.leaf);
    this.showProperties(path);
  }

  // Dossier choisi dans l'explorateur ou par un autre module (« Recherche Évazion ») : le graphe passe au premier
  // plan, centré sur lui, sans page. Chemin vide : vue d'ensemble.
  async showFolder(path) {
    const isMobile = obsidian.Platform && obsidian.Platform.isMobile;
    const folder = path ? this.app.vault.getAbstractFileByPath(path) : null;
    if (path && !isMobile && isFolder(folder)) return this.revealInGraph(folder);
    const visible = this.visibleGraphViews();
    if (visible.length > 0) {
      for (const view of visible) view.graph.focusFolder(path, true);
      return;
    }
    const leaf = await this.activateView();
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

  // Échap ramène au graphe, en vue globale et sans sélection : depuis la page qui le recouvre, même
  // pendant qu'on y écrit, et depuis le panneau d'à côté, qui se ferme. Dans le graphe, les réglages ouverts
  // se ferment d'abord. Une fenêtre, un menu, une liste de suggestions ou un champ gardent leur Échap.
  onKeyDown(ev) {
    if (!ev || ev.key !== "Escape" || ev.defaultPrevented || ev.isComposing) return;
    const doc = typeof document !== "undefined" ? document : null;
    if (doc && doc.querySelector && doc.querySelector(".modal-container, .suggestion-container, .menu")) return;
    const target = ev.target;
    const inside = (leaf) => !!(target && leaf && leaf.containerEl && leaf.containerEl.contains && leaf.containerEl.contains(target));
    const page = this.pageOverGraph();
    const side = !page && this.isAlive(this.sideLeaf) && inside(this.sideLeaf) ? this.sideLeaf : null;
    if (page || side) {
      const field = target && target.closest && target.closest("input, textarea, select, .inline-title, .view-header-title, .is-being-renamed");
      if (field) {
        // Premier Échap : le champ (recherche dans la page, propriété, titre) ; le suivant ramène au graphe.
        if (inside(page || side) && field.blur) window.setTimeout(() => field.blur(), 0);
        return;
      }
      if (this.app.vault.getConfig && this.app.vault.getConfig("vimMode") && target && target.closest && target.closest(".cm-editor")) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.returnToGraph();
      return;
    }
    const views = this.visibleGraphViews();
    if (!views.length) return;
    const inGraph = (v) => !!(target && v.containerEl && v.containerEl.contains && v.containerEl.contains(target));
    const inExplorer = !!(target && target.closest && target.closest(".nav-files-container, .workspace-leaf-content[data-type='file-explorer']"));
    const isBody = !target || (doc && (target === doc.body || target === doc.documentElement));
    let handled = false;
    for (const view of views) {
      if (!(inGraph(view) || inExplorer || isBody)) continue;
      const g = view.graph;
      const busy = (g.isSettingsOpen && g.isSettingsOpen()) || (g.hasFocus && g.hasFocus()) || inGraph(view) || this.isAlive(this.sideLeaf);
      if (!busy) continue;
      const settings = g.isSettingsOpen && g.isSettingsOpen();
      view.onEscape();
      if (!settings) this.closeSide();
      handled = true;
    }
    if (handled) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }

  // Cmd+F : donné une seule fois à « Revenir au graphe et rechercher », puis modifiable dans les raccourcis
  // d'Obsidian. Un raccourci personnalisé passe avant « Rechercher dans la note », qui a le même par défaut.
  async claimSearchHotkey() {
    if (this.searchHotkey) return;
    const keys = this.app.hotkeyManager;
    if (!keys || typeof keys.setHotkeys !== "function" || typeof keys.save !== "function") return;
    keys.setHotkeys(SEARCH_COMMAND, [{ modifiers: ["Mod"], key: "F" }]);
    await keys.save();
    this.searchHotkey = true;
    await this.persist();
  }

  // Même chose qu'Échap, puis le curseur dans la barre de recherche (« Recherche Évazion », sinon celle d'Obsidian).
  async searchFromGraph() {
    await this.returnToGraph();
    const commands = this.app.commands;
    if (!commands.executeCommandById("recherche-evazion:ouvrir")) commands.executeCommandById("global-search:open");
  }

  // Touche Supprimer : le fichier entouré dans l'explorateur, ou celui sélectionné dans le graphe, va à la
  // corbeille. Jamais un dossier, et jamais pendant une saisie : dans une page, elle efface du texte.
  onDeleteKey(ev) {
    if (!ev || (ev.key !== "Backspace" && ev.key !== "Delete")) return;
    const stop = () => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    // Touche maintenue : elle ne doit pas atteindre la note en train de partir à la corbeille.
    if (this.trashing) return stop();
    if (ev.defaultPrevented || ev.isComposing || ev.repeat || ev.altKey || ev.ctrlKey || ev.shiftKey) return;
    if (document.querySelector(".modal-container, .suggestion-container, .menu")) return;
    const target = ev.target;
    if (target && target.closest && target.closest("input, textarea, select, [contenteditable='true']")) return;
    const picked = this.pickedItem();
    if (picked) {
      stop();
      // Dossier principal (Inbox, Projets, Domaines, Ressources) : une touche ne doit pas emporter tout le coffre.
      if (isFolder(picked) && picked.children.length && !picked.path.includes("/")) {
        return void new obsidian.Notice(`« ${picked.name} » est un dossier principal : il n'est pas supprimé.`);
      }
      return this.trashFile(picked);
    }
    // Après un clic sur un point, la page s'affiche à côté et rien n'a le clavier : il est alors au graphe, sauf
    // si le dernier clic était dans un autre panneau (la page d'à côté, l'explorateur).
    const nowhere = !target || target === document.body || target === document.documentElement;
    const pressed = nowhere && this.pressed && this.pressed.closest ? this.pressed.closest(".workspace-leaf") : null;
    const view = this.visibleGraphViews().find((v) => (nowhere ? !pressed || pressed.contains(v.containerEl) : v.containerEl.contains(target)));
    const selected = view && view.graph.getSelected();
    const file = selected && this.app.vault.getAbstractFileByPath(selected.path);
    if (!(file instanceof obsidian.TFile)) return;
    stop();
    return this.trashFile(file);
  }

  // Fichier ou dossier entouré dans l'explorateur (clic ou flèches), tant que l'explorateur est le panneau actif,
  // ou null. Plusieurs éléments sélectionnés : rien, Obsidian et « Sélection multiple » ont leurs propres commandes.
  // Un dossier ouvert dans le graphe n'est jamais visé : on y passe en naviguant, sans l'avoir choisi.
  pickedItem() {
    const leaf = this.app.workspace.activeLeaf;
    const tree = leaf && leaf.view && leaf.view.getViewType && leaf.view.getViewType() === "file-explorer" ? leaf.view.tree : null;
    const item = tree && !(tree.selectedDoms && tree.selectedDoms.size) ? tree.focusedItem : null;
    const file = item && item.file && item.file.path !== "/" ? this.app.vault.getAbstractFileByPath(item.file.path) : null;
    return file instanceof obsidian.TFile || isFolder(file) ? file : null;
  }

  // Corbeille choisie dans Obsidian. Si le réglage est « suppression définitive », celle de l'ordinateur.
  async trashFile(file) {
    const { vault, fileManager } = this.app;
    const inside = isFolder(file) ? countInside(file) : 0;
    const over = this.pageOverGraph();
    this.trashing = true;
    try {
      if (vault.getConfig("trashOption") === "none") await vault.trash(file, true);
      else await fileManager.trashFile(file);
    } catch (err) {
      console.error("[Graphe du coffre]", err);
      new obsidian.Notice(`« ${file.name} » n'a pas pu être supprimé.`);
      return;
    } finally {
      this.trashing = false;
    }
    // Sa page, par-dessus ou à côté du graphe, n'a plus rien à montrer, et son point disparaît tout de suite.
    if (over) await this.returnToGraph();
    else this.closeSide();
    this.renderViews();
    new obsidian.Notice(
      inside ? `« ${file.name} » et ${inside > 1 ? `ses ${inside} éléments` : "son élément"} sont dans la corbeille.` : `« ${file.name} » est dans la corbeille.`
    );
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
      this.persist();
    }
  }

  // Réglages du panneau : enregistrés dans data.json du module, après une courte pause
  // (un curseur qu'on fait glisser n'écrit qu'une fois).
  saveSettings(next) {
    this.settings = NeuronGraph.sanitizeSettings(next);
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      this.persist();
    }, 600);
  }

  // Sur ordinateur seulement : les notes arrivées à la racine rejoignent la boîte de réception.
  watchArrivals() {
    if (obsidian.Platform && obsidian.Platform.isMobile) return;
    // Note déplacée ou renommée à la main dans Obsidian : elle reste où on l'a mise.
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      if (!this.keptNotes) return;
      const kept = this.keptNotes.filter((p) => p !== oldPath);
      if (strayNotes(this.app).includes(file) && !this.arrivals.has(oldPath)) kept.push(file.path);
      this.keepNotes(kept);
    }));
    this.registerEvent(this.app.vault.on("delete", (file) => {
      if (this.keptNotes) this.keepNotes(this.keptNotes.filter((p) => p !== file.path));
    }));
    this.sweepArrivals();
    this.registerInterval(window.setInterval(() => this.sweepArrivals(), ARRIVAL_CHECK_MS));
  }

  keepNotes(paths) {
    if (this.keptNotes && paths.join("\n") === this.keptNotes.join("\n")) return;
    this.keptNotes = paths;
    this.persist();
  }

  // Une note n'est déplacée qu'une fois au repos : ni ouverte ici, ni modifiée depuis ARRIVAL_REST_MS.
  async sweepArrivals(now = Date.now()) {
    if (this.sweeping || !findInbox(this.app)) return;
    const notes = strayNotes(this.app);
    // Premier passage : les notes déjà là n'arrivent pas d'un autre appareil, elles ne bougent pas.
    if (!this.keptNotes) return this.keepNotes(notes.map((f) => f.path));
    this.sweeping = true;
    try {
      const waiting = new Map();
      for (const file of notes) {
        if (this.keptNotes.includes(file.path)) continue;
        const known = this.arrivals.get(file.path);
        const open = this.isOpen(file);
        const since = known && known.mtime === file.stat.mtime && !open ? known.since : now;
        if (now - since >= ARRIVAL_REST_MS) {
          try {
            await this.app.fileManager.renameFile(file, freePath(this.app, findInbox(this.app), file));
            continue;
          } catch (error) {
            console.error("Graphe du coffre : note non rangée dans la boîte de réception", error);
          }
        }
        waiting.set(file.path, { mtime: file.stat.mtime, since });
      }
      this.arrivals = waiting;
    } finally {
      this.sweeping = false;
    }
  }

  isOpen(file) {
    let open = false;
    this.app.workspace.iterateAllLeaves((leaf) => {
      const state = leaf.getViewState();
      if (state && state.state && state.state.file === file.path) open = true;
    });
    return open;
  }

  persist() {
    const data = { settings: this.settings, whiteLinks: true };
    if (this.searchHotkey) data.searchHotkey = true;
    if (this.keptNotes) data.keptNotes = this.keptNotes;
    return this.saveData(data);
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
}

module.exports = GrapheCoffrePlugin;
module.exports.default = GrapheCoffrePlugin;
module.exports.__internals = { VIEW_TYPE, PAGE_TYPE, ARRIVAL_REST_MS, applyInbox, collectVaultFiles, signature, googleUrlFromStub, GraphView, PageView, NeuronGraph };
