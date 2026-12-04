// The top bar of the window: the FriendChat name on the left, and Windows'
// own minimize, maximize and close buttons on the right. Its color follows the
// app theme, the accent color, or a color you pick (Settings > Appearance).
(function () {
  if (!window.titleBar) return;               // only in the desktop app
  const root = document.documentElement;
  const bar = $('titlebar');
  root.classList.add('has-titlebar');
  bar.classList.remove('hidden');

  // Any CSS color to #rrggbb
  const probe = document.createElement('span');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const toHex = (css) => {
    probe.style.color = '';
    probe.style.color = css;
    const m = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g);
    if (!m) return '#1b1928';
    return '#' + m.slice(0, 3).map((v) => Math.round(+v).toString(16).padStart(2, '0')).join('');
  };

  let last = '';
  const sync = () => {
    const pick = looks().bar || 'match';
    const cs = getComputedStyle(root);
    const bg = toHex(pick === 'accent' ? cs.getPropertyValue('--accent').trim()
      : /^#[0-9a-f]{6}$/i.test(pick) ? pick
      : cs.getPropertyValue('--panel').trim());
    const fg = pick === 'match' ? toHex(cs.getPropertyValue('--text').trim()) : readableOn(bg);
    const key = bg + fg;
    if (key === last) return;
    last = key;
    bar.style.background = bg;
    bar.style.color = fg;
    window.titleBar.set(bg, fg).catch(() => {});
  };

  // Themes, accents and looks all change attributes on <html>; follow them.
  let pending = 0;
  new MutationObserver(() => { cancelAnimationFrame(pending); pending = requestAnimationFrame(sync); })
    .observe(root, { attributes: true });
  window.syncTitleBar = sync;
  sync();
})();
