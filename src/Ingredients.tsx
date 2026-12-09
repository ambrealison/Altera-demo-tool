// A chip that, on hover or focus, opens a card with the exact ingredient list Open Food Facts gives for the
// barcode: one pill per ingredient, coloured by origin (the plant / animal split reads these lists), with the
// percentages and the allergens brought out, and the traces apart.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Lang } from "./types";

type Origin = "animal" | "plant" | "other";
interface Part { text: string; origin: Origin }

const ANIMAL = /\b(milk|lait|whey|lactos[ée]rum|butter|beurre|cream|cr[èe]me|cheese|fromage|emmental|edam|mozzarella|camembert|eggs?|[œo]eufs?|yogh?urt|yaourt|meat|viande|beef|b[œo]euf|pork|porc|ham|jambon|chicken|poulet|fillet|filet de poulet|tuna|thon|fish|poisson|gelatine?|g[ée]latine|lard)\b/i;
const PLANT = /\b(wheat|bl[ée]|flour|farine|oats?|avoine|peas|pois|potato|pomme de terre|almonds?|amandes?|sunflower|tournesol|olive|tomato|tomates?|sugar|sucre|garlic|ail|spices|[ée]pices|herbs|plantes|turmeric|curcuma|rosemary|romarin|semolina|semoule|gluten|sourdough|levain|starch|amidon|plant origin|origine v[ée]g[ée]tale)\b/i;
const TRACE = /^(may contain|peut contenir)\s*:?\s*/i;

/** Splits a list on the commas and semicolons outside brackets, and on full stops that end a sentence. */
function split(list: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = "";
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === "(") depth++;
    if (c === ")") depth = Math.max(0, depth - 1);
    const sentenceEnd = c === "." && depth === 0 && (i === list.length - 1 || /\s/.test(list[i + 1])) && !/\d/.test(list[i - 1] ?? "");
    if (depth === 0 && (c === "," || c === ";" || sentenceEnd)) { if (cur.trim()) out.push(cur.trim()); cur = ""; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function parse(list: string) {
  const parts: Part[] = [], traces: string[] = [], notes: string[] = [];
  for (const raw of split(list)) {
    if (TRACE.test(raw)) { traces.push(raw.replace(TRACE, "")); continue; }
    const outside = raw.replace(/\([^()]*(\([^()]*\)[^()]*)*\)/g, "");
    if (/^(these|this|ces|ce|cette)\b/i.test(raw) || outside.split(/\s+/).filter(Boolean).length > 7) { notes.push(raw); continue; }   // a sentence, not an ingredient
    parts.push({ text: raw, origin: ANIMAL.test(raw) ? "animal" : PLANT.test(raw) ? "plant" : "other" });
  }
  return { parts, traces, notes };
}

/** Percentages in bold, allergens (written in capitals on the pack) underlined. */
function rich(text: string): ReactNode[] {
  return text.split(/(\d+(?:[.,]\d+)?\s?%|\b[A-ZÀ-ÖØ-Þ]{3,}\b)/).map((t, i) =>
    /%$/.test(t) ? <b key={i} className="pct">{t}</b> : /^[A-ZÀ-ÖØ-Þ]{3,}$/.test(t) ? <u key={i}>{t}</u> : t);
}

const WORDS = {
  en: { from: "Open Food Facts · by barcode", plant: "Plant", animal: "Animal", other: "Other", traces: "May contain", count: (n: number) => `${n} ingredient${n > 1 ? "s" : ""}` },
  fr: { from: "Open Food Facts · par code-barres", plant: "Végétal", animal: "Animal", other: "Autre", traces: "Peut contenir", count: (n: number) => `${n} ingrédient${n > 1 ? "s" : ""}` },
};

export function IngredientsChip({ label, list, product, ean, lang, className = "chip plant" }: { label: ReactNode; list: string; product: string; ean: string; lang: Lang; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; above: boolean } | null>(null);
  const chip = useRef<HTMLSpanElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const W = WORDS[lang];
  const { parts, traces, notes } = parse(list);

  useLayoutEffect(() => {
    if (!open || !chip.current) return;
    const r = chip.current.getBoundingClientRect();
    const h = card.current?.offsetHeight ?? 220, w = 380;
    const above = r.bottom + h + 16 > window.innerHeight && r.top - h - 16 > 0;
    setPos({ left: Math.min(Math.max(12, r.left + r.width / 2 - w / 2), window.innerWidth - w - 12), top: above ? r.top - h - 10 : r.bottom + 10, above });
  }, [open]);

  return (
    <>
      <span ref={chip} className={`${className} peekable`} tabIndex={0} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>{label}</span>
      {open && createPortal(
        <div ref={card} className={`peek ${pos?.above ? "above" : ""}`} role="tooltip" style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}>
          <div className="peek-head">
            <span className="peek-from">{W.from}</span>
            <span className="peek-ean mono">{ean}</span>
          </div>
          <b className="peek-name">{product}</b>
          <div className="peek-pills">
            {parts.map((p, i) => <span key={i} className={`pill ${p.origin}`} style={{ animationDelay: `${60 + i * 35}ms` }}>{rich(p.text)}</span>)}
          </div>
          {notes.map((n) => <p key={n} className="peek-note">{n}</p>)}
          {traces.length > 0 && <p className="peek-trace"><span>{W.traces}</span>{traces.map((t, i) => <span key={i}>{rich(t)}</span>)}</p>}
          <div className="peek-foot">
            <span className="legend-dot plant" />{W.plant}<span className="legend-dot animal" />{W.animal}<span className="legend-dot other" />{W.other}
            <span className="peek-count">{W.count(parts.length)}</span>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
