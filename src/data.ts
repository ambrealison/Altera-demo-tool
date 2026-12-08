// The catalogue (scripts/build_dataset.py): 30 real products, a fictitious retailer.
import raw from "./data/catalogue.json";
import google from "./data/google.json";
import type { Anomaly, AnomalyId, Decisions, Lang, Product, PtClass, PtSub, RawRow, Review } from "./types";

interface Catalogue {
  columns: (keyof RawRow)[];
  fr: { columns: string[]; segments: Record<string, string>; departments: Record<string, string> };
  products: (Product & { key: string })[];
  anomalies: Anomaly[];
  review: Review;
  coverage: Record<string, number>;
}
const CAT = raw as unknown as Catalogue;

export const COLUMNS = CAT.columns;
/** Column names as each demo file spells them: the French file has French headers. */
export const COLUMN_NAMES: Record<Lang, string[]> = { en: CAT.columns, fr: CAT.fr.columns };
export const segment = (s: string, lang: Lang) => (lang === "fr" ? CAT.fr.segments[s] ?? s : s);
/** A product's till label, name and ingredients, as the demo file of that language gives them. */
export const tillLabel = (p: Product, lang: Lang) => (lang === "fr" ? p.fr.till_label : p.raw.till_label);
export const productName = (p: Product, lang: Lang) => (lang === "fr" ? p.fr.product_name : p.raw.product_name);
export const ingredients = (p: Product, lang: Lang) => (lang === "fr" ? p.fr.ingredients : p.raw.ingredients);
export const PRODUCTS = CAT.products;
export const ANOMALIES = CAT.anomalies;
export const REVIEW = CAT.review;
/** The coverage questionnaire: the share of each department's sales the file holds. */
export const COVERAGE = CAT.coverage;
export const DEPARTMENTS = Object.keys(COVERAGE);
export const byKey = (k: string) => PRODUCTS.find((p) => p.key === k)!;
/** The ingredient list the engine reads: the file's, or the one Open Food Facts added. */
export const ingredientsUsed = (p: Product, lang: Lang) => (lang === "fr" ? p.fr.ingredients : p.raw.ingredients) || (p.added ? p.added[lang] : "");
export const N = PRODUCTS.length;
export const IN_PT = PRODUCTS.filter((p) => p.res.inPt);
export const IN_WWF = PRODUCTS.filter((p) => p.res.inWwf);
/** One demo file per language: the French one has French headers, semicolons and decimal commas. */
export const DEMO_FILES: Record<Lang, string> = { en: "harbour_market_catalogue.csv", fr: "catalogue_harbour_market.csv" };
export const BOOKING_URL = "https://calendar.google.com/appointments/schedules/AcZssZ3Ft80cRX9S775isS1JromPC4cnU7qQvtdJC6jh7ePlIEe8xlKqjuxUsqtR-qw30JNnPhbFGbyO";
// ------------------------------------------------------------ the presenter's decisions
/** The anomalies in a fixed order: the deliverables were built for each combination of decisions. */
export const ANOMALY_ORDER: AnomalyId[] = ["ingredients", "weight", "protein"];
export const variantKey = (d: Decisions) => ANOMALY_ORDER.map((id) => (d[id] === "declined" ? "d" : "a")).join("");

/** The products once the presenter has decided: a declined correction keeps the value as received. */
export function productsFor(d: Decisions): (Product & { key: string })[] {
  return PRODUCTS.map((p, i) => {
    const a = ANOMALIES.find((x) => x.row === i && d[x.id] === "declined");
    return a ? { ...p, res: { ...p.res, ...a.declined } } : p;
  });
}

/** The report opens as Google Slides and the two workbooks as Google Sheets, prepared for each combination of
 *  decisions (src/data/google.json, built by scripts/build_slides.py and uploaded to Drive); the line-level file
 *  and the scope statement are downloaded. */
const slides = (id: string) => `https://docs.google.com/presentation/d/${id}/edit?usp=sharing`;
const sheets = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit?usp=sharing`;
export const downloads = (d: Decisions) => {
  const key = variantKey(d);
  const v = `downloads/${key}`;
  const g = (google.variants as Record<string, { report: Record<Lang, string>; workbook: string; adjust: string }>)[key];
  return {
    report: { en: slides(g.report.en), fr: slides(g.report.fr) },
    workbook: "https://docs.google.com/spreadsheets/d/1jxswP0s-XHCll_IQSgvlk0IpZSJFkTTw94ybYhLAnBU/edit?gid=445497514#gid=445497514",
    adjust: sheets(g.adjust),
    csv: `${v}/HarbourMarket_products.csv`,
    scope: { en: `${v}/HarbourMarket_Scope_Statement_EN.pdf`, fr: `${v}/HarbourMarket_Scope_Statement_FR.pdf` },
  };
};

// ------------------------------------------------------------ the file the presenter drops
/** The delimiter of a CSV, read from its header line: semicolon (French exports) or comma. */
export function delimiterOf(text: string): string {
  const head = text.split(/\r?\n/, 1)[0];
  return (head.match(/;/g)?.length ?? 0) > (head.match(/,/g)?.length ?? 0) ? ";" : ",";
}

/** Minimal CSV parser: one delimiter, double quotes, embedded quotes and delimiters. */
export function parseCsv(text: string, delim = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

/** The demo is scripted on its two files: same header (English or French), same barcodes, same row count. */
export function isDemoFile(text: string): boolean {
  const clean = text.replace(/^\uFEFF/, "");
  const rows = parseCsv(clean, delimiterOf(clean));
  if (rows.length !== N + 1) return false;
  if (!Object.values(COLUMN_NAMES).some((cols) => rows[0].join("|") === cols.join("|"))) return false;
  const eans = new Set(rows.slice(1).map((r) => r[0]));
  return PRODUCTS.every((p) => eans.has(p.raw.ean));
}

// ------------------------------------------------------------ the two ratios
const kg = (p: Product) => Number(p.raw.units_sold_12m) * (p.res.weightKg || 0);

export const FOOD_GROUPS = ["FG1", "FG2", "FG3", "FG4", "FG5", "FG6", "FG7"];
export const PT_CLASSES: PtClass[] = ["animal_core", "composite", "plant_non_core", "plant_core"];
/** The sub-groups of the two core groups, in reading order. */
export const PT_SUBS: { group: PtClass; subs: PtSub[] }[] = [
  { group: "plant_core", subs: ["beans_pulses", "nuts_seeds", "spreads", "plant_alternatives"] },
  { group: "animal_core", subs: ["milk_yoghurts", "red_meat", "poultry", "eggs", "fish_seafood", "cheese", "other_animal"] },
];

/** factor: 1 for the provisional ratio (the file received); 1 / coverage of the department for the final ratio. */
function compute(products: (Product & { key: string })[], factor: (p: Product) => number = () => 1) {
  const inPt = products.filter((p) => p.res.inPt);
  const inWwf = products.filter((p) => p.res.inWwf);
  // Protein Tracker: tonnes of protein, across all food
  let prot = 0, plant = 0, levelA = 0;
  const byClass = Object.fromEntries(PT_CLASSES.map((c) => [c, 0])) as Record<PtClass, number>;
  const bySub: Partial<Record<PtSub, number>> = {};
  for (const p of inPt) {
    const t = (kg(p) * factor(p) * p.res.prot) / 100;
    prot += t; plant += t * p.res.plant;
    byClass[p.res.pt!] += t;
    if (p.res.level === "A") levelA += t;
    if (p.res.ptSub) bySub[p.res.ptSub] = (bySub[p.res.ptSub] ?? 0) + t;
  }
  // WWF: tonnes of product, whole products by food group in dairy equivalents, composites apart
  const groups = Object.fromEntries(FOOD_GROUPS.map((g) => [g, { plant: 0, animal: 0 }])) as Record<string, { plant: number; animal: number }>;
  const cats: Record<string, number> = { meat_based: 0, seafood_based: 0, vegetarian: 0, vegan: 0 };
  let whole = 0, composite = 0;
  for (const p of inWwf) {
    const t = (kg(p) * factor(p)) / 1000;
    const w = p.res.wwf!;
    if (w.struct === "composite") { composite += t; cats[w.cat!] += t; continue; }
    whole += t;
    const eq = t * p.res.dairy;
    groups[w.fg!][w.origin === "plant" ? "plant" : "animal"] += eq;
  }
  const share = (g: string[]) => {
    const pl = g.reduce((a, k) => a + groups[k].plant, 0), tot = g.reduce((a, k) => a + groups[k].plant + groups[k].animal, 0);
    return tot ? pl / tot : 0;
  };
  return {
    pt: { ratio: plant / prot, protT: prot / 1000, plantT: plant / 1000, levelA: levelA / prot, byClass: Object.fromEntries(PT_CLASSES.map((c) => [c, byClass[c] / prot])) as Record<PtClass, number>,
      bySub: Object.fromEntries(Object.entries(bySub).map(([k, v]) => [k, v / 1000])) as Partial<Record<PtSub, number>> },
    wwf: { fg1: share(["FG1"]), fg2: share(["FG2"]), diet: share(FOOD_GROUPS), groups, cats, wholeT: whole, compositeT: composite, compositeShare: composite / (whole + composite) },
    massT: inPt.reduce((a, p) => a + kg(p) * factor(p), 0) / 1000,
  };
}
const stretch = (p: Product) => 1 / (COVERAGE[p.raw.department] ?? 1);
export type Results = ReturnType<typeof compute>;
export const resultsFor = (d: Decisions): Results => compute(productsFor(d));
/** The final ratio: every department stretched by its coverage. */
export const finalFor = (d: Decisions): Results => compute(productsFor(d), stretch);
/** The share of the food sales the file holds, by weight: below 80 %, no protein assessment. */
export const heldFor = (d: Decisions) => {
  const inPt = productsFor(d).filter((p) => p.res.inPt);
  return inPt.reduce((a, p) => a + kg(p), 0) / inPt.reduce((a, p) => a + kg(p) * stretch(p), 0);
};
export const MIN_HELD = 0.8;
export const RESULTS = resultsFor({});
export const PHD = { fg1: 0.6, diet: 0.74 };

export const fmtNum = (v: number, lang: string, d = 1) => v.toLocaleString(lang === "fr" ? "fr-FR" : "en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtPct = (v: number, lang: string, d = 1) => `${fmtNum(v * 100, lang, d)}${lang === "fr" ? " %" : "%"}`;
export const fmtInt = (v: number, lang: string) => Math.round(v).toLocaleString(lang === "fr" ? "fr-FR" : "en-GB");
