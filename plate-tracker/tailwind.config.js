/* Rebuild styles.css with: npx tailwindcss@3.4.16 -c tailwind.config.js -i src/input.css -o styles.css --minify */
module.exports = Object.assign({
    theme: {
      extend: {
        colors: {
          bg: 'var(--bg)', card: 'var(--card)', fill: 'var(--fill)', ink: 'var(--ink)', muted: 'var(--muted)',
          sep: 'var(--sep)', accent: 'var(--accent)', good: 'var(--good)', bad: 'var(--bad)',
          pro: 'var(--pro)', carb: 'var(--carb)', fat: 'var(--fat)', warn: 'var(--warn)'
        },
        fontFamily: { sans: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"Segoe UI"', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'] }
      }
    }
  }, {
  content: ['./index.html', './app.js']
});
