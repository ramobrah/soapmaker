# Soapmaker

A lye calculator for cold process, hot process and liquid soap. It's plain HTML, CSS and JavaScript with no build step and no dependencies.

## Features

- **Searchable oil list** with category filters, keyboard navigation (type, use ↑/↓, press Enter), and custom oils you can add with your supplier's SAP value.
- **Dual lye:** an NaOH/KOH split slider with presets (bar, 95/5 creamy bar, liquid) and separate purity settings for each lye.
- **Three water methods:** % of oils, lye concentration, or water : lye ratio. All three values are always shown.
- **Enter oils by percent or by weight,** in grams, ounces or pounds.
- **Sorting:** click a column header in the oils or fragrance table to sort by amount (largest first; click again to flip) or by name. Sorting is a one-time reorder, so rows don't jump while you type, and the printed batch sheet follows the same order.
- **Fragrance blends:** list each essential or fragrance oil with its weight (e.g. lavender 10 g, cedarwood 15 g, peppermint 5 g). The blend total becomes the batch's fragrance amount, and each component's % of the blend and % of oils is shown. *Scale* resizes a blend to any % of oils while keeping its proportions, which is handy when reusing a saved blend in a different-size batch. Enter each component's skin-safe max % from the supplier's IFRA sheet and you'll be warned if it goes over. Blends can be saved and reused, and they appear on the print sheet. Without a blend, fragrance is set as a % of oils.
- **Quality range bars** for hardness, cleansing, conditioning, bubbly, creamy, iodine and INS, plus a fatty acid profile. Hover an oil to see it on its own as a marker on each bar.
- **Recipe checks:** warnings for percentages that don't add to 100%, low or negative superfat, very strong or weak lye solutions, high-lauric recipes, rancidity (DOS) risk, too much castor, beeswax or fragrance, and qualities outside their ranges. The panel turns green, amber or red to match the most serious finding.
- **Saved recipes** in the browser (open, duplicate, delete). The current recipe is also autosaved.
- **Photos:** add pictures to a recipe (in process, fresh from the mold, cut, cured) with a stage and caption, and click to view full size. Photos are resized on the way in and stored in the browser's IndexedDB with the saved recipe; adding the first photo saves the recipe automatically. They aren't included in share links, but they are included in *Back up everything* (untick *Include photos* for a smaller file). My recipes shows a thumbnail and photo count for each recipe. Photos with *Print* ticked appear on the printed batch sheet with their stage, caption and date, so you can add pictures later and reprint for a recipe book.
- **Back up / restore:** in My recipes, *Back up everything* downloads one file with all your recipes, custom oils and fragrance blends. *Restore from backup* adds them to any browser without deleting what's there, so you can also use it to move your library to another device.
- **Share links:** the whole recipe is compressed into the URL (typically 200–400 characters), so there's no server or account. On phones, *Send…* hands the link straight to Messages, Mail or other apps. Older, longer links still open. Notes are left out unless you tick *Include my notes*. If someone opens a shared link while they have unsaved work, Soapmaker asks first: save theirs then open, open without saving, or keep theirs.
- **JSON export/import** and a **printable batch sheet** with weighing checkboxes and cure dates.
- Dark mode and a phone-friendly layout.

## Featured recipes ("Recipes to try")

The **Recipes to try** button lists every recipe file in the `featured/` folder. Five starters are included (Classic Castile, Olive & Coconut 70/30, Everyday Palm-Free, Old-Fashioned Lard, Liquid Soap Paste). Anyone visiting the site can open them.

**To add one of your own:**

1. Open the recipe in Soapmaker on your GitHub Pages site and add any photos you want to show (only photos with *Print* ticked are included).
2. Click **Share**, open **Site owner: feature this recipe on your site**, type a short description, and click **Download featured files**. You'll get `your-recipe.json` plus a `.jpg` for each photo.
3. On GitHub, open the `featured` folder of the repo, choose **Add file → Upload files**, drag in the downloaded files, and commit.

It appears in the list a minute or two later. **To remove one**, delete its `.json` file (and its photos) from the `featured` folder. **To change the order**, edit the `"order"` number in each file (lower numbers come first).

Photos in featured recipes are hosted on your site, so they also travel with share links. Everything in the repo is public. Soapmaker re-saves photos when you add them, which removes hidden location (GPS) data.

On GitHub Pages, the list of files comes from GitHub, so nothing else needs editing. (On other hosts, add a `featured/index.json` listing the file names, e.g. `["classic-castile.json", "my-bar.json"]`.)

## Run it locally

Double-click `index.html`. That's all.

## Publish on GitHub Pages

1. Put these files in the root of your `soapmaker` repo (or in a `/docs` folder):
   ```
   index.html
   css/styles.css
   js/oils.js
   js/calc.js
   js/app.js
   ```
2. Commit and push.
3. On GitHub, open **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, pick your branch (e.g. `main`) and folder (`/ (root)` or `/docs`), then click **Save**.
4. After a minute the site is live at `https://<your-username>.github.io/soapmaker/`.

## Project layout

| File | What it does |
|---|---|
| `js/oils.js` | Oil database: SAP (KOH, mg/g), iodine, INS, fatty acids. Edit or add oils here. |
| `js/calc.js` | Calculation and warning logic only, with no page code. Also loads in Node for testing. |
| `js/app.js` | Page wiring: picker, table, bars, saving, sharing, printing, featured recipes. |
| `js/photos.js` | Photo storage (IndexedDB) and resizing. |
| `featured/` | Featured recipes (`.json`) and their photos (`.jpg`). |
| `css/styles.css` | Styles, including dark mode and the print sheet. |

### How the math works

- NaOH needed per gram of oil = SAP(KOH) × 40.00 / 56.11 / 1000.
- Lye = Σ(oil weight × SAP) × (1 − superfat) ÷ purity. With dual lye, each lye covers its share of the saponification.
- Qualities follow SoapCalc's definitions. For example, hardness = lauric + myristic + palmitic + stearic, and cleansing = lauric + myristic. Iodine and INS are weight-averaged across the oils.

### Quick test in Node

```bash
node -e 'global.window={}; require("./js/oils.js"); const C=require("./js/calc.js");
const r=C.calculate({units:"g",totalOil:1000,inputMode:"pct",naohShare:100,naohPurity:100,kohPurity:90,
superfat:5,waterMode:"pct",waterPct:33,fragrancePct:0,oils:[{id:"olive",pct:70},{id:"coconut-76",pct:30}]},
id=>window.OILS.find(o=>o.id===id)); console.log(r.naoh.toFixed(1))'   # 142.3
```

## Credits

Developed by Omar S. Harb, Ph.D., with help from Claude (Anthropic).

## Data caveat

The oil values are typical figures from common soapmaking references. Natural oils vary by source and batch. Check SAP values against your supplier's data, and check any recipe before you make it.

## Ideas for later

Recipe optimizer (target qualities → suggested percentages), side-by-side recipe comparison, cost per bar, mold-size calculator, additives (citric acid lye adjustment, sodium lactate, sugar, salt), non-water liquids, and a two-stage water / dilution helper for liquid soap.
