// The window has no visible title bar: the app runs up to the top edge. A
// see-through strip along the top drags the window, and Windows draws its own
// minimize, maximize and close buttons in the top-right corner. This keeps those
// buttons the same color as whatever is behind them, so they blend in.
(function () {
  if (!window.titleBar) return;               // only in the desktop app
  const root = document.documentElement;
  const strip = $('titlebar');
  root.classList.add('has-titlebar');
  strip.classList.remove('hidden');

  const parse = (css) => {
    const m = (css || '').match(/[\d.]+/g);
    if (!m || m.length < 3) return null;
    return [+m[0], +m[1], +m[2], m.length > 3 ? +m[3] : 1];
  };
  const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

  // The color showing at a point: blends see-through layers (like the dimmed
  // backdrop behind Settings) down to the first solid one.
  const colorAt = (x, y) => {
    let out = [0, 0, 0], left = 1;
    for (const el of document.elementsFromPoint(x, y)) {
      if (el === strip) continue;
      const c = parse(getComputedStyle(el).backgroundColor);
      if (c && c[3] > 0) {
        const a = c[3] * left;
        out = out.map((v, i) => v + c[i] * a);
        left *= 1 - c[3];
      }
      if (left < 0.02) break;
    }
    if (left > 0) {
      const base = parse(getComputedStyle(document.body).backgroundColor) || [21, 19, 31, 1];
      out = out.map((v, i) => v + base[i] * left);
    }
    return out;
  };

  let last = '';
  const sync = () => {
    const bg = colorAt(window.innerWidth - 70, 17);
    const lum = (bg[0] * 299 + bg[1] * 587 + bg[2] * 114) / 1000;
    const fg = lum > 150 ? '#14121c' : hex(parse(getComputedStyle(document.body).color) || [236, 233, 246]);
    const key = hex(bg) + fg;
    if (key === last) return;
    last = key;
    window.titleBar.set(hex(bg), fg).catch(() => {});
  };

  // Re-check when themes change, pop-ups open or close, or a chat opens.
  let pending = 0;
  const later = () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(sync); };
  new MutationObserver(later).observe(root, { attributes: true, subtree: true, attributeFilter: ['class', 'style', 'data-theme', 'data-bg'] });
  window.addEventListener('resize', later);
  window.syncTitleBar = sync;
  sync();
})();
