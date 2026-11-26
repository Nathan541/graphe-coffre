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
  // Teintes adoucies : lisibles sur le fond d'Obsidian, sans effet néon.
  const SPECTRUM = ["#d47a80", "#d69a6a", "#cdb96e", "#82b98f", "#6eaec4", "#7d93d0", "#a08acb", "#c483ad"];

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
    if (count <= SPECTRUM.length) {
      const step = count <= 1 ? 0 : (SPECTRUM.length - 1) / (count - 1);
      return hexToRgb(SPECTRUM[Math.round(index * step)]);
    }
    return hslToRgb((index / count) * 0.9, 0.45, 0.64);
  }
  // Variation autour de la teinte du groupe : des faisceaux multicolores, pas des aplats.
  function jitterColor(rgb, rnd, amount) {
    const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    return hslToRgb(h + (rnd() - 0.5) * amount, Math.min(1, s * (0.85 + rnd() * 0.3)), Math.min(0.75, Math.max(0.42, l + (rnd() - 0.5) * 0.18)));
  }

  // Couleur adoucie autour d'une teinte, avec une légère variation.
  function softColor(rgb, rnd) {
    const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    return hslToRgb(h + (rnd() - 0.5) * 0.05, Math.min(0.55, s * (0.9 + rnd() * 0.15)), Math.min(0.72, Math.max(0.55, l + (rnd() - 0.5) * 0.08)));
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
    text = text || (light ? [0.13, 0.13, 0.13] : [0.86, 0.86, 0.86]);
    const dust = light ? [0.35, 0.35, 0.4] : [0.78, 0.8, 0.86];
    return { bg, text, dust, light };
  }

  // ---------------------------------------------------------------------------
  // Données : fichiers du coffre → nœuds (racine, dossiers, notes, fichiers) et liens
  // ---------------------------------------------------------------------------
  // files : [{ path, links: [path], kind?: "note" | "file" }]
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

  function layoutGraph(graph, seed) {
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
        const len = (depth[c] === 1 ? 1.5 : node.kind === "folder" ? 0.6 : 0.32 + rnd() * 0.3) * (0.85 + rnd() * 0.3);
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
          const f = (0.0016 * scale) / d2;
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
        const rest = e.kind === "tree" ? (depth[b] === 1 ? 1.5 : 0.4) : 1.0;
        const k = e.kind === "tree" ? 0.16 : 0.006;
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
    // Mise à l'échelle : 95 % des nœuds dans une sphère de rayon 1.
    const radii = [];
    for (let i = 0; i < N; i++) radii.push(Math.hypot(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
    radii.sort((a, b) => a - b);
    const r95 = radii[Math.floor(radii.length * 0.95)] || 1;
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
uniform float uFlat;
uniform float uDim;
uniform float uFadeNear;
uniform float uFadeFar;
varying vec4 vColor;
void main() {
  float env = mix(sin(3.14159 * aS), aS * aS * 1.3, aTail);
  vec3 wave = aW1 * sin(uTime * 1.7 + aS * 7.0 + aPhase) + aW2 * cos(uTime * 1.2 + aS * 5.0 + aPhase * 1.7);
  vec3 p = aPos + wave * env * uMotion;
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
varying vec4 vColor;
void main() {
  vec3 p = aPos + vec3(sin(uTime * 0.07 + aPhase), cos(uTime * 0.05 + aPhase * 1.3), sin(uTime * 0.06 + aPhase * 0.7)) * 0.05 * uDrift * uMotion;
  p.z *= (1.0 - uFlat);
  vec4 vp = uView * vec4(p, 1.0);
  gl_Position = uProj * vp;
  float pulse = 1.0 + uPulse * sin(uTime * 1.6 + aPhase) * uMotion;
  gl_PointSize = max(1.0, aSize * pulse * uPx / max(0.2, -vp.z));
  float fade = clamp((-vp.z - uFadeNear) / (uFadeFar - uFadeNear), 0.0, 1.0);
  float tw = mix(1.0, 0.65 + 0.35 * sin(uTime * 0.9 + aPhase * 3.0), uTwinkle);
  float a = aColor.a * mix(1.0, 0.35, fade) * mix(uDim, 1.0, aHi) * tw;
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
  function createNeuronGraph(container, graph, options) {
    const opts = Object.assign({ seed: 1, onOpen: null, title: "", subtitle: "", density: 1 }, options || {});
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
      theme: readTheme(container, opts),
      graph: null,
      layout: null,
      lineCount: 0,
      lineHiKeys: null,
      nodeCount: 0,
      starCount: 0,
      neighbors: null,
      selected: -1,
      hover: -1,
      yaw: 0.6,
      pitch: 0.32,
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
      const layout = layoutGraph(nextGraph, opts.seed);
      state.layout = layout;
      const rnd = mulberry32((opts.seed || 1) ^ 0x9e3779b9);
      const N = nextGraph.nodes.length;
      const G = nextGraph.groups.length;
      const P = layout.positions;
      const posOf = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
      const colors = nextGraph.nodes.map((n) => (n.kind === "root" ? state.theme.text : softColor(groupColor(n.group, G), rnd)));
      state.colors = colors;
      state.neighbors = Array.from({ length: N }, () => new Set());
      for (const e of nextGraph.edges) {
        state.neighbors[e.source].add(e.target);
        state.neighbors[e.target].add(e.source);
      }

      const lines = [];
      const hiKeys = [];
      // Arêtes : arbre (structure) et liens (connaissance, plus lumineux).
      nextGraph.edges.forEach((e, k) => {
        const isLink = e.kind === "link";
        const target = nextGraph.nodes[e.target];
        pushCurve(lines, hiKeys, posOf(e.source), posOf(e.target), {
          rnd,
          bend: isLink ? 0.28 : 0.18,
          sCurve: isLink ? 1.0 : 0.6,
          wiggle: isLink ? 0.035 : 0.045,
          segments: isLink ? 28 : 18,
          colorA: colors[e.source],
          colorB: colors[e.target],
          alpha: isLink ? 0.7 : target.kind === "folder" ? 0.5 : 0.34,
          tail: false,
          hiKey: k
        });
      });
      state.lineCount = lines.length / LINE_LAYOUT.stride;
      state.lineHiKeys = Int32Array.from(hiKeys);
      gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lines), gl.STATIC_DRAW);

      // Nœuds.
      const pts = [];
      nextGraph.nodes.forEach((n, i) => {
        const p = posOf(i);
        const c = colors[i];
        const size = n.kind === "root" ? 22 : n.kind === "folder" ? 13 + Math.sqrt(n.children) * 2 : n.kind === "note" ? 8 + Math.min(10, n.degree * 1.5) : 6;
        pts.push(p[0], p[1], p[2], c[0], c[1], c[2], n.kind === "file" ? 0.7 : 0.95, size, rnd() * 6.28);
      });
      state.nodeCount = nextGraph.nodes.length;
      gl.bindBuffer(gl.ARRAY_BUFFER, nodeBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.STATIC_DRAW);

      // Poussière d'espace : fine, plus dense près du graphe, quelques étoiles lointaines.
      const stars = [];
      const dustCount = 3400;
      const farCount = 500;
      const starCount = dustCount + farCount;
      const dustBase = state.theme.dust;
      for (let i = 0; i < starCount; i++) {
        const d = randomUnit(rnd);
        const far = i >= dustCount;
        const r = far ? 4 + rnd() * 5 : 0.15 + 3.3 * Math.pow(rnd(), 1.7);
        const tinted = rnd() < 0.18;
        const c = tinted ? softColor(groupColor(Math.floor(rnd() * Math.max(1, G)), G), rnd) : dustBase;
        const alpha = far ? 0.3 + rnd() * 0.4 : 0.22 + rnd() * 0.4;
        const size = far ? 1.3 + rnd() * 1.7 : 0.9 + rnd() * 1.7;
        stars.push(d[0] * r, d[1] * r * 0.85, d[2] * r, c[0], c[1], c[2], alpha, size, rnd() * 6.28);
      }
      state.starCount = starCount;
      gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(stars), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, starHiBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(starCount).fill(1), gl.STATIC_DRAW);

      state.selected = -1;
      updateHighlight();
      buildLabels();
      renderHud();
    }

    function updateHighlight() {
      const sel = state.selected;
      const N = state.nodeCount;
      const nodeHi = new Float32Array(N);
      const keep = new Set();
      if (sel < 0) nodeHi.fill(1);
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
        if (sel < 0) lineHi[i] = 1;
        else if (k < E) {
          const e = state.graph.edges[k];
          lineHi[i] = e.source === sel || e.target === sel ? 1 : 0;
        } else lineHi[i] = keep.has(k - E) ? 1 : 0;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, lineHiBuf);
      gl.bufferData(gl.ARRAY_BUFFER, lineHi, gl.DYNAMIC_DRAW);
      state.dimGoal = sel < 0 ? 1 : 0.1;
    }

    // --- Étiquettes ---
    let labelEls = [];
    function buildLabels() {
      labelsLayer.textContent = "";
      labelEls = state.graph.nodes.map((n, i) => {
        const el = doc.createElement("div");
        el.className = `ng-label ng-k-${n.kind}`;
        el.textContent = n.label;
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (state.selected === i && opts.onOpen && n.path && n.kind !== "folder") opts.onOpen(n);
          else select(i);
        });
        labelsLayer.appendChild(el);
        return el;
      });
    }
    function labelVisible(i) {
      const n = state.graph.nodes[i];
      if (state.selected >= 0) return i === state.selected || state.neighbors[state.selected].has(i);
      if (i === state.hover) return true;
      return n.kind === "root" || (n.kind === "folder" && n.parent === 0);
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
      g.groups.forEach((grp, i) => {
        const c = groupColor(i, g.groups.length);
        const seg = doc.createElement("span");
        seg.style.background = `rgb(${c.map((x) => Math.round(x * 255)).join(",")})`;
        bar.appendChild(seg);
      });
      legend.appendChild(bar);
      g.groups.forEach((grp, i) => {
        const c = groupColor(i, g.groups.length);
        const row = doc.createElement("div");
        row.className = "ng-legend-row";
        const dot = doc.createElement("i");
        dot.style.background = `rgb(${c.map((x) => Math.round(x * 255)).join(",")})`;
        const name = doc.createElement("span");
        name.textContent = grp.name;
        row.append(dot, name);
        legend.appendChild(row);
      });
      const controls = doc.createElement("div");
      controls.className = "ng-controls";
      const dimBtn = doc.createElement("button");
      const syncDim = () => {
        dimBtn.textContent = state.flatGoal ? "Passer en 3D" : "Passer en 2D";
      };
      syncDim();
      dimBtn.addEventListener("click", () => {
        state.flatGoal = state.flatGoal ? 0 : 1;
        syncDim();
        poke();
      });
      const motionBtn = doc.createElement("button");
      const syncMotion = () => {
        motionBtn.textContent = state.motionGoal ? "Figer" : "Animer";
      };
      syncMotion();
      motionBtn.addEventListener("click", () => {
        state.motionGoal = state.motionGoal ? 0 : 1;
        state.autoRotate = !!state.motionGoal;
        syncMotion();
      });
      controls.append(dimBtn, motionBtn);
      const card = doc.createElement("div");
      card.className = "ng-card";
      hud.append(head, legend, controls, card);
      state.card = card;
      renderCard();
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
    function select(i) {
      state.selected = i;
      if (i >= 0) {
        const P = state.layout.positions;
        state.targetGoal = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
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
        state.distance = Math.min(9, Math.max(0.6, pinch.distance * (pinch.d / Math.max(1, d))));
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
        if (i >= 0 && i === state.selected && opts.onOpen) {
          const n = state.graph.nodes[i];
          if (n.kind === "note" || n.kind === "file") opts.onOpen(n);
        } else select(i);
      }
      drag = null;
      poke();
    }
    function onWheel(ev) {
      ev.preventDefault();
      state.distance = Math.min(9, Math.max(0.6, state.distance * Math.exp(ev.deltaY * 0.0012)));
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
      const ease = 1 - Math.pow(0.001, dt);
      state.flat += (state.flatGoal - state.flat) * ease * 0.6;
      state.motion += (state.motionGoal - state.motion) * ease * 0.5;
      state.dim += (state.dimGoal - state.dim) * ease * 0.7;
      for (let k = 0; k < 3; k++) state.target[k] += (state.targetGoal[k] - state.target[k]) * ease * 0.5;
      const idle = state.time - state.lastInteraction > 2.5;
      if (state.flatGoal) {
        state.yaw += (Math.round(state.yaw / (Math.PI * 2)) * Math.PI * 2 - state.yaw) * ease * 0.5;
        state.pitch += (0 - state.pitch) * ease * 0.5;
      } else if (state.autoRotate && idle && !drag && !pinch) {
        state.yaw += dt * 0.09;
      }

      state.proj = perspective(0.8, state.width / state.height, 0.05, 40);
      let view = translation(-state.target[0], -state.target[1], -state.target[2] * (1 - state.flat));
      view = mat4Multiply(rotationY(state.yaw), view);
      view = mat4Multiply(rotationX(state.pitch), view);
      // Écran en hauteur (téléphone) : on recule la caméra pour que tout le graphe tienne en largeur.
      const aspect = state.width / state.height;
      const fit = aspect < 1 ? Math.pow(1 / aspect, 0.95) : 1;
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
      gl.uniform1f(pointProg.uniforms.uPulse, 0);
      gl.uniform1f(pointProg.uniforms.uFlat, 0);
      bindAttribs(pointProg, POINT_LAYOUT, starBuf, starHiBuf);
      gl.drawArrays(gl.POINTS, 0, state.starCount);
      disableAll(pointProg);

      // Filaments.
      gl.useProgram(lineProg.p);
      setCommon(lineProg);
      gl.uniform1f(lineProg.uniforms.uDim, state.dim);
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
      gl.uniform1f(pointProg.uniforms.uPulse, 0.04);
      bindAttribs(pointProg, POINT_LAYOUT, nodeBuf, nodeHiBuf);
      gl.drawArrays(gl.POINTS, 0, state.nodeCount);
      disableAll(pointProg);

      placeLabels();
    }

    function placeLabels() {
      const m = mat4Multiply(state.proj, state.view);
      const P = state.layout.positions;
      const cssW = state.width / state.dpr;
      const cssH = state.height / state.dpr;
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
        el.style.display = "block";
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        el.classList.toggle("ng-selected", i === state.selected);
      }
    }

    setGraph(graph);
    state.raf = win.requestAnimationFrame(frame);

    return {
      setGraph,
      select,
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
.ng-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; cursor: grab; }
.ng-labels { position: absolute; inset: 0; pointer-events: none; }
.ng-label { position: absolute; left: 0; top: 0; pointer-events: auto; cursor: pointer; white-space: nowrap; font-size: 11px; color: var(--text-muted, #a3a3a3); margin: 9px 0 0 9px; text-shadow: 0 0 4px var(--background-primary, #1e1e1e), 0 0 2px var(--background-primary, #1e1e1e); }
.ng-label.ng-k-root, .ng-label.ng-k-folder { font-size: 11px; font-weight: 600; color: var(--text-normal, #dadada); }
.ng-label.ng-selected { color: var(--text-normal, #dadada); font-size: 13px; font-weight: 600; }
.ng-hud { position: absolute; inset: 0; pointer-events: none; }
.ng-hud > * { pointer-events: auto; }
.ng-head { position: absolute; left: 20px; top: 16px; }
.ng-title { font-weight: 600; font-size: 18px; color: var(--text-normal, #dadada); }
.ng-sub { font-size: 12px; color: var(--text-faint, #666); margin-top: 3px; }
.ng-legend { position: absolute; left: 20px; bottom: 18px; font-size: 12px; color: var(--text-muted, #a3a3a3); }
.ng-bar { display: flex; width: 140px; height: 2px; margin-bottom: 10px; border-radius: 2px; overflow: hidden; opacity: 0.8; }
.ng-bar span { flex: 1; }
.ng-legend-row { display: flex; align-items: center; gap: 8px; margin: 4px 0; }
.ng-legend-row i { width: 7px; height: 7px; border-radius: 50%; display: inline-block; }
.ng-controls { position: absolute; right: 16px; top: 14px; display: flex; gap: 6px; }
.ng-controls button, .ng-card button { font: inherit; font-size: 12px; color: var(--text-normal, #dadada); background: var(--interactive-normal, #363636); border: 1px solid var(--background-modifier-border, #363636); border-radius: var(--button-radius, 6px); padding: 5px 11px; cursor: pointer; box-shadow: none; }
.ng-controls button:hover, .ng-card button:hover { background: var(--interactive-hover, #3f3f3f); }
.ng-narrow .ng-controls { top: 66px; left: 20px; right: auto; }
.ng-narrow .ng-card { left: 16px; right: 16px; max-width: none; }
.ng-card { position: absolute; right: 16px; bottom: 16px; max-width: 260px; padding: 12px 14px; border-radius: 10px; background: var(--background-secondary, #262626); border: 1px solid var(--background-modifier-border, #363636); opacity: 0; transform: translateY(6px); transition: opacity .2s, transform .2s; pointer-events: none; }
.ng-card.ng-show { opacity: 1; transform: none; pointer-events: auto; }
.ng-card-title { font-size: 14px; font-weight: 600; margin-bottom: 4px; color: var(--text-normal, #dadada); }
.ng-card-path { font-size: 11px; color: var(--text-muted, #a3a3a3); margin-bottom: 2px; word-break: break-all; }
.ng-card button { margin-top: 10px; }
`;

  return { createNeuronGraph, buildGraphFromFiles, layoutGraph, groupColor, CSS, _internals: { hashString, mulberry32, mat4Multiply, perspective, transform } };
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
      onOpen: (node) => this.plugin.openPath(node.path)
    });
  }
}

class GrapheCoffrePlugin extends obsidian.Plugin {
  async onload() {
    this.timer = null;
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
  }

  onunload() {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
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
