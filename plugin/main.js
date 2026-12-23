/* Graphe du coffre : fichier assemblé par build.js à partir de src/. Ne pas modifier à la main. */
const NeuronGraph = (function () {
  var module;
  var self = {};
/*
 * Neuron Graph : graphe 3D du coffre, rendu en WebGL pur (aucune bibliothèque).
 * Filaments courbes multicolores qui ondulent, nœuds lumineux, rotation lente, bascule 2D / 3D.
 * Utilisable dans une page web (prototype) et dans un module Obsidian (ordinateur et mobile).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.NeuronGraph = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // Hasard reproductible : même coffre, même forme à chaque ouverture
  // ---------------------------------------------------------------------------
  function hashString(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------------------------------------------------------------------------
  // Couleurs : spectre arc-en-ciel, une teinte par dossier de premier niveau
  // ---------------------------------------------------------------------------
  // Palette unique de la légende et du graphe : la référence « Neurones » (Colorpong) telle que
  // Nathan l'a réglée dans le prototype (vivacité 100 %, luminosité 45 %), figée le 26/11/2026.
  const SPECTRUM = ["#d7370f", "#fff15a", "#ef74db", "#162afb", "#63f1ff", "#50f471"];
  const LEGEND_DOT = "#58c74a";

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  function rgbToHsl(r, g, b) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0;
    let s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }
  function hslToRgb(h, s, l) {
    h = ((h % 1) + 1) % 1;
    if (s === 0) return [l, l, l];
    const hue = (p, q, t) => {
      t = ((t % 1) + 1) % 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)];
  }
  function groupColor(index, count) {
    if (index < 0) return [1, 1, 1];
    // Les groupes prennent les couleurs dans l'ordre de la palette, puis la palette repart
    // avec une teinte légèrement décalée au-delà de six groupes.
    const base = hexToRgb(SPECTRUM[index % SPECTRUM.length]);
    const round = Math.floor(index / SPECTRUM.length);
    if (round === 0) return base;
    const [h, s, l] = rgbToHsl(base[0], base[1], base[2]);
    return hslToRgb(h + round * 0.045, s, Math.max(0.3, l - round * 0.08));
  }


  // Réglages du rendu, modifiables dans le panneau « Réglages ».
  const DEFAULT_SETTINGS = {
    background: "#131314",
    darken: 0,
    curvature: 0.15,
    wave: 0.15,
    linkOpacity: 0.1,
    // Liaisons entre pages et fichiers (propriétés, liens, PDF et images) : visibles dans la vue
    // d'ensemble, plus claires que les liens d'arborescence (11 décembre 2026).
    pageLinks: 0.8,
    nodeSize: 0.4,
    spacing: 0.9,
    // Répulsion hiérarchique (0 à 1, 0 = forme compacte) : écarte chaque élément de son dossier
    // parent (sous-dossiers 3 fois plus loin à 100 %, fichiers 2 fois).
    hierarchy: 0.3,
    rotation: 0.1,
    dust: 1,
    sphere: true,
    sphereGap: 0.6,
    labels: "dossiers",
    // Zoom à partir duquel les noms apparaissent, par niveau d'arborescence (index 0 = niveau 1),
    // dossiers et fichiers confondus. ×1 = vue de départ ; ×0,5 = toujours visibles ; ×4 =
    // seulement en zoomant fort. Un niveau non réglé prend sa valeur par défaut.
    labelReveal: [],
    legend: true
  };
  const SETTINGS_SCHEMA = [
    {
      section: "Fond",
      items: [
        { key: "background", label: "Fond", type: "select", options: [["#191919", "Gris Claude"], ["#131314", "Crépuscule"], ["#0d0d0f", "Nuit"], ["#000000", "Noir pur"], ["theme", "Thème Obsidian"]] },
        { key: "darken", label: "Assombrir le fond", type: "slider", min: 0, max: 1, step: 0.05 }
      ]
    },
    {
      section: "Liens",
      items: [
        { key: "curvature", label: "Courbure", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "wave", label: "Ondulation", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "linkOpacity", label: "Opacité", type: "slider", min: 0.1, max: 1, step: 0.05 },
        { key: "pageLinks", label: "Liaisons entre pages", type: "slider", min: 0, max: 1, step: 0.05 }
      ]
    },
    {
      section: "Nœuds",
      items: [
        { key: "nodeSize", label: "Taille", type: "slider", min: 0.4, max: 2.5, step: 0.1 },
        // Les noms ne dépendent plus du zoom (8 décembre 2026) : dossiers de premier niveau en vue
        // d'ensemble, sous-dossiers directs du dossier ouvert ensuite.
        { key: "labels", label: "Noms affichés", type: "select", options: [["dossiers", "Dossiers"], ["aucune", "Aucun"]] }
      ]
    },
    {
      section: "Disposition",
      items: [
        { key: "spacing", label: "Espacement", type: "slider", min: 0.5, max: 2, step: 0.1 },
        { key: "hierarchy", label: "Répulsion hiérarchique", type: "slider", min: 0, max: 1, step: 0.05 }
      ]
    },
    {
      section: "Univers",
      items: [
        { key: "dust", label: "Poussière", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "sphere", label: "Sphère de poussière", type: "toggle" },
        { key: "sphereGap", label: "Distance de la sphère", type: "slider", min: 0.02, max: 1.5, step: 0.02 },
        { key: "rotation", label: "Rotation automatique", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "legend", label: "Légende", type: "toggle" }
      ]
    }
  ];
  // Valeur par défaut d'apparition : ×0,5 au niveau 1 (toujours visibles), puis ×1, ×1,5,
  // ×2,5, ×3,9… (facteur 1,6 par niveau), plafonné à ×4.
  function revealDefault(level) {
    return level <= 1 ? 0.5 : Math.min(4, 0.6 * Math.pow(1.6, level - 1));
  }
  function revealValue(reveal, level) {
    const v = Array.isArray(reveal) ? reveal[level - 1] : undefined;
    return typeof v === "number" && Number.isFinite(v) ? v : revealDefault(level);
  }
  // Une valeur par niveau. Reprend aussi le format de la 0.11.0 (courbe des dossiers conservée).
  function sanitizeReveal(v, item) {
    const list = Array.isArray(v) ? v : v && typeof v === "object" && Array.isArray(v.folders) ? v.folders : [];
    return list.slice(0, item.maxLevels).map((x) => (typeof x === "number" && Number.isFinite(x) ? Math.min(item.max, Math.max(item.min, x)) : null));
  }
  function sanitizeSettings(input) {
    const out = Object.assign({}, DEFAULT_SETTINGS);
    out.labelReveal = [];
    if (!input || typeof input !== "object") return out;
    for (const sec of SETTINGS_SCHEMA) {
      for (const item of sec.items) {
        const v = input[item.key];
        if (item.type === "slider" && typeof v === "number" && Number.isFinite(v)) out[item.key] = Math.min(item.max, Math.max(item.min, v));
        else if (item.type === "select" && item.options.some((o) => o[0] === v)) out[item.key] = v;
        else if (item.type === "toggle" && typeof v === "boolean") out[item.key] = v;
        else if (item.type === "reveal") out[item.key] = sanitizeReveal(v, item);
      }
    }
    return out;
  }

  const NUM_MAX_PX = 48;
  const NUM_MIN_PX = 9;
  const NUM_BASE_PX = 32;
  const NUM_REF_DEPTH = 2.35;
  // Zoom le plus proche permis (distance de caméra) : ×7,8 par rapport à la vue de départ, pour
  // atteindre le haut du graphique d'apparition des noms (×8).
  const MIN_DISTANCE = 0.3;
  // Hiérarchie des noms : échelle typographique de ratio 1,25. Le titre sous le numéro d'un
  // dossier de premier niveau mesure NUM_TITLE_EM × la taille du numéro (16 px à la vue de
  // départ) ; chaque niveau plus bas est 1,25 fois plus petit, et un fichier est encore un cran
  // (× 0,85) sous un dossier du même niveau. Même loi de zoom pour tous.
  const NUM_TITLE_EM = 0.5;
  const LABEL_SCALE = 1.25;
  const LABEL_FILE_RATIO = 0.85;
  // Plancher de lisibilité : aucun nom affiché sous 10 px (7 px avant, illisible).
  // Noms 20 % plus petits que l'échelle (numéros et titres des grandes catégories exceptés),
  // jamais sous 9 px.
  const LABEL_SIZE_RATIO = 0.8;
  const LABEL_MIN_PX = 9;
  // Noms sans chevauchement : écart minimal entre deux noms (px), longueur maximale d'un nom
  // avant coupure par « … » (em, nom complet au survol), hauteur d'une ligne (em).
  const LABEL_GAP_PX = 20;
  const LABEL_MAX_EM = 18;
  const LABEL_LINE_EM = 1.2;
  const LABEL_OFFSET_EM = 0.8;
  // Noms qui se repoussent comme des balles, sans jamais disparaître (9 décembre 2026) :
  // ressort de retour vers la place de repos, part de recouvrement corrigée par passe, passes
  // par image, pas maximal par image (em, avec un minimum en px), éloignement maximal (lignes).
  const LABEL_SPRING = 0.06;
  const LABEL_PUSH = 0.5;
  const LABEL_ITERS = 6;
  const LABEL_STEP_EM = 0.6;
  const LABEL_STEP_MIN_PX = 3;
  const LABEL_MAX_DRIFT = 12;
  function labelBasePx(level, isFolder) {
    const px = (NUM_BASE_PX * NUM_TITLE_EM) / Math.pow(LABEL_SCALE, Math.min(4, level) - 1);
    return isFolder ? px : px * LABEL_FILE_RATIO;
  }
  // Niveau d'un nœud : nombre de segments de son chemin (« 2 Domaines/Casquette » → 2,
  // une note dedans → 3). Une note posée à la racine compte comme un niveau 2.
  function labelLevel(n) {
    if (!n.path) return 1;
    const depth = n.path.split("/").length;
    return n.kind === "folder" ? depth : Math.max(2, depth);
  }
  function folderNumber(name, group) {
    const m = /^\s*(\d+)/.exec(String(name));
    const n = m ? Number(m[1]) : group + 1;
    return String(n).padStart(2, "0");
  }
  function folderTitle(name) {
    const t = String(name).replace(/^\s*\d+\s*[-._]?\s*/, "");
    return t || String(name);
  }
  function cssRgb(c) {
    return `rgb(${c.map((x) => Math.round(x * 255)).join(",")})`;
  }



  // Lit une couleur CSS (#rgb, #rrggbb, rgb(), rgba()) en composantes de 0 à 1.
  function parseCssColor(text) {
    const t = String(text || "").trim();
    let m = /^#([0-9a-f]{3})$/i.exec(t);
    if (m) return m[1].split("").map((c) => parseInt(c + c, 16) / 255);
    m = /^#([0-9a-f]{6})/i.exec(t);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
    m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(t);
    if (m) return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
    return null;
  }
  // Couleurs du thème Obsidian (fond du graphe, texte) ; valeurs du thème sombre par défaut sinon.
  function readTheme(container, opts) {
    let bg = opts.background ? parseCssColor(opts.background) : null;
    let text = null;
    try {
      const cs = (container.ownerDocument.defaultView || window).getComputedStyle(container);
      bg = bg || parseCssColor(cs.getPropertyValue("--background-primary"));
      text = parseCssColor(cs.getPropertyValue("--text-normal"));
    } catch (err) {}
    bg = bg || [0x1e / 255, 0x1e / 255, 0x1e / 255];
    const light = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2] > 0.5;
    const textLight = text ? 0.2126 * text[0] + 0.7152 * text[1] + 0.0722 * text[2] > 0.5 : !light;
    if (!text || textLight === light) text = light ? [0.13, 0.13, 0.13] : [0.86, 0.86, 0.86];
    const dust = light ? [0.35, 0.35, 0.4] : [0.78, 0.8, 0.86];
    return { bg, text, dust, light };
  }

  // ---------------------------------------------------------------------------
  // Données : fichiers du coffre → nœuds (racine, dossiers, notes, fichiers) et liens
  // ---------------------------------------------------------------------------
  // files : [{ path, links: [path], kind?: "note" | "file" | "folder" }] ; "folder" ajoute un dossier,
  // même vide, avec ses dossiers parents.
  function buildGraphFromFiles(files, options) {
    const opts = options || {};
    const nodes = [];
    const index = new Map();
    const edges = [];
    const add = (id, label, kind, path) => {
      if (index.has(id)) return index.get(id);
      const i = nodes.length;
      nodes.push({ id, label, kind, path, group: -1, parent: -1, children: 0, degree: 0 });
      index.set(id, i);
      return i;
    };
    const rootIndex = add("/", opts.rootLabel || "Coffre", "root", "");
    const folderOf = (path) => {
      const parts = path.split("/");
      parts.pop();
      let parent = rootIndex;
      let acc = "";
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        const existed = index.has(`dir:${acc}`);
        const i = add(`dir:${acc}`, part, "folder", acc);
        if (!existed) {
          nodes[i].parent = parent;
          edges.push({ source: parent, target: i, kind: "tree" });
          nodes[parent].children++;
        }
        parent = i;
      }
      return parent;
    };
    const sorted = files.slice().sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    for (const f of sorted) {
      if (f.kind === "folder") {
        folderOf(`${f.path}/_`);
        continue;
      }
      const parent = folderOf(f.path);
      const name = f.path.slice(f.path.lastIndexOf("/") + 1);
      const isNote = (f.kind || (name.toLowerCase().endsWith(".md") ? "note" : "file")) === "note";
      const label = isNote ? name.replace(/\.md$/i, "") : name;
      const i = add(`file:${f.path}`, label, isNote ? "note" : "file", f.path);
      nodes[i].parent = parent;
      edges.push({ source: parent, target: i, kind: "tree" });
      nodes[parent].children++;
    }
    const seen = new Set();
    for (const f of sorted) {
      if (f.kind === "folder") continue;
      const a = index.get(`file:${f.path}`);
      for (const target of f.links || []) {
        const b = index.get(`file:${target}`);
        if (b === undefined || b === a) continue;
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({ source: a, target: b, kind: "link" });
        nodes[a].degree++;
        nodes[b].degree++;
      }
    }
    // Groupe = dossier de premier niveau.
    const topFolders = nodes.filter((n) => n.kind === "folder" && n.parent === rootIndex).map((n) => n.path);
    topFolders.sort();
    const groupIndex = new Map(topFolders.map((p, i) => [p, i]));
    const looseGroup = topFolders.length;
    let hasLoose = false;
    for (const n of nodes) {
      if (n.kind === "root") continue;
      const top = n.path.split("/")[0];
      if (n.kind !== "folder" && !n.path.includes("/")) {
        n.group = looseGroup;
        hasLoose = true;
      } else {
        n.group = groupIndex.has(top) ? groupIndex.get(top) : looseGroup;
      }
    }
    const groups = topFolders.map((p) => ({ name: p }));
    if (hasLoose) groups.push({ name: "Racine" });
    return { nodes, edges, groups };
  }

  // ---------------------------------------------------------------------------
  // Disposition : arbre éclaté depuis la racine, puis relaxation par forces
  // ---------------------------------------------------------------------------
  function fibonacciSphere(count, rnd) {
    const out = [];
    const offset = rnd() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const y = count === 1 ? 0 : 1 - (i / (count - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const t = i * Math.PI * (3 - Math.sqrt(5)) + offset;
      out.push([Math.cos(t) * r, y * 0.8, Math.sin(t) * r]);
    }
    return out.map(normalize);
  }
  function normalize(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  function randomUnit(rnd) {
    const z = rnd() * 2 - 1;
    const t = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    return [Math.cos(t) * r, Math.sin(t) * r, z];
  }

  // hierarchy (0 à 1) : écart entre chaque élément et son dossier parent, sous le premier niveau.
  // 0 = forme compacte ; à 1, un sous-dossier est 3 fois plus loin de son parent et un fichier
  // 2 fois plus loin de son dossier. Appliqué après la relaxation, de haut en bas, sans changer
  // la mise à l'échelle : le graphe s'agrandit au lieu de se tasser.
  function layoutGraph(graph, seed, spacing, hierarchy) {
    const sp = spacing || 1;
    const hr = typeof hierarchy === "number" && Number.isFinite(hierarchy) ? Math.min(1, Math.max(0, hierarchy)) : DEFAULT_SETTINGS.hierarchy;
    const folderSpread = 1 + 2 * hr;
    const fileSpread = 1 + hr;
    const childScale = 1;
    const folderScale = 1;
    const linkK = 0.006;
    const linkRest = 1.0 * sp;
    const treeK = 0.16;
    const rnd = mulberry32(seed || 1);
    const N = graph.nodes.length;
    const pos = new Float32Array(N * 3);
    const dirs = new Array(N);
    const depth = new Int32Array(N);
    const kids = Array.from({ length: N }, () => []);
    for (const e of graph.edges) if (e.kind === "tree") kids[e.source].push(e.target);
    const groupDirs = fibonacciSphere(Math.max(1, graph.groups.length), rnd);
    dirs[0] = [0, 0, 0];
    const queue = [0];
    while (queue.length) {
      const p = queue.shift();
      for (const c of kids[p]) {
        depth[c] = depth[p] + 1;
        const node = graph.nodes[c];
        let dir;
        if (p === 0) dir = node.group >= 0 && groupDirs[node.group] ? groupDirs[node.group] : randomUnit(rnd);
        else {
          const r = randomUnit(rnd);
          const spread = node.kind === "folder" ? 0.55 : 0.85;
          dir = normalize([dirs[p][0] + r[0] * spread, dirs[p][1] + r[1] * spread, dirs[p][2] + r[2] * spread]);
        }
        dirs[c] = dir;
        const len = (depth[c] === 1 ? 1.5 : (node.kind === "folder" ? 0.6 * folderScale : (0.32 + rnd() * 0.3) * childScale) * sp) * (0.85 + rnd() * 0.3);
        pos[c * 3] = pos[p * 3] + dir[0] * len;
        pos[c * 3 + 1] = pos[p * 3 + 1] + dir[1] * len;
        pos[c * 3 + 2] = pos[p * 3 + 2] + dir[2] * len;
        queue.push(c);
      }
    }
    // Relaxation : ressorts sur les arêtes, répulsion entre nœuds, racine fixe.
    const iterations = N > 1500 ? 40 : N > 600 ? 80 : 160;
    const disp = new Float32Array(N * 3);
    const sample = N > 700 ? 350 : N;
    for (let it = 0; it < iterations; it++) {
      const alpha = 1 - it / iterations;
      disp.fill(0);
      for (let i = 1; i < N; i++) {
        const xi = pos[i * 3];
        const yi = pos[i * 3 + 1];
        const zi = pos[i * 3 + 2];
        const scale = N / sample;
        for (let k = 0; k < sample; k++) {
          const j = sample === N ? k : Math.floor(rnd() * N);
          if (j === i) continue;
          const dx = xi - pos[j * 3];
          const dy = yi - pos[j * 3 + 1];
          const dz = zi - pos[j * 3 + 2];
          const d2 = dx * dx + dy * dy + dz * dz + 0.0025;
          const f = (0.0016 * sp * sp * scale) / d2;
          disp[i * 3] += dx * f;
          disp[i * 3 + 1] += dy * f;
          disp[i * 3 + 2] += dz * f;
        }
      }
      for (const e of graph.edges) {
        const a = e.source;
        const b = e.target;
        const dx = pos[b * 3] - pos[a * 3];
        const dy = pos[b * 3 + 1] - pos[a * 3 + 1];
        const dz = pos[b * 3 + 2] - pos[a * 3 + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.001;
        const rest = e.kind === "tree" ? (depth[b] === 1 ? 1.5 : 0.4 * sp * (graph.nodes[b].kind === "folder" ? folderScale : childScale)) : linkRest;
        const k = e.kind === "tree" ? treeK : linkK;
        const f = ((d - rest) / d) * k;
        disp[a * 3] += dx * f;
        disp[a * 3 + 1] += dy * f;
        disp[a * 3 + 2] += dz * f;
        disp[b * 3] -= dx * f;
        disp[b * 3 + 1] -= dy * f;
        disp[b * 3 + 2] -= dz * f;
      }
      for (let i = 1; i < N; i++) {
        let dx = disp[i * 3];
        let dy = disp[i * 3 + 1];
        let dz = disp[i * 3 + 2];
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const max = 0.08 * alpha + 0.005;
        if (l > max) {
          dx *= max / l;
          dy *= max / l;
          dz *= max / l;
        }
        pos[i * 3] += dx;
        pos[i * 3 + 1] += dy;
        pos[i * 3 + 2] += dz;
      }
    }
    // Dossiers de premier niveau : ceux restés près du centre (dossiers vides ou presque) sont
    // repoussés, avec tout leur contenu, jusqu'au rayon commun, pour que les numéros ne se
    // chevauchent pas au milieu.
    const top = kids[0];
    let hub = 0;
    for (const c of top) hub = Math.max(hub, Math.hypot(pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2]));
    hub *= 0.85;
    {
      // Rayon commun au moins égal à 60 % de l'étendue du graphe : les petits dossiers ne restent pas au centre.
      const r = [];
      for (let i = 0; i < N; i++) r.push(Math.hypot(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
      r.sort((x, y) => x - y);
      hub = Math.max(hub, 0.6 * (r[Math.floor(r.length * 0.95)] || 0));
    }
    const subtree = (c) => {
      const out = [];
      const st = [c];
      while (st.length) {
        const x = st.pop();
        out.push(x);
        for (const y of kids[x]) st.push(y);
      }
      return out;
    };
    // Directions des éléments de premier niveau, écartées les unes des autres sur la sphère : les
    // gros dossiers (plus de 15 % des nœuds) restent en place, les petits s'écartent d'eux et entre eux.
    const sizes = top.map((c) => subtree(c));
    const heavy = sizes.map((list) => list.length > N * 0.15);
    const dirsTop = top.map((c, k) => {
      const d = Math.hypot(pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2]);
      return d > 1e-4 ? [pos[c * 3] / d, pos[c * 3 + 1] / d, pos[c * 3 + 2] / d] : groupDirs[graph.nodes[c].group] || randomUnit(rnd);
    });
    const minChord = Math.min(0.9, 2.2 / Math.sqrt(Math.max(1, top.length)));
    for (let it = 0; it < 80; it++) {
      for (let a = 0; a < top.length; a++) {
        if (heavy[a]) continue;
        const v = dirsTop[a];
        const push = [0, 0, 0];
        for (let b = 0; b < top.length; b++) {
          if (a === b) continue;
          const w = dirsTop[b];
          const dx = v[0] - w[0];
          const dy = v[1] - w[1];
          const dz = v[2] - w[2];
          const dist = Math.hypot(dx, dy, dz) || 1e-3;
          if (dist >= minChord) continue;
          const f = ((minChord - dist) / dist) * 0.25;
          push[0] += dx * f;
          push[1] += dy * f;
          push[2] += dz * f;
        }
        dirsTop[a] = normalize([v[0] + push[0], v[1] + push[1], v[2] + push[2]]);
      }
    }
    top.forEach((c, k) => {
      const d = Math.hypot(pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2]);
      const r = heavy[k] ? d : Math.max(d, hub);
      const target = [dirsTop[k][0] * r, dirsTop[k][1] * r, dirsTop[k][2] * r];
      const delta = [target[0] - pos[c * 3], target[1] - pos[c * 3 + 1], target[2] - pos[c * 3 + 2]];
      for (const x of sizes[k]) {
        pos[x * 3] += delta[0];
        pos[x * 3 + 1] += delta[1];
        pos[x * 3 + 2] += delta[2];
      }
    });
    // Mise à l'échelle : 95 % des nœuds de la forme compacte dans une sphère de rayon 1.
    const radii = [];
    for (let i = 0; i < N; i++) radii.push(Math.hypot(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
    radii.sort((a, b) => a - b);
    const r95 = radii[Math.floor(radii.length * 0.95)] || 1;
    // Répulsion hiérarchique : de haut en bas, l'écart de chaque enfant (sous le premier niveau)
    // à son parent est multiplié ; le sous-arbre suit son parent déplacé.
    if (hr > 0) {
      const old = Float32Array.from(pos);
      const queue2 = top.slice();
      while (queue2.length) {
        const p = queue2.shift();
        for (const c of kids[p]) {
          const f = graph.nodes[c].kind === "folder" ? folderSpread : fileSpread;
          for (let k = 0; k < 3; k++) pos[c * 3 + k] = pos[p * 3 + k] + (old[c * 3 + k] - old[p * 3 + k]) * f;
          queue2.push(c);
        }
      }
    }
    for (let i = 0; i < pos.length; i++) pos[i] /= r95 || 1;
    return { positions: pos, depth, dirs };
  }

  // ---------------------------------------------------------------------------
  // Matrices (ordre colonne, comme WebGL)
  // ---------------------------------------------------------------------------
  function mat4Multiply(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2);
    const nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  }
  function translation(x, y, z) {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  }
  function rotationX(t) {
    const c = Math.cos(t);
    const s = Math.sin(t);
    return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
  }
  function rotationY(t) {
    const c = Math.cos(t);
    const s = Math.sin(t);
    return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
  }
  function transform(m, x, y, z) {
    return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14], m[3] * x + m[7] * y + m[11] * z + m[15]];
  }

  // ---------------------------------------------------------------------------
  // Shaders
  // ---------------------------------------------------------------------------
  const LINE_VS = `
attribute vec3 aPos;
attribute vec3 aW1;
attribute vec3 aW2;
attribute float aS;
attribute float aPhase;
attribute float aTail;
attribute vec4 aColor;
attribute float aHi;
uniform mat4 uProj;
uniform mat4 uView;
uniform float uTime;
uniform float uMotion;
uniform float uWave;
uniform float uFlat;
uniform float uDim;
uniform float uFadeNear;
uniform float uFadeFar;
varying vec4 vColor;
void main() {
  float env = mix(sin(3.14159 * aS), aS * aS * 1.3, aTail);
  vec3 wave = aW1 * sin(uTime * 1.7 + aS * 7.0 + aPhase) + aW2 * cos(uTime * 1.2 + aS * 5.0 + aPhase * 1.7);
  vec3 p = aPos + wave * env * uMotion * uWave;
  p.z *= (1.0 - uFlat);
  vec4 vp = uView * vec4(p, 1.0);
  gl_Position = uProj * vp;
  float fade = clamp((-vp.z - uFadeNear) / (uFadeFar - uFadeNear), 0.0, 1.0);
  float a = aColor.a * mix(1.0, 0.28, fade) * mix(uDim, 1.0, aHi);
  vColor = vec4(aColor.rgb * a, a);
}`;
  const LINE_FS = `
precision mediump float;
varying vec4 vColor;
void main() { gl_FragColor = vColor; }`;

  const POINT_VS = `
attribute vec3 aPos;
attribute vec4 aColor;
attribute float aSize;
attribute float aPhase;
attribute float aHi;
uniform mat4 uProj;
uniform mat4 uView;
uniform float uTime;
uniform float uMotion;
uniform float uFlat;
uniform float uPx;
uniform float uDim;
uniform float uFadeNear;
uniform float uFadeFar;
uniform float uTwinkle;
uniform float uDrift;
uniform float uPulse;
uniform float uShellR;
varying vec4 vColor;
void main() {
  // Dérive lente le long de la sphère (sans mouvement vers l'intérieur ni l'extérieur).
  vec3 drift = vec3(sin(uTime * 0.07 + aPhase), cos(uTime * 0.05 + aPhase * 1.3), sin(uTime * 0.06 + aPhase * 0.7)) * 0.05 * uDrift * uMotion;
  vec3 nrm = length(aPos) > 0.0001 ? normalize(aPos) : vec3(0.0, 1.0, 0.0);
  vec3 p = aPos + drift - nrm * dot(drift, nrm);
  p.z *= (1.0 - uFlat);
  vec4 vp = uView * vec4(p, 1.0);
  gl_Position = uProj * vp;
  float pulse = 1.0 + uPulse * sin(uTime * 1.6 + aPhase) * uMotion;
  gl_PointSize = max(1.0, aSize * pulse * uPx / max(0.2, -vp.z));
  float fade = clamp((-vp.z - uFadeNear) / (uFadeFar - uFadeNear), 0.0, 1.0);
  float tw = mix(1.0, 0.65 + 0.35 * sin(uTime * 0.9 + aPhase * 3.0), uTwinkle);
  float a = aColor.a * mix(1.0, 0.35, fade) * mix(uDim, 1.0, aHi) * tw;
  // Moitié avant de la sphère (entre la caméra et le graphe) atténuée : l'intérieur reste dégagé.
  float cz = (uView * vec4(0.0, 0.0, 0.0, 1.0)).z;
  float onShell = 1.0 - step(0.04 * uShellR, abs(length(aPos) - uShellR));
  float front = smoothstep(0.0, 0.45 * max(uShellR, 0.001), vp.z - cz);
  a *= mix(1.0, 0.2, onShell * front);
  vColor = vec4(aColor.rgb, a);
}`;
  const POINT_FS = `
precision mediump float;
varying vec4 vColor;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  float a = (1.0 - smoothstep(0.55, 1.0, r2)) * vColor.a;
  gl_FragColor = vec4(vColor.rgb * a, a);
}`;

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
    return s;
  }
  function program(gl, vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "program");
    const attribs = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveAttrib(p, i);
      attribs[info.name] = gl.getAttribLocation(p, info.name);
    }
    const uniforms = {};
    const u = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < u; i++) {
      const info = gl.getActiveUniform(p, i);
      uniforms[info.name] = gl.getUniformLocation(p, info.name);
    }
    return { p, attribs, uniforms };
  }

  // Tampon entrelacé : liste [nom, taille] → stride et décalages.
  function makeLayout(fields) {
    let offset = 0;
    const out = {};
    for (const [name, size] of fields) {
      out[name] = { size, offset };
      offset += size;
    }
    return { fields: out, stride: offset };
  }
  const LINE_LAYOUT = makeLayout([["aPos", 3], ["aW1", 3], ["aW2", 3], ["aS", 1], ["aPhase", 1], ["aTail", 1], ["aColor", 4]]);
  const POINT_LAYOUT = makeLayout([["aPos", 3], ["aColor", 4], ["aSize", 1], ["aPhase", 1]]);

  // ---------------------------------------------------------------------------
  // Géométrie des filaments
  // ---------------------------------------------------------------------------
  function perpendiculars(d, rnd) {
    const n = normalize(d);
    let helper = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let u = normalize([n[1] * helper[2] - n[2] * helper[1], n[2] * helper[0] - n[0] * helper[2], n[0] * helper[1] - n[1] * helper[0]]);
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const t = rnd() * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    u = [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s];
    const w = [v[0] * c - u[0] * s, v[1] * c - u[1] * s, v[2] * c - u[2] * s];
    return [u, normalize(w)];
  }
  function cubic(p0, c1, c2, p1, t) {
    const m = 1 - t;
    const a = m * m * m;
    const b = 3 * m * m * t;
    const c = 3 * m * t * t;
    const d = t * t * t;
    return [a * p0[0] + b * c1[0] + c * c2[0] + d * p1[0], a * p0[1] + b * c1[1] + c * c2[1] + d * p1[1], a * p0[2] + b * c1[2] + c * c2[2] + d * p1[2]];
  }

  // Ajoute une courbe en S (segments GL_LINES) : ondulation portée par les vecteurs w1, w2.
  function pushCurve(out, hiOut, p0, p1, opt) {
    const rnd = opt.rnd;
    const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const len = Math.hypot(d[0], d[1], d[2]) || 0.001;
    const [u, v] = perpendiculars(d, rnd);
    const bend = len * opt.bend * (0.6 + rnd() * 0.8);
    const c1 = [p0[0] + d[0] * 0.33 + u[0] * bend, p0[1] + d[1] * 0.33 + u[1] * bend, p0[2] + d[2] * 0.33 + u[2] * bend];
    const c2 = [p0[0] + d[0] * 0.66 - u[0] * bend * opt.sCurve, p0[1] + d[1] * 0.66 - u[1] * bend * opt.sCurve, p0[2] + d[2] * 0.66 - u[2] * bend * opt.sCurve];
    const amp = len * opt.wiggle;
    const w1 = [u[0] * amp, u[1] * amp, u[2] * amp];
    const w2 = [v[0] * amp * 0.7, v[1] * amp * 0.7, v[2] * amp * 0.7];
    const phase = rnd() * Math.PI * 2;
    const seg = opt.segments;
    let prev = null;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      const p = cubic(p0, c1, c2, p1, t);
      const ca = opt.colorA;
      const cb = opt.colorB;
      const col = [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
      const alpha = opt.alpha * (opt.tail ? Math.pow(1 - t, 1.4) : 1);
      const vert = [p[0], p[1], p[2], w1[0], w1[1], w1[2], w2[0], w2[1], w2[2], t, phase, opt.tail ? 1 : 0, col[0], col[1], col[2], alpha];
      if (prev) {
        out.push(...prev, ...vert);
        hiOut.push(opt.hiKey, opt.hiKey);
      }
      prev = vert;
    }
  }

  // ---------------------------------------------------------------------------
  // Scène complète
  // ---------------------------------------------------------------------------
  let instanceCount = 0;
  function createNeuronGraph(container, graph, options) {
    const uid = `ng${++instanceCount}`;
    const opts = Object.assign({ seed: 1, onOpen: null, onSelect: null, onFolder: null, onBackground: null, onSettingsChange: null, onArchives: null, archivesShown: null, title: "", subtitle: "", settings: null }, options || {});
    const doc = container.ownerDocument || document;
    const win = doc.defaultView || window;
    container.classList.add("ng-root");
    const canvas = doc.createElement("canvas");
    canvas.className = "ng-canvas";
    container.appendChild(canvas);
    const labelsLayer = doc.createElement("div");
    labelsLayer.className = "ng-labels";
    container.appendChild(labelsLayer);
    const hud = doc.createElement("div");
    hud.className = "ng-hud";
    container.appendChild(hud);

    const gl = canvas.getContext("webgl", { antialias: true, alpha: false, premultipliedAlpha: true, preserveDrawingBuffer: false });
    if (!gl) {
      hud.textContent = "WebGL n'est pas disponible sur cet appareil.";
      return { destroy() {}, setGraph() {} };
    }
    const lineProg = program(gl, LINE_VS, LINE_FS);
    const pointProg = program(gl, POINT_VS, POINT_FS);
    const lineBuf = gl.createBuffer();
    const lineHiBuf = gl.createBuffer();
    const nodeBuf = gl.createBuffer();
    const nodeHiBuf = gl.createBuffer();
    const starBuf = gl.createBuffer();
    const starHiBuf = gl.createBuffer();

    const state = {
      settings: sanitizeSettings(opts.settings),
      theme: null,
      needsLayout: false,
      needsGeometry: false,
      panelOpen: false,
      graph: null,
      layout: null,
      lineCount: 0,
      lineHiKeys: null,
      nodeCount: 0,
      starCount: 0,
      neighbors: null,
      selected: -1,
      focusGroup: -1,
      focusSet: null,
      focusKey: null,
      focusAnchor: -1,
      focusShow: null,
      titleKey: null,
      distanceGoal: null,
      distanceBeforeFocus: null,
      hover: -1,
      yaw: 0.6,
      pitch: 0.32,
      pitchGoal: null,
      distance: 2.35,
      target: [0, 0, 0],
      targetGoal: [0, 0, 0],
      flat: 0,
      flatGoal: 0,
      motion: 1,
      motionGoal: 1,
      dim: 1,
      dimGoal: 1,
      autoRotate: true,
      lastInteraction: 0,
      time: 0,
      running: true,
      raf: 0,
      proj: null,
      view: null,
      width: 1,
      height: 1,
      dpr: 1
    };

    // --- Construction des tampons ---
    function setGraph(nextGraph) {
      state.graph = nextGraph;
      const N = nextGraph.nodes.length;
      state.neighbors = Array.from({ length: N }, () => new Set());
      for (const e of nextGraph.edges) {
        state.neighbors[e.source].add(e.target);
        state.neighbors[e.target].add(e.source);
      }
      state.layout = layoutGraph(nextGraph, opts.seed, state.settings.spacing, state.settings.hierarchy);
      computeAnchors();
      state.selected = -1;
      state.focusGroup = -1;
      state.focusSet = null;
      state.focusKey = null;
      state.focusAnchor = -1;
      state.focusShow = null;
      state.distanceGoal = null;
      state.distanceBeforeFocus = null;
      buildGeometry();
      buildLabels();
      renderHud();
    }

    function resolveTheme() {
      const bg = state.settings.background;
      const theme = readTheme(container, bg === "theme" ? {} : { background: bg });
      // Assombrir : on rapproche le fond choisi du noir, jusqu'au noir pur à 100 %.
      const k = 1 - state.settings.darken;
      theme.bg = theme.bg.map((c) => c * k);
      return theme;
    }

    // Recalcule couleurs, filaments, nœuds et poussière à partir de la disposition et des réglages.
    function buildGeometry() {
      const g = state.graph;
      const S = state.settings;
      state.theme = resolveTheme();
      container.style.background = cssRgb(state.theme.bg);
      // L'hôte peut accorder le reste de l'écran (en-tête d'Obsidian sur mobile) à ce fond.
      if (opts.onBackground) opts.onBackground({ color: cssRgb(state.theme.bg), dark: !state.theme.light });
      // Fond sombre : l'interface du graphe garde des couleurs claires, même si Obsidian est en
      // thème clair (sinon texte foncé sur fond sombre, illisible). Fond clair : couleurs du thème.
      container.classList.toggle("ng-dark", !state.theme.light);
      container.style.setProperty("--ng-bg", cssRgb(state.theme.bg));
      // Même graine à chaque reconstruction : les formes ne changent pas quand on bouge un curseur.
      const rnd = mulberry32(((opts.seed || 1) ^ 0x9e3779b9) >>> 0);
      const G = g.groups.length;
      const P = state.layout.positions;
      const posOf = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
      // Couleurs exactes de la palette : le graphe et la légende sont identiques.
      const colors = g.nodes.map((n) => (n.kind === "root" ? state.theme.text : groupColor(n.group, G)));
      state.colors = colors;

      const lines = [];
      const hiKeys = [];
      const opacity = S.linkOpacity / 0.6;
      // Liaisons entre pages et fichiers : couleur éclaircie vers celle du texte, opacité propre
      // (réglage « Liaisons entre pages »), pour ressortir parmi les liens d'arborescence dans la
      // vue d'ensemble, sans devoir cliquer sur un fichier.
      const lighten = (c) => c.map((x, j) => x + (state.theme.text[j] - x) * 0.45);
      g.edges.forEach((e, k) => {
        const isLink = e.kind === "link";
        const target = g.nodes[e.target];
        if (isLink && S.pageLinks <= 0) return;
        pushCurve(lines, hiKeys, posOf(e.source), posOf(e.target), {
          rnd,
          bend: (isLink ? 0.28 : 0.18) * S.curvature * 1.2,
          sCurve: isLink ? 1.0 : 0.6,
          wiggle: isLink ? 0.035 : 0.045,
          segments: isLink ? 28 : 18,
          colorA: isLink ? lighten(colors[e.source]) : colors[e.source],
          colorB: isLink ? lighten(colors[e.target]) : colors[e.target],
          alpha: isLink ? S.pageLinks : Math.min(1, (target.kind === "folder" ? 0.5 : 0.34) * opacity),
          tail: false,
          hiKey: k
        });
      });
      state.lineCount = lines.length / LINE_LAYOUT.stride;
      state.lineHiKeys = Int32Array.from(hiKeys);
      gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lines), gl.STATIC_DRAW);

      const pts = [];
      g.nodes.forEach((n, i) => {
        const p = posOf(i);
        const c = colors[i];
        const size = (n.kind === "root" ? 22 : n.kind === "folder" ? 13 + Math.sqrt(n.children) * 2 : n.kind === "note" ? 8 + Math.min(10, n.degree * 1.5) : 6) * S.nodeSize;
        pts.push(p[0], p[1], p[2], c[0], c[1], c[2], n.kind === "file" ? 0.75 : 1, size, rnd() * 6.28);
      });
      state.nodeCount = g.nodes.length;
      gl.bindBuffer(gl.ARRAY_BUFFER, nodeBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.STATIC_DRAW);

      // Poussière d'espace : une sphère très fine enveloppe le graphe, l'intérieur reste dégagé,
      // le reste de la poussière flotte uniquement à l'extérieur.
      const radii = [];
      for (let i = 0; i < g.nodes.length; i++) radii.push(Math.hypot(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]));
      radii.sort((a, b) => a - b);
      const graphRadius = radii.length ? radii[radii.length - 1] : 1;
      const sphereR = Math.max(0.3, graphRadius) * (1 + S.sphereGap);
      state.sphereRadius = sphereR;
      const stars = [];
      const shellCount = S.sphere ? Math.round(10000 * Math.max(0.15, S.dust)) : 0;
      const outerCount = Math.round(3600 * S.dust);
      const farCount = Math.round(700 * S.dust);
      const starCount = shellCount + outerCount + farCount;
      const dustBase = state.theme.dust;
      const inner = sphereR * 1.06;
      for (let i = 0; i < starCount; i++) {
        const d = randomUnit(rnd);
        const kind = i < shellCount ? "shell" : i < shellCount + outerCount ? "outer" : "far";
        let r;
        if (kind === "shell") {
          // Coquille très fine : un léger flou autour du rayon.
          r = sphereR * (1 + (rnd() + rnd() + rnd() - 1.5) * 0.008);
        } else if (kind === "outer") {
          r = inner + (sphereR * 2.6) * Math.pow(rnd(), 1.4);
        } else {
          r = Math.max(inner * 2, 4) + rnd() * 5;
        }
        const tinted = rnd() < 0.18;
        const c = tinted ? groupColor(Math.floor(rnd() * Math.max(1, G)), G) : dustBase;
        const alpha = kind === "shell" ? 0.35 + rnd() * 0.35 : kind === "far" ? 0.3 + rnd() * 0.4 : 0.2 + rnd() * 0.38;
        const size = kind === "shell" ? 1.8 + rnd() * 1.4 : kind === "far" ? 1.3 + rnd() * 1.7 : 0.9 + rnd() * 1.6;
        stars.push(d[0] * r, d[1] * r, d[2] * r, c[0], c[1], c[2], alpha, size, rnd() * 6.28);
      }
      state.starCount = starCount;
      gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(stars), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, starHiBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(Math.max(1, starCount)).fill(1), gl.STATIC_DRAW);

      updateHighlight();
    }

    // Applique des réglages : seul ce qui en dépend est recalculé, à la prochaine image.
    function applySettings(partial, silent) {
      const prev = state.settings;
      const next = sanitizeSettings(Object.assign({}, prev, partial));
      state.settings = next;
      const changed = (k) => prev[k] !== next[k];
      if (changed("spacing") || changed("hierarchy")) state.needsLayout = true;
      if (["background", "darken", "curvature", "linkOpacity", "pageLinks", "nodeSize", "dust", "sphere", "sphereGap"].some(changed)) state.needsGeometry = true;
      if (changed("legend")) paintLegend();
      if (!silent && opts.onSettingsChange) opts.onSettingsChange(Object.assign({}, next));
    }

    // Nœuds mis en avant par le focus sur un dossier (légende ou explorateur de fichiers).
    function inFocus(i) {
      return !!state.focusSet && state.focusSet.has(i);
    }
    function updateHighlight() {
      const sel = state.selected;
      const focus = sel < 0 && !!state.focusSet;
      const N = state.nodeCount;
      const nodeHi = new Float32Array(N);
      const keep = new Set();
      if (focus) {
        // Dossier ouvert : seule sa première couche (lui et son contenu direct) reste en clair.
        if (state.focusShow) for (const i of state.focusShow) keep.add(i);
        else for (let i = 0; i < N; i++) if (inFocus(i)) keep.add(i);
        for (const i of keep) nodeHi[i] = 1;
      } else if (sel < 0) nodeHi.fill(1);
      else {
        keep.add(sel);
        for (const n of state.neighbors[sel]) keep.add(n);
        for (const i of keep) nodeHi[i] = 1;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, nodeHiBuf);
      gl.bufferData(gl.ARRAY_BUFFER, nodeHi, gl.DYNAMIC_DRAW);
      const keys = state.lineHiKeys;
      const lineHi = new Float32Array(keys.length);
      const E = state.graph.edges.length;
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (focus) {
          const e = k < E ? state.graph.edges[k] : null;
          lineHi[i] = e && keep.has(e.source) && keep.has(e.target) ? 1 : 0;
        } else if (sel < 0) lineHi[i] = 1;
        else if (k < E) {
          const e = state.graph.edges[k];
          lineHi[i] = e.source === sel || e.target === sel ? 1 : 0;
        } else lineHi[i] = keep.has(k - E) ? 1 : 0;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, lineHiBuf);
      gl.bufferData(gl.ARRAY_BUFFER, lineHi, gl.DYNAMIC_DRAW);
      state.dimGoal = focus ? 0.12 : sel < 0 ? 1 : 0.1;
      syncLegendFocus();
      syncFolderTitle();
    }

    // Petit titre en haut à droite : nom du dossier ouvert. À chaque changement de dossier, il
    // part de la place du nom cliqué dans le graphe et glisse jusqu'à son coin (sinon il entre en
    // fondu). Un clic dessus remonte au dossier parent, puis à la vue d'ensemble.
    function syncFolderTitle() {
      const box = state.folderTitleEl;
      if (!box) return;
      const fi = state.focusSet ? state.focusAnchor : -1;
      const label = fi >= 0 ? state.graph.nodes[fi].label : state.focusSet ? "Racine" : "";
      const key = state.focusSet ? state.focusKey : null;
      if (key === state.titleKey) return;
      state.titleKey = key;
      const old = box.querySelector(".ng-folder-title-text:not(.ng-out)");
      if (old) {
        old.classList.add("ng-out");
        win.setTimeout(() => old.remove(), 260);
      }
      if (!key) {
        box.classList.remove("ng-show");
        return;
      }
      box.classList.add("ng-show");
      // Même typographie que « Légende », suivie d'un point à la couleur du dossier dans le graphe.
      // Grande catégorie (dossier de premier niveau) : son numéro au-dessus du nom, comme dans le
      // graphe. Autres dossiers : le nom seul.
      const node = fi >= 0 ? state.graph.nodes[fi] : null;
      const isTop = !!node && node.parent === 0;
      const text = doc.createElement("button");
      text.type = "button";
      text.className = `ng-folder-title-text${isTop ? " ng-top" : ""}`;
      if (isTop) {
        const digits = doc.createElement("span");
        digits.className = "ng-folder-title-num";
        digits.textContent = folderNumber(node.label, node.group);
        text.appendChild(digits);
      }
      const name = doc.createElement("span");
      name.className = "ng-folder-title-name";
      name.appendChild(doc.createTextNode(isTop ? folderTitle(label) : label));
      const dotEl = doc.createElement("span");
      dotEl.className = "ng-legend-dot";
      dotEl.textContent = ".";
      const grp = node ? node.group : state.focusGroup;
      dotEl.style.color = grp >= 0 ? cssRgb(groupColor(grp, state.graph.groups.length)) : LEGEND_DOT;
      name.appendChild(dotEl);
      text.appendChild(name);
      text.title = `${label} · remonter d'un niveau`;
      text.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const n = fi >= 0 ? state.graph.nodes[fi] : null;
        if (n && n.parent > 0) pickFolder(n.parent);
        else setFocus(null);
      });
      box.appendChild(text);
      // Départ : position du nom cliqué dans le graphe, s'il était affiché.
      const from = fi >= 0 && labelEls[fi] && labelEls[fi].style.display !== "none" && !labelEls[fi].classList.contains("ng-off") ?labelEls[fi].getBoundingClientRect() : null;
      const to = text.getBoundingClientRect();
      if (from && from.width > 0 && to.width > 0) {
        text.style.transition = "none";
        text.style.transform = `translate(${(from.left - to.left).toFixed(1)}px, ${(from.top - to.top).toFixed(1)}px) scale(${Math.max(0.2, Math.min(3, from.height / Math.max(1, to.height))).toFixed(2)})`;
        text.style.opacity = "0.4";
        void text.offsetWidth;
        text.style.transition = "";
        text.style.transform = "";
        text.style.opacity = "";
      } else {
        text.classList.add("ng-enter");
      }
    }

    // --- Étiquettes ---
    let labelEls = [];
    // Placement sans chevauchement : largeur de chaque nom en em (mesurée une fois, sans reflow),
    // et dernière position retenue autour de son point (pour que les noms ne sautent pas).
    let labelWidthEm = [];
    let labelOff = [];
    let measureCtx = null;
    let measureFamily = "";
    function textEm(text) {
      if (!measureCtx) {
        measureCtx = doc.createElement("canvas").getContext("2d");
        measureFamily = win.getComputedStyle(labelsLayer).fontFamily || "sans-serif";
      }
      if (!measureCtx) return String(text || "").length * 0.55;
      measureCtx.font = `400 100px ${measureFamily}`;
      return measureCtx.measureText(String(text || "")).width / 100;
    }
    function labelEm(i) {
      let w = labelWidthEm[i];
      if (w != null) return w;
      const n = state.graph.nodes[i];
      if (n.kind === "folder" && n.parent === 0) {
        // Numéro (1 em) au-dessus du titre (0,5 em).
        w = Math.max(textEm(folderNumber(n.label, n.group)), textEm(folderTitle(n.label)) * NUM_TITLE_EM);
      } else {
        w = textEm(n.label);
      }
      labelWidthEm[i] = w;
      return w;
    }
    function buildLabels() {
      labelsLayer.textContent = "";
      labelWidthEm = [];
      labelOff = [];
      labelEls = state.graph.nodes.map((n, i) => {
        const el = doc.createElement("div");
        const isTop = n.kind === "folder" && n.parent === 0;
        el.className = `ng-label ng-k-${n.kind}${isTop ? " ng-num" : ""}`;
        // Dossier de premier niveau : gros numéro, et son titre en petit en dessous
        // (« 00 Boîte de réception » → « 00 » + « Boîte de réception »).
        if (isTop) {
          const digits = doc.createElement("span");
          digits.className = "ng-num-digits";
          digits.textContent = folderNumber(n.label, n.group);
          const name = doc.createElement("span");
          name.className = "ng-num-title";
          name.textContent = folderTitle(n.label);
          el.append(digits, name);
        } else {
          el.textContent = n.label;
          // Décalage par rapport au point calculé dans placeLabels (droite, gauche, dessus, dessous).
          el.style.margin = "0";
          el.title = n.label;
        }
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (n.kind === "folder") pickFolder(i);
          else if (opts.onSelect && n.path) pickPage(i);
          else if (state.selected === i && opts.onOpen && n.path) opts.onOpen(n);
          else select(i);
        });
        labelsLayer.appendChild(el);
        return el;
      });
    }
    function computeAnchors() {
      const g = state.graph;
      const P = state.layout.positions;
      const anchors = new Float32Array(P);
      const sums = new Map();
      g.nodes.forEach((n, i) => {
        if (n.kind === "root" || n.group < 0) return;
        const acc = sums.get(n.group) || [0, 0, 0, 0];
        acc[0] += P[i * 3];
        acc[1] += P[i * 3 + 1];
        acc[2] += P[i * 3 + 2];
        acc[3] += 1;
        sums.set(n.group, acc);
      });
      g.nodes.forEach((n, i) => {
        if (n.kind !== "folder" || n.parent !== 0) return;
        const acc = sums.get(n.group);
        if (!acc) return;
        anchors[i * 3] = acc[0] / acc[3];
        anchors[i * 3 + 1] = acc[1] / acc[3];
        anchors[i * 3 + 2] = acc[2] / acc[3];
      });
      state.anchors = anchors;
    }
    // Noms affichés, sans condition de zoom :
    // - vue d'ensemble : les dossiers de premier niveau, en permanence ;
    // - dossier ouvert : tout son contenu direct, dossiers et fichiers (son nom à lui passe en titre) ;
    // - survol et sélection : toujours nommés.
    function labelVisible(i) {
      const n = state.graph.nodes[i];
      if (state.selected >= 0) return i === state.selected || state.neighbors[state.selected].has(i);
      if (i === state.hover) return true;
      if (state.settings.labels === "aucune") return false;
      if (state.focusSet) {
        if (state.focusShow) return i !== state.focusAnchor && state.focusShow.has(i);
        // « Racine » de la légende : notes posées à la racine, nommées si elles sont peu nombreuses.
        return inFocus(i) && (state.focusCount || 0) <= 12;
      }
      return n.kind === "folder" && n.parent === 0;
    }

    // --- Interface ---
    function renderHud() {
      hud.textContent = "";
      const g = state.graph;
      const notes = g.nodes.filter((n) => n.kind === "note").length;
      const files = g.nodes.filter((n) => n.kind === "file").length;
      const links = g.edges.filter((e) => e.kind === "link").length;
      const head = doc.createElement("div");
      head.className = "ng-head";
      const title = doc.createElement("div");
      title.className = "ng-title";
      title.textContent = opts.title || g.nodes[0].label;
      const sub = doc.createElement("div");
      sub.className = "ng-sub";
      sub.textContent = `${notes} notes · ${files} fichiers · ${links} liens`;
      head.append(title, sub);
      const legend = doc.createElement("div");
      legend.className = "ng-legend";
      const bar = doc.createElement("div");
      bar.className = "ng-bar";
      state.legendSwatches = [];
      // Jauge proportionnelle : chaque couleur occupe la part de fichiers (notes et autres) de son groupe.
      const counts = g.groups.map(() => 0);
      for (const n of g.nodes) if ((n.kind === "note" || n.kind === "file") && n.group >= 0) counts[n.group]++;
      const total = counts.reduce((a, b) => a + b, 0) || 1;
      g.groups.forEach((grp, i) => {
        const seg = doc.createElement("span");
        seg.style.flex = `${counts[i]} 1 0`;
        seg.title = `${grp.name} : ${counts[i]} fichier${counts[i] > 1 ? "s" : ""} (${Math.round((counts[i] / total) * 100)} %)`;
        bar.appendChild(seg);
        state.legendSwatches.push(seg);
      });
      legend.appendChild(bar);
      const legendTitle = doc.createElement("div");
      legendTitle.className = "ng-legend-title";
      legendTitle.append(doc.createTextNode("Légende"));
      const dot = doc.createElement("span");
      dot.className = "ng-legend-dot";
      dot.textContent = ".";
      dot.style.color = LEGEND_DOT;
      legendTitle.appendChild(dot);
      legend.appendChild(legendTitle);
      state.legendRows = [];
      g.groups.forEach((grp, gi) => {
        const row = doc.createElement("div");
        row.className = "ng-legend-row";
        row.setAttribute("role", "button");
        row.setAttribute("tabindex", "0");
        row.title = grp.name === "Racine" ? "Notes et fichiers à la racine du coffre" : `Dossier « ${grp.name} »`;
        const dot = doc.createElement("i");
        const name = doc.createElement("span");
        name.textContent = grp.name;
        row.append(dot, name);
        // Clic ou toucher : focus sur le dossier ; second clic : retour à la vue d'ensemble.
        row.addEventListener("click", (ev) => {
          ev.stopPropagation();
          focusGroup(state.focusGroup === gi ? -1 : gi);
        });
        row.addEventListener("keydown", (ev) => {
          if (ev.key !== "Enter" && ev.key !== " ") return;
          ev.preventDefault();
          focusGroup(state.focusGroup === gi ? -1 : gi);
        });
        legend.appendChild(row);
        state.legendSwatches.push(dot);
        state.legendRows.push(row);
      });
      state.legendEl = legend;
      const controls = doc.createElement("div");
      controls.className = "ng-controls";
      // Les mêmes actions existent dans le menu « ••• » de l'onglet (utile sur mobile, où ces boutons sont masqués).
      const dimBtn = doc.createElement("button");
      const motionBtn = doc.createElement("button");
      // Sélecteur compact « 2D | 3D » en haut à droite (affiché sur mobile, où les boutons sont masqués).
      const dimSwitch = doc.createElement("div");
      dimSwitch.className = "ng-dimswitch";
      const sw2d = doc.createElement("button");
      sw2d.textContent = "2D";
      const sw3d = doc.createElement("button");
      sw3d.textContent = "3D";
      sw2d.addEventListener("click", () => {
        if (!state.flatGoal) toggleFlat();
      });
      sw3d.addEventListener("click", () => {
        if (state.flatGoal) toggleFlat();
      });
      dimSwitch.append(sw2d, sw3d);
      state.syncButtons = () => {
        dimBtn.textContent = state.flatGoal ? "Passer en 3D" : "Passer en 2D";
        motionBtn.textContent = state.motionGoal ? "Figer" : "Animer";
        sw2d.classList.toggle("ng-on", !!state.flatGoal);
        sw3d.classList.toggle("ng-on", !state.flatGoal);
      };
      state.syncButtons();
      dimBtn.addEventListener("click", () => toggleFlat());
      motionBtn.addEventListener("click", () => toggleMotion());
      const settingsBtn = doc.createElement("button");
      settingsBtn.textContent = "Réglages";
      settingsBtn.setAttribute("aria-controls", `${uid}-panel`);
      settingsBtn.setAttribute("aria-expanded", state.panelOpen ? "true" : "false");
      settingsBtn.addEventListener("click", () => toggleSettings());
      state.settingsBtn = settingsBtn;
      // Archives du coffre : bouton présent seulement si l'hôte sait les masquer (archivesShown vrai ou faux).
      const archivesBtn = doc.createElement("button");
      archivesBtn.className = "ng-archives";
      archivesBtn.addEventListener("click", () => {
        if (opts.onArchives) opts.onArchives();
      });
      state.syncArchives = () => {
        const known = typeof opts.archivesShown === "boolean";
        archivesBtn.style.display = known ? "" : "none";
        // Vue étroite : seul « Archives » reste écrit, et le bouton est marqué quand elles sont affichées.
        const verb = doc.createElement("span");
        verb.className = "ng-archives-verb";
        verb.textContent = opts.archivesShown ? "Masquer les " : "Afficher les ";
        const word = doc.createElement("span");
        word.textContent = "archives";
        archivesBtn.replaceChildren(verb, word);
        archivesBtn.setAttribute("aria-label", `${verb.textContent}archives`);
        archivesBtn.classList.toggle("ng-on", !!opts.archivesShown);
      };
      state.syncArchives();
      controls.append(archivesBtn, dimBtn, motionBtn, settingsBtn);
      const card = doc.createElement("div");
      card.className = "ng-card";
      const folderTitle = doc.createElement("div");
      folderTitle.className = "ng-folder-title";
      folderTitle.setAttribute("aria-live", "polite");
      state.folderTitleEl = folderTitle;
      state.titleKey = null;
      const panel = buildPanel();
      hud.append(head, dimSwitch, legend, controls, folderTitle, card, panel);
      state.headEl = head;
      state.card = card;
      state.panelEl = panel;
      paintLegend();
      syncLegendFocus();
      syncFolderTitle();
      renderCard();
    }

    function syncLegendFocus() {
      const rows = state.legendRows || [];
      const f = state.focusGroup;
      if (state.legendEl) state.legendEl.classList.toggle("ng-focusing", f >= 0);
      rows.forEach((row, k) => {
        row.classList.toggle("ng-on", k === f);
        row.setAttribute("aria-pressed", k === f ? "true" : "false");
      });
    }

    // Centre de gravité et rayon d'un ensemble de nœuds.
    function boundsOf(set) {
      const P = state.layout.positions;
      const c = [0, 0, 0];
      let count = 0;
      for (const i of set) {
        c[0] += P[i * 3];
        c[1] += P[i * 3 + 1];
        c[2] += P[i * 3 + 2];
        count++;
      }
      if (!count) return null;
      c[0] /= count;
      c[1] /= count;
      c[2] /= count;
      let r = 0;
      for (const i of set) r = Math.max(r, Math.hypot(P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2]));
      return { center: c, radius: r, count };
    }
    // Focus : caméra centrée et rapprochée sur un ensemble de nœuds, le reste atténué. null annule.
    // show : nœuds laissés en clair (première couche du dossier) ; sinon tout l'ensemble.
    function setFocus(key, set, group, anchor, show) {
      const b = set && set.size ? boundsOf(set) : null;
      if (key && !b) return false;
      if (b && !state.focusSet) state.distanceBeforeFocus = state.distanceGoal != null ? state.distanceGoal : state.distance;
      state.focusKey = b ? key : null;
      state.focusSet = b ? set : null;
      state.focusGroup = b ? group : -1;
      state.focusAnchor = b ? anchor : -1;
      state.focusShow = b && show ? show : null;
      state.selected = -1;
      if (b) {
        state.focusCount = b.count;
        state.targetGoal = b.center.slice();
        state.distanceGoal = Math.min(4, Math.max(0.9, b.radius * 2.6 + 0.35));
      } else {
        state.targetGoal = [0, 0, 0];
        state.distanceGoal = state.distanceBeforeFocus || 2.35;
        state.distanceBeforeFocus = null;
      }
      updateHighlight();
      renderCard();
      poke();
      return true;
    }
    // Focus sur un groupe de la légende (dossier de premier niveau ou « Racine »). -1 annule.
    function focusGroup(gi) {
      const nodes = state.graph.nodes;
      if (!(gi >= 0 && gi < state.graph.groups.length)) return setFocus(null);
      // Groupe d'un dossier de premier niveau : même ouverture qu'un clic sur ce dossier.
      const top = nodes.findIndex((n) => n.kind === "folder" && n.parent === 0 && n.group === gi);
      if (top >= 0) return openFolder(top);
      const set = new Set();
      for (let i = 0; i < nodes.length; i++) if (nodes[i].group === gi) set.add(i);
      return setFocus(`group:${gi}`, set, gi, -1);
    }
    // Ouvre un dossier : la caméra cadre tout son contenu (comme avant), mais seule sa première
    // couche reste en clair et nommée : lui-même et tout son contenu direct (dossiers et
    // fichiers), sans ce qui est plus profond.
    function openFolder(fi) {
      const nodes = state.graph.nodes;
      const n = nodes[fi];
      if (!n || n.kind !== "folder") return setFocus(null);
      const set = new Set();
      const prefix = `${n.path}/`;
      for (let i = 0; i < nodes.length; i++) if (nodes[i].path === n.path || nodes[i].path.startsWith(prefix)) set.add(i);
      // Première couche complète : sous-dossiers, notes et fichiers posés directement dedans
      // (ex. « Aréa » montre toutes ses aréas). Lu par le parent, pas par les voisins.
      const show = new Set([fi]);
      for (let i = 0; i < nodes.length; i++) if (nodes[i].parent === fi) show.add(i);
      return setFocus(`dir:${n.path}`, set, n.parent === 0 ? n.group : -1, fi, show);
    }
    // Focus sur un dossier du coffre, par son chemin. Le même chemin une seconde fois, ou un
    // chemin vide ou inconnu, revient à la vue d'ensemble.
    // force : focus garanti (pas d'annulation si ce dossier est déjà mis en avant).
    function focusFolder(path, force) {
      const nodes = state.graph.nodes;
      const fi = path ? nodes.findIndex((n) => n.kind === "folder" && n.path === path) : -1;
      if (fi < 0) return setFocus(null);
      if (state.focusKey === `dir:${path}` && !force) return setFocus(null);
      return openFolder(fi);
    }

    function toggleFlat() {
      state.flatGoal = state.flatGoal ? 0 : 1;
      if (state.syncButtons) state.syncButtons();
      poke();
    }
    // true ou false : archives affichées ou masquées. null : l'hôte ne gère pas d'archives, pas de bouton.
    function setArchives(shown) {
      opts.archivesShown = shown;
      if (state.syncArchives) state.syncArchives();
    }
    function toggleMotion() {
      state.motionGoal = state.motionGoal ? 0 : 1;
      state.autoRotate = !!state.motionGoal;
      if (state.syncButtons) state.syncButtons();
    }
    // Ouverture : le focus va au premier réglage. Fermeture : il revient au bouton « Réglages »
    // (s'il est affiché) pour ne pas se perdre dans un panneau masqué.
    function toggleSettings(open) {
      const was = state.panelOpen;
      state.panelOpen = open === undefined ? !state.panelOpen : !!open;
      syncPanel();
      if (state.panelOpen && !was && state.panelEl) {
        const first = state.panelEl.querySelector(".ng-panel-body input, .ng-panel-body select, .ng-panel-body button");
        if (first) first.focus({ preventScroll: true });
      } else if (!state.panelOpen && was && state.panelEl && state.panelEl.contains(doc.activeElement)) {
        const btn = state.settingsBtn;
        if (btn && btn.offsetParent) btn.focus();
        else doc.activeElement.blur();
      }
    }
    function syncPanel() {
      const panel = state.panelEl;
      if (panel) {
        panel.classList.toggle("ng-show", state.panelOpen);
        // Panneau fermé : retiré du parcours clavier et des lecteurs d'écran.
        panel.inert = !state.panelOpen;
        panel.setAttribute("aria-hidden", state.panelOpen ? "false" : "true");
      }
      if (state.settingsBtn) state.settingsBtn.setAttribute("aria-expanded", state.panelOpen ? "true" : "false");
      fitPanel();
    }
    // Le panneau doit tenir sans défilement : s'il déborde, les lignes sont resserrées.
    function fitPanel() {
      const panel = state.panelEl;
      if (!panel || !state.panelOpen) return;
      const body = panel.querySelector(".ng-panel-body");
      if (!body) return;
      panel.classList.remove("ng-tight", "ng-tighter", "ng-tightest");
      const over = () => body.scrollHeight > body.clientHeight + 1;
      for (const level of ["ng-tight", "ng-tighter", "ng-tightest"]) if (over()) panel.classList.add(level);
    }

    function paintLegend() {
      const sw = state.legendSwatches || [];
      const G = state.graph.groups.length;
      for (let k = 0; k < sw.length; k++) sw[k].style.background = cssRgb(groupColor(k % G, G));
      if (state.legendEl) state.legendEl.style.display = state.settings.legend ? "" : "none";
    }

    // Panneau de réglages, à la manière des réglages du graphe d'Obsidian.
    // Panneau de réglages, à la manière des réglages du graphe d'Obsidian. Accessible : boîte de
    // dialogue non modale nommée, sections en groupes titrés, chaque contrôle relié à son libellé,
    // valeurs des curseurs annoncées, Échap pour fermer, focus visible, cibles de 44 px au toucher.
    function buildPanel() {
      const panel = doc.createElement("div");
      panel.className = `ng-panel${state.panelOpen ? " ng-show" : ""}`;
      panel.id = `${uid}-panel`;
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-labelledby", `${uid}-panel-title`);
      panel.inert = !state.panelOpen;
      panel.setAttribute("aria-hidden", state.panelOpen ? "false" : "true");
      panel.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          toggleSettings(false);
        }
      });
      const head = doc.createElement("div");
      head.className = "ng-panel-head";
      const title = doc.createElement("h2");
      title.className = "ng-panel-title";
      title.id = `${uid}-panel-title`;
      title.textContent = "Réglages";
      const close = doc.createElement("button");
      close.type = "button";
      close.className = "ng-panel-close";
      close.setAttribute("aria-label", "Fermer les réglages");
      close.title = "Fermer (Échap)";
      const cross = doc.createElement("span");
      cross.setAttribute("aria-hidden", "true");
      cross.textContent = "×";
      close.appendChild(cross);
      close.addEventListener("click", () => toggleSettings(false));
      head.append(title, close);
      panel.appendChild(head);
      const body = doc.createElement("div");
      body.className = "ng-panel-body";
      panel.appendChild(body);
      const fill = () => {
        body.textContent = "";
        SETTINGS_SCHEMA.forEach((sec, si) => {
          const group = doc.createElement("div");
          group.className = "ng-panel-group";
          group.setAttribute("role", "group");
          const h = doc.createElement("h3");
          h.className = "ng-panel-section";
          h.id = `${uid}-sec-${si}`;
          h.textContent = sec.section;
          group.setAttribute("aria-labelledby", h.id);
          group.appendChild(h);
          for (const item of sec.items) {
            const id = `${uid}-${item.key}`;
            const row = doc.createElement("div");
            row.className = `ng-row ng-row-${item.type}`;
            const name = doc.createElement("label");
            name.className = "ng-row-name";
            name.htmlFor = id;
            name.textContent = item.label;
            row.appendChild(name);
            const value = state.settings[item.key];
            if (item.type === "slider") {
              const out = doc.createElement("output");
              out.className = "ng-row-value";
              out.htmlFor = id;
              // La valeur est annoncée par le curseur lui-même (aria-valuetext) : pas de doublon.
              out.setAttribute("aria-hidden", "true");
              const fmt = (v) => (item.key === "sphereGap" ? `+${Math.round(v * 100)} %` : item.max > 1 ? `×${Number(v).toFixed(1).replace(".", ",")}` : `${Math.round(v * 100)} %`);
              const input = doc.createElement("input");
              input.type = "range";
              input.id = id;
              input.min = String(item.min);
              input.max = String(item.max);
              input.step = String(item.step);
              input.value = String(value);
              const sync = () => {
                const v = Number(input.value);
                out.textContent = fmt(v);
                input.setAttribute("aria-valuetext", fmt(v).replace("×", "fois ").replace("+", "plus "));
                // Partie remplie de la piste, du début jusqu'à la poignée.
                input.style.setProperty("--ng-fill", `${((v - item.min) / (item.max - item.min)) * 100}%`);
              };
              sync();
              input.addEventListener("input", () => {
                sync();
                applySettings({ [item.key]: Number(input.value) });
              });
              row.append(out, input);
            } else if (item.type === "select") {
              const sel = doc.createElement("select");
              sel.id = id;
              for (const [v, label] of item.options) {
                const o = doc.createElement("option");
                o.value = v;
                o.textContent = label;
                if (v === value) o.selected = true;
                sel.appendChild(o);
              }
              sel.addEventListener("change", () => applySettings({ [item.key]: sel.value }));
              row.appendChild(sel);
            } else if (item.type === "reveal") {
              row.appendChild(buildRevealChart(item, name));
            } else if (item.type === "toggle") {
              const box = doc.createElement("input");
              box.type = "checkbox";
              box.id = id;
              box.setAttribute("role", "switch");
              box.checked = !!value;
              box.addEventListener("change", () => applySettings({ [item.key]: box.checked }));
              row.appendChild(box);
            }
            group.appendChild(row);
          }
          body.appendChild(group);
        });
        const reset = doc.createElement("button");
        reset.type = "button";
        reset.className = "ng-panel-reset";
        reset.textContent = "Réinitialiser";
        reset.addEventListener("click", () => {
          applySettings(DEFAULT_SETTINGS);
          fill();
          const again = body.querySelector(".ng-panel-reset");
          if (again) again.focus();
        });
        body.appendChild(reset);
      };
      fill();
      return panel;
    }
    // Niveau le plus profond du coffre : profondeur du chemin (« 2 Domaines » = 1,
    // « 2 Domaines/Casquette » = 2, une note dedans = 3), dossiers et fichiers confondus.
    function maxRevealLevel() {
      let max = 1;
      for (const n of state.graph.nodes) if (n.kind !== "root" && n.path) max = Math.max(max, n.path.split("/").length);
      return max;
    }
    // Graphique « Apparition des noms par niveau » : un point par niveau de l'arborescence
    // réellement présent dans le coffre (dossiers et fichiers de ce niveau confondus), en
    // ordonnée le zoom d'apparition (échelle logarithmique ×0,5 à ×4). Chaque point se glisse
    // verticalement ou se règle au clavier (curseur accessible). Reconstruit quand le coffre
    // change, donc le nombre de points suit l'arborescence.
    function buildRevealChart(item, nameEl) {
      const NS = "http://www.w3.org/2000/svg";
      const L = Math.min(item.maxLevels, maxRevealLevel());
      const W = 300;
      const H = 132;
      const X0 = 40;
      const X1 = W - 12;
      const Y0 = 18;
      const Y1 = H - 22;
      const lmin = Math.log(item.min);
      const lmax = Math.log(item.max);
      const yOf = (v) => Y0 + (1 - (Math.log(v) - lmin) / (lmax - lmin)) * (Y1 - Y0);
      const vOf = (y) => Math.exp(lmin + (1 - (Math.min(Y1, Math.max(Y0, y)) - Y0) / (Y1 - Y0)) * (lmax - lmin));
      const xOf = (k) => (L === 1 ? (X0 + X1) / 2 : X0 + 20 + (k * (X1 - X0 - 36)) / (L - 1));
      const fmt = (v) => `×${(Math.round(v * 10) / 10).toFixed(1).replace(".", ",")}`;
      const el = (tag, attrs) => {
        const e = doc.createElementNS(NS, tag);
        for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v));
        return e;
      };
      nameEl.removeAttribute("for");
      nameEl.id = `${uid}-reveal-name`;
      const wrap = doc.createElement("div");
      wrap.className = "ng-reveal";
      const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "ng-reveal-chart", role: "group", "aria-labelledby": nameEl.id, "aria-describedby": `${uid}-reveal-help` });
      for (const g of [0.25, 0.5, 1, 2, 4, 8]) {
        const y = yOf(g);
        svg.appendChild(el("line", { x1: X0 - 4, x2: X1, y1: y, y2: y, class: g === 1 ? "ng-reveal-ref" : "ng-reveal-grid" }));
        const t = el("text", { x: X0 - 8, y: y + 3.5, class: "ng-reveal-axis", "text-anchor": "end", "aria-hidden": "true" });
        t.textContent = g < 1 ? `×${String(g).replace(".", ",")}` : `×${g}`;
        svg.appendChild(t);
      }
      const ref = el("text", { x: X1, y: yOf(1) + 11, class: "ng-reveal-axis", "text-anchor": "end", "aria-hidden": "true" });
      ref.textContent = "vue de départ";
      svg.appendChild(ref);
      for (let k = 0; k < L; k++) {
        const t = el("text", { x: xOf(k), y: H - 4, class: "ng-reveal-axis", "text-anchor": "middle", "aria-hidden": "true" });
        t.textContent = L > 6 ? `${k + 1}` : `Niv. ${k + 1}`;
        svg.appendChild(t);
      }
      const values = [];
      for (let lvl = 1; lvl <= L; lvl++) values[lvl - 1] = revealValue(state.settings[item.key], lvl);
      const line = el("polyline", { class: "ng-reveal-line", fill: "none" });
      svg.appendChild(line);
      const points = values.map((_, k) => {
        const g = el("g", { class: "ng-reveal-point", tabindex: 0, role: "slider", "aria-orientation": "vertical", "aria-label": `Niveau ${k + 1}`, "aria-valuemin": item.min, "aria-valuemax": item.max });
        const hit = el("circle", { r: 13, class: "ng-reveal-hit" });
        const dot = el("circle", { r: 5.5, class: "ng-reveal-dot" });
        const label = el("text", { class: "ng-reveal-value", "text-anchor": "middle", "aria-hidden": "true" });
        g.append(hit, dot, label);
        svg.appendChild(g);
        return { g, hit, dot, label };
      });
      const draw = () => {
        line.setAttribute("points", values.map((v, k) => `${xOf(k).toFixed(1)},${yOf(v).toFixed(1)}`).join(" "));
        points.forEach((p, k) => {
          const x = xOf(k);
          const y = yOf(values[k]);
          for (const c of [p.hit, p.dot]) {
            c.setAttribute("cx", x.toFixed(1));
            c.setAttribute("cy", y.toFixed(1));
          }
          p.label.setAttribute("x", x.toFixed(1));
          p.label.setAttribute("y", (y - 9).toFixed(1));
          p.label.textContent = fmt(values[k]);
          p.g.setAttribute("aria-valuenow", values[k].toFixed(2));
          const when = values[k] <= item.min + 0.001 ? "toujours visibles" : `visibles à partir d'un zoom ${fmt(values[k])}, la vue de départ valant ×1`;
          p.g.setAttribute("aria-valuetext", `Noms de niveau ${k + 1} : ${when}`);
        });
      };
      const commit = () => {
        draw();
        // Les niveaux au-delà de ceux affichés gardent leur valeur enregistrée.
        const saved = Array.isArray(state.settings[item.key]) ? state.settings[item.key].slice() : [];
        values.forEach((v, k) => (saved[k] = v));
        applySettings({ [item.key]: saved });
      };
      points.forEach((p, k) => {
        const set = (v) => {
          values[k] = Math.min(item.max, Math.max(item.min, v));
          commit();
        };
        p.g.addEventListener("keydown", (ev) => {
          const v = values[k];
          const steps = { ArrowUp: v * 1.1, ArrowRight: v * 1.1, ArrowDown: v / 1.1, ArrowLeft: v / 1.1, PageUp: v * 1.5, PageDown: v / 1.5, Home: item.min, End: item.max };
          if (!(ev.key in steps)) return;
          ev.preventDefault();
          set(steps[ev.key]);
        });
        p.g.addEventListener("pointerdown", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          p.g.focus({ preventScroll: true });
          p.g.setPointerCapture?.(ev.pointerId);
          p.g.classList.add("ng-dragging");
          const move = (e) => {
            const r = svg.getBoundingClientRect();
            const scale = Math.min(r.width / W, r.height / H) || 1;
            const offY = (r.height - H * scale) / 2;
            set(vOf((e.clientY - r.top - offY) / scale));
          };
          const up = () => {
            p.g.classList.remove("ng-dragging");
            p.g.removeEventListener("pointermove", move);
            p.g.removeEventListener("pointerup", up);
            p.g.removeEventListener("pointercancel", up);
          };
          p.g.addEventListener("pointermove", move);
          p.g.addEventListener("pointerup", up);
          p.g.addEventListener("pointercancel", up);
        });
      });
      draw();
      const help = doc.createElement("div");
      help.className = "ng-reveal-help";
      help.id = `${uid}-reveal-help`;
      help.textContent = `Un point par niveau de l'arborescence (1 à ${L}), dossiers et fichiers confondus. Plus un point est haut, plus il faut zoomer pour voir ces noms.`;
      wrap.append(svg, help);
      return wrap;
    }
    function renderCard() {
      const card = state.card;
      if (!card) return;
      card.textContent = "";
      const i = state.selected;
      if (i < 0) {
        card.classList.remove("ng-show");
        return;
      }
      const n = state.graph.nodes[i];
      card.classList.add("ng-show");
      const name = doc.createElement("div");
      name.className = "ng-card-title";
      name.textContent = n.label;
      const path = doc.createElement("div");
      path.className = "ng-card-path";
      path.textContent = n.path || "Racine du coffre";
      const meta = doc.createElement("div");
      meta.className = "ng-card-path";
      const linkCount = state.graph.edges.filter((e) => e.kind === "link" && (e.source === i || e.target === i)).length;
      meta.textContent = n.kind === "folder" || n.kind === "root" ? `${n.children} éléments` : `${linkCount} liens`;
      card.append(name, path, meta);
      if (opts.onOpen && n.kind !== "folder" && n.kind !== "root") {
        const open = doc.createElement("button");
        open.textContent = "Ouvrir";
        open.addEventListener("click", () => opts.onOpen(n));
        card.appendChild(open);
      }
    }
    // Toucher un point-dossier : focus sur ce dossier et ses fichiers, et signalement à l'hôte
    // (le module Obsidian révèle alors le dossier dans l'explorateur de fichiers).
    function pickFolder(i) {
      const n = state.graph.nodes[i];
      focusFolder(n.path, true);
      if (opts.onFolder) opts.onFolder(n);
    }
    // Toucher une note ou un fichier : la caméra se centre dessus et l'hôte affiche la page à côté.
    function pickPage(i) {
      select(i);
      if (opts.onSelect) opts.onSelect(state.graph.nodes[i]);
    }
    // Sélection d'une note ou d'un fichier par son chemin (clic dans l'explorateur), sans rappel
    // vers l'hôte. Renvoie faux si le chemin n'est pas dans le graphe.
    function selectPath(path) {
      const i = path ? state.graph.nodes.findIndex((n) => (n.kind === "note" || n.kind === "file") && n.path === path) : -1;
      if (i < 0) return false;
      select(i);
      return true;
    }
    // Vue par défaut : focus et sélection levés, caméra recentrée, zoom et inclinaison d'origine.
    function resetView() {
      state.focusGroup = -1;
      state.focusSet = null;
      state.focusKey = null;
      state.focusAnchor = -1;
      state.focusShow = null;
      state.selected = -1;
      state.distanceBeforeFocus = null;
      state.targetGoal = [0, 0, 0];
      state.distanceGoal = 2.35;
      state.pitchGoal = 0.32;
      updateHighlight();
      renderCard();
      poke();
    }
    function select(i) {
      // Toucher le vide, ou un nœud hors du dossier mis en avant : le focus est levé.
      if (state.focusSet && (i < 0 || !state.focusSet.has(i))) {
        if (i < 0) return setFocus(null);
        state.focusGroup = -1;
        state.focusSet = null;
        state.focusKey = null;
        state.focusAnchor = -1;
        state.focusShow = null;
        state.distanceGoal = state.distanceBeforeFocus;
        state.distanceBeforeFocus = null;
      }
      state.selected = i;
      if (i >= 0) {
        const P = state.layout.positions;
        state.targetGoal = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
      } else if (state.focusSet) {
        const b = boundsOf(state.focusSet);
        state.targetGoal = b ? b.center.slice() : [0, 0, 0];
      } else state.targetGoal = [0, 0, 0];
      updateHighlight();
      renderCard();
      poke();
    }

    // --- Gestes ---
    const pointers = new Map();
    let drag = null;
    let pinch = null;
    function poke() {
      state.lastInteraction = state.time;
    }
    function pick(x, y) {
      if (!state.view) return -1;
      const m = mat4Multiply(state.proj, state.view);
      const P = state.layout.positions;
      let best = -1;
      let bestD = 22 * state.dpr;
      for (let i = 0; i < state.nodeCount; i++) {
        const c = transform(m, P[i * 3], P[i * 3 + 1], P[i * 3 + 2] * (1 - state.flat));
        if (c[3] <= 0) continue;
        const sx = ((c[0] / c[3]) * 0.5 + 0.5) * state.width;
        const sy = (1 - ((c[1] / c[3]) * 0.5 + 0.5)) * state.height;
        const d = Math.hypot(sx - x * state.dpr, sy - y * state.dpr);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    }
    function localXY(ev) {
      const r = canvas.getBoundingClientRect();
      return [ev.clientX - r.left, ev.clientY - r.top];
    }
    function onDown(ev) {
      canvas.setPointerCapture?.(ev.pointerId);
      pointers.set(ev.pointerId, localXY(ev));
      if (pointers.size === 1) {
        const [x, y] = localXY(ev);
        drag = { x, y, startX: x, startY: y, moved: false, button: ev.button };
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        state.distanceGoal = null;
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), distance: state.distance };
        drag = null;
      }
      poke();
    }
    function onMove(ev) {
      const xy = localXY(ev);
      if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, xy);
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        state.distance = Math.min(9, Math.max(MIN_DISTANCE, pinch.distance * (pinch.d / Math.max(1, d))));
        state.distanceGoal = null;
        poke();
        return;
      }
      if (drag) {
        const dx = xy[0] - drag.x;
        const dy = xy[1] - drag.y;
        if (Math.hypot(xy[0] - drag.startX, xy[1] - drag.startY) > 4) drag.moved = true;
        drag.x = xy[0];
        drag.y = xy[1];
        if (state.flatGoal) {
          const k = state.distance / state.height * state.dpr * 0.9;
          state.targetGoal = [state.targetGoal[0] - dx * k, state.targetGoal[1] + dy * k, state.targetGoal[2]];
          state.target = state.targetGoal.slice();
        } else {
          state.yaw += dx * 0.006;
          state.pitchGoal = null;
          state.pitch = Math.max(-1.45, Math.min(1.45, state.pitch + dy * 0.006));
        }
        poke();
      } else if (ev.pointerType === "mouse") {
        const h = pick(xy[0], xy[1]);
        if (h !== state.hover) state.hover = h;
        canvas.style.cursor = h >= 0 ? "pointer" : "grab";
      }
    }
    function onUp(ev) {
      pointers.delete(ev.pointerId);
      if (pointers.size < 2) pinch = null;
      if (drag && !drag.moved) {
        const i = pick(drag.x, drag.y);
        if (i >= 0 && state.graph.nodes[i].kind === "folder") pickFolder(i);
        else if (i >= 0 && opts.onSelect && (state.graph.nodes[i].kind === "note" || state.graph.nodes[i].kind === "file")) pickPage(i);
        else if (i >= 0 && i === state.selected && opts.onOpen) {
          const n = state.graph.nodes[i];
          if (n.kind === "note" || n.kind === "file") opts.onOpen(n);
        } else select(i);
      }
      drag = null;
      poke();
    }
    function onWheel(ev) {
      ev.preventDefault();
      state.distanceGoal = null;
      state.distance = Math.min(9, Math.max(MIN_DISTANCE, state.distance * Math.exp(ev.deltaY * 0.0012)));
      poke();
    }
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.style.touchAction = "none";

    // --- Rendu ---
    function resize() {
      const dpr = Math.min(2, win.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(container.clientWidth * dpr));
      const h = Math.max(1, Math.round(container.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        fitPanel();
      }
      state.width = w;
      state.height = h;
      state.dpr = dpr;
    }
    function bindAttribs(prog, layout, buf, hiBuf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      const stride = layout.stride * 4;
      for (const [name, f] of Object.entries(layout.fields)) {
        const loc = prog.attribs[name];
        if (loc === undefined || loc < 0) continue;
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, f.size, gl.FLOAT, false, stride, f.offset * 4);
      }
      const hiLoc = prog.attribs.aHi;
      if (hiLoc !== undefined && hiLoc >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, hiBuf);
        gl.enableVertexAttribArray(hiLoc);
        gl.vertexAttribPointer(hiLoc, 1, gl.FLOAT, false, 4, 0);
      }
    }
    function disableAll(prog) {
      for (const loc of Object.values(prog.attribs)) if (loc >= 0) gl.disableVertexAttribArray(loc);
    }
    function setCommon(prog) {
      const u = prog.uniforms;
      gl.uniformMatrix4fv(u.uProj, false, state.proj);
      gl.uniformMatrix4fv(u.uView, false, state.view);
      if (u.uTime) gl.uniform1f(u.uTime, state.time);
      if (u.uMotion) gl.uniform1f(u.uMotion, state.motion);
      if (u.uFlat) gl.uniform1f(u.uFlat, state.flat);
      if (u.uFadeNear) gl.uniform1f(u.uFadeNear, (state.camDist || state.distance) - 1.2);
      if (u.uFadeFar) gl.uniform1f(u.uFadeFar, (state.camDist || state.distance) + 1.6);
    }

    // Sur mobile : zone libre entre l'en-tête et la légende, pour y centrer et y faire tenir le graphe.
    let frameCount = 0;
    function measureFreeZone() {
      const mobile = (doc.body && doc.body.classList.contains("is-mobile")) || container.classList.contains("ng-mobile");
      if (!mobile || !state.headEl || !state.legendEl) {
        state.zoneShift = 0;
        state.zoneFit = 1;
        return;
      }
      const r = container.getBoundingClientRect();
      if (r.height < 50) return;
      const top = state.headEl.getBoundingClientRect().bottom - r.top + 12;
      const bottom = state.settings.legend ? state.legendEl.getBoundingClientRect().top - r.top - 12 : r.height - 96;
      const avail = Math.max(80, bottom - top);
      const center = (top + bottom) / 2;
      state.zoneShift = 1 - (2 * center) / r.height;
      state.zoneFit = r.height / avail;
    }

    let last = 0;
    function frame(now) {
      if (!state.running) return;
      state.raf = win.requestAnimationFrame(frame);
      const t = now / 1000;
      const dt = last ? Math.min(0.05, t - last) : 0.016;
      last = t;
      // Vue cachée (autre onglet, panneau fermé) : rien à dessiner, la batterie est épargnée.
      if (!container.isConnected || container.clientWidth === 0 || container.clientHeight === 0) return;
      state.time += dt;
      resize();
      if (state.needsLayout) {
        state.needsLayout = false;
        state.layout = layoutGraph(state.graph, opts.seed, state.settings.spacing, state.settings.hierarchy);
        computeAnchors();
        state.needsGeometry = true;
        if (state.selected >= 0) {
          const P = state.layout.positions;
          const i = state.selected;
          state.targetGoal = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
        } else if (state.focusSet) {
          const b = boundsOf(state.focusSet);
          if (b) state.targetGoal = b.center.slice();
        }
      }
      if (state.needsGeometry) {
        state.needsGeometry = false;
        buildGeometry();
      }
      const ease = 1 - Math.pow(0.001, dt);
      state.flat += (state.flatGoal - state.flat) * ease * 0.6;
      state.motion += (state.motionGoal - state.motion) * ease * 0.5;
      state.dim += (state.dimGoal - state.dim) * ease * 0.7;
      for (let k = 0; k < 3; k++) state.target[k] += (state.targetGoal[k] - state.target[k]) * ease * 0.5;
      if (state.distanceGoal != null) {
        state.distance += (state.distanceGoal - state.distance) * ease * 0.5;
        if (Math.abs(state.distanceGoal - state.distance) < 0.002) {
          state.distance = state.distanceGoal;
          state.distanceGoal = null;
        }
      }
      const idle = state.time - state.lastInteraction > 2.5;
      if (state.flatGoal) {
        state.yaw += (Math.round(state.yaw / (Math.PI * 2)) * Math.PI * 2 - state.yaw) * ease * 0.5;
        state.pitch += (0 - state.pitch) * ease * 0.5;
        state.pitchGoal = null;
      } else {
        if (state.pitchGoal != null) {
          state.pitch += (state.pitchGoal - state.pitch) * ease * 0.5;
          if (Math.abs(state.pitchGoal - state.pitch) < 0.002) state.pitchGoal = null;
        }
        if (state.autoRotate && idle && !drag && !pinch) state.yaw += dt * 0.26 * state.settings.rotation;
      }

      state.proj = perspective(0.8, state.width / state.height, 0.05, 40);
      if (frameCount++ % 15 === 0) measureFreeZone();
      if (state.zoneShift) {
        // Décale l'image verticalement : le centre du graphe tombe au milieu de l'espace libre.
        for (let k = 0; k < 4; k++) state.proj[1 + 4 * k] += state.zoneShift * state.proj[3 + 4 * k];
      }
      let view = translation(-state.target[0], -state.target[1], -state.target[2] * (1 - state.flat));
      view = mat4Multiply(rotationY(state.yaw), view);
      view = mat4Multiply(rotationX(state.pitch), view);
      // Écran en hauteur (téléphone) : on recule la caméra pour que tout le graphe tienne en largeur.
      const aspect = state.width / state.height;
      const fit = Math.max(aspect < 1 ? Math.pow(1 / aspect, 0.95) : 1, state.zoneFit || 1);
      state.camDist = state.distance * fit;
      view = mat4Multiply(translation(0, 0, -state.camDist), view);
      container.classList.toggle("ng-narrow", state.width / state.dpr < 560);
      state.view = view;

      gl.viewport(0, 0, state.width, state.height);
      gl.clearColor(state.theme.bg[0], state.theme.bg[1], state.theme.bg[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      // Étoiles.
      gl.useProgram(pointProg.p);
      setCommon(pointProg);
      gl.uniform1f(pointProg.uniforms.uPx, state.height * 0.0021);
      gl.uniform1f(pointProg.uniforms.uDim, 1);
      gl.uniform1f(pointProg.uniforms.uTwinkle, 1);
      gl.uniform1f(pointProg.uniforms.uDrift, 1);
      gl.uniform1f(pointProg.uniforms.uShellR, state.settings.sphere ? state.sphereRadius || 0 : 0);
      gl.uniform1f(pointProg.uniforms.uPulse, 0);
      gl.uniform1f(pointProg.uniforms.uFlat, 0);
      bindAttribs(pointProg, POINT_LAYOUT, starBuf, starHiBuf);
      gl.drawArrays(gl.POINTS, 0, state.starCount);
      disableAll(pointProg);

      // Filaments.
      gl.useProgram(lineProg.p);
      setCommon(lineProg);
      gl.uniform1f(lineProg.uniforms.uDim, state.dim);
      gl.uniform1f(lineProg.uniforms.uWave, state.settings.wave * 2);
      bindAttribs(lineProg, LINE_LAYOUT, lineBuf, lineHiBuf);
      gl.drawArrays(gl.LINES, 0, state.lineCount);
      disableAll(lineProg);

      // Nœuds.
      gl.useProgram(pointProg.p);
      setCommon(pointProg);
      gl.uniform1f(pointProg.uniforms.uPx, state.height * 0.0012);
      gl.uniform1f(pointProg.uniforms.uDim, state.dim);
      gl.uniform1f(pointProg.uniforms.uTwinkle, 0);
      gl.uniform1f(pointProg.uniforms.uDrift, 0);
      gl.uniform1f(pointProg.uniforms.uShellR, 0);
      gl.uniform1f(pointProg.uniforms.uPulse, 0.04);
      bindAttribs(pointProg, POINT_LAYOUT, nodeBuf, nodeHiBuf);
      gl.drawArrays(gl.POINTS, 0, state.nodeCount);
      disableAll(pointProg);

      placeLabels();
    }

    function placeLabels() {
      const m = mat4Multiply(state.proj, state.view);
      if (!state.anchors || state.anchors.length !== state.layout.positions.length) computeAnchors();
      const P = state.anchors;
      const cssW = state.width / state.dpr;
      const cssH = state.height / state.dpr;
      // Profondeur de référence par gerbe : celle du numéro de son dossier de premier niveau. Tous
      // les noms d'une gerbe grossissent ensemble, la hiérarchie des tailles reste donc intacte.
      const nodes = state.graph.nodes;
      const fit = state.camDist && state.distance ? state.camDist / state.distance : 1;
      const groupDepth = new Map();
      for (let k = 0; k < nodes.length; k++) {
        const n = nodes[k];
        if (n.kind !== "folder" || n.parent !== 0) continue;
        const ca = transform(m, P[k * 3], P[k * 3 + 1], P[k * 3 + 2] * (1 - state.flat));
        if (ca[3] > 0.05) groupDepth.set(n.group, ca[3]);
      }
      const items = [];
      for (let i = 0; i < labelEls.length; i++) {
        const el = labelEls[i];
        if (!labelVisible(i)) {
          if (el.style.display !== "none") el.style.display = "none";
          continue;
        }
        const c = transform(m, P[i * 3], P[i * 3 + 1], P[i * 3 + 2] * (1 - state.flat));
        if (c[3] <= 0.05) {
          el.style.display = "none";
          continue;
        }
        const x = ((c[0] / c[3]) * 0.5 + 0.5) * cssW;
        const y = (1 - ((c[1] / c[3]) * 0.5 + 0.5)) * cssH;
        // Affichage laissé à la feuille de style (bloc pour les notes, colonne pour les numéros).
        if (el.style.display) el.style.display = "";
        // Toutes les étiquettes suivent la profondeur comme les numéros des dossiers : elles
        // grossissent en zoomant et rapetissent au loin (taille de base à la vue de départ).
        let px;
        const isNum = el.classList.contains("ng-num");
        if (isNum) {
          // Environ 32 px à la vue de départ, 48 px au maximum ; le titre et l'espace en sont des proportions fixes.
          px = Math.min(NUM_MAX_PX, Math.max(NUM_MIN_PX, (NUM_BASE_PX * NUM_REF_DEPTH) / c[3]));
        } else {
          const n = state.graph.nodes[i];
          const base = labelBasePx(labelLevel(n), n.kind === "folder") * LABEL_SIZE_RATIO;
          const depth = groupDepth.get(n.group) || c[3];
          px = Math.max(LABEL_MIN_PX, Math.min(base * (NUM_MAX_PX / NUM_BASE_PX), (base * NUM_REF_DEPTH) / depth));
        }
        const size = `${px.toFixed(1)}px`;
        if (el.style.fontSize !== size) el.style.fontSize = size;
        el.classList.toggle("ng-selected", i === state.selected);
        // Plus d'apparition selon le zoom : un nom retenu par labelVisible est toujours affiché.
        // En cas de chevauchement, il est repoussé, jamais effacé (voir arrangeLabels).
        if (el.style.opacity) el.style.opacity = "";
        items.push({ i, x, y, px, isNum, rank: labelRank(i) });
      }
      arrangeLabels(items, cssW, cssH);
    }

    // Importance d'un nom pour le placement : survol, puis sélection, puis dossiers de premier
    // niveau, puis dossiers (les moins profonds d'abord), puis notes et fichiers les plus reliés.
    function labelRank(i) {
      if (i === state.hover) return 4e6;
      if (i === state.selected) return 3e6;
      const n = state.graph.nodes[i];
      if (n.kind === "folder" && n.parent === 0) return 2e6;
      const nb = state.neighbors && state.neighbors[i] ? state.neighbors[i].size : 0;
      return (n.kind === "folder" ? 1e6 - labelLevel(n) * 1e4 : 0) + Math.min(nb, 9999);
    }

    // Noms qui se repoussent comme des balles, sans jamais disparaître (9 décembre 2026).
    // Chaque nom a une place de repos (à droite, sous son point) et y revient par un léger ressort.
    // À chaque image, plusieurs passes écartent les noms qui se touchent, jusqu'à LABEL_GAP_PX
    // entre eux, surtout vers le haut et le bas (un nom est plus large que haut). Le plus important
    // bouge le moins : numéros des grandes catégories fixes, survol et sélection presque fixes,
    // dossiers un peu, notes le plus. Le déplacement par image est limité (glissement doux),
    // l'éloignement au point est plafonné, et le nom d'un point visible reste dans la vue.
    // La classe « ng-off » (nom effacé) n'est plus jamais posée.
    function arrangeLabels(items, cssW, cssH) {
      const gap = LABEL_GAP_PX;
      const boxes = [];
      for (const it of items) {
        const el = labelEls[it.i];
        if (el.classList.contains("ng-off")) el.classList.remove("ng-off");
        if (it.isNum) {
          // Numéro de premier niveau : centré sur son point (CSS), jamais déplacé ni masqué.
          const w = labelEm(it.i) * it.px;
          const h = (1 + 0.2 + NUM_TITLE_EM * LABEL_LINE_EM) * it.px;
          el.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px)`;
          boxes.push({ it, x: it.x - w / 2, y: it.y - h / 2, w, h, wt: 0, num: true });
          continue;
        }
        const n = state.graph.nodes[it.i];
        const full = it.i === state.hover || it.i === state.selected;
        el.classList.toggle("ng-full", full);
        const em = full ? labelEm(it.i) : Math.min(LABEL_MAX_EM, labelEm(it.i));
        const w = em * it.px;
        const h = LABEL_LINE_EM * it.px;
        const o = LABEL_OFFSET_EM * it.px;
        const rx = it.x + o;
        const ry = it.y + o - h * 0.35;
        // Décalage gardé d'une image à l'autre, en em pour suivre le zoom.
        const prev = labelOff[it.i];
        const ox = prev ? prev[0] * it.px : 0;
        const oy = prev ? prev[1] * it.px : 0;
        const wt = full ? 0.08 : n.kind === "folder" ? 0.45 : 1;
        boxes.push({ it, rx, ry, ox, oy, x: rx + ox * (1 - LABEL_SPRING), y: ry + oy * (1 - LABEL_SPRING), w, h, wt, num: false });
      }
      // Répulsion : balayage trié en x, seules les paires proches sont comparées.
      for (let pass = 0; pass < LABEL_ITERS; pass++) {
        const order = boxes.slice().sort((a, b) => a.x - b.x);
        let moved = false;
        for (let p = 0; p < order.length; p++) {
          const A = order[p];
          for (let q = p + 1; q < order.length; q++) {
            const B = order[q];
            if (B.x > A.x + A.w + gap) break;
            const sum = A.wt + B.wt;
            if (!sum) continue;
            const ovx = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x) + gap;
            const ovy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y) + gap;
            if (ovx <= 0 || ovy <= 0) continue;
            moved = true;
            const ka = A.wt / sum;
            const kb = B.wt / sum;
            // Vertical de préférence : moins de chemin, et les noms restent lisibles en colonne.
            if (ovy <= ovx * 2) {
              const ac = A.y + A.h / 2;
              const bc = B.y + B.h / 2;
              const dir = bc > ac || (bc === ac && A.it.i < B.it.i) ? 1 : -1;
              const d = ovy * LABEL_PUSH;
              A.y -= dir * d * ka;
              B.y += dir * d * kb;
            } else {
              const ac = A.x + A.w / 2;
              const bc = B.x + B.w / 2;
              const dir = bc > ac || (bc === ac && A.it.i < B.it.i) ? 1 : -1;
              const d = ovx * LABEL_PUSH;
              A.x -= dir * d * ka;
              B.x += dir * d * kb;
            }
          }
        }
        if (!moved) break;
      }
      for (const b of boxes) {
        if (b.num) continue;
        const it = b.it;
        let nx = b.x - b.rx;
        let ny = b.y - b.ry;
        // Glissement doux : pas limité par image.
        const step = Math.max(LABEL_STEP_MIN_PX, LABEL_STEP_EM * it.px);
        const sx = nx - b.ox;
        const sy = ny - b.oy;
        const sl = Math.hypot(sx, sy);
        if (sl > step) {
          nx = b.ox + (sx * step) / sl;
          ny = b.oy + (sy * step) / sl;
        }
        // Jamais trop loin de son point.
        const maxD = LABEL_MAX_DRIFT * b.h;
        const dl = Math.hypot(nx, ny);
        if (dl > maxD) {
          nx *= maxD / dl;
          ny *= maxD / dl;
        }
        // Point visible : son nom reste dans la vue.
        if (it.x >= 0 && it.x <= cssW && it.y >= 0 && it.y <= cssH) {
          const x0 = b.rx + nx;
          const y0 = b.ry + ny;
          if (b.w < cssW - 8) nx += Math.min(0, cssW - 4 - (x0 + b.w)) + Math.max(0, 4 - x0);
          if (b.h < cssH - 8) ny += Math.min(0, cssH - 4 - (y0 + b.h)) + Math.max(0, 4 - y0);
        }
        labelOff[it.i] = [nx / it.px, ny / it.px];
        labelEls[it.i].style.transform = `translate(${(b.rx + nx).toFixed(1)}px, ${(b.ry + ny).toFixed(1)}px)`;
      }
    }

    setGraph(graph);
    state.raf = win.requestAnimationFrame(frame);

    return {
      setGraph,
      select,
      selectPath,
      focusGroup,
      focusFolder,
      resetView,
      // Vrai si la vue s'écarte de la vue par défaut (focus dossier ou sélection en cours).
      hasFocus: () => !!state.focusSet || state.selected >= 0,
      getFocusGroup: () => state.focusGroup,
      getFocusKey: () => state.focusKey,
      toggleFlat,
      toggleMotion,
      toggleSettings,
      setArchives,
      isFlat: () => !!state.flatGoal,
      isMoving: () => !!state.motionGoal,
      isSettingsOpen: () => !!state.panelOpen,
      getSettings() {
        return Object.assign({}, state.settings);
      },
      setSettings(next) {
        applySettings(next, true);
        if (state.panelEl) {
          const fresh = buildPanel();
          state.panelEl.replaceWith(fresh);
          state.panelEl = fresh;
        }
      },
      setDimensions(d) {
        state.flatGoal = d === "2d" ? 1 : 0;
        renderHud();
      },
      destroy() {
        state.running = false;
        win.cancelAnimationFrame(state.raf);
        canvas.removeEventListener("wheel", onWheel);
        container.textContent = "";
        const lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      },
      _state: state
    };
  }

  const CSS = `
.ng-root { position: relative; overflow: hidden; background: var(--background-primary, #1e1e1e); color: var(--text-normal, #dadada); font-family: var(--font-interface, -apple-system, "Inter", system-ui, sans-serif); }
.ng-root.ng-dark { --text-normal: #dadada; --text-muted: #a3a3a3; --text-faint: #6f6f6f; --background-secondary: #242424; --background-modifier-border: #363636; --background-modifier-form-field: #2a2a2a; --interactive-normal: #363636; --interactive-hover: #3f3f3f; --background-primary: var(--ng-bg, #1e1e1e); color: #dadada; }
.ng-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; cursor: grab; }
.ng-labels { position: absolute; inset: 0; pointer-events: none; }
.ng-label { position: absolute; left: 0; top: 0; pointer-events: auto; cursor: pointer; white-space: nowrap; font-size: 11px; line-height: 1.2; color: var(--text-muted, #a3a3a3); margin: 0.8em 0 0 0.8em; text-shadow: 0 0 4px var(--background-primary, #1e1e1e), 0 0 2px var(--background-primary, #1e1e1e); }
.ng-label.ng-k-root, .ng-label.ng-k-folder { font-weight: 400; color: var(--text-muted, #a3a3a3); }
.ng-label.ng-num { display: flex; flex-direction: column; align-items: flex-start; gap: 0.2em; font-size: 32px; margin: 0; translate: -50% -50%; line-height: 1; text-shadow: 0 0 14px rgba(0, 0, 0, 0.55); }
.ng-num-digits { font-family: -apple-system, "Helvetica Neue", var(--font-interface, sans-serif); font-size: 1em; font-weight: 400; letter-spacing: -0.02em; color: #ffffff; }
.ng-num-title { font-family: var(--font-interface, -apple-system, "Inter", system-ui, sans-serif); font-size: 0.5em; font-weight: 400; letter-spacing: 0; color: var(--text-muted, #a3a3a3); }
.ng-label.ng-num.ng-selected { font-weight: 400; color: #ffffff; }
.ng-label.ng-selected { color: var(--text-normal, #dadada); }
.ng-label { transition: opacity 0.22s ease; }
.ng-label:not(.ng-num) { max-width: 18em; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 0 3px var(--background-primary, #1e1e1e), 0 0 6px var(--background-primary, #1e1e1e), 0 0 10px var(--background-primary, #1e1e1e); }
.ng-label.ng-full { max-width: none; z-index: 2; color: var(--text-normal, #dadada); }
.ng-label.ng-off { opacity: 0 !important; pointer-events: none; }
.ng-hud { position: absolute; inset: 0; pointer-events: none; }
.ng-hud > * { pointer-events: auto; }
.ng-head { position: absolute; left: 20px; top: 16px; }
.ng-title { font-weight: 600; font-size: 18px; color: var(--text-normal, #dadada); }
.ng-sub { font-size: 12px; color: var(--text-faint, #666); margin-top: 3px; }
.ng-legend { position: absolute; left: 20px; bottom: 18px; font-size: 12px; color: var(--text-muted, #a3a3a3); }
.ng-bar { display: flex; width: 180px; height: 8px; margin-bottom: 9px; }
.ng-bar span { flex: 1; min-width: 0; }
.ng-legend-title { font-size: 26px; font-weight: 700; letter-spacing: -0.01em; color: var(--text-normal, #f2f2f2); margin: 0 0 6px; }
.ng-legend-dot { font-weight: 800; }
.ng-legend-row { display: flex; align-items: center; gap: 8px; margin: 0 -6px; padding: 4px 6px; border-radius: 6px; cursor: pointer; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; touch-action: manipulation; transition: opacity .2s, color .2s, background .2s; }
.ng-legend-row:hover { color: var(--text-normal, #dadada); }
.ng-legend.ng-focusing .ng-legend-row { opacity: 0.45; }
.ng-legend.ng-focusing .ng-legend-row.ng-on { opacity: 1; color: var(--text-normal, #dadada); font-weight: 600; background: var(--background-modifier-hover, rgba(255,255,255,0.07)); }
.ng-legend-row i { width: 7px; height: 7px; border-radius: 50%; display: inline-block; }
.ng-controls { position: absolute; right: 16px; top: 14px; display: flex; gap: 6px; }
.ng-controls button, .ng-card button { font: inherit; font-size: 12px; color: var(--text-normal, #dadada); background: var(--interactive-normal, #363636); border: 1px solid var(--background-modifier-border, #363636); border-radius: var(--button-radius, 6px); padding: 5px 11px; cursor: pointer; box-shadow: none; }
.ng-controls button:hover, .ng-card button:hover { background: var(--interactive-hover, #3f3f3f); }
.is-mobile .ng-root .ng-controls, .ng-root.ng-mobile .ng-controls { display: none; }
.is-mobile .ng-root .ng-legend, .ng-root.ng-mobile .ng-legend { bottom: 96px; }
/* Mobile : légende resserrée (jauge, titre et lignes plus serrés) pour libérer de la place au graphe. */
.is-mobile .ng-root .ng-bar, .ng-root.ng-mobile .ng-bar { height: 6px; margin-bottom: 6px; }
.is-mobile .ng-root .ng-legend-title, .ng-root.ng-mobile .ng-legend-title { font-size: 20px; margin: 0 0 2px; }
.is-mobile .ng-root .ng-legend-row, .ng-root.ng-mobile .ng-legend-row { min-height: 24px; padding: 0 6px; gap: 7px; }
.is-mobile .ng-root .ng-card, .ng-root.ng-mobile .ng-card { bottom: 96px; }
.ng-dimswitch { position: absolute; right: 16px; top: 16px; display: none; padding: 3px; gap: 2px; border-radius: 999px; background: var(--background-secondary, #242424); border: 1px solid var(--background-modifier-border, #363636); }
.ng-dimswitch button { font: inherit; font-size: 13px; font-weight: 600; color: var(--text-muted, #a3a3a3); background: none; border: 0; border-radius: 999px; padding: 5px 12px; box-shadow: none; cursor: pointer; }
.ng-dimswitch button.ng-on { color: var(--text-normal, #dadada); background: var(--interactive-normal, #363636); }
.is-mobile .ng-root .ng-dimswitch, .ng-root.ng-mobile .ng-dimswitch { display: flex; }
.is-mobile .ng-root .ng-head, .ng-root.ng-mobile .ng-head { right: 120px; }
.ng-narrow .ng-controls { top: 66px; left: 20px; right: 12px; flex-wrap: wrap; }
.ng-archives span { white-space: pre; }
.ng-narrow .ng-archives .ng-archives-verb { display: none; }
.ng-narrow .ng-archives span:last-child { display: inline-block; }
.ng-narrow .ng-archives span:last-child::first-letter { text-transform: uppercase; }
.ng-controls button.ng-archives.ng-on { border-color: var(--text-muted, #a3a3a3); }
.ng-narrow .ng-card { left: 16px; right: 16px; max-width: none; }
.ng-folder-title { position: absolute; right: 20px; top: 54px; max-width: 45%; display: flex; justify-content: flex-end; }
.ng-narrow .ng-folder-title { top: 104px; }
.is-mobile .ng-root .ng-folder-title, .ng-root.ng-mobile .ng-folder-title { top: 62px; }
.ng-root .ng-folder-title .ng-folder-title-text { display: flex; flex-direction: column; align-items: flex-end; max-width: 100%; height: auto; margin: 0; padding: 2px 0; font: inherit; font-size: 26px; font-weight: 700; letter-spacing: -0.01em; line-height: 1.15; color: var(--text-normal, #f2f2f2); background: none; border: 0; box-shadow: none; cursor: pointer; text-align: right; text-shadow: 0 0 8px var(--background-primary, #1e1e1e); transform-origin: top left; transition: transform .45s cubic-bezier(.2,.8,.2,1), opacity .45s ease; }
.ng-root .ng-folder-title .ng-folder-title-name { display: block; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ng-root .ng-folder-title .ng-folder-title-num { display: block; font-family: -apple-system, "Helvetica Neue", var(--font-interface, sans-serif); font-size: 44px; font-weight: 400; letter-spacing: -0.02em; line-height: 1; color: #ffffff; margin-bottom: 2px; }
.is-mobile .ng-root .ng-folder-title .ng-folder-title-text, .ng-root.ng-mobile .ng-folder-title .ng-folder-title-text { font-size: 20px; }
.is-mobile .ng-root .ng-folder-title .ng-folder-title-num, .ng-root.ng-mobile .ng-folder-title .ng-folder-title-num { font-size: 34px; }
.ng-root .ng-folder-title .ng-folder-title-text:hover { background: none; color: #ffffff; }
.ng-root .ng-folder-title .ng-folder-title-text.ng-out { position: absolute; right: 0; top: 0; opacity: 0; transform: translateY(-6px); pointer-events: none; transition: transform .25s ease, opacity .25s ease; }
.ng-root .ng-folder-title .ng-folder-title-text.ng-enter { animation: ng-title-in .35s ease-out; }
@keyframes ng-title-in { from { opacity: 0; transform: translateX(12px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .ng-root .ng-folder-title .ng-folder-title-text { transition: none; animation: none; } }
.ng-card { position: absolute; right: 16px; bottom: 16px; max-width: 260px; padding: 12px 14px; border-radius: 10px; background: var(--background-secondary, #262626); border: 1px solid var(--background-modifier-border, #363636); opacity: 0; transform: translateY(6px); transition: opacity .2s, transform .2s; pointer-events: none; }
.ng-card.ng-show { opacity: 1; transform: none; pointer-events: auto; }
.ng-card-title { font-size: 14px; font-weight: 600; margin-bottom: 4px; color: var(--text-normal, #dadada); }
.ng-card-path { font-size: 11px; color: var(--text-muted, #a3a3a3); margin-bottom: 2px; word-break: break-all; }
.ng-card button { margin-top: 10px; }
.ng-panel { position: absolute; right: 16px; top: 54px; width: 340px; max-height: calc(100% - 66px); display: flex; flex-direction: column; border-radius: 10px; background: var(--background-secondary, #242424); border: 1px solid var(--background-modifier-border, #363636); box-shadow: 0 8px 30px rgba(0,0,0,0.35); opacity: 0; visibility: hidden; transform: translateY(-6px); transition: opacity .18s, transform .18s, visibility 0s linear .18s; pointer-events: none; z-index: 5; }
.ng-panel.ng-show { opacity: 1; visibility: visible; transform: none; pointer-events: auto; transition: opacity .18s, transform .18s, visibility 0s; }
.ng-panel-head { flex: none; display: flex; align-items: center; justify-content: space-between; min-height: 40px; padding: 0 4px 0 14px; border-bottom: 1px solid var(--background-modifier-border, #363636); }
.ng-root .ng-panel-title { margin: 0; font-size: 14px; font-weight: 600; line-height: 1; color: var(--text-normal, #dadada); }
.ng-root .ng-panel-close { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; font: inherit; font-size: 20px; line-height: 1; color: var(--text-normal, #dadada); background: none; border: 0; border-radius: 6px; cursor: pointer; box-shadow: none; }
.ng-root .ng-panel-close span { display: block; line-height: 1; transform: translateY(-1px); }
.ng-root .ng-panel-close:hover { background: var(--interactive-hover, #3f3f3f); }
.ng-panel-body { overflow-y: auto; padding: 2px 14px 12px; overscroll-behavior: contain; }
.ng-panel-group { margin: 0; padding: 0; border: 0; }
.ng-root .ng-panel-section { margin: 10px 0 2px; font-size: 11px; font-weight: 600; line-height: 16px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted, #a3a3a3); }
/* Une ligne par réglage : libellé | contrôle | valeur, tous centrés verticalement. */
.ng-row { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(80px, 1fr) 40px; align-items: center; column-gap: 10px; min-height: 30px; font-size: 13px; line-height: 16px; color: var(--text-normal, #dadada); }
.ng-row-name { cursor: pointer; overflow-wrap: anywhere; }
.ng-row-value { justify-self: end; font-size: 12px; line-height: 16px; color: var(--text-muted, #a3a3a3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ng-row-select select { grid-column: 2 / 4; justify-self: stretch; }
.ng-row-slider input { grid-column: 2; grid-row: 1; }
.ng-row-slider .ng-row-value { grid-column: 3; grid-row: 1; }
.ng-row-name { grid-column: 1; grid-row: 1; }
.ng-row-toggle input { grid-column: 3; justify-self: end; }
.ng-row-reveal { grid-template-rows: auto auto; row-gap: 2px; padding-top: 4px; }
.ng-row-reveal .ng-row-name { grid-column: 1 / -1; cursor: default; }
.ng-reveal { grid-column: 1 / -1; }
.ng-reveal-chart { display: block; width: 100%; height: 132px; overflow: visible; touch-action: none; }
.ng-reveal-grid { stroke: #3a3a3a; stroke-width: 1; }
.ng-reveal-ref { stroke: #7a7a7a; stroke-width: 1; stroke-dasharray: 3 3; }
.ng-reveal-axis { font-size: 9.5px; fill: var(--text-muted, #a3a3a3); font-variant-numeric: tabular-nums; }
.ng-reveal-line { stroke: var(--interactive-accent, #8a5cf5); stroke-width: 2; stroke-linejoin: round; }
.ng-reveal-hit { fill: transparent; }
.ng-reveal-dot { fill: #ffffff; stroke: none; filter: drop-shadow(0 1px 2px rgba(0,0,0,0.5)); }
.ng-reveal-value { font-size: 10px; font-weight: 600; fill: var(--text-normal, #dadada); font-variant-numeric: tabular-nums; pointer-events: none; }
.ng-reveal-point { cursor: ns-resize; outline: none; }
.ng-reveal-point.ng-dragging .ng-reveal-dot { r: 7px; }
/* Focus clavier seulement : anneau blanc discret autour du point (aucun contour au clic ou au toucher). */
.ng-reveal-point:focus-visible .ng-reveal-hit { stroke: rgba(255,255,255,0.7); stroke-width: 1.5; r: 10px; }
/* Explication réservée aux lecteurs d'écran (description du graphique), invisible à l'écran. */
.ng-reveal-help { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.ng-panel.ng-tighter .ng-reveal-help { display: none; }
.ng-panel.ng-tightest .ng-reveal-chart { height: 116px; }
/* Dernier niveau : les titres de section ne sont plus affichés (toujours lus par les lecteurs d'écran). */
.ng-root .ng-panel.ng-tightest .ng-panel-section { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.ng-panel.ng-tightest .ng-panel-group + .ng-panel-group { border-top: 1px solid #3a3a3a; margin-top: 3px; padding-top: 3px; }
/* Curseur : la piste occupe toute la hauteur de la poignée, la ligne est dessinée au milieu en
   arrière-plan ; la poignée n'a donc aucun décalage à compenser et reste centrée sur la ligne. */
.ng-root .ng-panel input[type=range] { -webkit-appearance: none; appearance: none; display: block; align-self: center; width: 100%; height: 30px; margin: 0; padding: 0; background: transparent; border: 0; border-radius: 0; box-shadow: none; cursor: pointer; --ng-track: #7a7a7a; --ng-accent: var(--interactive-accent, #8a5cf5); --ng-thumb: 16px; }
.ng-root .ng-panel input[type=range]::-webkit-slider-runnable-track { height: var(--ng-thumb); margin: 0; border: 0; border-radius: 0; box-shadow: none; background: linear-gradient(var(--ng-accent), var(--ng-accent)) left center / var(--ng-fill, 0%) 4px no-repeat, linear-gradient(var(--ng-track), var(--ng-track)) left center / 100% 4px no-repeat; }
.ng-root .ng-panel input[type=range]::-moz-range-track { height: 4px; border-radius: 2px; border: 0; background: var(--ng-track); }
.ng-root .ng-panel input[type=range]::-moz-range-progress { height: 4px; border-radius: 2px; background: var(--ng-accent); }
.ng-root .ng-panel input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; box-sizing: border-box; position: static; top: auto; width: var(--ng-thumb); height: var(--ng-thumb); margin: 0; border-radius: 50%; background: #ffffff; border: 0; box-shadow: 0 1px 3px rgba(0,0,0,0.5); cursor: grab; transform: none; }
.ng-root .ng-panel input[type=range]::-moz-range-thumb { box-sizing: border-box; width: 16px; height: 16px; border-radius: 50%; background: #ffffff; border: 0; box-shadow: 0 1px 3px rgba(0,0,0,0.5); cursor: grab; }
.ng-root .ng-panel input[type=range]:active::-webkit-slider-thumb { cursor: grabbing; }
.ng-root .ng-panel select { height: 26px; min-height: 0; width: 100%; font: inherit; font-size: 13px; line-height: 1; color: var(--text-normal, #dadada); background-color: var(--background-modifier-form-field, #2a2a2a); border: 1px solid #7a7a7a; border-radius: 6px; padding: 0 8px; cursor: pointer; box-shadow: none; }
.ng-root .ng-panel input[type=checkbox] { width: 18px; height: 18px; margin: 0; accent-color: var(--interactive-accent, #8a5cf5); cursor: pointer; }
.ng-root .ng-panel-reset { display: block; margin-top: 12px; width: 100%; height: 32px; font: inherit; font-size: 13px; line-height: 1; color: var(--text-normal, #dadada); background: var(--interactive-normal, #363636); border: 1px solid #7a7a7a; border-radius: 6px; padding: 0 8px; cursor: pointer; box-shadow: none; }
.ng-root .ng-panel-reset:hover { background: var(--interactive-hover, #3f3f3f); }
.ng-root .ng-panel :focus { outline: none; }
.ng-root .ng-panel :focus-visible, .ng-root .ng-controls button:focus-visible, .ng-root .ng-dimswitch button:focus-visible, .ng-root .ng-card button:focus-visible, .ng-root .ng-legend-row:focus-visible { outline: 2px solid var(--interactive-accent, #8a5cf5); outline-offset: 2px; box-shadow: 0 0 0 4px rgba(0,0,0,0.6); }
.ng-root .ng-panel input[type=range]:focus-visible { outline: none; box-shadow: none; }
.ng-root .ng-panel input[type=range]:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 2px var(--background-secondary, #242424), 0 0 0 3.5px rgba(255,255,255,0.7); }
/* Peu de hauteur : lignes resserrées (appliqué quand le panneau déborderait). */
.ng-panel.ng-tight .ng-row { min-height: 26px; }
.ng-panel.ng-tight .ng-root .ng-panel-section, .ng-root .ng-panel.ng-tight .ng-panel-section { margin-top: 6px; }
.ng-root .ng-panel.ng-tight input[type=range] { height: 26px; }
.ng-root .ng-panel.ng-tight select { height: 24px; }
.ng-root .ng-panel.ng-tight .ng-panel-reset { margin-top: 8px; height: 28px; }
.ng-panel.ng-tighter .ng-row { min-height: 22px; font-size: 12px; }
.ng-root .ng-panel.ng-tighter .ng-panel-section { margin: 4px 0 0; font-size: 10px; line-height: 14px; }
.ng-root .ng-panel.ng-tighter input[type=range] { height: 22px; --ng-thumb: 14px; }
.ng-root .ng-panel.ng-tighter select { height: 22px; font-size: 12px; }
.ng-root .ng-panel.ng-tighter input[type=checkbox] { width: 16px; height: 16px; }
.ng-root .ng-panel.ng-tighter .ng-panel-reset { margin-top: 6px; height: 26px; }
/* Toucher (iPhone) : lignes de 40 px, poignée de 24 px, cibles élargies. */
@media (pointer: coarse) {
  .ng-root .ng-panel-close { width: 40px; height: 40px; }
  .ng-row { min-height: 40px; font-size: 14px; }
  .ng-root .ng-panel input[type=range] { height: 40px; --ng-thumb: 24px; }
  .ng-root .ng-panel select { height: 34px; font-size: 14px; }
  .ng-root .ng-panel input[type=checkbox] { width: 24px; height: 24px; }
  .ng-root .ng-panel-reset { height: 40px; font-size: 14px; }
  .ng-panel.ng-tight .ng-row { min-height: 36px; }
  .ng-root .ng-panel.ng-tight input[type=range] { height: 36px; }
  .ng-root .ng-panel.ng-tight select { height: 32px; }
  .ng-root .ng-panel.ng-tight .ng-panel-reset { height: 36px; }
  .ng-panel.ng-tighter .ng-row { min-height: 30px; font-size: 13px; }
  .ng-root .ng-panel.ng-tighter input[type=range] { height: 30px; --ng-thumb: 22px; }
  .ng-root .ng-panel.ng-tighter select { height: 28px; font-size: 13px; }
  .ng-root .ng-panel.ng-tighter .ng-panel-reset { height: 32px; }
  .ng-panel.ng-tightest .ng-row { min-height: 28px; }
  .ng-root .ng-panel.ng-tightest input[type=range] { height: 28px; --ng-thumb: 20px; }
  .ng-root .ng-panel.ng-tightest select { height: 26px; }
  .ng-legend-row { min-height: 32px; }
  .ng-reveal-hit { r: 20px; }
}
.ng-narrow .ng-panel { left: 12px; right: 12px; width: auto; top: 12px; bottom: auto; max-height: calc(100% - 24px); }
.is-mobile .ng-root .ng-panel, .ng-root.ng-mobile .ng-panel { top: 12px; bottom: auto; max-height: calc(100% - 108px); left: 12px; right: 12px; width: auto; }
@media (prefers-reduced-motion: reduce) {
  .ng-panel, .ng-panel.ng-show, .ng-card, .ng-legend-row { transition: none; }
}
`;

  return { revealDefault, revealValue, createNeuronGraph, buildGraphFromFiles, layoutGraph, groupColor, CSS, DEFAULT_SETTINGS, SETTINGS_SCHEMA, sanitizeSettings, _internals: { hashString, mulberry32, mat4Multiply, perspective, transform } };
});

  return self.NeuronGraph;
})();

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
