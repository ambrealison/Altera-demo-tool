// Print the two PDF deliverables, in English and French, for each combination of the presenter's
// decisions on the three anomalies (folder name: a or d per anomaly, ingredients, weight, protein):
//   public/downloads/<aaa>/HarbourMarket_Insights_Report_{EN,FR}.pdf   thirteen 16:9 pages
//
//     node scripts/build_documents.mjs
//
// Every figure is computed here from src/data/catalogue.json, the file the app reads, with the
// same rules as the workbook; the ratios are checked against the workbook's before printing.
// Uses the local Chrome through puppeteer-core (set CHROME_PATH elsewhere than macOS).
import puppeteer from "puppeteer-core";
import { readFileSync, writeFileSync, mkdtempSync, statSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const cat = JSON.parse(readFileSync(join(ROOT, "src/data/catalogue.json"), "utf8"));
const built = JSON.parse(readFileSync(join(ROOT, "src/data/deliverables.json"), "utf8"));
const ORDER = ["ingredients", "weight", "protein"];
const VARIANTS = ["a", "d"].flatMap((x) => ["a", "d"].flatMap((y) => ["a", "d"].map((z) => x + y + z)));
// the products and figures of the variant being printed (set by useVariant)
let P, IN_PT, D, R, SCEN, fg1Animal, declaredShare, levelB;
const FG = ["FG1", "FG2", "FG3", "FG4", "FG5", "FG6", "FG7"];
const CLASSES = ["animal_core", "composite", "plant_non_core", "plant_core"];
const PHD = { fg1: 0.6, diet: 0.74 };

// ------------------------------------------------------------ the figures
const kgBase = (p) => Number(p.raw.units_sold_12m) * (p.res.weightKg || 0);
function compute(kgOf = kgBase) {
  let prot = 0, plant = 0, levelA = 0, mass = 0, whole = 0, comp = 0;
  const byClass = Object.fromEntries(CLASSES.map((c) => [c, 0]));
  const bySub = {};
  const groups = Object.fromEntries(FG.map((g) => [g, { plant: 0, animal: 0 }]));
  const cats = { meat_based: 0, seafood_based: 0, vegetarian: 0, vegan: 0 };
  for (const p of P) {
    const kg = kgOf(p);
    if (p.res.inPt) {
      const t = (kg * p.res.prot) / 100 / 1000;
      prot += t; plant += t * p.res.plant; mass += kg / 1000;
      byClass[p.res.pt] += t;
      if (p.res.level === "A") levelA += t;
      if (p.res.ptSub) bySub[p.res.ptSub] = (bySub[p.res.ptSub] ?? 0) + t;
    }
    if (p.res.inWwf) {
      const t = kg / 1000, w = p.res.wwf;
      if (w.struct === "composite") { comp += t; cats[w.cat] += t; continue; }
      whole += t;
      groups[w.fg][w.origin === "plant" ? "plant" : "animal"] += t * p.res.dairy;
    }
  }
  const share = (gs) => {
    const pl = gs.reduce((a, g) => a + groups[g].plant, 0), all = gs.reduce((a, g) => a + groups[g].plant + groups[g].animal, 0);
    return all ? pl / all : 0;
  };
  return {
    prot, plant, mass, levelA: levelA / prot, pt: plant / prot, byClass,
    bySub,
    groups, cats, whole, comp, compShare: comp / (whole + comp),
    fg1: share(["FG1"]), fg2: share(["FG2"]), diet: share(FG),
  };
}
const shift = (from, to, share) => (p) => {
  const moved = kgBase(P.find((x) => x.key === from)) * share;
  return p.key === from ? kgBase(p) - moved : p.key === to ? kgBase(p) + moved : kgBase(p);
};
/** The products once the presenter has decided: a declined correction keeps the value as received. */
function useVariant(variant) {
  D = Object.fromEntries(ORDER.map((id, i) => [id, variant[i] === "d" ? "declined" : "accepted"]));
  P = cat.products.map((p, i) => {
    const a = cat.anomalies.find((x) => x.row === i && D[x.id] === "declined");
    return a ? { ...p, res: { ...p.res, ...a.declined } } : p;
  });
  IN_PT = P.filter((p) => p.res.inPt);
  R = compute();
  // the workbook of this variant prints these four (scripts/build_workbook.py); the report must say the same
  // (to 0.01 point: the workbook rounds each plant content to 0.01 g)
  for (const k of ["fg1", "fg2", "diet", "pt"]) {
    const want = built.ratios[variant][k];
    if (Math.abs(R[k] - want) > 1e-4) throw new Error(`${variant}: ${k} = ${R[k]} differs from the workbook (${want})`);
  }
  SCEN = [
    { id: "milk", r: compute(shift("milk", "soy_drink", 0.2)), wwf: "fg2" },
    { id: "beef", r: compute(shift("beef_mince", "plant_mince", 0.2)), wwf: "fg1" },
    { id: "plant", r: compute((p) => (["lentils", "tofu", "plant_mince"].includes(p.key) ? 2 : 1) * kgBase(p)), wwf: "fg1" },
  ];
  fg1Animal = P.filter((p) => p.res.inWwf && p.res.wwf?.fg === "FG1" && p.res.wwf.origin === "animal");
  declaredShare = IN_PT.filter((p) => p.res.protSrc === "declared").reduce((a, p) => a + (kgBase(p) * p.res.prot) / 1e5, 0) / R.prot;
  levelB = IN_PT.filter((p) => p.res.level === "B");
}
const key = (k) => P.find((p) => p.key === k);
const till = (k, lang) => (lang === "fr" ? key(k).fr.till_label : key(k).raw.till_label);
const protOf = (k) => (kgBase(key(k)) * key(k).res.prot) / 1e5;
const count = (f, v) => IN_PT.filter((p) => p.res[f] === v).length;

// ------------------------------------------------------------ words
const loc = (lang) => (lang === "fr" ? "fr-FR" : "en-GB");
const num = (v, lang, d = 1) => v.toLocaleString(loc(lang), { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (v, lang, d = 1) => `${num(v * 100, lang, d)}${lang === "fr" ? " %" : "%"}`;
const pts = (v, lang) => `+${num(v * 100, lang, 1)} pts`;
const t = (v, lang, d = 1) => `${num(v, lang, d)} t`;
// the terms of the Altera glossary
const CLASS = { animal_core: "Animal core", composite: "Animal-plant-based composite", plant_non_core: "Plant-based non-core", plant_core: "Plant-based core" };
const SUBS = [
  { group: "plant_core", subs: ["beans_pulses", "nuts_seeds", "spreads", "plant_alternatives"] },
  { group: "animal_core", subs: ["milk_yoghurts", "red_meat", "poultry", "eggs", "fish_seafood", "cheese", "other_animal"] },
];
const SUB_NAME = {
  en: { beans_pulses: "Beans and pulses", nuts_seeds: "Nuts and seeds", spreads: "Plant-based spreads & condiments", plant_alternatives: "Plant-based alternatives",
    milk_yoghurts: "Milk, yoghurts and creams", red_meat: "Red meat", poultry: "Poultry", eggs: "Eggs", fish_seafood: "Fish and seafood", cheese: "Cheese", other_animal: "Other" },
  fr: { beans_pulses: "Haricots et légumineuses", nuts_seeds: "Fruits à coque et graines", spreads: "Pâtes à tartiner et condiments végétaux", plant_alternatives: "Alternatives végétales",
    milk_yoghurts: "Lait, yaourts et crèmes", red_meat: "Viande rouge", poultry: "Volaille", eggs: "Œufs", fish_seafood: "Poissons et fruits de mer", cheese: "Fromage", other_animal: "Autre" },
};
const CLASS_COLOR = { animal_core: "var(--animal)", composite: "var(--comp)", plant_non_core: "var(--plant-2)", plant_core: "var(--plant)" };
const FG_NAME = {
  en: { FG1: "Protein-Rich Foods", FG2: "Dairy and Dairy Alternatives", FG3: "Fats & Oils", FG4: "Fruits & Vegetables", FG5: "Grains / Cereal", FG6: "Tubers & Starchy Vegetables", FG7: "Snacks high in added fats, salt, and sugar" },
  fr: { FG1: "Aliments riches en protéines", FG2: "Produits laitiers et alternatives", FG3: "Matières grasses et huiles", FG4: "Fruits et légumes", FG5: "Céréales", FG6: "Tubercules et légumes féculents", FG7: "Snacks riches en graisses, sel et sucres ajoutés" },
};
const CREDIT = {
  en: "Product data: Open Food Facts (ODbL), NEVO and CIQUAL.",
  fr: "Données produits : Open Food Facts (ODbL), NEVO et CIQUAL.",
};
const DATE = { en: "6 December 2026", fr: "6 décembre 2026" };
const DEPT_FR = { Butchery: "Boucherie", Poultry: "Volaille", Deli: "Charcuterie", Grocery: "Épicerie", Dairy: "Crèmerie", Cheese: "Fromages", "Plant-based": "Végétal",
  Bakery: "Boulangerie", Breakfast: "Petit-déjeuner", Snacks: "Biscuits et snacks", "Ready meals": "Plats préparés", Frozen: "Surgelés", Drinks: "Boissons", "Beer & wine": "Bières et vins" };
const PAGES = 13;

function words(lang) {
  const fr = lang === "fr";
  const n = IN_PT.length, nWwf = P.filter((p) => p.res.inWwf).length;
  const milk = protOf("milk") / R.prot;
  const fg1A = fg1Animal.reduce((a, p) => a + kgBase(p) / 1000, 0), fg1T = R.groups.FG1.plant + R.groups.FG1.animal;
  const rankNC = [...CLASSES].sort((a, b) => R.byClass[b] - R.byClass[a]).indexOf("plant_non_core");
  const ord = ["first", "second", "third", "fourth"][rankNC];
  const dIng = D.ingredients === "declined", dW = D.weight === "declined", dP = D.protein === "declined";
  return {
    reportName: fr ? "Rapport d'analyse" : "Insights report",
    cover: {
      eyebrow: fr ? "Rapport d'analyse · ratio protéique" : "Insights report · protein ratio",
      title: fr ? "Le ratio protéique de votre catalogue" : "The protein ratio of your catalogue",
      sub: fr ? `${n} produits classés un par un, deux méthodologies de référence appliquées à la même base produits, et ce qui ferait bouger le chiffre.`
        : `${n} products classified one by one, two reference methodologies applied to the same product base, and what would move the figure.`,
      who: fr ? "Harbour Market · Catalogue 2026" : "Harbour Market · Catalogue 2026",
      glance: fr ? "En un coup d'œil" : "At a glance",
      k: [
        ["WWF · " + (fr ? "aliments riches en protéines (FG1)" : "Protein-Rich Foods (FG1)"), R.fg1, PHD.fg1],
        ["WWF · " + (fr ? "toute l'alimentation" : "whole diet"), R.diet, PHD.diet],
        ["Protein Tracker · " + (fr ? "toutes les protéines" : "all protein"), R.pt, null],
      ],
      prov: () => (fr ? "Sur le fichier reçu" : "On the file received"),
      phd: (v) => (fr ? `Planetary Health Diet : ${pct(v, lang, 0)}` : `Planetary Health Diet: ${pct(v, lang, 0)}`),
    },
    scope: {
      eyebrow: fr ? "Le périmètre" : "The scope",
      title: fr ? "Un catalogue, classé produit par produit" : "One catalogue, classified product by product",
      sub: fr ? "Le chiffre ne vient pas d'un échantillon : il vient de toute votre gamme, croisée avec vos volumes de vente."
        : "The figure does not come from a sample. It comes from your whole range, crossed with your sales volumes.",
      cards: [
        [String(n), fr ? `produits classés, du code-barres au groupe d'aliments, sur ${P.length} lignes reçues : un article non alimentaire mis de côté.`
          : `products classified, from the barcode to the food group, out of ${P.length} rows received: one non-food item set aside.`],
        [t(R.mass, lang, 0), fr ? `de produits vendus sur douze mois, soit ${t(R.prot, lang)} de protéines mises sur le marché.`
          : `of product sold over twelve months, that is ${t(R.prot, lang)} of protein put on the market.`],
        [pct(declaredShare, lang, 0), fr ? "des protéines viennent d'une valeur déclarée dans votre fichier, contrôlée. Le reste vient de la base de référence Altera, d'Open Food Facts et de NEVO, plus la table nationale (CIQUAL en France)."
          : "of the protein comes with a value declared in your file, checked. The rest comes from the Altera reference database, Open Food Facts and NEVO, plus the national table (CIQUAL in France)."],
      ],
      fixesTitle: fr ? "Trois anomalies, tranchées avant le calcul" : "Three anomalies, decided before the calculation",
      fixes: fr ? [
        [till("nutella", lang), dIng ? "liste d'ingrédients d'un autre produit : conservée telle que reçue à votre demande, à confirmer." : "liste d'ingrédients d'un autre produit : remplacée par celle qu'Open Food Facts donne pour son code-barres."],
        [till("pringles", lang), dW ? "poids net manquant : laissé vide à votre demande, le produit n'entre pas dans les tonnes." : "poids net manquant, lu sur le libellé caisse et confirmé par Open Food Facts : 0,175 kg."],
        [till("spaghetti", lang), dP ? "65 g de protéines déclarés pour 100 g, sans doute un chiffre par paquet : conservés à votre demande, à confirmer." : "65 g de protéines déclarés pour 100 g : un chiffre par paquet. Open Food Facts (13 g) et CIQUAL (12 g) concordent contre lui : 12 g retenus, issus de CIQUAL."],
      ] : [
        [till("nutella", lang), dIng ? "ingredient list of another product: kept as received at your request, to confirm." : "ingredient list of another product: replaced by the list Open Food Facts gives for its barcode."],
        [till("pringles", lang), dW ? "net weight missing: left empty at your request, the product is left out of the tonnes." : "net weight missing, read from the till label and confirmed by Open Food Facts: 0.175 kg."],
        [till("spaghetti", lang), dP ? "65 g of protein declared per 100 g, likely a per-pack figure: kept at your request, to confirm." : "65 g of protein declared per 100 g: a per-pack figure. Open Food Facts (13 g) and CIQUAL (12 g) agree against it: 12 g kept, from CIQUAL."],
      ],
      takeaway: fr ? "Chaque chiffre de ce rapport se recalcule dans le classeur : une seule colonne à saisir, vos volumes."
        : "Every figure in this report recalculates in the workbook: one input column, your volumes.",
      source: fr ? "Fichier catalogue Harbour Market, 13 colonnes, ventes sur douze mois. Teneurs : valeurs déclarées contrôlées, base de référence Altera, Open Food Facts et NEVO, plus la table nationale (CIQUAL en France)."
        : "Harbour Market catalogue file, 13 columns, sales over twelve months. Contents: declared values checked, Altera reference database, Open Food Facts and NEVO, plus the national table (CIQUAL in France).",
    },
    wwf: {
      eyebrow: "WWF Planet-Based Diets",
      title: fr ? "Ce que pèsent vos rayons" : "What your shelves weigh",
      sub: fr ? `Tonnes de produit par groupe, laitiers en équivalents lait (fromage ×10) ; les composés, ${pct(R.compShare, lang)} des tonnes, à part.`
        : `Tonnes of product by food group, dairy in dairy equivalents (cheese ×10). Composites, ${pct(R.compShare, lang)} of tonnes, are reported apart.`,
      ratios: [
        [fr ? "Aliments riches en protéines (FG1)" : "Protein-Rich Foods (FG1)", R.fg1, PHD.fg1],
        [fr ? "Produits laitiers et alternatives (FG2)" : "Dairy and Dairy Alternatives (FG2)", R.fg2, null],
        [fr ? "Toute l'alimentation (FG1 à FG7)" : "Whole diet (FG1 to FG7)", R.diet, PHD.diet],
      ],
      groupsTitle: fr ? "Produits simples · part végétale de chaque groupe" : "Whole products · plant share of each food group",
      keyTitle: fr ? "Le point clé" : "The key point",
      key: fr ? `Les aliments riches en protéines sont à ${pct(R.fg1, lang)} végétaux, contre ${pct(PHD.fg1, lang, 0)} dans la Planetary Health Diet : steak haché, poulet, jambon, thon et œufs pèsent ${t(fg1A, lang, 0)} sur les ${t(fg1T, lang, 0)} du groupe.`
        : `Protein-Rich Foods are ${pct(R.fg1, lang)} plant against ${pct(PHD.fg1, lang, 0)} in the Planetary Health Diet: minced beef, chicken, ham, tuna and eggs weigh ${t(fg1A, lang, 0)} of the group's ${t(fg1T, lang, 0)}.`,
      takeaway: fr ? "WWF compte des tonnes de produit : un litre de lait pèse autant qu'un litre de boisson au soja."
        : "WWF counts tonnes of product: a litre of milk weighs as much as a litre of soy drink.",
      source: fr ? `Onglet WWF du classeur. Périmètre WWF : ${nWwf} produits, après la liste d'exclusion (un soda, une bière). Référence : Planetary Health Diet.`
        : `WWF tab of the workbook. WWF scope: ${nWwf} products, after the exclusion list (one soft drink, one beer). Reference: Planetary Health Diet.`,
    },
    pt: {
      eyebrow: "Protein Tracker",
      title: fr ? "Où se trouvent les protéines que vous vendez" : "Where the protein you sell sits",
      sub: fr ? `${t(R.prot, lang)} de protéines, réparties entre les quatre groupes de la méthodologie, chaque produit dans un seul groupe.`
        : `${t(R.prot, lang)} of protein, spread over the methodology's four groups, each product in one group only.`,
      subTitle: fr ? "Groupes core par sous-groupe · protéines" : "Core groups by sub-group · protein",
      keyTitle: fr ? "Le point clé" : "The key point",
      key: fr ? `Le lait demi-écrémé porte à lui seul ${pct(milk, lang, 0)} des protéines vendues : « Lait, yaourts et crèmes » est le premier sous-groupe d'Animal core. Le niveau de donnée A couvre ${pct(R.levelA, lang, 0)} des protéines ; la convention 50/50 ne concerne qu'un produit, des chips dont la liste contient du lait.`
        : `Semi-skimmed milk alone carries ${pct(milk, lang, 0)} of the protein sold: "Milk, yoghurts and creams" is the first sub-group of Animal core. Data level A covers ${pct(R.levelA, lang, 0)} of the protein; the 50/50 convention applies to one product only, crisps whose list has milk.`,
      takeaway: fr ? `Protein Tracker compte des protéines : pâtes et pain font de Plant-based non-core le ${["premier", "deuxième", "troisième", "quatrième"][rankNC]} groupe.`
        : `Protein Tracker counts protein: pasta and bread make Plant-based non-core the ${ord} group.`,
      source: fr ? `Onglet Protein Tracker du classeur. Périmètre : ${n} produits, toute l'alimentation. Niveau B : ${levelB.length} produit.`
        : `Protein Tracker tab of the workbook. Scope: ${n} products, all food. Level B: ${levelB.length} product.`,
    },
    levers: {
      eyebrow: fr ? "Les leviers" : "The levers",
      title: fr ? "Ce qui ferait bouger le ratio" : "What would move the ratio",
      sub: fr ? "Trois déplacements, calculés dans le même classeur en ne changeant que la colonne des volumes."
        : "Three shifts, calculated in the same workbook by changing the volume column only.",
      head: fr ? ["Si…", "WWF", "Protein Tracker"] : ["If…", "WWF", "Protein Tracker"],
      rows: {
        milk: fr ? "20 % des volumes de lait passent à la boisson au soja" : "20% of the milk volume moves to soy drink",
        beef: fr ? "20 % du steak haché passe au haché végétal" : "20% of minced beef moves to plant-based mince",
        plant: fr ? "Lentilles, tofu et haché végétal vendent deux fois plus" : "Lentils, tofu and plant-based mince sell twice as much",
      },
      wwfName: { fg1: "FG1", fg2: "FG2" },
      today: fr ? "Aujourd'hui" : "Today",
      keyTitle: fr ? "Le point clé" : "The key point",
      key: fr ? "Le premier levier est là où sont les tonnes : la Crèmerie. Les leviers de FG1 font bouger WWF plus que Protein Tracker, parce que WWF compte des tonnes de produit et Protein Tracker des tonnes de protéines."
        : "The first lever is where the tonnes are: dairy. FG1 levers move WWF more than Protein Tracker, because WWF counts tonnes of product and Protein Tracker tonnes of protein.",
      takeaway: fr ? "Chaque scénario se rejoue dans le classeur : changez les volumes, tout se recalcule."
        : "Each scenario replays in the workbook: change the volumes, everything recalculates.",
      source: fr ? "Scénarios à masse constante : les tonnes retirées d'un produit sont ajoutées à l'autre. Ratios recalculés avec les règles du classeur."
        : "Scenarios at constant mass: the tonnes taken from one product are added to the other. Ratios recalculated with the workbook's rules.",
    },
  };
}

// ------------------------------------------------------------ the protein split, in eight analysis pages
const protT = (p) => (kgBase(p) * p.res.prot) / 1e5;                 // tonnes of protein
const plantT = (p) => protT(p) * p.res.plant;
const animalT = (p) => protT(p) - plantT(p);
const sumBy = (xs, f) => xs.reduce((a, p) => a + f(p), 0);
const SPLIT_NAME = {
  en: { one_side: "Single origin", ingredients: "Ingredient list", nevo: "NEVO table", convention: "50/50 convention", group: "Follows its group", zero: "No protein" },
  fr: { one_side: "Une seule origine", ingredients: "Liste d'ingrédients", nevo: "Table NEVO", convention: "Convention 50/50", group: "Suit son groupe", zero: "Sans protéines" },
};

/** Eight pages, each a list of rows (a plant / animal split bar, or a plain bar) with its key point. */
function splitPages(lang) {
  const fr = lang === "fr";
  const name = (p) => (fr ? p.fr.product_name : p.raw.product_name);
  const deptName = (d) => (fr ? DEPT_FR[d] ?? d : d);
  const food = IN_PT.filter((p) => protT(p) > 0);
  const tot = sumBy(food, protT), plant = sumBy(food, plantT), animal = tot - plant;
  const byProt = [...food].sort((a, b) => protT(b) - protT(a));
  const share = (v, all) => (all ? v / all : 0);
  const eyebrow = fr ? "Le partage des protéines" : "The protein split";
  const src = fr ? "Onglets Protein Tracker et Data du classeur. Protéines = unités × poids net × teneur pour 100 g, partagées produit par produit."
    : "Protein Tracker and Data tabs of the workbook. Protein = units × net weight × content per 100 g, split product by product.";
  const splitRow = (label, pl, all, note) => ({ name: label, t: t(all, lang), frac: share(pl, all), pct: pct(share(pl, all), lang, 0), note });
  const barRows = (groups, all) => {
    const xs = Object.entries(groups).filter(([, v]) => v > 1e-9).sort((a, b) => b[1] - a[1]);
    const max = xs.length ? xs[0][1] : 1;
    return xs.map(([k, v]) => ({ name: k, t: t(v, lang), frac: v / max, pct: pct(v / all, lang, 0) }));
  };

  // 1 · at a glance
  const core = food.filter((p) => p.res.pt === "plant_core" || p.res.pt === "animal_core");
  const nonCore = food.filter((p) => p.res.pt === "plant_non_core");
  const mixed = food.filter((p) => p.res.pt === "composite");
  const top5 = sumBy(byProt.slice(0, 5), protT);
  const p1 = {
    title: fr ? "Végétal et animal, gramme par gramme" : "Plant and animal, gram by gram",
    sub: fr ? `${t(tot, lang)} de protéines vendues en douze mois, chaque gramme compté végétal ou animal.` : `${t(tot, lang)} of protein sold over twelve months, each gram counted plant or animal.`,
    kpis: [
      [t(plant, lang), fr ? `de protéines végétales, ${pct(share(plant, tot), lang)} du total` : `of plant protein, ${pct(share(plant, tot), lang)} of the total`],
      [t(animal, lang), fr ? `de protéines animales, ${pct(share(animal, tot), lang)} du total` : `of animal protein, ${pct(share(animal, tot), lang)} of the total`],
      [pct(share(top5, tot), lang, 0), fr ? "des protéines viennent de cinq produits seulement" : "of the protein comes from five products only"],
    ],
    kind: "split",
    rowsTitle: fr ? "Part végétale, par type de produit" : "Plant share, by kind of product",
    rows: [
      splitRow(fr ? "Toutes les protéines" : "All protein", plant, tot),
      splitRow(fr ? "Produits riches en protéines (core)" : "Protein-rich products (core)", sumBy(core, plantT), sumBy(core, protT)),
      splitRow(fr ? "Produits de base végétaux (Plant-based non-core)" : "Plant staples (Plant-based non-core)", sumBy(nonCore, plantT), sumBy(nonCore, protT)),
      splitRow(fr ? "Produits composés" : "Mixed products", sumBy(mixed, plantT), sumBy(mixed, protT)),
    ],
    key: fr ? `Pour une tonne de protéines végétales, Harbour Market vend ${num(animal / plant, lang)} t de protéines animales. Parmi les produits riches en protéines, la part végétale tombe à ${pct(share(sumBy(core, plantT), sumBy(core, protT)), lang, 0)}.`
      : `For every tonne of plant protein, Harbour Market sells ${num(animal / plant, lang)} tonnes of animal protein. Among protein-rich products, the plant share falls to ${pct(share(sumBy(core, plantT), sumBy(core, protT)), lang, 0)}.`,
    takeaway: fr ? `Chaque chiffre des pages suivantes est une part de ces ${t(tot, lang)}.` : `Every figure on the next pages is a share of these ${t(tot, lang)}.`,
    source: src,
  };

  // 2 · where the animal protein comes from
  const ag = {};
  for (const p of food) {
    const v = animalT(p);
    if (v <= 0) continue;
    const k = p.res.pt === "animal_core" ? SUB_NAME[lang][p.res.ptSub] : p.res.pt === "composite" ? (fr ? "Produits composés, part animale" : "Mixed products, animal part") : (fr ? "Autres produits, part animale" : "Other products, animal part");
    ag[k] = (ag[k] ?? 0) + v;
  }
  const aRows = barRows(ag, animal);
  const p2 = {
    title: fr ? "D'où viennent les protéines animales" : "Where the animal protein comes from",
    sub: fr ? `${t(animal, lang)} de protéines animales, par sous-groupe du Protein Tracker.` : `${t(animal, lang)} of animal protein, by Protein Tracker sub-group.`,
    kind: "bar", color: "animal", rowsTitle: fr ? "Protéines animales · tonnes et part" : "Animal protein · tonnes and share", rows: aRows,
    key: fr ? `Deux sous-groupes portent ${pct(share(ag[aRows[0].name] + ag[aRows[1].name], animal), lang, 0)} des protéines animales : ${aRows[0].name.toLowerCase()}, puis ${aRows[1].name.toLowerCase()}. C'est là qu'un déplacement des ventes pèse le plus.`
      : `Two sub-groups carry ${pct(share(ag[aRows[0].name] + ag[aRows[1].name], animal), lang, 0)} of the animal protein: ${aRows[0].name.toLowerCase()}, then ${aRows[1].name.toLowerCase()}. That is where a shift in sales weighs most.`,
    takeaway: fr ? "Les plus grosses sources animales sont les premiers leviers." : "The largest animal sources are the first levers.",
    source: src,
  };

  // 3 · where the plant protein comes from
  const pg = {};
  for (const p of food) {
    const v = plantT(p);
    if (v <= 0) continue;
    const k = p.res.pt === "plant_core" ? SUB_NAME[lang][p.res.ptSub] : p.res.pt === "composite" ? (fr ? "Produits composés, part végétale" : "Mixed products, plant part")
      : p.res.wwf?.fg ? FG_NAME[lang][p.res.wwf.fg] : (fr ? "Autres produits végétaux" : "Other plant products");
    pg[k] = (pg[k] ?? 0) + v;
  }
  const pRows = barRows(pg, plant);
  const plantCore = sumBy(food.filter((p) => p.res.pt === "plant_core"), plantT);
  const p3 = {
    title: fr ? "D'où viennent les protéines végétales" : "Where the plant protein comes from",
    sub: fr ? `${t(plant, lang)} de protéines végétales : sous-groupes des produits core, groupe d'aliments WWF pour les autres.` : `${t(plant, lang)} of plant protein: sub-groups for core products, WWF food group for the others.`,
    kind: "bar", color: "plant", rowsTitle: fr ? "Protéines végétales · tonnes et part" : "Plant protein · tonnes and share", rows: pRows,
    key: fr ? `Seulement ${pct(share(plantCore, plant), lang, 0)} des protéines végétales viennent d'aliments riches en protéines (Plant-based core). Le reste vient des produits de base, en tête ${pRows[0].name} (${pRows[0].pct}).`
      : `Only ${pct(share(plantCore, plant), lang, 0)} of the plant protein comes from protein-rich plant foods (Plant-based core). The rest comes from staples, led by ${pRows[0].name} (${pRows[0].pct}).`,
    takeaway: fr ? "Pâtes et pain font le ratio végétal plus que les légumineuses." : "Pasta and bread make the plant ratio more than pulses do.",
    source: src,
  };

  // 4 · plant alternatives next to their animal counterparts
  const K = (k) => P.find((p) => p.key === k);
  const pairs = [
    [fr ? "Lait et boissons végétales" : "Milk and plant drinks", [K("milk")], [K("soy_drink"), K("oat_drink")]],
    [fr ? "Steak haché et haché végétal" : "Minced beef and plant-based mince", [K("beef_mince")], [K("plant_mince")]],
    [fr ? "Produits laitiers et alternatives (FG2)" : "Dairy and dairy alternatives (FG2)", food.filter((p) => p.res.wwf?.fg === "FG2" && p.res.pt === "animal_core"), food.filter((p) => p.res.wwf?.fg === "FG2" && p.res.pt === "plant_core")],
    [fr ? "Aliments riches en protéines (FG1)" : "Protein-Rich Foods (FG1)", food.filter((p) => p.res.wwf?.fg === "FG1" && p.res.pt === "animal_core"), food.filter((p) => p.res.wwf?.fg === "FG1" && p.res.pt === "plant_core")],
  ].map(([label, an, pl]) => { const a = sumBy(an.filter(Boolean), protT), v = sumBy(pl.filter(Boolean), protT); return { ...splitRow(label, v, a + v), raw: share(v, a + v) }; });
  const p4 = {
    title: fr ? "Les alternatives végétales face aux produits animaux" : "Plant alternatives next to their animal counterparts",
    sub: fr ? "Dans chaque paire, la part des protéines qui vient de l'alternative végétale." : "In each pair, the share of the protein that comes from the plant alternative.",
    kind: "split", rowsTitle: fr ? "Part végétale de chaque paire" : "Plant share of each pair", rows: pairs.map(({ raw, ...r }) => r),
    key: fr ? `Les alternatives végétales portent au plus ${pct(Math.max(...pairs.map((x) => x.raw)), lang, 0)} des protéines de chaque paire. Le lait seul pèse ${pct(share(protT(K("milk")), tot), lang, 0)} de toutes les protéines vendues.`
      : `Plant alternatives carry at most ${pct(Math.max(...pairs.map((x) => x.raw)), lang, 0)} of the protein in each pair. Milk alone weighs ${pct(share(protT(K("milk")), tot), lang, 0)} of all the protein sold.`,
    takeaway: fr ? "Là où les volumes sont, les alternatives sont encore marginales." : "Where the volumes are, the alternatives are still marginal.",
    source: src,
  };

  // 5 · by department
  const depts = {};
  for (const p of food) { const d = p.raw.department; depts[d] = depts[d] ?? { pl: 0, all: 0 }; depts[d].pl += plantT(p); depts[d].all += protT(p); }
  const dRows = Object.entries(depts).sort((a, b) => b[1].all - a[1].all);
  const mostPlant = [...dRows].sort((a, b) => b[1].pl - a[1].pl)[0], mostAnimal = [...dRows].sort((a, b) => (b[1].all - b[1].pl) - (a[1].all - a[1].pl))[0];
  const p5 = {
    title: fr ? "La part végétale, rayon par rayon" : "The plant share, department by department",
    sub: fr ? "Tonnes de protéines et part végétale de chaque rayon, du plus gros au plus petit." : "Tonnes of protein and plant share of each department, largest first.",
    kind: "split", rowsTitle: fr ? "Rayons · part végétale des protéines" : "Departments · plant share of protein", rows: dRows.map(([d, v]) => splitRow(deptName(d), v.pl, v.all)),
    key: fr ? `${deptName(mostAnimal[0])} porte le plus de protéines animales (${t(mostAnimal[1].all - mostAnimal[1].pl, lang)}) ; ${deptName(mostPlant[0])} le plus de protéines végétales (${t(mostPlant[1].pl, lang)}).`
      : `${deptName(mostAnimal[0])} carries the most animal protein (${t(mostAnimal[1].all - mostAnimal[1].pl, lang)}); ${deptName(mostPlant[0])} the most plant protein (${t(mostPlant[1].pl, lang)}).`,
    takeaway: fr ? "Chaque rayon a son propre ratio : les objectifs peuvent se fixer rayon par rayon." : "Each department has its own ratio: targets can be set department by department.",
    source: src,
  };

  // 6 · the ten largest products
  const top = byProt.slice(0, 10);
  const top10 = sumBy(top, protT);
  const p6 = {
    title: fr ? "Les dix produits qui pèsent le plus" : "The ten products that weigh the most",
    sub: fr ? "Tonnes de protéines et part végétale des dix plus gros produits." : "Tonnes of protein and plant share of the ten largest products.",
    kind: "split", rowsTitle: fr ? "Produits · protéines vendues" : "Products · protein sold", rows: top.map((p) => splitRow(name(p), plantT(p), protT(p))),
    key: fr ? `Ces dix produits portent ${pct(share(top10, tot), lang, 0)} des protéines vendues ; ${top.filter((p) => p.res.plant >= 0.5).length} d'entre eux sont surtout végétaux.`
      : `These ten products carry ${pct(share(top10, tot), lang, 0)} of the protein sold; ${top.filter((p) => p.res.plant >= 0.5).length} of them are mostly plant.`,
    takeaway: fr ? "Quelques références font le ratio : elles méritent un suivi à part." : "A few products make the ratio: they deserve their own follow-up.",
    source: src,
  };

  // 7 · mixed products
  const mx = food.filter((p) => p.res.pt === "composite" || (p.res.plant > 0 && p.res.plant < 1) || p.res.split === "group").sort((a, b) => protT(b) - protT(a));
  const mxT = sumBy(mx, protT);
  const p7 = {
    title: fr ? "Les produits composés, partagés un par un" : "Mixed products, split one by one",
    sub: fr ? "Les produits qui mêlent ingrédients végétaux et animaux : leur part végétale et la façon dont elle a été mesurée." : "Products that mix plant and animal ingredients: their plant share and how it was measured.",
    kind: "split", rowsTitle: fr ? "Produits composés · part végétale" : "Mixed products · plant share",
    rows: mx.map((p) => splitRow(name(p), plantT(p), protT(p), `${SPLIT_NAME[lang][p.res.split]}${p.res.level === "B" ? (fr ? " · niveau B" : " · level B") : ""}`)),
    key: fr ? `Les produits composés pèsent ${pct(share(mxT, tot), lang, 0)} des protéines. Leur partage vient d'abord de la liste d'ingrédients et de ses pourcentages ; la convention 50/50 ne sert qu'en dernier recours.`
      : `Mixed products weigh ${pct(share(mxT, tot), lang, 0)} of the protein. Their split comes first from the ingredient list and its percentages; the 50/50 convention is only a last resort.`,
    takeaway: fr ? "Un produit composé n'est ni tout végétal ni tout animal : chaque gramme est compté." : "A mixed product is neither all plant nor all animal: every gram is counted.",
    source: src,
  };

  // 8 · how each gram was split
  const mg = {};
  for (const p of food) { const k = SPLIT_NAME[lang][p.res.split]; mg[k] = (mg[k] ?? 0) + protT(p); }
  const conv = sumBy(food.filter((p) => p.res.split === "convention"), protT);
  const p8 = {
    title: fr ? "Comment chaque gramme a été partagé" : "How each gram was split",
    sub: fr ? "La méthode de partage de chaque produit, pondérée par ses tonnes de protéines." : "The split method of each product, weighted by its tonnes of protein.",
    kind: "bar", color: "ink", rowsTitle: fr ? "Méthode · tonnes de protéines et part" : "Method · tonnes of protein and share", rows: barRows(mg, tot),
    key: fr ? `Le niveau de donnée A couvre ${pct(R.levelA, lang, 0)} des protéines. La convention 50/50, dernier recours, ne couvre que ${pct(share(conv, tot), lang, 1)}.`
      : `Data level A covers ${pct(R.levelA, lang, 0)} of the protein. The 50/50 convention, the last resort, covers only ${pct(share(conv, tot), lang, 1)}.`,
    takeaway: fr ? "Un produit d'une seule origine se partage sans calcul ; les autres, à partir de leurs ingrédients." : "A single-origin product splits without a calculation; the others, from their ingredients.",
    source: src,
  };
  const keyTitle = fr ? "Le point clé" : "The key point";
  return [p1, p2, p3, p4, p5, p6, p7, p8].map((m) => ({ eyebrow, keyTitle, legend: [fr ? "Végétal" : "Plant", "Animal"], ...m }));
}

/** One analysis page of the PDF. */
function analysisPage(lang, i, m) {
  const colour = { plant: "var(--plant)", animal: "var(--animal)", ink: "var(--ink)" }[m.color ?? "plant"];
  const kp = m.kpis ? `<div class="body" style="grid-template-columns:repeat(${m.kpis.length},1fr)">${m.kpis.map(([big, txt], j) => `<div class="card" style="padding:14px 22px;${j === 0 ? "background:var(--green-soft);border-color:transparent" : j === 1 ? "background:var(--peach-soft);border-color:transparent" : ""}"><b class="disp num" style="font-size:34px;text-transform:none;color:${j === 1 ? "#9A4A1E" : "var(--plant)"}">${esc(big)}</b><p style="margin-top:6px;font-size:13px;line-height:1.4;color:var(--text)">${esc(txt)}</p></div>`).join("")}</div>` : "";
  const legend = m.kind === "split" ? `<span style="font-size:11.5px;color:var(--muted);display:flex;gap:14px"><span><i style="display:inline-block;width:9px;height:9px;border-radius:3px;background:var(--plant);margin-right:5px"></i>${esc(m.legend[0])}</span><span><i style="display:inline-block;width:9px;height:9px;border-radius:3px;background:var(--animal);margin-right:5px"></i>${esc(m.legend[1])}</span></span>` : "";
  const gap = m.rows.length > 9 ? 3 : m.rows.length > 6 ? 6 : 9;
  const rows = m.rows.map((r) => `<div style="display:grid;grid-template-columns:360px 1fr 70px 52px;gap:14px;align-items:center;margin-top:${gap}px;font-size:12.5px;line-height:1.25"><span><b style="font-weight:600">${esc(r.name)}</b>${r.note ? ` <span style="color:var(--muted);font-size:11.5px">· ${esc(r.note)}</span>` : ""}</span>${m.kind === "split"
    ? `<div class="bar"><i style="width:${r.frac * 100}%;background:var(--plant)"></i><i style="width:${(1 - r.frac) * 100}%;background:var(--animal)"></i></div>`
    : `<div class="bar" style="background:transparent"><i style="width:${Math.max(r.frac * 100, 0.8)}%;background:${colour};border-radius:999px"></i></div>`}<span class="num" style="text-align:right;color:var(--muted)">${esc(r.t)}</span><b class="num" style="text-align:right">${esc(r.pct)}</b></div>`).join("");
  return frame(lang, i, m.eyebrow, `<h1 class="disp">${esc(m.title)}</h1><p class="sub">${esc(m.sub)}</p>${kp}
<div class="card" style="margin-top:${m.kpis ? 12 : 22}px;padding:14px 24px 16px"><div style="display:flex;justify-content:space-between"><span class="eyebrow">${esc(m.rowsTitle)}</span>${legend}</div>${rows}</div>
<div class="key" style="margin-top:12px"><b>${esc(m.keyTitle)}</b>${esc(m.key)}</div>`, m.takeaway, m.source);
}

// ------------------------------------------------------------ pages
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const font = (fam, w, style, file) => `@font-face{font-family:"${fam}";font-weight:${w};font-style:${style};src:url("${pathToFileURL(join(ROOT, "node_modules/@fontsource", file)).href}") format("woff2");}`;
const FONTS = [
  font("Archivo", 800, "normal", "archivo/files/archivo-latin-800-normal.woff2"),
  font("Archivo", 900, "normal", "archivo/files/archivo-latin-900-normal.woff2"),
  ...[400, 500, 600, 700].map((w) => font("Inter", w, "normal", `inter/files/inter-latin-${w}-normal.woff2`)),
].join("\n");
const LOGO = pathToFileURL(join(ROOT, "scripts/assets/altera_wordmark.png")).href;

const CSS = `${FONTS}
:root{--paper:#FAF8F5;--ink:#151B1E;--text:#2B3438;--muted:#5F6A6F;--faint:#98A1A5;--line:#E6E1DA;--white:#fff;
--lav:#C3ADF5;--lav-soft:#EFE8FD;--peach:#F9CEA9;--peach-soft:#FDEBDC;--plant:#476B56;--plant-2:#9CC5A8;--animal:#D9824F;--comp:#9A83E3;--green-soft:#E3EDE6;}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:var(--paper);color:var(--ink);font-family:Inter,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{position:relative;overflow:hidden;background:var(--paper);page-break-after:always;break-after:page}
.page:last-child{page-break-after:auto;break-after:auto}
.disp{font-family:Archivo,sans-serif;font-weight:900;text-transform:uppercase;letter-spacing:-0.01em;line-height:0.95}
.eyebrow{font-size:11px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:var(--muted)}
.num{font-variant-numeric:tabular-nums}
`;

const REPORT_CSS = `
@page{size:1280px 720px;margin:0}
.page{width:1280px;height:720px;padding:44px 56px 0}
.logo{position:absolute;top:30px;right:46px;height:44px;mix-blend-mode:multiply}
h1.disp{font-size:46px;margin-top:10px;max-width:980px}
.sub{font-size:16px;color:var(--text);margin-top:12px;max-width:940px}
.body{margin-top:22px;display:grid;gap:16px}
.card{background:var(--white);border-radius:18px;padding:22px 24px;border:1px solid var(--line)}
.key{background:var(--peach-soft);border-radius:16px;padding:13px 22px;font-size:14px;line-height:1.48;color:var(--text)}
.key b{display:block;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:var(--ink);margin-bottom:4px}
.take{position:absolute;left:56px;right:56px;bottom:70px;background:var(--ink);color:#fff;border-radius:14px;padding:15px 22px;font-size:15px;display:flex;gap:12px;align-items:center}
.take i{width:8px;height:8px;border-radius:50%;background:var(--lav);flex:none}
.foot{position:absolute;left:56px;right:56px;bottom:18px;border-top:1px solid var(--line);padding-top:9px;font-size:10.5px;color:var(--muted);display:grid;grid-template-columns:1fr auto;gap:2px 30px}
.foot .f{color:var(--faint)}
.bar{height:10px;border-radius:999px;background:#EEEAE4;overflow:hidden;display:flex}
.bar i{display:block;height:100%}
.gauge{position:relative;height:10px;border-radius:999px;background:rgba(21,27,30,0.08);margin-top:10px}
.gauge i{position:absolute;left:0;top:0;bottom:0;border-radius:999px;background:var(--plant)}
.gauge s{position:absolute;top:-5px;width:2px;height:20px;background:var(--ink)}
/* cover */
.cover{display:grid;grid-template-columns:1fr 400px;padding:0}
.cover .l{padding:56px 56px 0;position:relative}
.cover .r{background:var(--peach);padding:120px 40px 0}
.cover h1.disp{font-size:66px;max-width:640px;margin-top:22px}
.cover .who{margin-top:34px;max-width:620px;border-top:2px solid var(--ink);padding-top:14px;display:flex;gap:16px;align-items:center}
.cover .who b{font-family:Archivo;font-weight:800;font-size:20px;color:var(--plant)}
.chip{font-size:10px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;background:var(--lav-soft);color:#5B43B5;border-radius:999px;padding:5px 10px}
.glance{margin-bottom:26px}
.glance .m{font-size:13px;font-weight:600}
.glance b{display:block;font-family:Archivo;font-weight:900;font-size:40px;margin-top:2px}
.glance small{display:block;font-size:11px;color:#9A4A1E;margin-top:5px}
`;

function frame(lang, i, eyebrow, inner, takeaway, source) {
  return `<section class="page"><img class="logo" src="${LOGO}" alt="Altera">
<div class="eyebrow">${esc(eyebrow)}</div>${inner}
<div class="take"><i></i>${esc(takeaway)}</div>
<div class="foot"><span>${esc(source)}</span><span>Altera · ${esc(words(lang).reportName)} · ${i} / ${PAGES}</span><span class="f">${esc(CREDIT[lang])}</span><span class="f">${DATE[lang]}</span></div></section>`;
}

function report(lang) {
  const W = words(lang);
  const C = W.cover;
  const cover = `<section class="page cover"><div class="l"><img src="${LOGO}" style="height:52px;margin:-10px 0 0 -14px;mix-blend-mode:multiply" alt="Altera">
<div class="eyebrow" style="margin-top:96px">${esc(C.eyebrow)}</div><h1 class="disp">${esc(C.title)}</h1>
<p class="sub" style="max-width:560px">${esc(C.sub)}</p>
<div class="who"><b>${esc(C.who)}</b></div>
<p style="position:absolute;left:56px;bottom:26px;font-size:10.5px;color:var(--faint);max-width:600px">${esc(CREDIT[lang])}</p></div>
<div class="r"><div class="eyebrow" style="color:#9A4A1E;margin-bottom:24px">${esc(C.glance)}</div>
${C.k.map(([m, v, ref]) => `<div class="glance"><span class="m">${esc(m)}</span><b class="num">${pct(v, lang)}</b>
<div class="gauge" style="background:rgba(21,27,30,0.12)"><i style="width:${v * 100}%"></i>${ref ? `<s style="left:${ref * 100}%"></s>` : ""}</div><small>${esc(C.prov())}${ref ? ` · ${esc(C.phd(ref))}` : ""}</small></div>`).join("")}
</div></section>`;

  const S = W.scope;
  const scope = frame(lang, 2, S.eyebrow, `<h1 class="disp">${esc(S.title)}</h1><p class="sub">${esc(S.sub)}</p>
<div class="body" style="grid-template-columns:repeat(3,1fr)">${S.cards.map(([big, txt], i) => `<div class="card" style="${i === 1 ? "background:var(--peach-soft);border-color:transparent" : ""}"><b class="disp num" style="font-size:44px;color:var(--plant);text-transform:none">${esc(big)}</b><p style="margin-top:10px;font-size:14px;line-height:1.5;color:var(--text)">${esc(txt)}</p></div>`).join("")}</div>
<div class="card" style="margin-top:16px;background:var(--green-soft);border-color:transparent;padding:16px 22px"><div class="eyebrow" style="color:var(--plant)">${esc(S.fixesTitle)}</div>
${S.fixes.map(([p, txt]) => `<div style="display:grid;grid-template-columns:280px 1fr;gap:16px;font-size:13.5px;margin-top:8px"><b style="font-family:ui-monospace,Menlo,monospace;font-size:12.5px">${esc(p)}</b><span style="color:var(--text)">${esc(txt)}</span></div>`).join("")}</div>`, S.takeaway, S.source);

  const Wf = W.wwf;
  const wwf = frame(lang, 3, Wf.eyebrow, `<h1 class="disp">${esc(Wf.title)}</h1><p class="sub">${esc(Wf.sub)}</p>
<div class="body" style="grid-template-columns:360px 1fr">
<div style="display:grid;gap:8px">${Wf.ratios.map(([name, v, ref]) => `<div class="card" style="padding:12px 18px;background:var(--peach-soft);border-color:transparent"><div style="display:flex;justify-content:space-between;align-items:baseline"><span style="font-size:13px;font-weight:600">${esc(name)}</span><b class="disp num" style="font-size:30px;text-transform:none">${pct(v, lang)}</b></div><div class="gauge"><i style="width:${v * 100}%"></i>${ref ? `<s style="left:${ref * 100}%"></s>` : ""}</div>${ref ? `<small style="display:block;font-size:11px;color:#9A4A1E;margin-top:6px">${esc(W.cover.phd(ref))}</small>` : ""}</div>`).join("")}</div>
<div class="card" style="padding:18px 22px"><div style="display:flex;justify-content:space-between"><span class="eyebrow">${esc(Wf.groupsTitle)}</span><span style="font-size:11.5px;color:var(--muted);display:flex;gap:14px"><span><i style="display:inline-block;width:9px;height:9px;border-radius:3px;background:var(--plant);margin-right:5px"></i>${lang === "fr" ? "Végétal" : "Plant"}</span><span><i style="display:inline-block;width:9px;height:9px;border-radius:3px;background:var(--animal);margin-right:5px"></i>Animal</span></span></div>
${FG.map((g) => { const v = R.groups[g], all = v.plant + v.animal, sh = all ? v.plant / all : 0; return `<div style="display:grid;grid-template-columns:250px 1fr 62px 48px;gap:12px;align-items:center;margin-top:6px;font-size:12px;line-height:1.2"><span><b>${g}</b> · ${esc(FG_NAME[lang][g])}</span><div class="bar"><i style="width:${sh * 100}%;background:var(--plant)"></i><i style="width:${(1 - sh) * 100}%;background:var(--animal)"></i></div><span class="num" style="text-align:right;color:var(--muted)">${t(all, lang, 0)}</span><b class="num" style="text-align:right">${pct(sh, lang, 0)}</b></div>`; }).join("")}
</div></div>
<div class="key" style="margin-top:16px"><b>${esc(Wf.keyTitle)}</b>${esc(Wf.key)}</div>`, Wf.takeaway, Wf.source);

  const Pt = W.pt;
  const maxS = Math.max(...Object.values(R.bySub));
  const pt = frame(lang, 4, Pt.eyebrow, `<h1 class="disp">${esc(Pt.title)}</h1><p class="sub">${esc(Pt.sub)}</p>
<div class="body" style="grid-template-columns:1fr 1fr">
<div class="card" style="padding:18px 22px"><div class="eyebrow" style="margin-bottom:6px">Protein Tracker · ${lang === "fr" ? "par groupe" : "by group"}</div>
<div style="display:flex;justify-content:space-between;align-items:baseline;margin:6px 0 10px"><span style="font-size:13px;font-weight:600">${lang === "fr" ? "Part végétale de toutes les protéines" : "Plant share of all protein"}</span><b class="disp num" style="font-size:34px;text-transform:none">${pct(R.pt, lang)}</b></div>
${CLASSES.map((c) => `<div style="display:grid;grid-template-columns:200px 1fr 52px 58px;gap:12px;align-items:center;margin-top:10px;font-size:13px"><b>${CLASS[c]}</b><div class="bar"><i style="width:${(R.byClass[c] / R.prot) * 100}%;background:${CLASS_COLOR[c]}"></i></div><b class="num" style="text-align:right">${pct(R.byClass[c] / R.prot, lang)}</b><span class="num" style="text-align:right;color:var(--muted)">${t(R.byClass[c], lang)}</span></div>`).join("")}</div>
<div class="card" style="padding:16px 22px"><div class="eyebrow" style="margin-bottom:2px">${esc(Pt.subTitle)}</div>
${SUBS.map(({ group, subs }) => `<div style="display:flex;align-items:center;gap:7px;margin-top:8px;font-size:10px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--muted)"><i style="display:inline-block;width:9px;height:9px;border-radius:3px;background:${CLASS_COLOR[group]}"></i>${CLASS[group]}</div>${subs.filter((k) => R.bySub[k]).map((k) => `<div style="display:grid;grid-template-columns:170px 1fr 52px 40px;gap:10px;align-items:center;margin-top:4px;font-size:12px"><span>${esc(SUB_NAME[lang][k])}</span><div class="bar" style="background:transparent;height:7px"><i style="width:${(R.bySub[k] / maxS) * 100}%;background:${CLASS_COLOR[group]}"></i></div><span class="num" style="text-align:right;color:var(--muted)">${t(R.bySub[k], lang)}</span><b class="num" style="text-align:right">${pct(R.bySub[k] / R.prot, lang, 0)}</b></div>`).join("")}`).join("")}</div>
</div>
<div class="key" style="margin-top:16px"><b>${esc(Pt.keyTitle)}</b>${esc(Pt.key)}</div>`, Pt.takeaway, Pt.source);

  const L = W.levers;
  const cell = (from, to) => `<span class="num" style="color:var(--muted)">${pct(from, lang)}</span> → <b class="num">${pct(to, lang)}</b> <span class="chip" style="background:var(--green-soft);color:var(--plant)">${pts(to - from, lang)}</span>`;
  const levers = frame(lang, 13, L.eyebrow, `<h1 class="disp">${esc(L.title)}</h1><p class="sub">${esc(L.sub)}</p>
<div class="card" style="margin-top:24px;padding:8px 24px">
<div style="display:grid;grid-template-columns:1fr 300px 300px;gap:18px;padding:12px 0;border-bottom:1px solid var(--line)" class="eyebrow">${L.head.map((h) => `<span>${esc(h)}</span>`).join("")}</div>
${SCEN.map((s) => `<div style="display:grid;grid-template-columns:1fr 300px 300px;gap:18px;padding:16px 0;border-bottom:1px solid var(--line);align-items:center;font-size:14.5px"><b>${esc(L.rows[s.id])}</b><span><span style="font-size:11px;font-weight:700;color:var(--muted);margin-right:8px">${L.wwfName[s.wwf]}</span>${cell(R[s.wwf], s.r[s.wwf])}</span><span>${cell(R.pt, s.r.pt)}</span></div>`).join("")}
<div style="display:grid;grid-template-columns:1fr 300px 300px;gap:18px;padding:12px 0;font-size:13px;color:var(--muted)"><span>${esc(L.today)}</span><span>FG1 ${pct(R.fg1, lang)} · FG2 ${pct(R.fg2, lang)}</span><span>${pct(R.pt, lang)}</span></div>
</div>
<div class="key" style="margin-top:16px"><b>${esc(L.keyTitle)}</b>${esc(L.key)}</div>`, L.takeaway, L.source);

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>${CSS}${REPORT_CSS}</style></head><body>${cover}${scope}${wwf}${pt}${splitPages(lang).map((m, k) => analysisPage(lang, 5 + k, m)).join("")}${levers}</body></html>`;
}

// ------------------------------------------------------------ the same report as a deck model, for the Google Slides version
// (scripts/build_slides.py lays it out as an editable presentation; every string and figure comes from here)
function deck(lang) {
  const fr = lang === "fr";
  const W = words(lang);
  const foot = (i, source) => ({ source, page: `Altera · ${W.reportName} · ${i} / ${PAGES}`, credit: CREDIT[lang], date: DATE[lang] });
  const C = W.cover, S = W.scope, Wf = W.wwf, Pt = W.pt, L = W.levers;
  const maxS = Math.max(...Object.values(R.bySub));
  return {
    title: fr ? "Harbour Market · Rapport d'analyse" : "Harbour Market · Insights report",
    cover: { eyebrow: C.eyebrow, title: C.title, sub: C.sub, who: C.who, credit: CREDIT[lang], glance: C.glance,
      items: C.k.map(([m, v, ref]) => ({ m, value: pct(v, lang), frac: v, ref, small: `${C.prov()}${ref ? ` · ${C.phd(ref)}` : ""}` })) },
    scope: { eyebrow: S.eyebrow, title: S.title, sub: S.sub, cards: S.cards.map(([big, txt]) => ({ big, txt })), fixesTitle: S.fixesTitle,
      fixes: S.fixes.map(([p, txt]) => ({ p, txt })), takeaway: S.takeaway, foot: foot(2, S.source) },
    wwf: { eyebrow: Wf.eyebrow, title: Wf.title, sub: Wf.sub,
      ratios: Wf.ratios.map(([name, v, ref]) => ({ name, value: pct(v, lang), frac: v, ref, refText: ref ? C.phd(ref) : "" })),
      groupsTitle: Wf.groupsTitle, legend: [fr ? "Végétal" : "Plant", "Animal"],
      groups: FG.map((g) => { const v = R.groups[g], all = v.plant + v.animal, sh = all ? v.plant / all : 0; return { g, name: FG_NAME[lang][g], t: t(all, lang, 0), share: pct(sh, lang, 0), frac: sh }; }),
      keyTitle: Wf.keyTitle, key: Wf.key, takeaway: Wf.takeaway, foot: foot(3, Wf.source) },
    pt: { eyebrow: Pt.eyebrow, title: Pt.title, sub: Pt.sub, byGroup: `Protein Tracker · ${fr ? "par groupe" : "by group"}`,
      plantLabel: fr ? "Part végétale de toutes les protéines" : "Plant share of all protein", ratio: pct(R.pt, lang),
      classes: CLASSES.map((c) => ({ id: c, name: CLASS[c], frac: R.byClass[c] / R.prot, pct: pct(R.byClass[c] / R.prot, lang), t: t(R.byClass[c], lang) })),
      subTitle: Pt.subTitle,
      subs: SUBS.map(({ group, subs }) => ({ id: group, name: CLASS[group], items: subs.filter((k) => R.bySub[k]).map((k) => ({ name: SUB_NAME[lang][k], t: t(R.bySub[k], lang), pct: pct(R.bySub[k] / R.prot, lang, 0), frac: R.bySub[k] / maxS })) })),
      keyTitle: Pt.keyTitle, key: Pt.key, takeaway: Pt.takeaway, foot: foot(4, Pt.source) },
    levers: { eyebrow: L.eyebrow, title: L.title, sub: L.sub, head: L.head,
      rows: SCEN.map((x) => ({ label: L.rows[x.id], wwfName: L.wwfName[x.wwf], wFrom: pct(R[x.wwf], lang), wTo: pct(x.r[x.wwf], lang), wPts: pts(x.r[x.wwf] - R[x.wwf], lang),
        pFrom: pct(R.pt, lang), pTo: pct(x.r.pt, lang), pPts: pts(x.r.pt - R.pt, lang) })),
      today: [L.today, `FG1 ${pct(R.fg1, lang)} · FG2 ${pct(R.fg2, lang)}`, pct(R.pt, lang)],
      keyTitle: L.keyTitle, key: L.key, takeaway: L.takeaway, foot: foot(13, L.source) },
    splits: splitPages(lang).map((m, k) => ({ ...m, foot: foot(5 + k, m.source) })),
  };
}

// ------------------------------------------------------------ scope statement, one A4 page
function statement(lang) {
  const fr = lang === "fr";
  const dIng = D.ingredients === "declined", dW = D.weight === "declined", dP = D.protein === "declined";
  const declinedN = [dIng, dW, dP].filter(Boolean).length;
  const n = IN_PT.length, nWwf = P.filter((p) => p.res.inWwf).length;
  const out = P.filter((p) => !p.res.inPt || !p.res.inWwf);
  const why = { non_food: fr ? "non alimentaire : hors des deux périmètres" : "non-food: out of both scopes",
    beverage: fr ? "liste d'exclusion WWF, soda : exclu de WWF seulement" : "WWF exclusion list, soft drink: excluded from WWF only",
    alcohol: fr ? "liste d'exclusion WWF, alcool : exclu de WWF seulement" : "WWF exclusion list, alcohol: excluded from WWF only" };
  const src = (k) => count("protSrc", k), spl = (k) => count("split", k), rt = (k) => count("route", k);
  const sec = (h, body) => `<section class="sec"><h2>${esc(h)}</h2>${body}</section>`;
  const li = (xs) => `<ul>${xs.map((x) => `<li>${x}</li>`).join("")}</ul>`;
  const body = [
    sec(fr ? "1. Périmètre couvert" : "1. Scope covered", li([
      fr ? `<b>${P.length}</b> produits reçus dans le fichier catalogue de Harbour Market, ventes sur douze mois.` : `<b>${P.length}</b> products received in the Harbour Market catalogue file, sales over twelve months.`,
      fr ? `<b>WWF : ${nWwf} produits</b>, après la liste d'exclusion WWF.` : `<b>WWF: ${nWwf} products</b>, after the WWF exclusion list.`,
      fr ? `<b>Protein Tracker : ${n} produits</b>, toute l'alimentation et les boissons.` : `<b>Protein Tracker: ${n} products</b>, all food and drink.`,
    ]) + `<table><thead><tr><th>${fr ? "Hors périmètre" : "Out of scope"}</th><th>WWF</th><th>Protein Tracker</th><th>${fr ? "Motif" : "Reason"}</th></tr></thead><tbody>${out.map((p) => `<tr><td class="mono">${esc(lang === "fr" ? p.fr.till_label : p.raw.till_label)}</td><td>${fr ? "exclu" : "out"}</td><td>${p.res.inPt ? (fr ? "inclus" : "in") : (fr ? "exclu" : "out")}</td><td>${esc(why[p.res.excl])}</td></tr>`).join("")}</tbody></table>`),
    sec(fr ? "2. Approche produit par produit" : "2. Product-level approach", li([
      fr ? "Chaque produit est classé individuellement, par son code-barres : produit simple ou composé, groupe d'aliments FG1 à FG7, origine végétale ou animale, sous-groupe ; les composés par catégorie (viande, produits de la mer, végétarien, végétalien)." : "Every product is classified individually, by its barcode: whole or composite, food group FG1 to FG7, plant or animal origin, sub-group; composites by category (meat-based, seafood-based, vegetarian, vegan).",
      fr ? `Sources de classement : base de référence Altera (${rt("reference")}), puis modèle de langage (${rt("model")}), chaque champ validé contre le vocabulaire autorisé. Les cas difficiles et les plus gros produits sont relus une seconde fois par IA. L'exactitude est mesurée à la main, ligne par ligne, sur un échantillon de contrôle scellé avant la revue : 300 à 500 produits tirés au hasard, les 100 produits les plus lourds en tonnes de protéines et les 3 meilleures ventes de chaque catégorie.` : `Classification sources: Altera reference database (${rt("reference")}), then the language model (${rt("model")}), every field validated against the allowed vocabulary. Hard cases and the largest products are read a second time by AI. Accuracy is measured by hand, row by row, on a control sample sealed before review: 300 to 500 products drawn at random, the 100 heaviest products in tonnes of protein and the 3 best sellers of every category.`,
      fr ? "Règles appliquées par l'assembleur : aucun groupe d'aliments sur un composé, sous-groupes en FG1, FG2, FG3 et FG5 seulement, facteur laitier ×10 réservé au fromage (1 produit)." : "Rules applied by the assembler: no food group on a composite, sub-groups only in FG1, FG2, FG3 and FG5, dairy factor ×10 reserved for cheese (1 product).",
    ])),
    sec(fr ? "3. Données utilisées" : "3. Data used", li([
      fr ? "Fichier catalogue du distributeur, 13 colonnes : code-barres, libellés, marque, rayon, segment, poids net, ingrédients, valeurs nutritionnelles, unités vendues." : "Retailer catalogue file, 13 columns: barcode, labels, brand, department, segment, net weight, ingredients, nutrition values, units sold.",
      fr ? `Teneurs en protéines, chacune avec sa source : déclarée et contrôlée (${src("declared")}), base de référence Altera (${src("reference")}), Open Food Facts (${src("off")}), NEVO (${src("nevo")}), CIQUAL (${src("ciqual")}). Avant tout classement, chaque produit est cherché dans Open Food Facts par code-barres, puis dans NEVO et la table nationale (CIQUAL en France) par nom.` : `Protein contents, each with its source: declared and checked (${src("declared")}), Altera reference database (${src("reference")}), Open Food Facts (${src("off")}), NEVO (${src("nevo")}), CIQUAL (${src("ciqual")}). Before any classification, every product is looked up in Open Food Facts by barcode, then in NEVO and the national table (CIQUAL in France) by name.`,
      fr ? `Partage végétal / animal : une seule origine (${spl("one_side")}), liste d'ingrédients (${spl("ingredients")}), convention 50/50 (${spl("convention")}), suit son groupe (${spl("group")}), sans protéines (${spl("zero")}). Niveau de donnée A : ${pct(R.levelA, lang, 0)} des protéines.` : `Plant / animal split: single origin (${spl("one_side")}), ingredient list (${spl("ingredients")}), 50/50 convention (${spl("convention")}), follows its group (${spl("group")}), no protein (${spl("zero")}). Data level A: ${pct(R.levelA, lang, 0)} of the protein.`,
      fr ? "Chaque teneur déclarée est confrontée à Open Food Facts par code-barres. Le ratio d'un aliment NEVO n'est emprunté que s'il concorde avec la teneur et la nature du produit ; sinon, la convention 50/50 s'applique au niveau B." : "Every declared protein value is held against Open Food Facts by barcode. A NEVO food's ratio is borrowed only when it agrees with the product's content and nature; otherwise the 50/50 convention applies, at level B.",
    ])),
    sec(fr ? "4. Hypothèses de volumes" : "4. Volume assumptions", li([
      fr ? "Volumes réels fournis par le distributeur : unités vendues aux consommateurs sur douze mois. Aucun volume estimé." : "Real volumes supplied by the retailer: consumer units sold over twelve months. No volume estimated.",
      fr ? `Masse vendue = unités × poids net qualifié : ${t(R.mass, lang, 0)} sur le périmètre Protein Tracker. ${dW ? "Un poids net manquant est resté vide à votre demande : ce produit n'entre pas dans les tonnes." : "Un poids net manquant a été lu sur le libellé caisse (0,175 kg)."}` : `Mass sold = units × qualified net weight: ${t(R.mass, lang, 0)} on the Protein Tracker scope. ${dW ? "One missing net weight was left empty at your request: that product is left out of the tonnes." : "One missing net weight was read from the till label (0.175 kg)."}`,
      fr ? `Anomalies tranchées avant calcul : une liste d'ingrédients d'un autre produit (${dIng ? "conservée" : "remplacée par code-barres"}), un poids net manquant (${dW ? "laissé vide" : "lu sur le libellé caisse"}), une teneur saisie par paquet (${dP ? "conservée telle que déclarée" : "remplacée par CIQUAL"}). L'onglet Data du classeur porte la source de chaque teneur.` : `Anomalies decided before calculation: an ingredient list of another product (${dIng ? "kept as received" : "replaced by barcode"}), a missing net weight (${dW ? "left empty" : "read from the till label"}), a content entered per pack (${dP ? "kept as declared" : "replaced from CIQUAL"}). The workbook's Data tab carries the source of every content.`,
      fr ? `Hypothèses de travail ouvertes : ${declinedN ? `${declinedN} valeur${declinedN > 1 ? "s" : ""} conservée${declinedN > 1 ? "s" : ""} telle${declinedN > 1 ? "s" : ""} que reçue${declinedN > 1 ? "s" : ""}, à confirmer avec le distributeur.` : "aucune."}` : `Open working assumptions: ${declinedN ? `${declinedN} value${declinedN > 1 ? "s" : ""} kept as received, to confirm with the retailer.` : "none."}`,
    ])),
  ].join("");
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>${CSS}
@page{size:A4;margin:0}
.page{width:210mm;height:297mm;padding:16mm 17mm 0}
.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid var(--ink);padding-bottom:12px}
.top img{height:40px;margin:-8px -10px 0 0;mix-blend-mode:multiply}
h1.disp{font-size:34px;margin-top:8px}
.meta{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:14px 0 6px;font-size:11px}
.meta div{background:var(--white);border:1px solid var(--line);border-radius:10px;padding:8px 10px}
.meta span{display:block;font-size:9px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:var(--muted);margin-bottom:2px}
.sec{margin-top:13px}
.sec h2{font-family:Archivo;font-weight:800;font-size:15px;margin-bottom:5px}
ul{padding-left:16px;font-size:11.4px;line-height:1.5;color:var(--text)}
li{margin-top:3px}
table{width:100%;border-collapse:collapse;margin-top:8px;font-size:10.5px}
th{text-align:left;font-size:9px;letter-spacing:0.1em;text-transform:uppercase;color:var(--muted);border-bottom:1px solid var(--ink);padding:5px 6px}
td{padding:5px 6px;border-bottom:1px solid var(--line)}
.mono{font-family:ui-monospace,Menlo,monospace;font-size:10px}
.foot{position:absolute;left:17mm;right:17mm;bottom:11mm;border-top:1px solid var(--line);padding-top:7px;font-size:9px;color:var(--faint);display:flex;justify-content:space-between;gap:20px}
</style></head><body><section class="page">
<div class="top"><div><div class="eyebrow">WWF Planet-Based Diets · Appendix A, ${fr ? "onglet" : "tab"} 6</div><h1 class="disp">${fr ? "Déclaration de périmètre" : "Scope statement"}</h1></div><img src="${LOGO}" alt="Altera"></div>
<div class="meta"><div><span>${fr ? "Distributeur" : "Retailer"}</span>Harbour Market</div><div><span>${fr ? "Période" : "Period"}</span>${fr ? "12 mois de ventes" : "12 months of sales"}</div><div><span>${fr ? "Préparé par" : "Prepared by"}</span>Altera AI</div><div><span>Date</span>${DATE[lang]}</div></div>
${body}
<div class="foot"><span>${esc(CREDIT[lang])}</span><span>Altera · ${fr ? "Déclaration de périmètre" : "Scope statement"} · 1 / 1</span></div>
</section></body></html>`;
}

// ------------------------------------------------------------ print
const tmp = mkdtempSync(join(tmpdir(), "altera-docs-"));
for (const f of readdirSync(join(ROOT, "public/downloads"))) if (f.endsWith(".pdf")) unlinkSync(join(ROOT, "public/downloads", f)); // an earlier layout
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
try {
  for (const variant of VARIANTS) {
    useVariant(variant);
    // the levers' key point names dairy as the first lever: it must stay true
    const best = SCEN.reduce((a, b) => (b.r.pt - R.pt > a.r.pt - R.pt ? b : a));
    if (best.id !== "milk") throw new Error(`${variant}: the first lever is ${best.id}, not dairy`);
    const dir = join(ROOT, "public/downloads", variant);
    mkdirSync(dir, { recursive: true });
    const slides = join(ROOT, "scripts/out/slides");
    mkdirSync(slides, { recursive: true });
    for (const lang of ["en", "fr"]) {
      const model = JSON.stringify(deck(lang), null, 1);
      if (/[\u2013\u2014\u2212]/.test(model)) throw new Error(`${variant}/${lang}: a dash glyph is in the deck`);
      writeFileSync(join(slides, `${variant}_${lang}.json`), model);
    }
    for (const lang of ["en", "fr"]) {
      for (const [name, html, opts, pages] of [
        [`HarbourMarket_Insights_Report_${lang.toUpperCase()}.pdf`, report(lang), { width: "1280px", height: "720px" }, PAGES],
      ]) {
        if (/[\u2013\u2014\u2212]/.test(html)) throw new Error(`${variant}/${name}: a dash glyph is in the text`);
        if (/\bd[ée]mo|fictiti|fictif/i.test(html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " "))) throw new Error(`${variant}/${name}: the word demo or fictitious is in the text`);
        const file = join(tmp, `${variant}_${name.replace(".pdf", ".html")}`);
        writeFileSync(file, html);
        const page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 720 });
        await page.goto(pathToFileURL(file).href, { waitUntil: "networkidle0" });
        await page.evaluate(() => document.fonts.ready);
        // every page keeps its content inside its frame, clear of the takeaway bar
        const problems = await page.$$eval(".page", (xs) => xs.map((p, i) => {
          const r = p.getBoundingClientRect();
          const kids = [...p.querySelectorAll("*")].filter((e) => !e.closest(".foot") && !e.closest(".take"));
          const bottom = Math.max(...kids.map((e) => e.getBoundingClientRect().bottom));
          const take = p.querySelector(".take") ?? p.querySelector(".foot");
          const limit = take ? take.getBoundingClientRect().top - 8 : r.bottom;
          return bottom > limit ? `page ${i + 1}: content runs ${Math.round(bottom - limit)}px too low` : null;
        }).filter(Boolean));
        const count = await page.$$eval(".page", (xs) => xs.length);
        if (count !== pages) problems.push(`${count} pages, expected ${pages}`);
        if (problems.length) throw new Error(`${variant}/${name}: ${problems.join("; ")}`);
        await page.pdf({ path: join(dir, name), printBackground: true, preferCSSPageSize: true, ...opts });
        await page.close();
      }
    }
    console.log(`  ${variant}: WWF FG1 ${pct(R.fg1, "en")} · Protein Tracker ${pct(R.pt, "en")} -> public/downloads/${variant}/ (2 PDFs)`);
  }
} finally {
  await browser.close();
}
