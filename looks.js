// Appearance and Chat settings: fonts, colors, corners, gradients, animations,
// message bubbles, and each chat's own look. All saved on this computer only.
// Applied through CSS variables, so nothing extra runs while you use the app.

const LOOK_DEFAULTS = {
  font: '', size: 14.5,
  text: '', msg: '', border: '',
  round: 1,
  accent2: '', gradAnim: false,
  msgAnim: 'fade', calm: false,
  bubble: 'classic', mineRight: false, mine: '', theirs: '',
  bar: 'match',           // title bar: 'match', 'accent', or a #color
};

function looks() {
  try { return { ...LOOK_DEFAULTS, ...JSON.parse(savedSetting('fc-look', '{}')) }; } catch { return { ...LOOK_DEFAULTS }; }
}

function setLook(key, value) {
  const l = looks();
  l[key] = value;
  saveSetting('fc-look', JSON.stringify(l));
  applyLooks();
}

// Black or white text, whichever is easier to read on this color.
function readableOn(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#14121c' : '#ffffff';
}

// ---------- Each chat's own look ----------
function chatLookOf(id) {
  if (!id) return null;
  try { return JSON.parse(savedSetting('fc-chatlook-' + id, 'null')); } catch { return null; }
}
function currentChatLook() {
  return typeof activeFriendId !== 'undefined' ? chatLookOf(activeFriendId) : null;
}
// Used by applyLook() in settings.js: this chat's color wins over the app's.
function chatAccent() {
  const cl = currentChatLook();
  return cl && cl.accent ? cl.accent : '';
}
function setChatLook(id, key, value) {
  const cl = chatLookOf(id) || {};
  cl[key] = value;
  saveSetting('fc-chatlook-' + id, JSON.stringify(cl));
  chatLookChanged();
}
// Called when you open or close a chat, or change its look.
function chatLookChanged() {
  applyLook();
  if (typeof bgStart === 'function') bgStart();
  $('chat-look-button').classList.toggle('on', !!currentChatLook());
}

// ---------- Putting it on screen ----------
function applyLooks() {
  const L = looks();
  const root = document.documentElement;
  const st = root.style;
  const set = (k, v) => (v ? st.setProperty(k, v) : st.removeProperty(k));

  const family = L.font ? `"${L.font.replace(/["\\]/g, '')}", "Segoe UI", system-ui, sans-serif` : '';
  set('--font', family);
  set('--font-display', family);
  set('--fs', L.size !== 14.5 ? L.size + 'px' : '');
  set('--text', L.text);
  set('--soft', L.msg);
  set('--line', L.border);
  set('--rs', L.round !== 1 ? String(L.round) : '');

  if (L.accent2) { root.dataset.grad = 'on'; st.setProperty('--accent2', L.accent2); }
  else { delete root.dataset.grad; st.removeProperty('--accent2'); }

  root.dataset.msganim = L.calm ? 'none' : L.msgAnim;
  if (L.gradAnim && !L.calm) root.dataset.gradanim = 'on'; else delete root.dataset.gradanim;
  if (L.calm) root.dataset.calm = 'on'; else delete root.dataset.calm;

  root.dataset.bubble = L.bubble;
  if (L.mineRight) root.dataset.mineright = 'on'; else delete root.dataset.mineright;
  set('--bubble-mine-fill', L.mine);
  set('--bubble-mine-text', L.mine ? readableOn(L.mine) : '');
  set('--bubble-theirs', L.theirs);
  set('--bubble-theirs-text', L.theirs ? readableOn(L.theirs) : '');
}

// ---------- Appearance tab ----------
// Fonts that come with Windows, so nothing has to be downloaded.
const FONTS = [
  '', 'Bahnschrift', 'Calibri', 'Cambria', 'Candara', 'Cascadia Code', 'Comic Sans MS', 'Consolas',
  'Constantia', 'Corbel', 'Franklin Gothic Medium', 'Gabriola', 'Georgia', 'Impact', 'Ink Free',
  'Lucida Console', 'Palatino Linotype', 'Segoe Print', 'Segoe Script', 'Sitka Text', 'Trebuchet MS', 'Verdana',
];
let extraFonts = null; // every font on this PC, once you ask for them

function renderFonts() {
  const box = $('font-list');
  box.innerHTML = '';
  const q = $('font-search').value.trim().toLowerCase();
  const current = looks().font;
  const all = extraFonts ? ['', ...extraFonts] : FONTS;
  const shown = all.filter((f) => !q || (f || 'segoe ui default').toLowerCase().includes(q)).slice(0, 300);
  if (!shown.length) box.appendChild(Object.assign(document.createElement('p'), { className: 'muted small', textContent: 'No fonts match.' }));
  shown.forEach((f) => {
    const b = document.createElement('button');
    b.className = 'font-item' + (f === current ? ' on' : '');
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(f === current));
    b.style.fontFamily = f ? `"${f}", "Segoe UI", sans-serif` : '';
    b.textContent = f || 'Segoe UI (default)';
    b.addEventListener('click', () => { setLook('font', f); renderFonts(); });
    box.appendChild(b);
  });
}

async function loadAllFonts() {
  $('font-more').disabled = true;
  try {
    const list = await window.queryLocalFonts();
    extraFonts = [...new Set(list.map((f) => f.family))].sort((a, b) => a.localeCompare(b));
    $('font-more').classList.add('hidden');
    renderFonts();
  } catch (e) {
    console.warn(e);
    $('font-more').textContent = "Couldn't read your fonts. The list above still works.";
  }
}

const BUBBLES = [
  ['classic', 'Classic', 'Lines of text, like Discord'],
  ['rounded', 'Rounded', 'Soft bubbles'],
  ['tail', 'Tail', 'Bubbles with a pointed corner, like texting'],
  ['square', 'Square', 'Sharp, boxy bubbles'],
  ['pill', 'Pill', 'Extra round'],
  ['outline', 'Outline', 'Just a colored border'],
  ['glass', 'Glass', 'See-through bubbles'],
];

function renderBubbles() {
  const box = $('bubble-list');
  box.innerHTML = '';
  const current = looks().bubble;
  BUBBLES.forEach(([id, name, tip]) => {
    const b = document.createElement('button');
    b.className = 'bubble-card' + (id === current ? ' on' : '');
    b.setAttribute('aria-pressed', String(id === current));
    b.title = tip;
    const art = document.createElement('span');
    art.className = 'bubble-art';
    art.dataset.style = id;
    ['', 'm'].forEach((cls) => { const s = document.createElement('span'); s.className = 'ba ' + cls; art.appendChild(s); });
    const label = document.createElement('span');
    label.textContent = name;
    b.append(art, label);
    b.addEventListener('click', () => { setLook('bubble', id); renderBubbles(); });
    box.appendChild(b);
  });
}

// A tiny pretend chat that shows your choices.
function renderChatPreview() {
  const ul = $('chat-preview');
  ul.innerHTML = '';
  const friend = (typeof activeFriendId !== 'undefined' && activeFriendId) || Object.keys(profiles)[0] || null;
  const lines = [
    [friend, 'you hopping on later?', true],
    [friend, 'got the new map', false],
    [me.id, 'yeah give me 10 min', true],
    [me.id, 'gotta finish this first lol', false],
  ];
  lines.forEach(([who, text, head]) => {
    const li = document.createElement('li');
    li.className = 'msg ' + (head ? 'head' : 'cont') + (who === me.id ? ' mine' : '');
    const t = document.createElement('div');
    t.className = 'text';
    t.textContent = text;
    if (head) {
      const meta = document.createElement('div');
      meta.className = 'meta';
      const n = document.createElement('strong');
      n.className = 'name-color';
      n.dataset.uid = who || '';
      n.textContent = who ? nameFor(who) : 'friend';
      if (who && typeof paintName === 'function') paintName(n, who);
      const time = document.createElement('span');
      time.className = 'time';
      time.textContent = '9:41 PM';
      meta.append(n, time);
      li.append(who ? makeAvatar(who) : document.createElement('span'), meta, t);
    } else {
      const side = document.createElement('span');
      side.className = 'side-time';
      li.append(side, t);
    }
    ul.appendChild(li);
  });
}

// Color inputs show the current color; empty means "use the theme's".
function cssColor(varName) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  const c = document.createElement('canvas').getContext('2d');
  if (!c) return '#888888';
  c.fillStyle = v || '#888888';
  return c.fillStyle.startsWith('#') ? c.fillStyle : '#888888';
}

function renderLookTab() {
  const L = looks();
  $('font-search').value = '';
  renderFonts();
  $('font-more').classList.toggle('hidden', !window.queryLocalFonts || !!extraFonts);
  $('font-size').value = String(L.size);
  $('font-size-value').textContent = String(L.size);
  $('col-text').value = L.text || cssColor('--text');
  $('col-msg').value = L.msg || cssColor('--soft');
  $('col-border').value = L.border || cssColor('--line');
  $('round-range').value = String(L.round);
  $('msg-anim').value = L.msgAnim;
  $('grad-anim').checked = L.gradAnim;
  $('calm-ui').checked = L.calm;
  $('intro-on').checked = savedSetting('fc-intro', 'on') !== 'off';
  const bar = L.bar || 'match';
  $('bar-select').value = bar.startsWith('#') ? 'custom' : bar;
  if (bar.startsWith('#')) $('bar-color').value = bar;
  $('bar-color').disabled = !bar.startsWith('#');
  $('accent-grad').checked = !!L.accent2;
  $('accent-c2').value = L.accent2 || '#33d1a4';
  $('accent-c2').disabled = !L.accent2;
}

function renderChatTab() {
  const L = looks();
  renderBubbles();
  $('mine-right').checked = L.mineRight;
  $('col-mine').value = L.mine || cssColor('--accent');
  $('col-theirs').value = L.theirs || cssColor('--raised');
  renderChatPreview();
}

$('font-search').addEventListener('input', renderFonts);
$('font-more').addEventListener('click', loadAllFonts);
$('font-size').addEventListener('input', (e) => { setLook('size', Number(e.target.value)); $('font-size-value').textContent = e.target.value; });
$('col-text').addEventListener('input', (e) => setLook('text', e.target.value));
$('col-msg').addEventListener('input', (e) => setLook('msg', e.target.value));
$('col-border').addEventListener('input', (e) => setLook('border', e.target.value));
$('col-mine').addEventListener('input', (e) => setLook('mine', e.target.value));
$('col-theirs').addEventListener('input', (e) => setLook('theirs', e.target.value));
document.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', () => {
  setLook(b.dataset.reset, '');
  renderLookTab();
  renderChatTab();
}));
$('round-range').addEventListener('input', (e) => setLook('round', Number(e.target.value)));
$('msg-anim').addEventListener('change', (e) => {
  setLook('msgAnim', e.target.value);
  renderChatPreview(); // shows the animation once
});
$('grad-anim').addEventListener('change', (e) => setLook('gradAnim', e.target.checked));
$('calm-ui').addEventListener('change', (e) => setLook('calm', e.target.checked));
$('intro-on').addEventListener('change', (e) => saveSetting('fc-intro', e.target.checked ? 'on' : 'off'));
$('bar-select').addEventListener('change', (e) => {
  const v = e.target.value;
  $('bar-color').disabled = v !== 'custom';
  setLook('bar', v === 'custom' ? $('bar-color').value : v);
  if (window.syncTitleBar) window.syncTitleBar();
});
$('bar-color').addEventListener('input', (e) => {
  setLook('bar', e.target.value);
  if (window.syncTitleBar) window.syncTitleBar();
});
$('accent-grad').addEventListener('change', (e) => {
  setLook('accent2', e.target.checked ? $('accent-c2').value : '');
  $('accent-c2').disabled = !e.target.checked;
});
$('accent-c2').addEventListener('input', (e) => { if ($('accent-grad').checked) setLook('accent2', e.target.value); });
$('mine-right').addEventListener('change', (e) => setLook('mineRight', e.target.checked));

// ---------- The chat's paint button ----------
function openChatLook() {
  const pop = $('chat-look');
  if (!pop.classList.contains('hidden')) { closeChatLook(); return; }
  if (!activeFriendId) return;
  renderChatLook();
  pop.classList.remove('hidden');
  const r = $('chat-look-button').getBoundingClientRect();
  pop.style.top = r.bottom + 8 + 'px';
  pop.style.left = Math.max(8, Math.min(r.right - pop.offsetWidth, window.innerWidth - pop.offsetWidth - 8)) + 'px';
}
function closeChatLook() {
  $('chat-look').classList.add('hidden');
  $('chat-look-bgs').innerHTML = '';
}

function renderChatLook() {
  const id = activeFriendId;
  const cl = chatLookOf(id) || {};
  const pick = cl.bg || 'app';
  $('chat-look-title').textContent = `Look of your chat with ${nameFor(id)}`;

  const grid = $('chat-look-bgs');
  grid.innerHTML = '';
  const tile = (value, label, paint) => {
    const b = document.createElement('button');
    b.className = 'mini-card' + (pick === value ? ' on' : '');
    b.title = label;
    b.setAttribute('aria-label', label);
    b.setAttribute('aria-pressed', String(pick === value));
    paint(b);
    b.addEventListener('click', () => { setChatLook(id, 'bg', value); renderChatLook(); });
    grid.appendChild(b);
  };
  tile('app', 'Same as the app', (b) => { b.textContent = 'App'; });
  tile('none', 'No background', (b) => { b.classList.add('bg-none'); });
  Object.entries(GRADIENTS).forEach(([gid, g]) => tile('grad:' + gid, g.name, (b) => { b.style.background = g.css; }));
  Object.entries(SCENES).forEach(([sid, sc]) => tile(sid, sc.name, (b) => {
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 36;
    b.appendChild(cv);
    bgPreview(sid, cv);
  }));
  Object.entries(typeof wallMeta === 'function' ? wallMeta() : {}).forEach(([name, m]) => tile('lib:' + name, m.title, (b) => {
    const img = document.createElement('img');
    img.src = m.thumb || '';
    img.alt = '';
    b.appendChild(img);
  }));
  if (cl.custom) tile('custom', 'Your file: ' + (cl.custom.name || ''), (b) => {
    const el = document.createElement(cl.custom.kind === 'video' ? 'video' : 'img');
    el.src = cl.custom.url;
    if (cl.custom.kind === 'video') { el.muted = true; el.preload = 'metadata'; }
    b.appendChild(el);
  });

  const acc = $('chat-look-accents');
  acc.innerHTML = '';
  const sw = (value, label) => {
    const b = document.createElement('button');
    b.className = 'swatch accent' + ((cl.accent || '') === value ? ' on' : '');
    b.title = label;
    b.setAttribute('aria-label', label);
    if (value) b.style.background = value; else { b.classList.add('auto', 'app-swatch'); b.textContent = 'App'; }
    b.addEventListener('click', () => { setChatLook(id, 'accent', value); renderChatLook(); });
    acc.appendChild(b);
  };
  sw('', 'Same as the app');
  ACCENTS.slice(1).forEach((a) => sw(a.value, a.name));
  const pickColor = document.createElement('input');
  pickColor.type = 'color';
  pickColor.className = 'swatch-input';
  pickColor.title = 'Any color';
  pickColor.setAttribute('aria-label', 'Pick any color for this chat');
  pickColor.value = cl.accent || cssColor('--accent');
  pickColor.addEventListener('change', (e) => { setChatLook(id, 'accent', e.target.value); renderChatLook(); });
  acc.appendChild(pickColor);
}

async function pickChatFile() {
  const id = activeFriendId;
  if (!id || !window.wallpaper) { toast('Your own background needs the desktop app.'); return; }
  const res = await window.wallpaper.pick(id.replace(/-/g, ''));
  if (res.canceled) return;
  if (res.error) { toast(res.error); return; }
  const cl = chatLookOf(id) || {};
  cl.custom = { url: res.url, kind: res.kind, name: res.name };
  cl.bg = 'custom';
  saveSetting('fc-chatlook-' + id, JSON.stringify(cl));
  chatLookChanged();
  if (!$('chat-look').classList.contains('hidden')) renderChatLook();
}

$('chat-look-button').addEventListener('click', openChatLook);
$('chat-look-file').addEventListener('click', pickChatFile);
$('chat-look-reset').addEventListener('click', async () => {
  const id = activeFriendId;
  const cl = chatLookOf(id);
  if (cl && cl.custom && window.wallpaper) await window.wallpaper.clear(id.replace(/-/g, ''));
  saveSetting('fc-chatlook-' + id, 'null');
  chatLookChanged();
  renderChatLook();
});
document.addEventListener('mousedown', (e) => {
  const pop = $('chat-look');
  if (pop.classList.contains('hidden')) return;
  if (pop.contains(e.target) || $('chat-look-button').contains(e.target)) return;
  closeChatLook();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeChatLook(); });

applyLooks();
applyLook();
