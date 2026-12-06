// The scripts the demo plays when the presenter presses a button. Nothing is computed by a
// remote service: every result was prepared from the catalogue, and each script only paces
// its arrival, with the engine log a real run would print.
import type { Event } from "./runner";
import { spread } from "./runner";
import type { Decisions, Lang, Product } from "./types";
import { ANOMALIES, COLUMNS, COLUMN_NAMES, COVERAGE, DEPARTMENTS, IN_PT, N, PRODUCTS, REVIEW, byKey, fmtNum, fmtPct, finalFor, heldFor, resultsFor, tillLabel } from "./data";
import built from "./data/deliverables.json";

const idx = (key: string) => PRODUCTS.findIndex((p) => p.key === key);
const P = (key: string) => PRODUCTS[idx(key)];
const label = (p: Product, lang: Lang) => tillLabel(p, lang);
// WWF sub-groups, origins and composite categories in the terms of the Altera glossary
const SUB: Record<Lang, Record<string, string>> = {
  en: {
    red_meat: "Red meat", poultry: "Poultry", fish_shellfish: "Fish & Shellfish", eggs: "Eggs", dairy: "Dairy", animal_fat: "Animal-Based Fats", plant_fat: "Plant-Based Fats",
    pulses: "Pulses", alternative_products: "Alternative Products", tofu_tempeh_seitan: "Tofu, tempeh & seitan", nuts: "Nuts", dairy_alternatives: "Dairy Alternatives",
    refined_grain: "Refined grain", whole_grain: "Whole grain",
  },
  fr: {
    red_meat: "Viande rouge", poultry: "Volaille", fish_shellfish: "Poissons et fruits de mer", eggs: "Œufs", dairy: "Produits laitiers", animal_fat: "Graisses animales", plant_fat: "Graisses végétales",
    pulses: "Légumineuses", alternative_products: "Produits alternatifs", tofu_tempeh_seitan: "Tofu, tempeh et seitan", nuts: "Fruits à coque", dairy_alternatives: "Alternatives laitières",
    refined_grain: "Céréales raffinées", whole_grain: "Céréales complètes",
  },
};
const ORIGIN: Record<Lang, Record<string, string>> = { en: { plant: "Plant-based", animal: "Animal-based" }, fr: { plant: "Végétal", animal: "Animal" } };
const CAT: Record<Lang, Record<string, string>> = {
  en: { meat_based: "Meat-based", seafood_based: "Seafood-based", vegetarian: "Vegetarian", vegan: "Vegan" },
  fr: { meat_based: "À base de viande", seafood_based: "À base de produits de la mer", vegetarian: "Végétarien", vegan: "Végétalien" },
};
const CLS: Record<string, string> = { animal_core: "Animal core", composite: "Animal-plant-based composite", plant_non_core: "Plant-based non-core", plant_core: "Plant-based core" };

/** The WWF classification of a product, in words: food group, sub-group, origin. */
export function wwfText(p: Product, lang: Lang, withOrigin = true): string {
  const w = p.res.wwf;
  const fr = lang === "fr";
  if (!w) return p.res.excl === "alcohol" ? (fr ? "Liste d'exclusion (alcool)" : "Exclusion list (alcohol)") : (fr ? "Liste d'exclusion (soda)" : "Exclusion list (soft drink)");
  if (w.struct === "composite") return `${fr ? "Produit composé" : "Composite product"} · ${CAT[lang][w.cat!]}`;
  return [w.fg, w.sub ? SUB[lang][w.sub] : null, withOrigin ? ORIGIN[lang][w.origin!] : null].filter(Boolean).join(" · ");
}

export interface Script { events: Event[]; total: number }

// ------------------------------------------------------------ 1 · import
export function importScript(bytes: number, lang: Lang, name: string, delim: string): Script {
  const fr = lang === "fr";
  return {
    total: 3400,
    events: [
      { at: 150, log: { tag: "file", text: `${name} ${fr ? "reçu" : "received"} · ${fmtNum(bytes / 1024, lang, 1)} ${fr ? "Ko" : "KB"}` } },
      { at: 900, log: { tag: "file", text: fr ? "Archivé tel que reçu, en lecture seule · sha256 3f9a…c21e" : "Archived as received, read-only · sha256 3f9a…c21e" } },
      { at: 1700, log: { tag: "file", text: fr ? `UTF-8 · séparateur "${delim}" · ${N} lignes · ${COLUMNS.length} colonnes` : `UTF-8 · delimiter "${delim}" · ${N} rows · ${COLUMNS.length} columns` } },
      { at: 2500, log: { tag: "file", text: fr ? "En-tête conforme au modèle d'import Altera · travail sur une copie" : "Header matches the Altera import template · working on a copy" } },
      { at: 3200, mark: "imported" },
    ],
  };
}

// ------------------------------------------------------------ 2 · data checks
export const FILL = COLUMNS.map((c, i) => ({ col: c, i, rate: PRODUCTS.filter((p) => p.raw[c] !== "").length / N }));

export function checksScript(lang: Lang): Script {
  const fr = lang === "fr";
  const ev: Event[] = [{ at: 150, log: { tag: "file", text: fr ? `Inventaire de ${COLUMNS.length} colonnes sur ${N} lignes` : `Inventory of ${COLUMNS.length} columns over ${N} rows` } }];
  const shown = FILL.filter((f) => f.rate < 1);
  spread(shown.length, 500, 2100, 3).forEach((at, i) => ev.push({ at, log: { tag: "file", text: `${COLUMN_NAMES[lang][shown[i].i]}${fr ? " :" : ":"} ${fmtPct(shown[i].rate, lang, 0)} ${fr ? "rempli" : "filled"}` } }));
  const w = ANOMALIES.find((x) => x.id === "weight")!;
  ev.push(
    { at: 2300, mark: "fill" },
    { at: 2700, log: { tag: "ean", text: fr ? `${N} codes-barres vérifiés par la clé de contrôle GS1 : tous valides · aucun doublon` : `${N} barcodes checked against the GS1 check digit: all valid · no duplicates` } },
    { at: 3200, mark: "gap:weight", log: { tag: "weight", text: fr ? `${N - 1} poids nets sur ${N} · ${label(PRODUCTS[w.row], lang)} sans poids` : `${N - 1} of ${N} net weights · ${label(PRODUCTS[w.row], lang)} has none` } },
    { at: 3800, log: { tag: "scope", text: fr ? `${label(P("lotus"), lang)} → non alimentaire, hors des deux périmètres` : `${label(P("lotus"), lang)} → non-food, out of both scopes` } },
    { at: 4300, log: { tag: "scope", text: fr ? `Liste d'exclusion WWF : ${label(P("cola"), lang)} (soda), ${label(P("beer"), lang)} (alcool)` : `WWF exclusion list: ${label(P("cola"), lang)} (soft drink), ${label(P("beer"), lang)} (alcohol)` } },
    { at: 4800, mark: "scope", log: { tag: "scope", text: fr ? `Périmètre Protein Tracker : ${IN_PT.length} produits, toute l'alimentation` : `Protein Tracker scope: ${IN_PT.length} products, all food` } },
  );
  return { events: ev, total: 5100 };
}

// ------------------------------------------------------------ 3 · databases
/** Open Food Facts by barcode for every food product, then NEVO and CIQUAL by name where it falls short. */
export const TABLE_ROWS = IN_PT.filter((p) => p.res.tables && (p.res.tables.nevo || p.res.tables.ciqual) && p.res.protSrc === "nevo");
export function enrichScript(lang: Lang): Script {
  const fr = lang === "fr";
  const ev: Event[] = [{ at: 150, log: { tag: "off", text: fr ? `${IN_PT.length} produits alimentaires cherchés dans Open Food Facts par code-barres` : `${IN_PT.length} food products looked up in Open Food Facts by barcode` } }];
  spread(IN_PT.length, 400, 3600, 7).forEach((at, i) => {
    const p = IN_PT[i];
    const a = ANOMALIES.find((x) => x.row === idx(p.key));
    ev.push({ at, mark: `db:${idx(p.key)}`, log: { tag: "off", text: `${p.res.ean} ${label(p, lang)} → ${fr ? "trouvé" : "found"}` } });
    if (a) ev.push({ at: at + 120, mark: `anom:${a.id}`, log: { tag: "warn", warn: true, text: `${label(p, lang)} · ${a.id}` } });
  });
  spread(TABLE_ROWS.length, 3900, 4800, 11).forEach((at, i) => {
    const p = TABLE_ROWS[i];
    ev.push({ at, mark: `tab:${idx(p.key)}`, log: { tag: "nevo", text: `${label(p, lang)} : NEVO ${p.res.tables!.nevo?.[0] ?? ""} → ${fmtNum(p.res.prot, lang)} g` } });
  });
  ev.push({ at: 5200, mark: "tables", log: { tag: "warn", warn: true, text: fr ? "3 valeurs attendent une décision" : "3 values need a decision" } });
  return { events: ev, total: 5500 };
}

// ------------------------------------------------------------ 4 · classification
export const CLASSIFY_CHECKS = 5;
export function classifyScript(lang: Lang): Script {
  const fr = lang === "fr";
  const ev: Event[] = [{ at: 150, log: { tag: "rules", text: fr ? `${IN_PT.length} produits à classer · base de référence Altera d'abord, puis modèle de langage pour le reste` : `${IN_PT.length} products to classify · Altera reference database first, then a language model for anything remaining` } }];
  const out = P("lotus");
  ev.push({ at: 350, mark: `cls:${idx(out.key)}`, log: { tag: "scope", text: fr ? `${label(out, lang)} → hors périmètre, non alimentaire : non classé` : `${label(out, lang)} → out of scope, non-food: not classified` } });
  const ref = IN_PT.filter((p) => p.res.route === "reference");
  const mod = IN_PT.filter((p) => p.res.route === "model");
  spread(ref.length, 600, 3300, 5).forEach((at, i) => {
    const p = ref[i];
    ev.push({ at, mark: `cls:${idx(p.key)}`, log: { tag: "ref", text: `${p.res.ean} ${label(p, lang)} → ${fr ? "connu" : "known"} · ${wwfText(p, lang)} | ${CLS[p.res.pt!]}` } });
  });
  ev.push({ at: 3600, log: { tag: "model", text: fr ? `${mod.length} produits lus un par un · WWF, puis Protein Tracker, puis le sous-groupe des produits core` : `${mod.length} products read one at a time · WWF, then the Protein Tracker, then the sub-group of core products` } });
  spread(mod.length, 3900, 7800, 11).forEach((at, i) => {
    const p = mod[i];
    ev.push({ at, mark: `cls:${idx(p.key)}`, log: { tag: "model", text: `${label(p, lang)} → ${wwfText(p, lang)} | ${CLS[(p.res.first ?? p.res).pt!]} · ${fmtNum(p.res.conf, lang, 2)}` } });
  });
  for (let i = 0; i < CLASSIFY_CHECKS; i++) ev.push({ at: 8200 + i * 380, mark: `chk:classify-${i}` });
  return { events: ev, total: 8200 + CLASSIFY_CHECKS * 380 + 200 };
}

// ------------------------------------------------------------ 5 · expert review
export const IMPROVEMENT = REVIEW.improvement.map(([k, as]) => ({ p: byKey(k), as }));
export const ACCURACY = REVIEW.accuracy.map((k) => byKey(k));
export function reviewScript(lang: Lang): Script {
  const fr = lang === "fr";
  const ev: Event[] = [{ at: 200, mark: "r1:sent", log: { tag: "review", text: fr ? `Tour 1 : ${IMPROVEMENT.length} produits envoyés au relecteur` : `Round 1: ${IMPROVEMENT.length} products sent to the reviewer` } }];
  spread(IMPROVEMENT.length, 400, 2300, 13).forEach((at, i) => ev.push({ at, mark: `rv:${IMPROVEMENT[i].p.key}` }));
  ev.push(
    { at: 3000, mark: "r1:back", log: { tag: "review", text: fr ? "Verdicts reçus, relus et tracés" : "Verdicts back, read and traced" } },
    { at: 3900, mark: "r1:applied" },
    { at: 4800, mark: "r2:done", log: { tag: "review", text: fr ? "Tour 2 : cohérence" : "Round 2: coherence" } },
    { at: 5600, mark: "r3:sent", log: { tag: "review", text: fr ? `Tour 3 : ${ACCURACY.length} produits tirés au hasard` : `Round 3: ${ACCURACY.length} products drawn at random` } },
  );
  spread(ACCURACY.length, 5800, 7300, 17).forEach((at, i) => ev.push({ at, mark: `rv:${ACCURACY[i].key}` }));
  ev.push({ at: 8100, mark: "r3:back", log: { tag: "review", text: fr ? "Verdicts reçus · exactitude mesurée" : "Verdicts back · accuracy measured" } });
  return { events: ev, total: 8500 };
}

// ------------------------------------------------------------ 6 · protein split
export const SPLIT_CHECKS = 2;
export function splitScript(lang: Lang, decisions: Decisions): Script {
  const fr = lang === "fr";
  const one = IN_PT.filter((p) => p.res.split === "one_side");
  const zero = IN_PT.filter((p) => p.res.split === "zero");
  const ev: Event[] = [{ at: 150, log: { tag: "split", text: fr ? `${one.length} produits d'une seule origine → 100 % végétal ou 100 % animal` : `${one.length} single-origin products → 100% plant or 100% animal` } }];
  spread(one.length, 300, 2600, 29).forEach((at, i) => ev.push({ at, mark: `split:${idx(one[i].key)}` }));
  zero.forEach((p) => ev.push({ at: 2800, mark: `split:${idx(p.key)}` }));
  const kept = decisions.ingredients === "declined";
  for (const [at, k] of [[3300, "nutella"], [3900, "pizza"], [4500, "lasagne"], [5100, "pringles"]] as [number, string][]) {
    ev.push({ at, mark: `split:${idx(k)}`, log: { tag: "split", text: `${label(P(k), lang)}${k === "nutella" && kept ? (fr ? " · liste telle que reçue" : " · list as received") : ""}` } });
  }
  for (let i = 0; i < SPLIT_CHECKS; i++) ev.push({ at: 5700 + i * 450, mark: `chk:split-${i}` });
  return { events: ev, total: 5700 + SPLIT_CHECKS * 450 + 200 };
}

// ------------------------------------------------------------ 7 · provisional ratios
export function ratiosScript(lang: Lang, decisions: Decisions): Script {
  const fr = lang === "fr";
  const R = resultsFor(decisions);
  const pc = (v: number, d = 1) => fmtPct(v, lang, d);
  return {
    total: 5200,
    events: [
      { at: 150, log: { tag: "calc", text: fr ? `Volumes contrôlés · masse vendue = unités × poids net · ${IN_PT.length} produits · ${fmtNum(R.massT, lang, 0)} t` : `Volumes checked · mass sold = units × net weight · ${IN_PT.length} products · ${fmtNum(R.massT, lang, 0)} t` } },
      { at: 900, log: { tag: "calc", text: fr ? "WWF · produits simples en tonnes, laitiers en équivalents lait (camembert ×10)" : "WWF · whole products in tonnes, dairy in dairy equivalents (camembert ×10)" } },
      { at: 1600, mark: "kpi:fg1", log: { tag: "calc", text: `WWF · FG1 ${pc(R.wwf.fg1)}` } },
      { at: 2200, mark: "kpi:fg2", log: { tag: "calc", text: `WWF · FG2 ${pc(R.wwf.fg2)}` } },
      { at: 2800, mark: "kpi:diet", log: { tag: "calc", text: `WWF · ${pc(R.wwf.diet)}` } },
      { at: 3600, mark: "kpi:pt", log: { tag: "calc", text: `Protein Tracker · ${pc(R.pt.ratio)}` } },
      { at: 4400, mark: "detail" },
    ],
  };
}

// ------------------------------------------------------------ 8 · final ratio
export function finalScript(lang: Lang, decisions: Decisions): Script {
  const fr = lang === "fr";
  const F = finalFor(decisions);
  const ev: Event[] = [{ at: 200, mark: "q:back", log: { tag: "scope", text: fr ? "Questionnaire de couverture reçu" : "Coverage questionnaire received" } }];
  spread(DEPARTMENTS.length, 400, 2800, 19).forEach((at, i) => ev.push({ at, mark: `cov:${DEPARTMENTS[i]}`, log: { tag: "scope", text: `${DEPARTMENTS[i]} ${fmtPct(COVERAGE[DEPARTMENTS[i]], lang, 0)}` } }));
  ev.push({ at: 3200, mark: "held", log: { tag: "scope", text: `${fmtPct(heldFor(decisions), lang)} ≥ 80%` } });
  (["fg1", "fg2", "diet", "pt"] as const).forEach((k, i) => ev.push({ at: 3700 + i * 450, mark: `fin:${k}`, log: { tag: "calc", text: `${k} ${fmtPct(k === "pt" ? F.pt.ratio : F.wwf[k], lang)}` } }));
  return { events: ev, total: 5600 };
}

// ------------------------------------------------------------ 9 · deliverables
// the workbook checks first, then the insights report, the workbook, the scope adjustment, the line-level file and the scope statement
export const DELIVER_CHECKS = 4;
export const DELIVER_TOTAL = 22000;
export const FILE_WINDOWS: [number, number][] = [[2400, 8200], [8200, 13600], [13600, 16200], [16200, 18800], [18800, 21600]];
export function deliverScript(lang: Lang, decisions: Decisions): Script {
  const fr = lang === "fr";
  const R = resultsFor(decisions);
  const f = fmtNum(built.formulas, lang, 0);
  const name = fr ? ["Rapport d'analyse", "Classeur", "Ajustement au périmètre", "Fichier ligne à ligne", "Déclaration de périmètre"] : ["Insights report", "Workbook", "Scope adjustment", "Line-level file", "Scope statement"];
  const steps: string[][] = fr ? [
    [`couverture, les ratios en un coup d'œil`, `le périmètre : ${IN_PT.length} produits, ${fmtNum(R.massT, lang, 0)} t`, "WWF par groupe d'aliments", "Protein Tracker par groupe et par sous-groupe", "du ratio provisoire au ratio final", "les leviers : 3 scénarios recalculés"],
    ["onglets Welcome, Protein Tracker, WWF, By category", "onglets By department, By brand, By product, Data", `${f} formules écrites · une seule saisie : les volumes`],
    ["couverture par rayon, en saisie", "ratios provisoire et final côte à côte"],
    [`${N} lignes · 30 colonnes, celles de l'onglet Data`, "source de chaque valeur écrite"],
    ["périmètre couvert · approche produit par produit", "données utilisées · hypothèses de volumes"],
  ] : [
    ["cover, the ratios at a glance", `the scope: ${IN_PT.length} products, ${fmtNum(R.massT, lang, 0)} t`, "WWF by food group", "Protein Tracker by group and sub-group", "from the provisional to the final ratio", "the levers: 3 scenarios recalculated"],
    ["tabs Welcome, Protein Tracker, WWF, By category", "tabs By department, By brand, By product, Data", `${f} formulas written · one input: volumes`],
    ["coverage by department, as input", "provisional and final ratios side by side"],
    [`${N} rows · 30 columns, those of the Data tab`, "source of every value written"],
    ["scope covered · product-level approach", "data used · volume assumptions"],
  ];
  const ev: Event[] = [];
  for (let i = 0; i < DELIVER_CHECKS; i++) ev.push({ at: 300 + i * 450, mark: `chk:deliver-${i}` });
  FILE_WINDOWS.forEach(([a, b], i) => {
    ev.push({ at: a, log: { tag: "out", text: `${name[i]} · ${fr ? "en cours" : "building"}…` } });
    spread(steps[i].length, a + 400, b - 700, 31 + i).forEach((at, j) => ev.push({ at, log: { tag: "out", text: `${name[i]} · ${steps[i][j]}` } }));
    ev.push({ at: b - 100, mark: `file:${i}` });
  });
  ev.push({ at: DELIVER_TOTAL - 200, mark: "refdb" });
  return { total: DELIVER_TOTAL, events: ev };
}
