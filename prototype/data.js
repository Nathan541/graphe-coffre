// Données du prototype : le coffre de test réel et un coffre simulé plus grand.
(function () {
  // Coffre de test de Nathan, d'après « Index du coffre.md » du 25 novembre 2026.
  const real = [
    "00 Boîte de réception/2026-11-25.md",
    "00 Boîte de réception/Coucou test 2.md",
    "00 Boîte de réception/Document sans titre.md",
    "00 Boîte de réception/Google.md",
    "00 Boîte de réception/Sans titre 1.base",
    "00 Boîte de réception/Sans titre.base",
    "00 Boîte de réception/Sans titre.md",
    "00 Boîte de réception/Test de obsidienne.md",
    "00 Boîte de réception/coucou.md",
    "00 Boîte de réception/dossirer google/Document  sans titre.md",
    "00 Boîte de réception/dossirer google/dfgdfgfdgfdg.gdoc",
    "00 Boîte de réception/test coucou .md",
    "00 Boîte de réception/test doc.gdoc",
    "00 Boîte de réception/test sheet.gsheet",
    "1 Projets/Appli recettes/Appli recettes.md",
    "1 Projets/Refonte portfolio/Refonte portfolio.md",
    "2 Domaines/Administratif/Copie de Passeport.pdf",
    "3 Ressources/Copie de banniere évazion.png",
    "4 Archives/Site boulangerie/Site boulangerie.md",
    "Index du coffre.md"
  ].map((path) => ({ path, links: [] }));
  const link = (a, b) => real.find((f) => f.path === a).links.push(b);
  link("1 Projets/Appli recettes/Appli recettes.md", "1 Projets/Refonte portfolio/Refonte portfolio.md");
  link("1 Projets/Refonte portfolio/Refonte portfolio.md", "4 Archives/Site boulangerie/Site boulangerie.md");

  // Coffre simulé : même rangement (PARA), environ 250 notes et 300 liens.
  function simulated() {
    let seed = 7;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const files = [];
    const add = (path) => {
      files.push({ path, links: [] });
      return path;
    };
    const inbox = [];
    for (let i = 0; i < 22; i++) inbox.push(add(`00 Boîte de réception/Idée ${i + 1}.md`));
    const projects = ["Refonte portfolio", "Appli recettes", "Design system", "Site boulangerie v2", "Atelier UX", "Évazion", "Podcast design"];
    const domains = ["Administratif", "Santé", "Finances", "Carrière", "Maison", "Sport"];
    const resources = ["Typographie", "Psychologie cognitive", "Outils IA", "Accessibilité", "Couleur", "Recherche utilisateur", "Motion"];
    const archives = ["Site boulangerie", "Mémoire master", "Stage agence", "Hackathon 2025", "Ancien portfolio"];
    const folderNotes = (top, names, min, max) => {
      const out = [];
      for (const name of names) {
        const n = min + Math.floor(rnd() * (max - min + 1));
        const hub = add(`${top}/${name}/${name}.md`);
        out.push({ hub, notes: [] });
        for (let i = 0; i < n; i++) out[out.length - 1].notes.push(add(`${top}/${name}/${name} ${i + 1}.md`));
        if (rnd() < 0.5) add(`${top}/${name}/${name}.gdoc`);
        if (rnd() < 0.4) add(`${top}/${name}/visuel ${name}.png`);
      }
      return out;
    };
    const P = folderNotes("1 Projets", projects, 4, 12);
    const D = folderNotes("2 Domaines", domains, 3, 9);
    const R = folderNotes("3 Ressources", resources, 5, 14);
    const A = folderNotes("4 Archives", archives, 2, 7);
    const linkTo = (a, b) => {
      const f = files.find((x) => x.path === a);
      if (a !== b && !f.links.includes(b)) f.links.push(b);
    };
    // Chaque note pointe vers son hub, les projets s'appuient sur des ressources et des domaines.
    for (const group of [P, D, R, A]) for (const g of group) for (const n of g.notes) if (rnd() < 0.7) linkTo(n, g.hub);
    for (const p of P) {
      for (let k = 0; k < 4; k++) linkTo(p.hub, pick(R).hub);
      linkTo(p.hub, pick(D).hub);
      for (const n of p.notes) if (rnd() < 0.45) linkTo(n, pick(pick(R).notes));
    }
    for (const a of A) linkTo(a.hub, pick(P).hub);
    for (const i of inbox) if (rnd() < 0.5) linkTo(i, pick(pick([P, R])).hub);
    add("Accueil.md");
    for (const g of [...P, ...D]) linkTo("Accueil.md", g.hub);
    return files;
  }

  window.PROTO_DATA = {
    real: { title: "test plugin drive", files: real },
    simulated: { title: "Évazion (simulé)", files: simulated() }
  };
})();
