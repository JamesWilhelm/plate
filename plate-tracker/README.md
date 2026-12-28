# Plate: free calorie and macro tracker (PWA prototype)

A single-page, no-backend calorie and macro tracker with an iOS look. All data lives in the browser's `localStorage`.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page, iOS home-screen meta tags and the manifest link |
| `app.js` | All UI code (vanilla JS) |
| `core.js` | Pure logic: totals, dates, CSV export, Open Food Facts parsing (runs in Node too) |
| `styles.css` | Built Tailwind CSS (from `src/input.css` + `tailwind.config.js`) |
| `vendor/html5-qrcode.min.js` | Barcode scanner for browsers without `BarcodeDetector` (iPhone Safari) |
| `manifest.webmanifest`, `sw.js`, `icons/` | Web app manifest, offline service worker, icons |

## Put it on your iPhone (full version)

Camera scanning, Open Food Facts lookups, offline mode and a real CSV download need the files served from your own HTTPS address. Any free static host works:

1. **Netlify Drop:** go to app.netlify.com/drop and drag the `calorie-tracker` folder onto the page. You get an `https://….netlify.app` address.
2. **Or GitHub Pages:** push the folder to a repository, then Settings → Pages → deploy from the main branch.
3. Open the address in **Safari** on the iPhone, tap Share → **Add to Home Screen**.

It must be HTTPS (or `localhost`) for the camera and the service worker to work.

## Backup and restore

History → **Save backup** writes `plate-backup-YYYY-MM-DD.json` (log, favorites, recent foods, targets). On iPhone it opens the share sheet: pick **Save to Files**. **Restore from file** reads that backup, or a CSV exported from Plate (log only). You can add the file's foods to what's there, or replace everything. Plate keeps the data it had before the last restore in `localStorage["plate.v1.before-restore"]`.

## Rebuilding the CSS

Only needed if you add Tailwind classes:

```
npx tailwindcss@3.4.16 -c tailwind.config.js -i src/input.css -o styles.css --minify
```

After changing any file, bump `VERSION` in `sw.js` so installed copies pick up the update.

## Data format

`localStorage["plate.v1"]`:

```
{ version, goals: {calories, protein, carbs, fat},
  log: { "YYYY-MM-DD": [ {id, meal, name, brand, calories, protein, carbs, fat, servings, servingLabel, barcode, createdAt} ] },
  recents: [...], favorites: [...] }
```

Nutrition on each entry is for **one serving**; totals multiply by `servings`. Barcode lookups are cached in `localStorage["plate.off.v1"]`.

## Credits

Nutrition data: Open Food Facts (Open Database License). Scanner: html5-qrcode 2.3.8 (Apache 2.0, see `vendor/html5-qrcode.LICENSE`).
