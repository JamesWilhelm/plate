/* Plate — pure logic (no DOM). Works in the browser (window.PlateCore) and in Node (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PlateCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MEALS = [
    { id: 'breakfast', label: 'Breakfast' },
    { id: 'lunch', label: 'Lunch' },
    { id: 'dinner', label: 'Dinner' },
    { id: 'snacks', label: 'Snacks' }
  ];
  const DEFAULT_GOALS = { calories: 2000, protein: 150, carbs: 200, fat: 67, linkMacros: true };
  const DEFAULT_SPLIT = { protein: 0.3, carbs: 0.4, fat: 0.3 };

  /* ---------- numbers ---------- */
  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  function round(n, d) {
    const f = Math.pow(10, d || 0);
    return Math.round((Number(n) || 0) * f) / f;
  }

  /* ---------- dates (always local, never UTC) ---------- */
  function pad(n) { return String(n).padStart(2, '0'); }
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
  function addDays(k, n) { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); }
  function dayLabel(k, todayK) {
    if (k === todayK) return 'Today';
    if (k === addDays(todayK, -1)) return 'Yesterday';
    if (k === addDays(todayK, 1)) return 'Tomorrow';
    const d = parseKey(k);
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  function defaultMeal(date) {
    const h = date.getHours() + date.getMinutes() / 60;
    if (h < 10.5) return 'breakfast';
    if (h < 15) return 'lunch';
    if (h < 20.5) return 'dinner';
    return 'snacks';
  }

  /* ---------- totals ---------- */
  // Each entry stores nutrition for ONE serving plus a servings count.
  function entryTotals(e) {
    const s = num(e.servings) || 0;
    return {
      calories: (num(e.calories) || 0) * s,
      protein: (num(e.protein) || 0) * s,
      carbs: (num(e.carbs) || 0) * s,
      fat: (num(e.fat) || 0) * s
    };
  }
  function sumTotals(entries) {
    const t = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    (entries || []).forEach(e => {
      const x = entryTotals(e);
      t.calories += x.calories; t.protein += x.protein; t.carbs += x.carbs; t.fat += x.fat;
    });
    return t;
  }
  function remaining(budget, food) { return (num(budget) || 0) - (num(food) || 0); }
  function macroCalories(p, c, f) { return (num(p) || 0) * 4 + (num(c) || 0) * 4 + (num(f) || 0) * 9; }

  // Share of macro calories that each macro gives (protein and carbs 4 cal/g, fat 9 cal/g).
  function macroSplit(goals) {
    const p = (num(goals.protein) || 0) * 4, c = (num(goals.carbs) || 0) * 4, f = (num(goals.fat) || 0) * 9;
    const t = p + c + f;
    return t > 0 ? { protein: p / t, carbs: c / t, fat: f / t } : { ...DEFAULT_SPLIT };
  }
  // Grams for a calorie target that keep the given split, rounded to whole grams.
  function scaleMacros(calories, split) {
    const cal = Math.max(0, num(calories) || 0);
    return {
      protein: Math.round(cal * split.protein / 4),
      carbs: Math.round(cal * split.carbs / 4),
      fat: Math.round(cal * split.fat / 9)
    };
  }

  /* ---------- favourites / recents ---------- */
  function foodKey(f) {
    return [String(f.name || '').trim().toLowerCase(), String(f.brand || '').trim().toLowerCase(), round(f.calories, 0)].join('|');
  }
  function toTemplate(e) {
    return {
      name: e.name, brand: e.brand || '', servingLabel: e.servingLabel || '',
      calories: round(e.calories, 1), protein: round(e.protein, 1), carbs: round(e.carbs, 1), fat: round(e.fat, 1),
      barcode: e.barcode || ''
    };
  }
  function pushRecent(list, e, max) {
    const t = toTemplate(e); t.used = Date.now();
    const k = foodKey(t);
    const out = [t].concat((list || []).filter(x => foodKey(x) !== k));
    return out.slice(0, max || 30);
  }

  /* ---------- CSV ---------- */
  function csvCell(v, isText) {
    let s = v === null || v === undefined ? '' : String(v);
    // Stop spreadsheet apps from treating food names as formulas.
    if (isText && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(log) {
    const order = {}; MEALS.forEach((m, i) => { order[m.id] = i; });
    const head = ['Date', 'Meal', 'Food', 'Brand', 'Servings', 'Serving size', 'Calories', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Calories per serving', 'Barcode'];
    const rows = [head.join(',')];
    Object.keys(log || {}).sort().forEach(day => {
      const list = (log[day] || []).slice().sort((a, b) => (order[a.meal] - order[b.meal]) || ((a.createdAt || 0) - (b.createdAt || 0)));
      list.forEach(e => {
        const t = entryTotals(e);
        const meal = (MEALS.find(m => m.id === e.meal) || { label: e.meal }).label;
        rows.push([
          csvCell(day), csvCell(meal), csvCell(e.name, true), csvCell(e.brand, true), csvCell(round(e.servings, 2)),
          csvCell(e.servingLabel, true), csvCell(round(t.calories, 0)), csvCell(round(t.protein, 1)),
          csvCell(round(t.carbs, 1)), csvCell(round(t.fat, 1)), csvCell(round(e.calories, 0)), csvCell(e.barcode, true)
        ].join(','));
      });
    });
    return rows.join('\r\n') + '\r\n';
  }

  /* ---------- backup & restore ---------- */
  const NUTRI = ['calories', 'protein', 'carbs', 'fat'];
  function makeBackup(state, now) {
    return JSON.stringify({ app: 'plate', kind: 'backup', format: 1, savedAt: new Date(now || Date.now()).toISOString(),
      goals: state.goals, log: state.log, favorites: state.favorites, recents: state.recents }, null, 1);
  }
  // Minimal RFC 4180 reader: quotes, doubled quotes, commas and newlines inside quotes.
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim() !== ''));
  }
  function cleanEntry(e, day) {
    if (!e || typeof e !== 'object') return null;
    const name = String(e.name ?? '').trim().slice(0, 120);
    const servings = num(e.servings);
    if (!name || !servings || servings <= 0) return null;
    const out = { id: String(e.id || ''), meal: MEALS.some(m => m.id === e.meal) ? e.meal : 'snacks', name,
      brand: String(e.brand ?? '').trim().slice(0, 80), servingLabel: String(e.servingLabel ?? '').trim().slice(0, 40),
      barcode: String(e.barcode ?? '').replace(/\D/g, '').slice(0, 14), servings: round(servings, 2),
      createdAt: num(e.createdAt) || +parseKey(day) };
    NUTRI.forEach(k => { const n = num(e[k]); out[k] = n !== null && n >= 0 ? round(n, 1) : 0; });
    return out;
  }
  function cleanTemplate(f) {
    const e = cleanEntry({ ...f, servings: 1, meal: 'snacks' }, '2000-01-01');
    if (!e) return null;
    const t = toTemplate(e); if (f.used) t.used = num(f.used) || 0; return t;
  }
  const unquote = (s) => String(s ?? '').replace(/^'(?=[=+\-@\t\r])/, '');
  // Reads a Plate backup (.json) or a Plate CSV export. Returns {ok, kind, data:{goals?, log, favorites, recents}} or {ok:false, message}.
  function parseRestore(text) {
    text = String(text || '').replace(/^\ufeff/, '');
    const trimmed = text.trim();
    if (!trimmed) return { ok: false, message: 'That file is empty.' };
    if (trimmed[0] === '{') {
      let j; try { j = JSON.parse(trimmed); } catch (e) { return { ok: false, message: 'That file isn’t a readable backup.' }; }
      if (!j || j.app !== 'plate' || typeof j.log !== 'object') return { ok: false, message: 'That file isn’t a Plate backup.' };
      const log = {};
      Object.keys(j.log || {}).forEach(day => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Array.isArray(j.log[day])) return;
        const list = j.log[day].map(e => cleanEntry(e, day)).filter(Boolean);
        if (list.length) log[day] = list;
      });
      const goals = {};
      if (j.goals && typeof j.goals === 'object') {
        NUTRI.forEach(k => { const n = num(j.goals[k]); if (n !== null && n >= 0) goals[k] = n; });
        if (typeof j.goals.linkMacros === 'boolean') goals.linkMacros = j.goals.linkMacros;
      }
      const list = (a) => (Array.isArray(a) ? a : []).map(cleanTemplate).filter(Boolean);
      return { ok: true, kind: 'backup', savedAt: typeof j.savedAt === 'string' ? j.savedAt : '',
        data: { goals, log, favorites: list(j.favorites), recents: list(j.recents) } };
    }
    const rows = parseCSV(text);
    const head = (rows[0] || []).map(h => h.trim().toLowerCase());
    const col = (name) => head.indexOf(name);
    const iDate = col('date'), iMeal = col('meal'), iFood = col('food'), iServ = col('servings'), iCal = col('calories');
    if ([iDate, iMeal, iFood, iServ, iCal].some(i => i < 0)) return { ok: false, message: 'That CSV doesn’t look like a Plate export.' };
    const iBrand = col('brand'), iSize = col('serving size'), iPro = col('protein (g)'), iCarb = col('carbs (g)'),
      iFat = col('fat (g)'), iPer = col('calories per serving'), iCode = col('barcode');
    const mealId = (lab) => { const m = MEALS.find(x => x.label.toLowerCase() === String(lab).trim().toLowerCase() || x.id === String(lab).trim().toLowerCase()); return m ? m.id : 'snacks'; };
    const log = {}; let skipped = 0;
    rows.slice(1).forEach((r, i) => {
      const day = String(r[iDate] || '').trim();
      const sv = num(r[iServ]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !sv || sv <= 0) { skipped++; return; }
      const per = (idx) => idx < 0 ? 0 : (num(r[idx]) || 0) / sv; // CSV holds totals; entries hold one serving
      const calPer = iPer >= 0 && num(r[iPer]) !== null ? num(r[iPer]) : per(iCal);
      const e = cleanEntry({ meal: mealId(r[iMeal]), name: unquote(r[iFood]), brand: unquote(iBrand >= 0 ? r[iBrand] : ''),
        servingLabel: unquote(iSize >= 0 ? r[iSize] : ''), barcode: unquote(iCode >= 0 ? r[iCode] : ''), servings: sv,
        calories: calPer, protein: per(iPro), carbs: per(iCarb), fat: per(iFat), createdAt: +parseKey(day) + i }, day);
      if (!e) { skipped++; return; }
      (log[day] = log[day] || []).push(e);
    });
    return { ok: true, kind: 'csv', skipped, data: { log, favorites: [], recents: [] } };
  }
  function countLog(log) {
    const days = Object.keys(log || {}).filter(d => (log[d] || []).length);
    return { days: days.length, foods: days.reduce((a, d) => a + log[d].length, 0), first: days.sort()[0] || '', last: days.sort().slice(-1)[0] || '' };
  }
  const entrySig = (day, e) => [day, e.meal, foodKey(e), round(e.servings, 2)].join('#');
  // mode 'replace': backup becomes the data (goals too, if the file has them). mode 'merge': adds what isn't already there.
  function applyRestore(state, data, mode, makeId) {
    const id = makeId || (() => Math.random().toString(36).slice(2, 10));
    const withIds = (list) => list.map(e => ({ ...e, id: e.id || id() }));
    if (mode === 'replace') {
      const log = {}; Object.keys(data.log).forEach(d => { log[d] = withIds(data.log[d]); });
      return { added: countLog(log).foods, state: { ...state, version: 1, goals: { ...state.goals, ...(data.goals || {}) }, log,
        favorites: data.favorites.map(f => ({ ...f, id: id() })), recents: data.recents.slice(0, 30) } };
    }
    const log = {}; Object.keys(state.log).forEach(d => { log[d] = state.log[d].slice(); });
    let added = 0;
    Object.keys(data.log).forEach(d => {
      const have = new Set((log[d] || []).map(e => e.id).filter(Boolean));
      const sigs = new Set((log[d] || []).map(e => entrySig(d, e)));
      data.log[d].forEach(e => {
        if ((e.id && have.has(e.id)) || sigs.has(entrySig(d, e))) return;
        (log[d] = log[d] || []).push({ ...e, id: e.id || id() }); sigs.add(entrySig(d, e)); added++;
      });
    });
    const favKeys = new Set(state.favorites.map(foodKey));
    const favorites = state.favorites.concat(data.favorites.filter(f => !favKeys.has(foodKey(f))).map(f => ({ ...f, id: id() })));
    const seen = new Set(); const recents = state.recents.concat(data.recents)
      .filter(r => { const k = foodKey(r); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 30);
    return { added, state: { ...state, log, favorites, recents } };
  }

  /* ---------- Open Food Facts ---------- */
  function cleanBarcode(s) { return String(s || '').replace(/\D/g, ''); }
  function validBarcode(s) { return /^\d{6,14}$/.test(s); }
  function offUrl(code) {
    return 'https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(code) +
      '.json?fields=product_name,product_name_en,generic_name,brands,serving_size,serving_quantity,quantity,nutriments';
  }

  // Turns an Open Food Facts v2 product response into one or two "bases"
  // (per serving and/or per 100 g) with calories and macros for each.
  function parseOFF(json, barcode) {
    if (!json || typeof json !== 'object') return { ok: false, error: 'bad', message: 'The response wasn’t readable.' };
    const p = json.product;
    if (json.status === 0 || !p) return { ok: false, error: 'notfound', message: 'Open Food Facts has no product with this barcode.' };
    const n = p.nutriments || {};
    const kcalOf = (suffix) => {
      const kcal = num(n['energy-kcal' + suffix]);
      if (kcal !== null) return kcal;
      const kj = num(n['energy-kj' + suffix]) ?? num(n['energy' + suffix]);
      return kj !== null ? kj / 4.184 : null;
    };
    const per = (suffix) => ({
      calories: kcalOf(suffix), protein: num(n['proteins' + suffix]),
      carbs: num(n['carbohydrates' + suffix]), fat: num(n['fat' + suffix])
    });
    const per100 = per('_100g');
    const perServ = per('_serving');
    const servingSize = String(p.serving_size || '').trim();
    const servingQty = num(p.serving_quantity);

    const has = (o) => o.calories !== null || o.protein !== null || o.carbs !== null || o.fat !== null;
    const bases = [];
    // Per serving: use OFF's own serving values, else scale per-100 g by serving_quantity.
    let serv = null;
    if (has(perServ)) serv = perServ;
    else if (has(per100) && servingQty) {
      const k = servingQty / 100;
      serv = {};
      ['calories', 'protein', 'carbs', 'fat'].forEach(f => { serv[f] = per100[f] === null ? null : per100[f] * k; });
    }
    if (serv) {
      // Fill gaps in OFF's serving values from per-100 g where possible.
      if (servingQty) ['calories', 'protein', 'carbs', 'fat'].forEach(f => {
        if (serv[f] === null && per100[f] !== null) serv[f] = per100[f] * servingQty / 100;
      });
      bases.push(finish('serving', servingSize ? '1 serving (' + servingSize + ')' : '1 serving', servingSize || '1 serving', serv));
    }
    if (has(per100)) bases.push(finish('100g', '100 g', '100 g', per100));

    const name = String(p.product_name || p.product_name_en || p.generic_name || '').trim();
    const brand = String(p.brands || '').split(',')[0].trim();
    const product = {
      barcode: barcode || String(json.code || ''),
      name: name || 'Unnamed product',
      nameMissing: !name,
      brand,
      servingSize,
      packageSize: String(p.quantity || '').trim(),
      bases
    };
    if (!bases.length) return { ok: true, product, warning: 'nonutrition' };
    return { ok: true, product };

    function finish(key, label, servingLabel, v) {
      const missing = [];
      const o = { key, label, servingLabel };
      [['calories', 'Calories'], ['protein', 'Protein'], ['carbs', 'Carbs'], ['fat', 'Fat']].forEach(([f, lab]) => {
        if (v[f] === null || v[f] === undefined) { missing.push(lab); o[f] = 0; }
        else o[f] = round(v[f], f === 'calories' ? 0 : 1);
      });
      o.missing = missing;
      return o;
    }
  }

  return {
    MEALS, DEFAULT_GOALS, num, round, dateKey, parseKey, addDays, dayLabel, defaultMeal,
    entryTotals, sumTotals, remaining, macroCalories, macroSplit, scaleMacros, foodKey, toTemplate, pushRecent,
    csvCell, toCSV, parseCSV, makeBackup, parseRestore, applyRestore, countLog, cleanBarcode, validBarcode, offUrl, parseOFF
  };
});
