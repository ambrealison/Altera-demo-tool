import type { ReactNode } from "react";
import type { Decisions, Lang } from "./types";
import { T, dept } from "./i18n";
import { ANOMALIES, PRODUCTS, fmtInt, fmtNum, fmtPct, ingredients, ingredientsUsed, productName, productsFor, tillLabel } from "./data";
import { wwfText } from "./engine";
import { IngredientsChip } from "./Ingredients";

export type View = "raw" | "checks" | "enrich" | "classify" | "split";

interface Props {
  view: View;
  lang: Lang;
  marks: Set<string>;
  busy: boolean;
  decisions: Decisions;
}

const anomalyOf = (row: number) => ANOMALIES.find((a) => a.row === row);
const Wait = ({ busy }: { busy: boolean }) => (busy ? <span className="dots"><i /><i /><i /></span> : <span>·</span>);
const short = (s: string, n = 26) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

/** The catalogue, row by row, showing what the engine has found so far. */
export function RowsTable({ view, lang, marks, busy, decisions }: Props) {
  const L = T[lang];
  const C = L.cols;
  const empty = <td className="empty">{L.emptyCell}</td>;
  const v = (s: string, render?: (s: string) => ReactNode) => (s === "" ? empty : <td>{render ? render(s) : s}</td>);
  const scoped = marks.has("scope") || view !== "checks";
  const dec = (x: string) => (lang === "fr" ? x.replace(".", ",") : x);
  const products = productsFor(decisions);
  const done = <span className="chip ok">✓</span>;
  const keptChip = <span className="chip warn">{lang === "fr" ? "conservé" : "kept"}</span>;
  const outRow = (i: number, name: ReactNode, span: number) => <tr key={i} className="out">{name}<td colSpan={span}>{L.outScope} · {lang === "fr" ? "non-alimentaire" : "non-food"}</td></tr>;

  const head: Record<View, string[]> = {
    raw: [C.ean, C.product, C.brand, C.dept, C.weight, "kcal", C.prot, C.units, C.ingr],
    checks: [C.ean, C.product, C.ingr, C.weight, C.units, ""],
    enrich: [C.product, C.off, C.added, C.prot, C.psrc],
    classify: [C.product, C.route, C.wwf, C.pt, C.sub, C.conf],
    split: [C.product, C.prot, C.split, C.level],
  };

  const row = (p: (typeof PRODUCTS)[number], i: number) => {
    const r = p.raw, s = products[i].res;
    const a = anomalyOf(i);
    const d = a ? decisions[a.id] : undefined;
    const flagged = view === "enrich" && a && !d && marks.has(`anom:${a.id}`);
    const out = scoped && !s.inPt;
    const cls = [out ? "out" : "", flagged ? "flag" : ""].join(" ");
    const name = <td><span className="pn" title={productName(p, lang)}>{tillLabel(p, lang)}</span></td>;

    if (view === "raw") return (
      <tr key={i} className={cls}>
        <td className="mono">{r.ean}</td>
        <td><span className="pn" title={tillLabel(p, lang)}>{productName(p, lang)}</span></td>
        <td>{r.brand}</td>
        <td>{dept(r.department, lang)}</td>
        {v(r.net_weight_kg, (x) => `${fmtNum(Number(x), lang, 3)} kg`)}
        {v(r.energy_kcal_100g, dec)}
        {v(r.protein_g_100g, dec)}
        <td className="num">{fmtInt(Number(r.units_sold_12m), lang)}</td>
        {v(ingredients(p, lang), (x) => <span className="chip ghosted">{fmtInt(x.length, lang)} {lang === "fr" ? "caractères" : "chars"}</span>)}
      </tr>
    );

    if (view === "checks") {
      const received = ingredients(p, lang);
      const ingr = received ? <span className="muted">{short(received)}</span> : <span className="chip ghosted">{L.emptyCell}</span>;
      const weight = r.net_weight_kg ? `${fmtNum(Number(r.net_weight_kg), lang, 3)} kg`
        : !s.inPt ? <span className="chip ghosted">{L.emptyCell}</span>
        : <span className={`chip ${marks.has("gap:weight") ? "warn" : "ghosted"}`}>{L.emptyCell}</span>;
      const status = !scoped ? null
        : !s.inPt ? <span className="chip">{L.outScope} · {lang === "fr" ? "non-alimentaire" : "non-food"}</span>
        : !s.inWwf ? <span className="chip warn">{L.excludedA} · WWF</span>
        : done;
      return (
        <tr key={i} className={cls}>
          <td className="mono">{r.ean}</td>{name}<td className="ingr">{ingr}</td><td>{weight}</td>
          <td className="num">{fmtInt(Number(r.units_sold_12m), lang)}</td><td>{status}</td>
        </tr>
      );
    }

    if (view === "enrich") {
      if (!s.inPt) return outRow(i, name, 4);
      const found = marks.has(`db:${i}`);
      const viaTable = s.protSrc === "nevo";
      const protKnown = a?.id === "protein" ? !!d : viaTable ? marks.has(`tab:${i}`) : found;
      const off = !found ? <Wait busy={busy} />
        : <span className={`chip ${s.enrich?.off === "found" ? "ok" : "warn"}`}>{s.enrich?.off === "found" ? L.offFound : L.offNoFigure}</span>;
      const chips = (s.enrich?.added ?? []).filter((k) => !(a?.id === "weight" && k === "weight")).map((k) => (
        k === "ingredients"
          ? <IngredientsChip key={k} label={<>+ {L.addedChips[k]}</>} list={ingredientsUsed(p, lang)} product={productName(p, lang)} ean={r.ean} lang={lang} />
          : <span className="chip plant" key={k}>+ {L.addedChips[k]}</span>
      ));
      const anomChip = a && marks.has(`anom:${a.id}`) ? (
        d === "accepted" && a.id === "ingredients"
          ? <IngredientsChip label={<>{L.addedChips.ingredients} ✓</>} list={lang === "fr" && a.toFr !== undefined ? a.toFr : a.to} product={productName(p, lang)} ean={r.ean} lang={lang} className="chip ok" />
        : d === "accepted" ? <span className="chip ok">{a.id === "weight" ? L.addedChips.weight : L.addedChips.protein} ✓</span>
        : d === "declined" ? keptChip
        : <span className="chip warn">{L.toReview}</span>
      ) : null;
      const added = found ? <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>{chips}{anomChip}{!chips.length && !anomChip && s.protSrc === "declared" ? <span className="chip ghosted">{lang === "fr" ? "protéines" : "protein"} {L.checked} ✓</span> : null}</span> : null;
      const prot = a?.id === "protein" && !d && marks.has("anom:protein") ? <span><s style={{ color: "var(--red)" }}>{a.from}</s> g</span>
        : protKnown ? <span><b>{fmtNum(s.prot, lang)}</b> g</span>
        : found && viaTable ? <Wait busy={busy} /> : null;
      const src = protKnown ? <span className={`chip ${s.protSrc === "declared" ? "" : "ok"}`} title={s.tables?.nevo?.[0] ?? s.tables?.ciqual?.[0]}>{L.sources[s.protSrc]}</span> : null;
      return <tr key={i} className={cls}>{name}<td>{off}</td><td>{added}</td><td>{prot}</td><td>{src}</td></tr>;
    }

    if (view === "classify") {
      const shown = marks.has(`cls:${i}`);
      if (!s.inPt) return outRow(i, name, 5);
      const wwf = s.wwf;
      const pt = s.pt!;
      const sub = s.ptSub;
      const wwfChip = !wwf ? <span className="chip">{L.excludedA}</span>
        : wwf.struct === "composite" ? <span className="chip composite">{L.composite} · {L.cats[wwf.cat!]}</span>
        : <span className={`chip ${wwf.origin}`}>{wwfText({ ...p, res: { ...s, wwf } }, lang, false)} · {L.origin[wwf.origin!]}</span>;
      return (
        <tr key={i} className={shown ? "fresh" : ""}>
          {name}
          {shown ? <>
            <td><span className={`chip ${s.route === "model" ? "ok" : "ink"}`}>{L.routes[s.route]}</span></td>
            <td>{wwfChip}</td>
            <td><span className={`chip ${pt}`}><i />{L.classes[pt]}</span></td>
            <td>{sub ? <span className="muted">{L.subs[sub]}</span> : null}</td>
            <td className="conf">{s.route === "model" ? fmtNum((s.first ?? s).conf, lang, 2) : <span className="chip ghosted">{lang === "fr" ? "connu" : "known"}</span>}</td>
          </> : <><td className="wait"><Wait busy={busy} /></td><td className="wait" /><td className="wait" /><td className="wait" /><td className="wait" /></>}
        </tr>
      );
    }

    // split: on the classes, protein content known since the databases step
    if (!s.inPt) return outRow(i, name, 3);
    const split = marks.has(`split:${i}`);
    const keptProt = a?.id === "protein" && d === "declined";
    return (
      <tr key={i} className={cls}>
        {name}
        <td><span><b>{fmtNum(s.prot, lang)}</b> g {keptProt ? keptChip : null}</span></td>
        <td style={{ minWidth: 190 }}>{split ? (s.split === "zero" ? <span className="chip ghosted">{L.splits.zero}</span> : (
          <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="split" style={{ width: 90 }}><i style={{ width: `${s.plant * 100}%`, background: "var(--plant)" }} /><i style={{ width: `${(1 - s.plant) * 100}%`, background: "var(--animal)" }} /></span>
            <span className="num">{fmtPct(s.plant, lang, 0)}</span>
            <span className="chip ghosted">{L.splits[s.split]}</span>
          </span>
        )) : <Wait busy={busy} />}</td>
        <td>{split && s.level ? <span className={`chip ${s.level === "A" ? "ink" : "warn"}`}>{s.level}</span> : null}</td>
      </tr>
    );
  };

  return (
    <div className="card tablecard">
      <div className="tscroll">
        <table className={`data v-${view}`}>
          <thead><tr>{head[view].map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
          <tbody>{PRODUCTS.map(row)}</tbody>
        </table>
      </div>
    </div>
  );
}
