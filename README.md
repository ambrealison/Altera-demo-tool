# Altera AI · demo tool

A working demo of Altera AI on a 30-product catalogue, for a presenter to run live. Its nine
steps follow the real tool (Altera-agent):

1. **Import** the catalogue.
2. **Data checks**: fill rates, barcodes, scope (non-food out, WWF exclusion list).
3. **Databases**: before any classification, Open Food Facts by barcode for every food product,
   then NEVO and the country's national food table (CIQUAL for France, BLS for Germany) by name
   where Open Food Facts falls short. What the file leaves empty is added (13 ingredient lists,
   protein values); declared protein is held against Open Food Facts. The three anomalies are
   decided here.
4. **Classification**: reference database, then the language model; WWF and Protein Tracker read
   separately, then the core sub-group; the methodology checks close the step.
5. **Expert review**: the run stops for an Altera reviewer. Round 1 (ratio check, best sellers,
   hard cases) corrects one product (peas: FG4 to FG1 Pulses), round 2 carries it to look-alikes
   and holds WWF against the Protein Tracker, round 3 draws products at random to measure
   accuracy. No accuracy figure is shown.
6. **Protein split** on the validated classes: ingredient list, NEVO under its two controls
   (content and nature), then the 50/50 convention.
7. **Provisional ratios**, on the file received.
8. **Final ratio**: the coverage questionnaire stretches each department by the share of its sales
   the file holds (at least 80% of food sales, else no assessment); both ratios side by side.
9. **Deliverables**: workbook checks, then five files.

Live: https://ambrealison.github.io/Altera-demo-tool/ (`?lang=fr` opens it in French)

## How it works

Nothing calls a remote service. Every result the engine shows was prepared in advance from
the catalogue (`src/data/catalogue.json`); each button plays a timed script (`src/engine.ts`)
that paces those results into the screen, step by step.
Steps take 3 to 10 seconds; the deliverables take about 20. The interface shows no demo
marker: it reads as the real tool.

Three anomalies are planted in the file and caught at the databases step: an ingredient list
that belongs to another product (the barcode is trusted, Open Food Facts gives the right list), a
missing net weight (read from the till label, confirmed by Open Food Facts) and a per-pack protein
value (Open Food Facts and CIQUAL agree against it: CIQUAL's figure is taken, as in the tool). The
presenter accepts or declines each proposed correction. Declining keeps the value as received,
and every figure that follows changes with it: tables, ratios and deliverables. The deliverables were built for the eight
combinations of decisions, in `public/downloads/<variant>/`, where the variant is one letter per
anomaly (`a` accepted, `d` declined) in the order ingredients, weight, protein.

The tool accepts only the two demo files, the same 30 rows in each:
`public/demo/harbour_market_catalogue.csv` (English headers, commas) and
`public/demo/catalogue_harbour_market.csv` (French headers, semicolons, decimal commas). Any
other CSV is refused with a message. The import screen offers the file that matches the
interface language.

## The data

- **Products**: 30 real products with their real barcodes and nutrition values, from
  Open Food Facts (ODbL), collected once into `scripts/off_snapshot.json`. Labels, names and
  ingredient lists exist in English and French; each interface language shows its own.
- **Terms**: WWF food groups and sub-groups, food sources and Protein Tracker groups follow
  the Altera glossary (Food Group 1: Protein-Rich Foods, Tofu, tempeh & seitan, Animal-plant-based
  composite, and so on); WWF exclusions are named as the exclusion list.
- **Retailer**: Harbour Market is fictitious, and so are its departments and volumes.

## Commands

```bash
npm install
npm run dev            # http://localhost:5173
npm run build          # type-check and build to dist/
npm run deliverables   # rebuild the two workbooks, the CSV and the four PDFs, for all eight variants
```

`npm run deliverables` writes to `public/downloads/<variant>/`:

| File | What it is |
| --- | --- |
| `HarbourMarket_Protein_Ratio.xlsx` | Altera's results file template (`scripts/assets/workbook_template.xlsx`: Welcome, Protein Tracker, WWF, By category, By department, By brand, By product, Data) filled with the 30 products. One input column, the volumes on Welcome. LibreOffice recalculates it; no error cell is allowed and the ratios are compared with Python. |
| `HarbourMarket_Scope_Adjustment.xlsx` | The coverage questionnaire by department (yellow input column), provisional and final ratios side by side, all formulas; LibreOffice recalculates it and its ratios are compared with Python's. |
| `HarbourMarket_products.csv` | Line-level file: the Data tab's 30 columns, values computed. |
| `HarbourMarket_Insights_Report_{EN,FR}.pdf` | Six 16:9 pages: cover (final ratio, provisional beside it), scope, WWF, Protein Tracker groups and sub-groups, from provisional to final, levers. Its ratios are checked against the two workbooks'. |
| `HarbourMarket_Scope_Statement_{EN,FR}.pdf` | One A4 page: scope covered, product-level approach, data used, volume assumptions. |

The workbook needs `python3` with `openpyxl` and LibreOffice (`soffice`); the PDFs need a
local Chrome (set `CHROME_PATH` outside macOS). The dataset itself is rebuilt with
`python3 scripts/build_dataset.py`.

## The Google versions

In the app, the insights report opens as **Google Slides** and the two workbooks as **Google Sheets**;
the line-level file and the scope statement are downloaded. They were prepared once for each of the
eight variants and two languages and live in one Drive folder shared with anyone who has the link
(`src/data/google.json` holds the folder and file ids):

- `scripts/build_slides.py` lays out the report as an editable deck (Archivo Black and Inter) from
  the deck models `scripts/build_documents.mjs` writes to `scripts/out/slides/`;
- each `.pptx` and each `.xlsx` was uploaded to Drive with conversion to Google Slides / Sheets.

If the data or the deliverables change, rebuild with `npm run deliverables`, upload the files again
in place of the old ones and update `src/data/google.json`.

## Deploy

Every push to `main` builds and publishes to GitHub Pages (`.github/workflows/pages.yml`).
