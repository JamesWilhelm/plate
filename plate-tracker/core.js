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
    csvCell, toCSV, cleanBarcode, validBarcode, offUrl, parseOFF
  };
});
