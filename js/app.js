/* UI wiring for the soap calculator. Depends on oils.js and calc.js. */
(function () {
  "use strict";
  const C = window.SoapCalc;
  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  const KEYS = { current: "soapcalc.current", recipes: "soapcalc.recipes", custom: "soapcalc.customOils", blends: "soapcalc.blends", shareNotes: "soapcalc.shareNotes" };
  const DECIMALS = { g: 1, oz: 2, lb: 3 };

  const DEFAULT_STATE = () => ({
    name: "",
    units: "g",
    totalOil: 1000,
    inputMode: "pct",
    naohShare: 100,
    naohPurity: 100,
    kohPurity: 90,
    superfat: 5,
    waterMode: "pct",
    waterPct: 33,
    lyeConc: 33,
    waterRatio: 2,
    fragrancePct: 3,
    notes: "",
    oils: [],
    fragrances: [],
    photoKey: window.SoapPhotos ? window.SoapPhotos.newKey() : "",
    remotePhotos: []   // photos hosted on the site (featured recipes): [{ url, caption, stage, print }]
  });

  // ---------- storage helpers (never throw) ----------
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
    }
  };

  let customOils = store.get(KEYS.custom, []);
  let state = DEFAULT_STATE();
  let previewOil = null;
  let catFilter = "all";
  let activeIndex = 0;

  function lookup(id) {
    return window.OILS.find(o => o.id === id) || customOils.find(o => o.id === id) || null;
  }
  function allOils() {
    return window.OILS.concat(customOils.map(o => Object.assign({ cat: "custom" }, o)));
  }

  // ---------- formatting ----------
  const fmt = C.fmt;
  function w(v, unit) { unit = unit || state.units; return fmt(v, DECIMALS[unit]); }
  function alt(vInUnit) {
    const g = C.toGrams(vInUnit, state.units);
    return state.units === "g" ? `${fmt(C.fromGrams(g, "oz"), 2)} oz` : `${fmt(g, 0)} g`;
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("show"), 2200);
  }

  // ---------- settings form <-> state ----------
  const bindings = [
    ["#recipe-name", "name", "text"],
    ["#total-oil", "totalOil", "num"],
    ["#naoh-purity", "naohPurity", "num"],
    ["#koh-purity", "kohPurity", "num"],
    ["#superfat", "superfat", "num"],
    ["#water-pct", "waterPct", "num"],
    ["#lye-conc", "lyeConc", "num"],
    ["#water-ratio", "waterRatio", "num"],
    ["#fragrance-pct", "fragrancePct", "num"],
    ["#notes", "notes", "text"]
  ];

  function writeForm() {
    for (const [sel, key] of bindings) $(sel).value = state[key];
    $("#units").value = state.units;
    $("#input-mode").value = state.inputMode;
    $("#naoh-share").value = state.naohShare;
    $$('input[name="water-mode"]').forEach(r => { r.checked = r.value === state.waterMode; });
    syncModeUI();
  }

  function syncModeUI() {
    $$(".unit-label").forEach(el => { el.textContent = state.units; });
    $("#naoh-share-out").textContent = state.naohShare;
    $("#koh-share-out").textContent = 100 - state.naohShare;
    $$(".presets .chip").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.share === +state.naohShare)));
    $$(".water-input").forEach(el => { el.hidden = el.dataset.mode !== state.waterMode; });
    $("#total-oil").readOnly = state.inputMode === "wt";
    $("#total-field").querySelector("span").firstChild.textContent =
      state.inputMode === "wt" ? "Total oil weight, from oils (" : "Total oil weight (";
  }

  function bindForm() {
    for (const [sel, key, type] of bindings) {
      $(sel).addEventListener("input", e => {
        state[key] = type === "num" ? e.target.value : e.target.value;
        if (key === "totalOil") refreshRowCells();
        changed();
      });
    }
    $("#units").addEventListener("change", e => {
      const from = state.units, to = e.target.value;
      const f = C.G_PER[from] / C.G_PER[to];
      state.totalOil = +fmt(C.num(state.totalOil) * f, DECIMALS[to]);
      state.oils.forEach(r => { r.wt = +(C.num(r.wt) * f).toFixed(4); });
      state.units = to;
      $("#total-oil").value = state.totalOil;
      syncModeUI(); renderRecipe(); renderBlend(); changed();
    });
    $("#input-mode").addEventListener("change", e => {
      const mode = e.target.value;
      if (mode === "wt") {
        state.oils.forEach(r => { r.wt = +(C.num(r.pct) / 100 * C.num(state.totalOil)).toFixed(4); });
      } else {
        const sum = state.oils.reduce((a, r) => a + C.num(r.wt), 0);
        state.oils.forEach(r => { r.pct = sum > 0 ? +(C.num(r.wt) / sum * 100).toFixed(2) : 0; });
        state.totalOil = +fmt(sum, DECIMALS[state.units]) || state.totalOil;
        $("#total-oil").value = state.totalOil;
      }
      state.inputMode = mode;
      syncModeUI(); renderRecipe(); changed();
    });
    $("#naoh-share").addEventListener("input", e => { state.naohShare = +e.target.value; syncModeUI(); changed(); });
    $$(".presets .chip").forEach(b => b.addEventListener("click", () => {
      state.naohShare = +b.dataset.share;
      $("#naoh-share").value = state.naohShare;
      syncModeUI(); changed();
    }));
    $$('input[name="water-mode"]').forEach(r => r.addEventListener("change", () => {
      state.waterMode = r.value; syncModeUI(); changed();
    }));
  }

  // ---------- oil picker ----------
  function renderCatFilters() {
    const cats = ["all"].concat(Object.keys(window.CATEGORIES).filter(c => c !== "custom" || customOils.length));
    $("#cat-filters").innerHTML = cats.map(c =>
      `<button type="button" class="chip" data-cat="${c}" aria-pressed="${c === catFilter}">${c === "all" ? "All" : window.CATEGORIES[c]}</button>`
    ).join("");
    $$("#cat-filters .chip").forEach(b => b.addEventListener("click", () => {
      catFilter = b.dataset.cat; activeIndex = 0; renderCatFilters(); renderOilList();
    }));
  }

  function filteredOils() {
    const q = $("#oil-search").value.trim().toLowerCase();
    const terms = q.split(/\s+/).filter(Boolean);
    return allOils()
      .filter(o => catFilter === "all" || o.cat === catFilter)
      .filter(o => terms.every(t => o.name.toLowerCase().includes(t)))
      .sort((a, b) => {
        if (q) { // names that start with the query first
          const as = a.name.toLowerCase().startsWith(q) ? 0 : 1, bs = b.name.toLowerCase().startsWith(q) ? 0 : 1;
          if (as !== bs) return as - bs;
        }
        return a.name.localeCompare(b.name);
      });
  }

  function renderOilList() {
    const list = filteredOils();
    const used = new Set(state.oils.map(r => r.id));
    if (activeIndex >= list.length) activeIndex = Math.max(0, list.length - 1);
    $("#oil-list").innerHTML = list.length ? list.map((o, i) => `
      <li role="option" data-id="${esc(o.id)}" class="${used.has(o.id) ? "in-recipe" : ""} ${i === activeIndex ? "active" : ""}">
        <span>${esc(o.name)}</span><span class="add">${used.has(o.id) ? "added" : "+ add"}</span>
      </li>`).join("") : `<li class="none">No match. Try another name, or add a custom oil.</li>`;
    $$("#oil-list li[data-id]").forEach(li => {
      li.addEventListener("click", () => addOil(li.dataset.id));
      li.addEventListener("mouseenter", () => showPreview(lookup(li.dataset.id)));
    });
  }

  function showPreview(oil) {
    previewOil = oil;
    const el = $("#oil-preview");
    if (!oil) { el.innerHTML = `<span class="hint">Hover over an oil to see its SAP values and compare it on the quality bars.</span>`; renderBars(lastResult); return; }
    const sat = oil.fa.slice(0, 4).reduce((a, b) => a + b, 0);
    const unsat = oil.fa.slice(4).reduce((a, b) => a + b, 0);
    el.innerHTML = `<strong>${esc(oil.name)}</strong> · SAP NaOH ${fmt(C.sapNaOH(oil), 4)} · KOH ${fmt(C.sapKOH(oil), 4)} · Iodine ${oil.iod} · INS ${oil.ins}` +
      (sat + unsat > 0 ? ` · Sat:Unsat ${fmt(sat, 0)}:${fmt(unsat, 0)}` : "") +
      `<br>Black markers on the quality bars show this oil on its own.`;
    renderBars(lastResult);
  }

  function addOil(id) {
    if (state.oils.some(r => r.id === id)) { toast("Already in the recipe"); return; }
    const remaining = Math.max(0, 100 - state.oils.reduce((a, r) => a + C.num(r.pct), 0));
    const row = { id, pct: state.inputMode === "pct" ? +fmt(remaining, 1) : 0, wt: 0 };
    if (state.inputMode === "pct") row.wt = row.pct / 100 * C.num(state.totalOil);
    state.oils.push(row);
    clearSort("oils");
    renderRecipe(); renderOilList(); changed();
    const inputs = $$("#recipe-body tr:last-child input:not([readonly])");
    if (inputs[0]) { inputs[0].focus(); inputs[0].select(); }
  }

  function bindPicker() {
    $("#oil-search").addEventListener("input", () => { activeIndex = 0; renderOilList(); });
    $("#oil-search").addEventListener("keydown", e => {
      const list = filteredOils();
      if (e.key === "ArrowDown") { activeIndex = Math.min(list.length - 1, activeIndex + 1); renderOilList(); showPreview(list[activeIndex]); e.preventDefault(); }
      else if (e.key === "ArrowUp") { activeIndex = Math.max(0, activeIndex - 1); renderOilList(); showPreview(list[activeIndex]); e.preventDefault(); }
      else if (e.key === "Enter" && list[activeIndex]) { addOil(list[activeIndex].id); e.target.select(); e.preventDefault(); }
    });
    $("#oil-list").addEventListener("mouseleave", () => showPreview(null));
  }

  // ---------- recipe table ----------
  function renderRecipe() {
    const body = $("#recipe-body");
    const ro = state.inputMode === "wt";
    body.innerHTML = state.oils.map((r, i) => {
      const oil = lookup(r.id);
      return `<tr data-i="${i}">
        <td>${oil ? esc(oil.name) : `<em>Unknown oil (${esc(r.id)})</em>`}</td>
        <td class="num"><input type="number" class="in-pct" step="any" min="0" value="${fmt(C.num(r.pct), ro ? 1 : 2) * 1}" ${ro ? "readonly tabindex=-1" : ""} aria-label="Percent"></td>
        <td class="num"><input type="number" class="in-wt" step="any" min="0" value="${w(rowWeight(r)) * 1}" aria-label="Weight"></td>
        <td><button type="button" class="remove" aria-label="Remove">×</button></td>
      </tr>`;
    }).join("");
    $("#recipe-empty").hidden = state.oils.length > 0;

    $$("#recipe-body tr").forEach(tr => {
      const i = +tr.dataset.i;
      tr.querySelector(".in-pct").addEventListener("input", e => {
        state.oils[i].pct = e.target.value;
        state.oils[i].wt = C.num(e.target.value) / 100 * C.num(state.totalOil);
        tr.querySelector(".in-wt").value = w(state.oils[i].wt) * 1;
        changed();
      });
      tr.querySelector(".in-wt").addEventListener("input", e => {
        state.oils[i].wt = e.target.value;
        if (state.inputMode === "pct") {
          const t = C.num(state.totalOil);
          state.oils[i].pct = t > 0 ? +(C.num(e.target.value) / t * 100).toFixed(2) : 0;
          tr.querySelector(".in-pct").value = state.oils[i].pct;
        }
        changed();
      });
      tr.querySelector(".remove").addEventListener("click", () => {
        state.oils.splice(i, 1); clearSort("oils"); renderRecipe(); renderOilList(); changed();
      });
      tr.addEventListener("mouseenter", () => showPreview(lookup(state.oils[i].id)));
      tr.addEventListener("mouseleave", () => showPreview(null));
    });
  }

  function rowWeight(r) { return state.inputMode === "pct" ? C.num(r.pct) / 100 * C.num(state.totalOil) : C.num(r.wt); }

  // Update derived cells without re-rendering (keeps focus while typing).
  function refreshRowCells() {
    $$("#recipe-body tr").forEach(tr => {
      const r = state.oils[+tr.dataset.i];
      if (state.inputMode === "pct") {
        const wi = tr.querySelector(".in-wt");
        if (document.activeElement !== wi) wi.value = w(rowWeight(r)) * 1;
      }
    });
  }

  // ---------- fragrance blend ----------
  // Components are stored by weight in grams (c.g) and shown in the recipe's units.
  // When the blend has components, the total fragrance is the sum of their weights.

  function oilTotalGrams(st) {
    const tot = st.inputMode === "wt" ? (st.oils || []).reduce((a, r) => a + C.num(r.wt), 0) : C.num(st.totalOil);
    return C.toGrams(tot, st.units || "g");
  }

  // Normalize blend components. Older recipes/blends stored relative "parts";
  // those are converted to grams using the fragrance % and oil weight they were made with.
  function normFrags(list, st, pctOverride) {
    list = list || [];
    const legacy = list.some(c => c && c.g == null && c.parts != null);
    const sumParts = list.reduce((a, c) => a + Math.max(0, C.num(c.parts)), 0);
    const totalG = oilTotalGrams(st) * C.num(pctOverride != null ? pctOverride : st.fragrancePct) / 100;
    return list.map(c => ({
      name: String(c.name || ""),
      type: c.type === "FO" ? "FO" : "EO",
      g: legacy && c.g == null ? (sumParts > 0 ? +(totalG * Math.max(0, C.num(c.parts)) / sumParts).toFixed(3) : 0) : Math.max(0, C.num(c.g)),
      max: c.max === "" || c.max == null ? null : C.num(c.max)
    }));
  }

  function renderBlend() {
    const body = $("#blend-body");
    const u = state.units;
    body.innerHTML = state.fragrances.map((c, i) => `
      <tr data-i="${i}">
        <td class="b-name-cell"><input type="text" class="b-name" value="${esc(c.name || "")}" placeholder="e.g. Lavender 40/42" aria-label="Name"></td>
        <td data-label="Type"><select class="b-type" aria-label="Type">
          <option value="EO" ${c.type === "EO" ? "selected" : ""}>EO</option>
          <option value="FO" ${c.type === "FO" ? "selected" : ""}>FO</option>
        </select></td>
        <td class="num" data-label="Weight (${u})"><input type="number" class="b-wt-in" step="any" min="0" value="${c.g ? +w(C.fromGrams(c.g, u)) : ""}" placeholder="0" aria-label="Weight in ${u}"></td>
        <td class="num b-share" data-label="% of blend">–</td>
        <td class="num b-oils" data-label="% of oils">–</td>
        <td class="num" data-label="Max % of oils"><input type="number" class="b-max" step="any" min="0" value="${c.max == null ? "" : c.max}" placeholder="–" aria-label="Max % of oils"></td>
        <td><button type="button" class="remove" aria-label="Remove">×</button></td>
      </tr>`).join("");
    const has = state.fragrances.length > 0;
    $("#blend-empty").hidden = has;
    $("#blend-foot").hidden = !has;
    $("#blend-scale").hidden = !has;

    $$("#blend-body tr").forEach(tr => {
      const i = +tr.dataset.i;
      const c = state.fragrances[i];
      tr.querySelector(".b-name").addEventListener("input", e => { c.name = e.target.value; changed(); });
      tr.querySelector(".b-type").addEventListener("change", e => { c.type = e.target.value; changed(); });
      tr.querySelector(".b-wt-in").addEventListener("input", e => { c.g = C.toGrams(Math.max(0, C.num(e.target.value)), state.units); changed(); });
      tr.querySelector(".b-max").addEventListener("input", e => { c.max = e.target.value === "" ? null : e.target.value; changed(); });
      tr.querySelector(".remove").addEventListener("click", () => { state.fragrances.splice(i, 1); clearSort("blend"); renderBlend(); changed(); });
    });
  }

  function renderBlendDerived(res) {
    const u = state.units;
    const pct = res.fragPct;
    const pctIn = $("#fragrance-pct");
    pctIn.readOnly = res.useBlend;
    pctIn.closest(".field").classList.toggle("from-blend", res.useBlend);
    if (res.useBlend) {
      state.fragrancePct = +fmt(pct, 2);
      pctIn.value = state.fragrancePct;
    }
    $("#fragrance-hint").textContent = (res.useBlend ? "Set by the fragrance blend below. " : "") +
      `= ${w(res.fragrance)} ${u} (${alt(res.fragrance)}) · ${fmt(pct * 10, 0)} g per kg · ${fmt(pct / 100 * 16, 2)} oz per lb of oils`;
    $("#fragrance-total").innerHTML = res.useBlend
      ? `Blend total: <strong>${w(res.fragrance)} ${u}</strong> <span class="muted">(${alt(res.fragrance)}) = ${fmt(pct, 2)}% of oils</span>`
      : `Total fragrance: <strong>${w(res.fragrance)} ${u}</strong> <span class="muted">(${alt(res.fragrance)}) · ${fmt(pct, 1)}% of oils, set under Water &amp; fragrance</span>`;
    $$("#blend-body tr").forEach(tr => {
      const b = res.blend[+tr.dataset.i];
      if (!b) return;
      tr.querySelector(".b-share").textContent = fmt(b.share * 100, 1) + "%";
      tr.querySelector(".b-oils").textContent = fmt(b.pctOils, 2) + "%";
      tr.classList.toggle("over", b.max != null && b.max > 0 && b.pctOils > b.max + 1e-9);
    });
    $("#blend-foot").innerHTML = `<tr><td>Total</td><td></td><td class="num">${w(res.fragrance)}</td><td class="num">${res.fragrance > 0 ? "100%" : "–"}</td><td class="num">${fmt(pct, 2)}%</td><td></td><td></td></tr>`;
    const sc = $("#blend-scale-pct");
    if (document.activeElement !== sc && !sc.dataset.touched) sc.value = fmt(pct, 2) * 1;
  }

  function scaleBlend() {
    const target = C.num($("#blend-scale-pct").value);
    const totalG = state.fragrances.reduce((a, c) => a + C.num(c.g), 0);
    if (totalG <= 0) { toast("Enter some weights first, then scale."); return; }
    if (target <= 0) { toast("Enter a target % of oils."); return; }
    const newTotalG = oilTotalGrams(state) * target / 100;
    const f = newTotalG / totalG;
    state.fragrances.forEach(c => { c.g = +(C.num(c.g) * f).toFixed(3); });
    delete $("#blend-scale-pct").dataset.touched;
    renderBlend(); changed();
    toast(`Blend scaled to ${fmt(target, 2) * 1}% of oils (proportions kept)`);
  }

  function refreshBlendList() {
    const blends = store.get(KEYS.blends, []);
    $("#blend-load").innerHTML = `<option value="">Saved blends…</option>` +
      blends.map((b, i) => `<option value="${i}">${esc(b.name)}</option>`).join("") +
      (blends.length ? `<option value="__delete">Delete a saved blend…</option>` : "");
  }

  function bindBlend() {
    $("#btn-blend-add").addEventListener("click", () => {
      // The first component starts with the current total, so switching to a blend doesn't change the amount.
      const startG = state.fragrances.length ? 0 : +C.toGrams(lastResult ? lastResult.fragrance : 0, state.units).toFixed(3);
      state.fragrances.push({ name: "", type: "EO", g: startG, max: null });
      clearSort("blend");
      renderBlend(); changed();
      const last = $$("#blend-body tr:last-child .b-name")[0];
      if (last) last.focus();
    });
    $("#btn-blend-scale").addEventListener("click", scaleBlend);
    $("#blend-scale-pct").addEventListener("input", e => { e.target.dataset.touched = "1"; });
    $("#blend-scale-pct").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); scaleBlend(); } });
    $("#btn-blend-save").addEventListener("click", () => {
      if (!state.fragrances.length) { toast("Add blend components first"); return; }
      const name = prompt("Name this blend:", state.fragrances.map(c => c.name).filter(Boolean).join(" / ").slice(0, 60) || "My blend");
      if (!name) return;
      const blends = store.get(KEYS.blends, []);
      const entry = { name, v: 2, items: JSON.parse(JSON.stringify(state.fragrances)) };
      const idx = blends.findIndex(b => b.name === name);
      if (idx >= 0) blends[idx] = entry; else blends.push(entry);
      blends.sort((a, b) => a.name.localeCompare(b.name));
      toast(store.set(KEYS.blends, blends) ? "Blend saved" : "Couldn't save: browser storage is unavailable.");
      refreshBlendList();
    });
    $("#blend-load").addEventListener("change", e => {
      const v = e.target.value;
      const blends = store.get(KEYS.blends, []);
      if (v === "__delete") {
        const name = prompt("Type the name of the blend to delete:\n" + blends.map(b => "• " + b.name).join("\n"));
        if (name && blends.some(b => b.name === name)) { store.set(KEYS.blends, blends.filter(b => b.name !== name)); toast("Blend deleted"); }
      } else if (v !== "" && blends[+v]) {
        const b = blends[+v];
        state.fragrances = normFrags(JSON.parse(JSON.stringify(b.items)), state, b.fragrancePct);
        renderBlend(); changed();
        toast(`Loaded “${b.name}”. Use Scale to fit it to this batch if needed.`);
      }
      refreshBlendList();
    });
  }

  // ---------- sorting (one-time reorder; rows don't move while you type) ----------
  const sortState = { oils: null, blend: null };   // { key, dir }

  function sortTable(table, key) {
    const prev = sortState[table];
    // Amounts start largest-first; names and types start A–Z. Clicking the same column again flips it.
    const firstDir = key === "amount" ? "desc" : "asc";
    const dir = prev && prev.key === key ? (prev.dir === "asc" ? "desc" : "asc") : firstDir;
    sortState[table] = { key, dir };
    const sign = dir === "asc" ? 1 : -1;
    const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
    if (table === "oils") {
      const amt = r => state.inputMode === "wt" ? C.num(r.wt) : C.num(r.pct);
      const name = r => (lookup(r.id) || { name: r.id }).name;
      state.oils.sort((a, b) => key === "amount" ? sign * (amt(a) - amt(b)) || byName(name(a), name(b)) : sign * byName(name(a), name(b)));
      renderRecipe();
    } else {
      state.fragrances.sort((a, b) => {
        if (key === "amount") return sign * (C.num(a.g) - C.num(b.g)) || byName(a.name, b.name);
        if (key === "type") return sign * byName(a.type, b.type) || byName(a.name, b.name);
        return sign * byName(a.name || "~", b.name || "~");
      });
      renderBlend();
    }
    renderSortIndicators();
    changed();
  }

  function renderSortIndicators() {
    $$(".th-sort").forEach(btn => {
      const st = sortState[btn.dataset.table];
      const on = st && st.key === btn.dataset.key;
      btn.classList.toggle("active", !!on);
      btn.querySelector(".sort-ind").textContent = on ? (st.dir === "asc" ? "▲" : "▼") : "⇅";
      btn.setAttribute("aria-sort", on ? (st.dir === "asc" ? "ascending" : "descending") : "none");
    });
  }

  // Any edit that could change the order clears the arrow, so it never claims a stale sort.
  function clearSort(table) {
    if (sortState[table]) { sortState[table] = null; renderSortIndicators(); }
  }

  function bindSort() {
    $$(".th-sort").forEach(btn => btn.addEventListener("click", () => sortTable(btn.dataset.table, btn.dataset.key)));
    renderSortIndicators();
    // Edits to amounts, names or rows mean the table may no longer be in sorted order.
    $("#recipe-body").addEventListener("input", () => clearSort("oils"));
    $("#blend-body").addEventListener("input", () => clearSort("blend"));
    $("#blend-body").addEventListener("change", () => clearSort("blend"));
  }

  // ---------- results ----------
  let lastResult = null;

  function changed() {
    const res = C.calculate(state, lookup);
    lastResult = res;
    if (state.inputMode === "wt") {
      res.rows.forEach((r, i) => {
        state.oils[i].pct = r.pct;
        const cell = $$("#recipe-body .in-pct")[i];
        if (cell) cell.value = fmt(r.pct, 1) * 1;
      });
      state.totalOil = +fmt(res.oilTotal, DECIMALS[state.units]);
      $("#total-oil").value = state.totalOil;
    }
    renderTotals(res);
    renderStats(res);
    renderBlendDerived(res);
    renderWarnings(res);
    renderBars(res);
    store.set(KEYS.current, state);
    if (isShareHash()) history.replaceState(null, "", location.pathname + location.search);
  }

  function renderTotals(res) {
    const el = $("#pct-total");
    if (!state.oils.length) { el.textContent = ""; return; }
    const off = state.inputMode === "pct" && Math.abs(res.sumPct - 100) > 0.05;
    el.innerHTML = `Total ${fmt(res.sumPct, 1)}% · ${w(res.oilTotal)} ${state.units}` + (off ? ` <span style="color:var(--warn)">(should be 100%)</span>` : "");
  }

  function renderStats(res) {
    const u = state.units;
    const stat = (label, v, cls) => `<div class="stat ${cls || ""}"><div class="label">${label}</div><div class="value">${w(v)} <small>${u}</small></div><div class="sub">${alt(v)}</div></div>`;
    let html = stat("Oils", res.oilTotal);
    if (res.share > 0) html += stat(`NaOH${C.num(state.naohPurity) < 100 ? ` (${state.naohPurity}% pure)` : ""}`, res.naoh, "lye");
    if (res.share < 1) html += stat(`KOH (${state.kohPurity}% pure)`, res.koh, "lye");
    html += stat("Water", res.water);
    if (res.fragrance > 0) html += stat("Fragrance", res.fragrance);
    html += stat("Total batch", res.batch);
    html += `<div class="stat"><div class="label">Lye conc.</div><div class="value">${fmt(res.conc, 1)}%</div><div class="sub" title="Water ${fmt(res.oilTotal ? res.water / res.oilTotal * 100 : 0, 1)}% of oils">water : lye ${fmt(res.ratio, 2)} : 1</div></div>`;
    $("#batch-stats").innerHTML = html;
  }

  function renderWarnings(res) {
    const list = C.warnings(state, res);
    const serious = list.filter(x => x.level !== "info");
    let html = list.map(x => `<li class="${x.level}">${esc(x.text)}</li>`).join("");
    if (res.rows.length && !serious.length) html = `<li class="ok">No problems found in the lye, water or oil balance.</li>` + html;
    $("#warnings").innerHTML = html;
    const dangers = list.filter(x => x.level === "danger").length;
    const warns = list.filter(x => x.level === "warn").length;
    const status = !res.rows.length ? "" : dangers ? "danger" : warns ? "warn" : "ok";
    const card = $("#warnings").closest(".card");
    card.classList.remove("status-ok", "status-warn", "status-danger");
    if (status) card.classList.add("status-" + status);
    const badge = $("#check-badge");
    badge.className = "badge" + (status ? " " + status : "");
    badge.textContent = !status ? "" : dangers
      ? `${dangers} problem${dangers > 1 ? "s" : ""}${warns ? ` · ${warns} warning${warns > 1 ? "s" : ""}` : ""}`
      : warns ? `${warns} warning${warns > 1 ? "s" : ""}` : "All clear";
  }

  function barStatus(v, min, max) {
    if (v >= min && v <= max) return "ok";
    const span = max - min;
    return (v < min - span * 0.5 || v > max + span * 0.5) ? "danger" : "warn";
  }

  function renderBars(res) {
    if (!res) return;
    const has = res.rows.length > 0;
    const one = previewOil ? C.oilQualities(previewOil) : null;
    const bar = (label, tip, v, scale, min, max, ghost) => {
      const pct = x => Math.max(0, Math.min(100, x / scale * 100));
      const status = min == null ? "neutral" : barStatus(v, min, max);
      return `<div class="bar-row">
        <span class="bar-label" title="${esc(tip)}" tabindex="0">${label}</span>
        <div class="bar-track">
          ${min != null ? `<div class="bar-band" style="left:${pct(min)}%;width:${pct(max) - pct(min)}%"></div>` : ""}
          ${has ? `<div class="bar-fill ${status}" style="width:${pct(v)}%"></div>` : ""}
          ${ghost != null ? `<div class="bar-ghost" style="left:calc(${pct(ghost)}% - 1px)"></div>` : ""}
        </div>
        <span class="bar-value">${has ? fmt(v, 0) : "–"}${min != null ? `<span class="bar-range">${min}–${max}</span>` : ""}</span>
      </div>`;
    };
    $("#quality-bars").innerHTML = C.QUALITIES.map(d =>
      bar(d.label, d.tip, res.q[d.key], d.scale, d.min, d.max, one ? one[d.key] : null)).join("");
    $("#fa-bars").innerHTML = window.FA_NAMES.map((n, i) =>
      bar(n, `${n} acid, % of total fatty acids`, res.fa[i], 100, null, null, previewOil ? previewOil.fa[i] : null)).join("");
    const sat = res.fa.slice(0, 4).reduce((a, b) => a + b, 0);
    const unsat = res.fa.slice(4).reduce((a, b) => a + b, 0);
    $("#sat-ratio").textContent = has ? `Saturated : unsaturated = ${fmt(sat, 0)} : ${fmt(unsat, 0)}. Minor fatty acids are not tracked, so totals may be under 100.` : "";
  }

  // ---------- saving, library, sharing ----------
  function snapshot() { return JSON.parse(JSON.stringify(state)); }
  function usedCustomOils(s) { return customOils.filter(o => s.oils.some(r => r.id === o.id)); }

  function loadState(s, extraOils) {
    if (extraOils && extraOils.length) {
      for (const o of extraOils) if (!lookup(o.id)) customOils.push(o);
      store.set(KEYS.custom, customOils);
      renderCatFilters();
    }
    state = Object.assign(DEFAULT_STATE(), s);
    state.oils = (state.oils || []).map(r => ({ id: r.id, pct: C.num(r.pct), wt: C.num(r.wt) }));
    state.fragrances = normFrags(state.fragrances, state);
    sortState.oils = sortState.blend = null; if (document.querySelector(".th-sort")) renderSortIndicators();
    if (!state.photoKey && window.SoapPhotos) state.photoKey = SoapPhotos.newKey();
    state.remotePhotos = (Array.isArray(state.remotePhotos) ? state.remotePhotos : [])
      .filter(p => p && typeof p.url === "string" && /^(featured\/[\w.\-]+|https:\/\/)/.test(p.url))
      .map(p => ({ url: p.url, caption: String(p.caption || ""), stage: String(p.stage || ""), print: p.print !== false }));
    writeForm(); renderRecipe(); renderBlend(); renderOilList(); changed();
    renderPhotos();
  }

  // Comparable form of a recipe state (ignores derived weights in percent mode, number-vs-string differences).
  function fingerprint(st) {
    if (!st) return "";
    const n = Object.assign(DEFAULT_STATE(), st);
    const out = {};
    for (const k of Object.keys(DEFAULT_STATE())) out[k] = n[k];
    out.oils = (n.oils || []).map(r => [r.id, +C.num(r.pct).toFixed(2), n.inputMode === "wt" ? +C.num(r.wt).toFixed(3) : 0]);
    out.fragrances = normFrags(n.fragrances, n).map(c => [c.name, c.type, +c.g.toFixed(2), c.max]);
    if (out.fragrances.length) out.fragrancePct = 0; // derived from the blend
    for (const k of ["totalOil", "naohShare", "naohPurity", "kohPurity", "superfat", "waterPct", "lyeConc", "waterRatio", "fragrancePct"]) out[k] = C.num(out[k]);
    out.name = String(out.name || "").trim();
    delete out.photoKey;
    delete out.remotePhotos;
    return JSON.stringify(out);
  }

  // Save the current recipe without prompting; never overwrite a different recipe with the same name.
  function saveCurrentQuietly() {
    const recipes = store.get(KEYS.recipes, []);
    let name = state.name.trim() || "Untitled recipe";
    const same = recipes.find(r => r.name === name);
    if (same && fingerprint(same.state) !== fingerprint(state)) name += ` (saved ${new Date().toLocaleString()})`;
    if (same && fingerprint(same.state) === fingerprint(state)) {
      if (!same.state.photoKey) { same.state.photoKey = state.photoKey; store.set(KEYS.recipes, recipes); }
      else if (same.state.photoKey !== state.photoKey) { state.photoKey = same.state.photoKey; store.set(KEYS.current, state); }
      return name;
    }
    recipes.unshift({ id: String(Date.now()), name, savedAt: new Date().toISOString(), state: snapshot(), customOils: usedCustomOils(state) });
    return store.set(KEYS.recipes, recipes) ? name : null;
  }

  function saveRecipe() {
    const name = state.name.trim() || prompt("Name this recipe:", "Untitled recipe");
    if (!name) return;
    state.name = name; $("#recipe-name").value = name;
    const recipes = store.get(KEYS.recipes, []);
    const existing = recipes.find(r => r.name === name);
    const entry = { id: existing ? existing.id : String(Date.now()), name, savedAt: new Date().toISOString(), state: snapshot(), customOils: usedCustomOils(state) };
    if (existing) Object.assign(existing, entry); else recipes.unshift(entry);
    toast(store.set(KEYS.recipes, recipes) ? (existing ? "Recipe updated" : "Recipe saved") : "Couldn't save: browser storage is unavailable. Use Export JSON instead.");
  }

  function openLibrary() {
    const recipes = store.get(KEYS.recipes, []);
    const list = $("#library-list");
    revokeUrls(libUrls);
    list.innerHTML = recipes.length ? recipes.map(r => `
      <li data-id="${esc(r.id)}" data-key="${esc(r.state.photoKey || "pk-r" + r.id)}">
        <div class="lib-main">
          <div class="lib-thumb" aria-hidden="true"></div>
          <div><div>${esc(r.name)}</div><div class="meta">${new Date(r.savedAt).toLocaleString()} · ${r.state.oils.length} oils<span class="lib-photos"></span></div></div>
        </div>
        <div class="actions">
          <button type="button" class="btn small" data-act="load">Open</button>
          <button type="button" class="btn ghost small" data-act="dup">Duplicate</button>
          <button type="button" class="btn ghost small" data-act="del">Delete</button>
        </div>
      </li>`).join("") : `<li class="muted">No saved recipes yet.</li>`;
    if (window.SoapPhotos && SoapPhotos.available) {
      SoapPhotos.counts().then(m => {
        $$("#library-list li[data-key]").forEach(li => {
          const c = m[li.dataset.key];
          if (!c) return;
          li.querySelector(".lib-photos").textContent = ` · ${c.n} photo${c.n === 1 ? "" : "s"}`;
          const u = URL.createObjectURL(c.first.thumb); libUrls.push(u);
          li.querySelector(".lib-thumb").style.backgroundImage = `url("${u}")`;
          li.querySelector(".lib-thumb").classList.add("has");
        });
      }).catch(() => {});
    }
    list.querySelectorAll("button[data-act]").forEach(b => b.addEventListener("click", async () => {
      const id = b.closest("li").dataset.id;
      const all = store.get(KEYS.recipes, []);
      const rec = all.find(r => r.id === id);
      if (!rec) return;
      const key = rec.state.photoKey || "pk-r" + rec.id;
      if (b.dataset.act === "load") {
        if (!rec.state.photoKey) { rec.state.photoKey = key; store.set(KEYS.recipes, all); }
        loadState(rec.state, rec.customOils); $("#library-dialog").close(); toast(`Opened “${rec.name}”`);
      }
      if (b.dataset.act === "dup") {
        const copy = JSON.parse(JSON.stringify(rec));
        Object.assign(copy, { id: String(Date.now()), name: rec.name + " (copy)", savedAt: new Date().toISOString() });
        copy.state.photoKey = window.SoapPhotos ? SoapPhotos.newKey() : "";
        all.unshift(copy);
        store.set(KEYS.recipes, all); openLibrary();
        toast("Duplicated. Photos stay with the original.");
      }
      if (b.dataset.act === "del") {
        let n = 0;
        try { n = window.SoapPhotos ? (await SoapPhotos.list(key)).length : 0; } catch (e) { /* ignore */ }
        const othersUse = all.some(r => r.id !== id && r.state.photoKey === key) || state.photoKey === key;
        const extra = n && !othersUse ? ` Its ${n} photo${n === 1 ? "" : "s"} will be deleted too.` : "";
        if (!confirm(`Delete “${rec.name}”?${extra}`)) return;
        store.set(KEYS.recipes, all.filter(r => r.id !== id));
        if (n && !othersUse) await SoapPhotos.removeKey(key).catch(() => {});
        openLibrary();
      }
    }));
    if (!$("#library-dialog").open) $("#library-dialog").showModal();
  }

  // ---------- photos ----------
  const STAGES = [["", "Stage…"], ["in-process", "In process"], ["fresh", "Fresh from mold"], ["cut", "Cut"], ["cured", "Cured"], ["other", "Other"]];
  let photoUrls = [], libUrls = [], photoList = [], viewerIndex = 0, viewerUrl = null;
  function revokeUrls(arr) { arr.forEach(u => URL.revokeObjectURL(u)); arr.length = 0; }

  const remoteUrl = u => new URL(u, location.href).href;
  const fmtDate = t => new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

  async function renderPhotos() {
    const grid = $("#photo-grid");
    if (!grid) return;
    const canStore = !!(window.SoapPhotos && SoapPhotos.available);
    $("#photo-add-btn").hidden = !canStore;
    const key = state.photoKey;
    let rows = [];
    if (canStore) { try { rows = await SoapPhotos.list(key); } catch (e) { toast(e.message || "Couldn't load photos."); } }
    if (key !== state.photoKey) return; // another recipe was opened meanwhile
    revokeUrls(photoUrls);
    const remote = state.remotePhotos.map((p, i) => ({ remote: true, ri: i, id: "remote-" + i, url: remoteUrl(p.url), caption: p.caption, stage: p.stage, print: p.print }));
    photoList = remote.concat(rows);
    grid.innerHTML = photoList.map((r, i) => {
      if (r.remote) {
        const stage = (STAGES.find(x => x[0] === r.stage && r.stage) || [, ""])[1];
        return `<figure class="photo-tile remote" data-id="${esc(r.id)}">
          <button type="button" class="ph-open" data-i="${i}" aria-label="View photo"><img src="${esc(r.url)}" alt="${esc(r.caption || "Soap photo")}" loading="lazy"></button>
          <span class="ph-badge">From the recipe</span>
          <figcaption>
            <div class="ph-ro">${esc([stage, r.caption].filter(Boolean).join(" · ") || "Featured photo")}</div>
            <div class="ph-foot"><span class="ph-date"></span>
              <label class="ph-print" title="Include this photo on the printed batch sheet"><input type="checkbox" class="ph-print-cb" ${r.print === false ? "" : "checked"}> Print</label></div>
          </figcaption>
        </figure>`;
      }
      const u = URL.createObjectURL(r.thumb); photoUrls.push(u);
      return `<figure class="photo-tile" data-id="${esc(r.id)}">
        <button type="button" class="ph-open" data-i="${i}" aria-label="View photo"><img src="${u}" alt="${esc(r.caption || "Soap photo")}" loading="lazy"></button>
        <button type="button" class="ph-del" aria-label="Delete photo">×</button>
        <figcaption>
          <select class="ph-stage" aria-label="Stage">${STAGES.map(([v, l]) => `<option value="${v}" ${r.stage === v ? "selected" : ""}>${l}</option>`).join("")}</select>
          <input type="text" class="ph-cap" value="${esc(r.caption || "")}" placeholder="Caption" aria-label="Caption">
          <div class="ph-foot">
            <span class="ph-date">${fmtDate(r.takenAt || r.addedAt)}</span>
            <label class="ph-print" title="Include this photo on the printed batch sheet"><input type="checkbox" class="ph-print-cb" ${r.print === false ? "" : "checked"}> Print</label>
          </div>
        </figcaption>
      </figure>`;
    }).join("");
    $("#photo-empty").hidden = photoList.length > 0;
    if (!canStore && !photoList.length) $("#photo-empty").textContent = "This browser can't store photos.";
    $("#photo-count").textContent = photoList.length ? `(${photoList.length})` : "";
    buildPrintPhotos();

    $$("#photo-grid .photo-tile").forEach(tile => {
      const id = tile.dataset.id;
      const p = photoList.find(x => x.id === id);
      tile.querySelector(".ph-open").addEventListener("click", e => openViewer(+e.currentTarget.dataset.i));
      tile.querySelector(".ph-print-cb").addEventListener("change", e => {
        p.print = e.target.checked;
        if (p.remote) { state.remotePhotos[p.ri].print = e.target.checked; store.set(KEYS.current, state); }
        else SoapPhotos.update(id, { print: e.target.checked }).catch(() => toast("Couldn't save that change."));
        buildPrintPhotos();
      });
      if (p.remote) return;
      tile.querySelector(".ph-stage").addEventListener("change", e => {
        p.stage = e.target.value;
        SoapPhotos.update(id, { stage: e.target.value }).catch(() => toast("Couldn't save that change."));
        buildPrintPhotos();
      });
      let t;
      tile.querySelector(".ph-cap").addEventListener("input", e => {
        p.caption = e.target.value;
        clearTimeout(t); t = setTimeout(() => SoapPhotos.update(id, { caption: e.target.value }).catch(() => {}), 400);
      });
      tile.querySelector(".ph-cap").addEventListener("change", () => buildPrintPhotos());
      tile.querySelector(".ph-del").addEventListener("click", async () => {
        if (!confirm("Delete this photo?")) return;
        await SoapPhotos.remove(id).catch(() => {});
        renderPhotos();
      });
    });
  }

  // Photos on the printed batch sheet. Built ahead of time (not at print time) so the images
  // are already loaded when the print dialog opens, including via Ctrl/Cmd+P.
  let printUrls = [];
  function buildPrintPhotos() {
    revokeUrls(printUrls);
    const chosen = photoList.filter(p => p.print !== false);
    const figs = chosen.map(p => {
      let u;
      if (p.remote) u = p.url; else { u = URL.createObjectURL(p.full); printUrls.push(u); }
      const stage = (STAGES.find(x => x[0] === p.stage && p.stage) || [, ""])[1];
      const d = p.remote ? "" : fmtDate(p.takenAt || p.addedAt);
      return `<figure><img src="${esc(u)}" alt=""><figcaption>${esc([stage, p.caption, d].filter(Boolean).join(" · "))}</figcaption></figure>`;
    });
    // Two photos per row; each row is kept whole so a photo is never split across pages.
    const rowsHtml = [];
    for (let i = 0; i < figs.length; i += 2) rowsHtml.push(`<div class="pp-row">${figs[i]}${figs[i + 1] || ""}</div>`);
    $("#print-photos").innerHTML = chosen.length
      ? `<div class="pp-first"><h3>Photos: ${esc(state.name || "Soap recipe")}</h3>${rowsHtml[0]}</div>${rowsHtml.slice(1).join("")}` : "";
  }

  // Photos belong to a saved recipe, so the first photo saves the recipe if needed.
  function ensureSavedForPhotos() {
    const recipes = store.get(KEYS.recipes, []);
    if (recipes.some(r => r.state.photoKey === state.photoKey)) return;
    const name = saveCurrentQuietly();
    if (name) toast(`Saved “${name}” to My recipes so its photos stay with it`);
  }

  async function addPhotos(files) {
    files = Array.from(files || []).filter(f => /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp|gif)$/i.test(f.name));
    if (!files.length) return;
    ensureSavedForPhotos();
    SoapPhotos.persist();
    const btn = $("#photo-add-btn");
    btn.classList.add("busy");
    let ok = 0;
    for (let i = 0; i < files.length; i++) {
      btn.firstChild.textContent = files.length > 1 ? `Adding ${i + 1} of ${files.length}…` : "Adding…";
      try { await SoapPhotos.addFile(state.photoKey, files[i]); ok++; }
      catch (e) { toast(e.message || "Couldn't add that photo."); await new Promise(r => setTimeout(r, 1800)); }
    }
    btn.firstChild.textContent = "+ Add photos";
    btn.classList.remove("busy");
    await renderPhotos();
    if (ok) toast(`Added ${ok} photo${ok === 1 ? "" : "s"}`);
  }

  function openViewer(i) {
    if (!photoList.length) return;
    viewerIndex = (i + photoList.length) % photoList.length;
    const p = photoList[viewerIndex];
    if (viewerUrl) URL.revokeObjectURL(viewerUrl);
    viewerUrl = p.remote ? null : URL.createObjectURL(p.full);
    $("#pv-img").src = p.remote ? p.url : viewerUrl;
    $("#pv-img").alt = p.caption || "Soap photo";
    const stage = (STAGES.find(s => s[0] === p.stage && p.stage) || [, ""])[1];
    const d = p.remote ? "" : fmtDate(p.takenAt || p.addedAt);
    $("#pv-caption").textContent = [stage, p.caption, d, `${viewerIndex + 1} / ${photoList.length}`].filter(Boolean).join(" · ");
    $("#pv-prev").hidden = $("#pv-next").hidden = photoList.length < 2;
    if (!$("#photo-viewer").open) $("#photo-viewer").showModal();
  }

  function bindPhotos() {
    $("#photo-file").addEventListener("change", e => { const f = e.target.files; addPhotos(f).finally(() => { e.target.value = ""; }); });
    // Drag and drop onto the panel (desktop)
    const card = $(".photos-card");
    card.addEventListener("dragover", e => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); card.classList.add("drop"); } });
    card.addEventListener("dragleave", () => card.classList.remove("drop"));
    card.addEventListener("drop", e => { e.preventDefault(); card.classList.remove("drop"); addPhotos(e.dataTransfer.files); });
    $("#pv-close").addEventListener("click", () => $("#photo-viewer").close());
    $("#pv-prev").addEventListener("click", () => openViewer(viewerIndex - 1));
    $("#pv-next").addEventListener("click", () => openViewer(viewerIndex + 1));
    $("#photo-viewer").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
    $("#photo-viewer").addEventListener("keydown", e => {
      if (e.key === "ArrowLeft") openViewer(viewerIndex - 1);
      if (e.key === "ArrowRight") openViewer(viewerIndex + 1);
    });
    $("#photo-viewer").addEventListener("close", () => { if (viewerUrl) { URL.revokeObjectURL(viewerUrl); viewerUrl = null; } $("#pv-img").removeAttribute("src"); });
  }

  function encodePayload(obj) {
    const json = JSON.stringify(obj);
    const b64 = btoa(unescape(encodeURIComponent(json)));
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decodePayload(str) {
    const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(escape(atob(b64))));
  }

  // ---- Share links ----
  // v2 links (#s=...) use a compact layout (short keys, defaults left out, numbers rounded),
  // compressed with deflate and base64url-encoded. Old #r= links still open.
  function isShareHash() { return /^#[rs]=/.test(location.hash); }

  const r2 = (v, d) => +(+v).toFixed(d);
  function toCompact(st, customs) {
    const o = { o: [] };
    if (st.name.trim()) o.n = st.name.trim();
    if (st.units !== "g") o.u = st.units;
    if (st.inputMode === "wt") o.m = 1; else o.t = r2(C.num(st.totalOil), 3);
    if (C.num(st.naohShare) !== 100) o.ls = C.num(st.naohShare);
    if (C.num(st.naohPurity) !== 100) o.np = C.num(st.naohPurity);
    if (C.num(st.kohPurity) !== 90) o.kp = C.num(st.kohPurity);
    o.sf = C.num(st.superfat);
    if (st.waterMode === "conc") { o.wm = "c"; o.w = C.num(st.lyeConc); }
    else if (st.waterMode === "ratio") { o.wm = "r"; o.w = C.num(st.waterRatio); }
    else o.w = C.num(st.waterPct);
    if (!st.fragrances.length) o.fp = C.num(st.fragrancePct);
    if (st.notes) o.no = st.notes;
    o.o = st.oils.map(r => [r.id, st.inputMode === "wt" ? r2(C.num(r.wt), 3) : r2(C.num(r.pct), 2)]);
    if (st.fragrances.length) o.f = st.fragrances.map(c => {
      const a = [c.name, c.type === "FO" ? 1 : 0, r2(C.num(c.g), 2)];
      if (c.max != null && c.max !== "") a.push(C.num(c.max));
      return a;
    });
    if (customs && customs.length) o.c = customs.map(c => [c.id, c.name, c.sap, c.iod, c.ins, c.fa]);
    if (st.remotePhotos && st.remotePhotos.length) o.rp = st.remotePhotos.map(p => [p.url, p.caption || "", p.stage || ""]);
    return o;
  }

  function fromCompact(o) {
    const st = DEFAULT_STATE();
    st.name = o.n || "";
    st.units = ["g", "oz", "lb"].includes(o.u) ? o.u : "g";
    st.inputMode = o.m ? "wt" : "pct";
    if (o.t != null) st.totalOil = o.t;
    if (o.ls != null) st.naohShare = o.ls;
    if (o.np != null) st.naohPurity = o.np;
    if (o.kp != null) st.kohPurity = o.kp;
    if (o.sf != null) st.superfat = o.sf;
    st.waterMode = o.wm === "c" ? "conc" : o.wm === "r" ? "ratio" : "pct";
    if (o.w != null) st[st.waterMode === "conc" ? "lyeConc" : st.waterMode === "ratio" ? "waterRatio" : "waterPct"] = o.w;
    if (o.fp != null) st.fragrancePct = o.fp;
    st.notes = o.no || "";
    st.oils = (o.o || []).map(([id, v]) => st.inputMode === "wt" ? { id, pct: 0, wt: v } : { id, pct: v, wt: 0 });
    st.fragrances = (o.f || []).map(([name, t, g, max]) => ({ name, type: t ? "FO" : "EO", g, max: max == null ? null : max }));
    const customs = (o.c || []).map(([id, name, sap, iod, ins, fa]) => ({ id, name, cat: "custom", sap, iod, ins, fa }));
    st.remotePhotos = (o.rp || []).map(([url, caption, stage]) => ({ url, caption, stage, print: true }));
    return { v: 2, s: st, c: customs };
  }

  const b64url = bytes => { let bin = ""; bytes.forEach(b => { bin += String.fromCharCode(b); }); return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const unb64url = str => { const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(bin, ch => ch.charCodeAt(0)); };
  const canZip = typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";

  async function packShare(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    if (canZip) {
      try {
        const zipped = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
        return "z" + b64url(zipped);
      } catch (e) { /* fall through to plain */ }
    }
    return "j" + b64url(bytes);
  }

  async function unpackShare(str) {
    const kind = str[0], bytes = unb64url(str.slice(1));
    let json;
    if (kind === "z") json = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    else if (kind === "j") json = new TextDecoder().decode(bytes);
    else throw new Error("unknown link format");
    return fromCompact(JSON.parse(json));
  }

  async function buildShareUrl() {
    const snap = snapshot();
    if (!$("#share-notes").checked) snap.notes = "";
    return location.origin + location.pathname + "#s=" + await packShare(toCompact(snap, usedCustomOils(state)));
  }

  async function refreshShareUrl() {
    const url = await buildShareUrl();
    $("#share-url").value = url;
    $("#share-len").textContent = `${url.length} characters`;
    return url;
  }

  async function openShare() {
    $("#share-notes").checked = store.get(KEYS.shareNotes, false) === true;
    $("#share-notes-row").hidden = !state.notes.trim();
    $("#share-local").hidden = location.protocol !== "file:";
    $("#share-native").hidden = !navigator.share;
    $("#feat-result").hidden = true;
    $("#share-dialog").showModal();
    await refreshShareUrl();
    $("#share-url").select();
  }

  async function nativeShare() {
    const url = $("#share-url").value || await refreshShareUrl();
    try { await navigator.share({ title: state.name.trim() || "Soap recipe", text: `Soap recipe: ${state.name.trim() || "Untitled"} (open in Soapmaker)`, url }); }
    catch (e) { /* user cancelled */ }
  }

  function copyShare() {
    const url = $("#share-url").value;
    const fallback = () => { $("#share-url").select(); document.execCommand && document.execCommand("copy"); toast("Link copied"); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(() => toast("Link copied"), fallback);
    else fallback();
  }

  // Incoming shared link: ask before replacing unsaved work.
  function hasUnsavedWork(current, starter, shared) {
    if (!current || !(current.oils || []).length) return false;
    const fp = fingerprint(current);
    if (fp === fingerprint(starter) || fp === fingerprint(shared.s)) return false;
    return !store.get(KEYS.recipes, []).some(r => fingerprint(r.state) === fp);
  }

  function offerShared(shared, source) {
    const sName = String(shared.s.name || "").trim() || "Untitled recipe";
    const cName = state.name.trim() || "an untitled recipe";
    const what = source === "featured" ? "the featured recipe" : "the shared recipe";
    $("#incoming-dialog h2").textContent = source === "featured" ? "Open featured recipe?" : "Open shared recipe?";
    $("#incoming-text").innerHTML =
      (source === "featured" ? `You're opening <strong>${esc(sName)}</strong>. ` : `This link contains <strong>${esc(sName)}</strong> (${(shared.s.oils || []).length} oils). `) +
      `Opening it will replace the recipe you're working on now, <strong>${esc(cName)}</strong>, which isn't in My recipes yet.`;
    const dlg = $("#incoming-dialog");
    dlg.returnValue = "";
    dlg.onclose = () => {
      const v = dlg.returnValue;
      if (v === "save-open") {
        const saved = saveCurrentQuietly();
        loadState(shared.s, shared.c);
        toast(saved ? `Saved “${saved}” to My recipes, then opened ${what}` : `Couldn't save your recipe (browser storage unavailable); ${what} was not opened.`);
        if (!saved) loadState(store.get(KEYS.current, null) || shared.s);
      } else if (v === "open") {
        loadState(shared.s, shared.c); toast(`Opened ${what}`);
      } else {
        if (isShareHash()) history.replaceState(null, "", location.pathname + location.search);
        toast(`Kept your current recipe. ${what[0].toUpperCase() + what.slice(1)} was not opened.`);
      }
    };
    dlg.showModal();
  }

  // ---------- featured recipes ----------
  // Each featured recipe is a JSON file in the site's featured/ folder (photos sit beside it as .jpg).
  // On GitHub Pages the list of files comes from GitHub itself, so adding or removing a recipe is
  // just uploading or deleting files. A featured/index.json (["file.json", ...]) is used instead if present.
  let featuredCache = null;

  function githubRepo() {
    const m = location.hostname.match(/^([^.]+)\.github\.io$/i);
    if (!m) return null;
    const seg = location.pathname.split("/").filter(Boolean)[0];
    return { owner: m[1], repo: seg && !/\.html?$/i.test(seg) ? seg : location.hostname };
  }

  async function listFeaturedFiles() {
    try {
      const r = await fetch("featured/index.json", { cache: "no-cache" });
      if (r.ok) { const j = await r.json(); return (Array.isArray(j) ? j : j.files || []).map(f => typeof f === "string" ? f : f.file).filter(Boolean); }
    } catch (e) { /* no index; fall through */ }
    const gh = githubRepo();
    if (!gh) throw new Error(location.protocol === "file:"
      ? "Featured recipes appear when Soapmaker is opened from your GitHub Pages site."
      : "Couldn't find the featured recipe list.");
    const r = await fetch(`https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/featured`, { headers: { Accept: "application/vnd.github+json" }, cache: "no-cache" });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? "GitHub is limiting requests right now. Try again in a few minutes." : "Couldn't reach GitHub to list featured recipes.");
    return (await r.json()).filter(i => i.type === "file" && /\.json$/i.test(i.name) && i.name !== "index.json").map(i => i.name);
  }

  async function loadFeatured(force) {
    if (featuredCache && !force) return featuredCache;
    const files = await listFeaturedFiles();
    const items = await Promise.all(files.map(async f => {
      try {
        const r = await fetch("featured/" + encodeURIComponent(f), { cache: "no-cache" });
        if (!r.ok) return null;
        const j = await r.json();
        if (j.app !== "soapmaker-featured" || !j.recipe || !Array.isArray(j.recipe.oils)) return null;
        return Object.assign(j, { file: f });
      } catch (e) { return null; }
    }));
    featuredCache = items.filter(Boolean).sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.name).localeCompare(String(b.name)));
    return featuredCache;
  }

  function featuredSummary(f) {
    const oils = f.recipe.oils.slice().sort((a, b) => C.num(b.pct) - C.num(a.pct)).slice(0, 4)
      .map(r => `${(lookup(r.id) || (f.customOils || []).find(c => c.id === r.id) || { name: r.id }).name.replace(/,.*$/, "")} ${fmt(C.num(r.pct), 0)}%`);
    if (f.recipe.oils.length > 4) oils.push(`+${f.recipe.oils.length - 4} more`);
    const kind = C.num(f.recipe.naohShare ?? 100) === 0 ? "Liquid (KOH)" : C.num(f.recipe.naohShare ?? 100) < 100 ? "Dual lye" : "Bar";
    return { oils: oils.join(" · "), kind };
  }

  async function openFeaturedMenu() {
    const dlg = $("#featured-dialog");
    const list = $("#featured-list");
    if (!dlg.open) dlg.showModal();
    list.innerHTML = `<li class="muted">Loading…</li>`;
    let items;
    try { items = await loadFeatured(); }
    catch (e) { list.innerHTML = `<li class="muted">${esc(e.message)}</li>`; return; }
    if (!items.length) { list.innerHTML = `<li class="muted">No featured recipes yet.</li>`; return; }
    list.innerHTML = items.map((f, i) => {
      const sm = featuredSummary(f);
      const ph = (f.photos || [])[0];
      return `<li class="feat-item">
        <div class="feat-thumb ${ph ? "has" : ""}">${ph ? `<img src="featured/${esc(encodeURIComponent(ph.file))}" alt="" loading="lazy">` : ""}</div>
        <div class="feat-text">
          <div class="feat-name">${esc(f.name)} <span class="feat-kind">${esc(sm.kind)}</span></div>
          <div class="feat-desc">${esc(f.description || "")}</div>
          <div class="feat-oils">${esc(sm.oils)}${(f.photos || []).length ? ` · ${f.photos.length} photo${f.photos.length === 1 ? "" : "s"}` : ""}</div>
        </div>
        <button type="button" class="btn small" data-i="${i}">Open</button>
      </li>`;
    }).join("");
    list.querySelectorAll("button[data-i]").forEach(b => b.addEventListener("click", () => openFeatured(items[+b.dataset.i])));
  }

  function openFeatured(f) {
    const rec = JSON.parse(JSON.stringify(f.recipe));
    delete rec.photoKey;
    rec.name = rec.name || f.name;
    rec.remotePhotos = (f.photos || []).filter(p => p && p.file).map(p => ({ url: "featured/" + p.file, caption: p.caption || "", stage: p.stage || "", print: true }));
    const shared = { s: rec, c: f.customOils || [] };
    $("#featured-dialog").close();
    if (hasUnsavedWork(snapshot(), STARTER, shared)) offerShared(shared, "featured");
    else { loadState(shared.s, shared.c); toast(`Opened “${f.name}”`); }
  }

  // Site owner: download the files that make this recipe a featured recipe.
  const slugify = t => String(t || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);

  function downloadBlob(blob, filename) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function downloadFeaturedFiles() {
    if (!state.oils.length) { toast("Add oils to the recipe first."); return; }
    const slug = slugify(state.name) || "recipe";
    const rec = snapshot();
    delete rec.photoKey; delete rec.remotePhotos;
    if (!$("#share-notes").checked) rec.notes = "";
    const photos = [];
    const files = [];
    // Photos already on the site keep their file; new photos (ticked "Print") are exported as JPEGs.
    for (const p of photoList.filter(x => x.print !== false)) {
      if (p.remote) {
        const m = state.remotePhotos[p.ri].url.match(/^featured\/(.+)$/);
        if (m) photos.push({ file: m[1], caption: p.caption || "", stage: p.stage || "" });
      } else {
        let n = photos.length + 1, file;
        do { file = `${slug}-${n++}.jpg`; } while (photos.some(x => x.file === file));
        photos.push({ file, caption: p.caption || "", stage: p.stage || "" });
        files.push([p.full, file]);
      }
    }
    const desc = $("#feat-desc").value.trim();
    const out = { app: "soapmaker-featured", v: 1, name: state.name.trim() || "Untitled recipe", description: desc, author: "",
      recipe: rec, customOils: usedCustomOils(state), photos };
    const prev = (featuredCache || []).find(f => f.file === slug + ".json");
    if (prev && prev.order != null) out.order = prev.order;
    downloadBlob(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }), slug + ".json");
    for (const [blob, name] of files) { await new Promise(r => setTimeout(r, 350)); downloadBlob(blob, name); }
    const n = 1 + files.length;
    $("#feat-result").hidden = false;
    $("#feat-result").innerHTML = `Downloaded <strong>${n} file${n === 1 ? "" : "s"}</strong>: <code>${esc(slug)}.json</code>${files.length ? ` and ${files.length} photo${files.length === 1 ? "" : "s"}` : ""}. ` +
      `Upload ${n === 1 ? "it" : "them"} to the <code>featured</code> folder of your repo. If your browser asks, allow multiple downloads.`;
    featuredCache = null;
  }

  function exportJSON() {
    const payload = { app: "soap-calculator", v: 1, exportedAt: new Date().toISOString(), recipe: snapshot(), customOils: usedCustomOils(state) };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (state.name.trim() || "soap-recipe").replace(/[^\w\- ]+/g, "").replace(/\s+/g, "-").toLowerCase() + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function importJSON(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (data.app === "soapmaker-backup") { restoreBackup(data); return; }
        const recipe = data.recipe || data.s || data;
        if (!Array.isArray(recipe.oils)) throw new Error("no oils");
        loadState(recipe, data.customOils || data.c);
        toast("Recipe imported");
      } catch (e) { toast("That file isn't a recipe from this calculator."); }
    };
    reader.readAsText(file);
  }

  function downloadJSON(obj, filename) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function backupAll() {
    const recipes = store.get(KEYS.recipes, []);
    const payload = {
      app: "soapmaker-backup", v: 2, exportedAt: new Date().toISOString(),
      recipes, customOils: customOils, blends: store.get(KEYS.blends, [])
    };
    let photos = [];
    if ($("#backup-photos").checked && window.SoapPhotos && SoapPhotos.available) {
      const keys = recipes.map(r => r.state.photoKey).filter(Boolean);
      toast("Preparing backup…");
      try { photos = await SoapPhotos.exportKeys(keys); } catch (e) { toast("Couldn't read photos; backing up recipes only."); }
      payload.photos = photos;
    }
    if (!recipes.length && !payload.customOils.length && !payload.blends.length) { toast("Nothing saved yet to back up"); return; }
    downloadJSON(payload, `soapmaker-backup-${new Date().toISOString().slice(0, 10)}.json`);
    const mb = photos.reduce((a, p) => a + p.full.length + (p.thumb || "").length, 0) * 0.75 / 1048576;
    toast(`Backed up ${recipes.length} recipe${recipes.length === 1 ? "" : "s"}` + (photos.length ? ` and ${photos.length} photo${photos.length === 1 ? "" : "s"} (${mb.toFixed(1)} MB)` : ""));
  }

  async function restoreBackup(data) {
    const recipes = store.get(KEYS.recipes, []);
    let nr = 0, no = 0, nb = 0;
    for (const r of data.recipes || []) {
      if (!r || !r.state || !Array.isArray(r.state.oils)) continue;
      const i = recipes.findIndex(x => x.id === r.id);
      if (i >= 0) recipes[i] = r; else recipes.push(r);
      nr++;
    }
    recipes.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
    for (const o of data.customOils || []) {
      if (!o || !o.id || !o.sap) continue;
      const i = customOils.findIndex(x => x.id === o.id);
      if (i >= 0) customOils[i] = o; else customOils.push(o);
      no++;
    }
    const blends = store.get(KEYS.blends, []);
    for (const b of data.blends || []) {
      if (!b || !b.name || !Array.isArray(b.items)) continue;
      const i = blends.findIndex(x => x.name === b.name);
      if (i >= 0) blends[i] = b; else blends.push(b);
      nb++;
    }
    blends.sort((a, b) => a.name.localeCompare(b.name));
    const ok = store.set(KEYS.recipes, recipes) & store.set(KEYS.custom, customOils) & store.set(KEYS.blends, blends);
    let np = 0;
    if (data.photos && data.photos.length && window.SoapPhotos && SoapPhotos.available) {
      toast(`Restoring ${data.photos.length} photos…`);
      try { np = await SoapPhotos.importAll(data.photos); SoapPhotos.persist(); }
      catch (e) { toast("Recipes restored, but some photos couldn't be saved (the browser may be out of space)."); }
    }
    renderCatFilters(); renderOilList(); refreshBlendList(); renderPhotos();
    if ($("#library-dialog").open) openLibrary();
    toast(ok ? `Restored ${nr} recipe${nr === 1 ? "" : "s"}, ${nb} blend${nb === 1 ? "" : "s"}, ${no} custom oil${no === 1 ? "" : "s"}` + (np ? `, ${np} photo${np === 1 ? "" : "s"}` : "") : "Couldn't restore: browser storage is unavailable.");
  }

  function readJSONFile(file, cb) {
    const reader = new FileReader();
    reader.onload = () => { let data; try { data = JSON.parse(reader.result); } catch (e) { toast("That file isn't valid JSON."); return; } cb(data); };
    reader.readAsText(file);
  }

  // ---------- custom oils ----------
  function setupCustomOil() {
    $("#custom-fa").innerHTML = window.FA_NAMES.map((n, i) =>
      `<label class="field"><span>${n}</span><input type="number" name="fa${i}" step="any" min="0" max="100"></label>`).join("");
    $("#btn-custom-oil").addEventListener("click", () => { $("#custom-form").reset(); $("#custom-dialog").showModal(); });
    $("#custom-dialog").addEventListener("close", () => {
      if ($("#custom-dialog").returnValue !== "save") return;
      const f = new FormData($("#custom-form"));
      const raw = C.num(f.get("sap"));
      const type = f.get("sapType");
      const sapKohMg = type === "naoh" ? raw * C.KOH_MW / C.NAOH_MW * 1000 : type === "koh" ? raw * 1000 : raw;
      const fa = window.FA_NAMES.map((_, i) => C.num(f.get("fa" + i)));
      const iod = C.num(f.get("iod"));
      const insRaw = f.get("ins");
      const oil = {
        id: "custom-" + Date.now(),
        name: String(f.get("name")).trim() + " (custom)",
        cat: "custom",
        sap: +sapKohMg.toFixed(2),
        iod,
        ins: insRaw === "" ? Math.round(sapKohMg - iod) : C.num(insRaw),
        fa
      };
      if (!oil.sap || !oil.name) return;
      customOils.push(oil);
      store.set(KEYS.custom, customOils);
      renderCatFilters(); renderOilList();
      toast("Custom oil saved");
    });
  }

  // ---------- print ----------
  function buildPrintSheet() {
    const res = lastResult || C.calculate(state, lookup);
    const u = state.units;
    const rows = res.rows.map(r => `<tr><td class="check"><span class="box"></span></td><td>${esc(r.oil.name)}</td><td class="num">${fmt(r.pct, 1)}%</td><td class="num">${w(r.wt)} ${u}</td><td class="num">${alt(r.wt)}</td></tr>`).join("");
    const line = (label, v) => `<tr><td class="check"><span class="box"></span></td><td>${label}</td><td class="num">${w(v)} ${u}</td><td class="num">${alt(v)}</td></tr>`;
    const lyeLines = (res.share > 0 ? line(`NaOH (${state.naohPurity}% pure)`, res.naoh) : "") + (res.share < 1 ? line(`KOH (${state.kohPurity}% pure)`, res.koh) : "");
    const q = C.QUALITIES.map(d => `<tr><td>${d.label}</td><td class="num">${fmt(res.q[d.key], 0)}</td><td class="num">${d.min}–${d.max}</td></tr>`).join("");
    const blendRows = res.fragrance > 0 ? (res.useBlend
      ? res.blend.filter(b => b.wt > 0).map(b => line(`${esc(b.name || "Unnamed")} <span class="ps-dim">${b.type} · ${fmt(b.share * 100, 1)}% of blend</span>`, b.wt)).join("") +
        `<tr class="ps-total"><td></td><td>Blend total</td><td class="num">${w(res.fragrance)} ${u}</td><td class="num">${alt(res.fragrance)}</td></tr>`
      : line("Fragrance / essential oil", res.fragrance)) : "";
    $("#print-main").innerHTML = `<div class="ps-inner">
      <div class="ps-head">
        <h1>${esc(state.name || "Soap recipe")}</h1>
        <div class="ps-meta">Printed ${new Date().toLocaleDateString()} · Superfat ${state.superfat}% · Lye ${state.naohShare}% NaOH / ${100 - state.naohShare}% KOH · Lye concentration ${fmt(res.conc, 1)}% · Water : lye ${fmt(res.ratio, 2)} : 1</div>
      </div>
      <div class="cols">
        <section><h3>Lye solution</h3><table>${lyeLines}${line("Water (distilled)", res.water)}</table></section>
        <section><h3>Batch</h3><table class="ps-plain">
          <tr><td>Total batch</td><td class="num">${w(res.batch)} ${u} <span class="ps-dim">(${alt(res.batch)})</span></td></tr>
          <tr><td>Date made</td><td></td></tr><tr><td>Unmold date</td><td></td></tr><tr><td>Ready (cure ~4–6 weeks)</td><td></td></tr>
        </table></section>
      </div>
      <h3>Oils (${w(res.oilTotal)} ${u})</h3>
      <table><tr><th></th><th>Oil</th><th class="num">%</th><th class="num">Weight</th><th class="num"></th></tr>${rows}</table>
      ${blendRows ? `<h3>At trace: fragrance (${fmt(res.fragPct, 2) * 1}% of oils)</h3><table>${blendRows}</table>` : ""}
      <div class="cols">
        <section><h3>Qualities</h3><table class="ps-plain">${q}</table></section>
        <section class="ps-notes"><h3>Notes</h3><div class="notes-box">${esc(state.notes || "")}</div></section>
      </div></div>`;
    fitPrintPage();
  }

  // Keep the recipe on page 1: measure it at print width and, if it's too tall, shrink just the
  // recipe part to fit. Sized for Letter or A4 with 0.5-inch margins (the narrower/shorter of the two).
  function fitPrintPage() {
    const sheet = $("#print-sheet"), main = $("#print-main"), inner = main.querySelector(".ps-inner");
    const inch = 96, W = 7.25 * inch, availH = 9.8 * inch;   // fits Letter or A4 with 0.5-inch margins
    Object.assign(inner.style, { transform: "", width: "", transformOrigin: "" });
    Object.assign(main.style, { height: "", overflow: "" });
    sheet.classList.add("measuring");
    try {
      let h = inner.offsetHeight;
      if (h <= availH) return;
      // Lay the recipe out wider, then scale it down to the page width. Wider layout means fewer
      // wrapped lines, so settle on a scale in a few passes.
      let scale = availH / h;
      for (let i = 0; i < 5; i++) {
        inner.style.width = (W / scale) + "px";
        h = inner.offsetHeight;
        const next = Math.min(1, availH / h);
        if (Math.abs(next - scale) < 0.005) { scale = next; break; }
        scale = next;
      }
      scale = Math.max(0.55, Math.floor(scale * 100) / 100);
      inner.style.width = (W / scale) + "px";
      inner.style.transformOrigin = "top left";
      inner.style.transform = `scale(${scale})`;
      main.style.height = Math.ceil(inner.offsetHeight * scale) + "px";
      main.style.overflow = "hidden";
      main.dataset.scale = scale;
    } finally { sheet.classList.remove("measuring"); }
  }

  // ---------- init ----------
  function init() {
    bindForm(); bindPicker(); bindBlend(); bindSort(); bindPhotos(); setupCustomOil(); refreshBlendList();
    $("#btn-save").addEventListener("click", saveRecipe);
    $("#btn-library").addEventListener("click", openLibrary);
    $("#btn-backup").addEventListener("click", backupAll);
    $("#restore-file").addEventListener("change", e => {
      const f = e.target.files[0]; e.target.value = "";
      if (!f) return;
      readJSONFile(f, data => {
        if (data.app === "soapmaker-backup" || Array.isArray(data.recipes)) restoreBackup(data);
        else if (data.recipe || Array.isArray(data.oils)) { loadState(data.recipe || data, data.customOils); $("#library-dialog").close(); toast("That was a single recipe; it's open now. Save it to add it to your list."); }
        else toast("That file isn't a Soapmaker backup.");
      });
    });
    $("#btn-share").addEventListener("click", openShare);
    $("#btn-featured").addEventListener("click", openFeaturedMenu);
    $("#btn-feature-dl").addEventListener("click", downloadFeaturedFiles);
    $("#share-copy").addEventListener("click", copyShare);
    $("#share-notes").addEventListener("change", e => { store.set(KEYS.shareNotes, e.target.checked); refreshShareUrl(); });
    $("#share-native").addEventListener("click", nativeShare);
    $("#btn-export").addEventListener("click", exportJSON);
    $("#import-file").addEventListener("change", e => { if (e.target.files[0]) importJSON(e.target.files[0]); e.target.value = ""; });
    $("#btn-print").addEventListener("click", async () => {
      buildPrintSheet();
      // Make sure photo images are decoded before the print dialog snapshots the page.
      await Promise.all($$("#print-photos img").map(img => img.decode ? img.decode().catch(() => {}) : null));
      window.print();
    });
    window.addEventListener("beforeprint", buildPrintSheet);
    $("#btn-new").addEventListener("click", () => {
      if (state.oils.length && !confirm("Start a new recipe? Unsaved changes to this one will be lost.")) return;
      loadState(DEFAULT_STATE());
    });

    renderCatFilters();
    const current = store.get(KEYS.current, null);
    // A starter recipe so the page isn't empty on first visit.
    const starter = Object.assign(DEFAULT_STATE(), {
      name: "Starter bar",
      oils: [
        { id: "olive", pct: 40 }, { id: "coconut-76", pct: 25 }, { id: "shea", pct: 15 },
        { id: "palm", pct: 15 }, { id: "castor", pct: 5 }
      ]
    });
    STARTER = starter;
    if (!isShareHash()) loadState(current || starter);
    else readSharedHash().then(shared => {
      if (shared && !hasUnsavedWork(current, starter, shared)) {
        loadState(shared.s, shared.c);
        toast("Recipe loaded from link");
      } else {
        loadState(current || starter);
        if (shared) offerShared(shared);
      }
    });
    // A shared link pasted into a tab where Soapmaker is already open only changes the hash.
    window.addEventListener("hashchange", async () => {
      const sh = await readSharedHash();
      if (!sh) return;
      if (hasUnsavedWork(snapshot(), STARTER, sh)) offerShared(sh);
      else { loadState(sh.s, sh.c); toast("Recipe loaded from link"); }
    });
  }

  let STARTER = null;
  async function readSharedHash() {
    const h = location.hash;
    if (!/^#[rs]=/.test(h)) return null;
    try {
      // Some apps add stray characters when a long link wraps; keep only valid ones.
      let raw = h.slice(3);
      try { raw = decodeURIComponent(raw); } catch (e) { /* leave as is */ }
      const data = raw.replace(/[^A-Za-z0-9_-]/g, "");
      const sh = h[1] === "s" ? await unpackShare(data) : decodePayload(data);
      if (!sh || !sh.s || !Array.isArray(sh.s.oils)) throw 0;
      return sh;
    } catch (e) {
      toast("That share link couldn't be read. It may have been cut off; try copying the whole link into the address bar.");
      return null;
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
