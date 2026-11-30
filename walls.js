// Live wallpaper browser: search Pixabay, preview behind the app, download,
// and keep a "Downloaded" list. Browsing streams small previews; only
// wallpapers you download are saved on your PC.

const WALL_CHIPS = ['Popular', 'Rain', 'Space', 'Ocean', 'City night', 'Neon', 'Forest', 'Snow', 'Clouds', 'Fire', 'Abstract', 'Aurora', 'Japan', 'Anime sky'];

let wallState = { query: '', page: 1, more: false, videos: [], loading: false, tab: 'browse' };
let wallHover = null;     // the little preview video playing in a card
let wallPreviewing = null; // the wallpaper shown behind the app right now
let wallDownloads = {};    // file name -> { got, total }

// Info about each downloaded file (title, creator, picture), kept on this PC.
function wallMeta() {
  try { return JSON.parse(savedSetting('fc-wall-meta', '{}')); } catch { return {}; }
}
function saveWallMeta(m) { saveSetting('fc-wall-meta', JSON.stringify(m)); }
function forgetWallpaper(name) { const m = wallMeta(); delete m[name]; saveWallMeta(m); }

const mb = (bytes) => (bytes ? (bytes >= 1e9 ? (bytes / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(bytes / 1e6)) + ' MB') : '');
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const fileFor = (v, q) => `lib-${v.id}-${q}.mp4`;

// ---------- Opening and closing ----------
function openWalls(tab) {
  if (!window.wallpaper || !window.wallpaper.download) { toast('Live wallpapers need the desktop app.'); return; }
  closeSettings();
  $('walls').classList.remove('hidden');
  showWallTab(tab || wallState.tab);
  if (!wallState.videos.length && wallState.tab === 'browse') searchWalls('');
  else if (!$('walls-grid').children.length) { renderWallChips(); wallState.videos.forEach((v) => $('walls-grid').appendChild(wallCard(v))); }
  $('walls-search').focus();
}
function closeWalls() {
  stopWallHover();
  $('walls').classList.add('hidden');
  // Drop the thumbnails while it's closed; the list is kept and redrawn when you come back.
  $('walls-grid').innerHTML = '';
  $('walls-mine-list').innerHTML = '';
  trimMemory();
}
function showWallTab(tab) {
  wallState.tab = tab;
  document.querySelectorAll('.walls-tabs [data-wtab]').forEach((b) => {
    b.classList.toggle('on', b.dataset.wtab === tab);
    b.setAttribute('aria-selected', String(b.dataset.wtab === tab));
  });
  $('walls-browse').classList.toggle('hidden', tab !== 'browse');
  $('walls-mine').classList.toggle('hidden', tab !== 'mine');
  if (tab === 'mine') renderMyWalls();
}

// ---------- Browsing ----------
async function searchWalls(query, more) {
  if (wallState.loading) return;
  wallState.loading = true;
  const page = more ? wallState.page + 1 : 1;
  if (!more) {
    wallState = { ...wallState, query, page: 1, videos: [], more: false };
    renderWallChips();
    $('walls-grid').innerHTML = '';
  }
  $('walls-status').textContent = 'Loading...';
  $('walls-more').classList.add('hidden');
  const { data, error } = await db.functions.invoke('wallpapers', { body: { query, page } });
  wallState.loading = false;
  if (wallState.query !== query) return; // you searched something else meanwhile
  if (error || !data || data.error) {
    let msg = (data && data.error) || '';
    if (!msg && error && error.context && error.context.json) { try { msg = (await error.context.json()).error; } catch {} }
    $('walls-status').textContent = msg || "Couldn't load wallpapers. Check your internet and try again.";
    return;
  }
  wallState.page = page;
  wallState.more = data.more;
  wallState.videos.push(...data.videos);
  data.videos.forEach((v) => $('walls-grid').appendChild(wallCard(v)));
  $('walls-status').textContent = wallState.videos.length ? '' : 'Nothing found. Try another word.';
  $('walls-more').classList.toggle('hidden', !data.more);
}

function renderWallChips() {
  const box = $('walls-chips');
  box.innerHTML = '';
  WALL_CHIPS.forEach((c) => {
    const q = c === 'Popular' ? '' : c.toLowerCase();
    const b = document.createElement('button');
    b.className = 'chip' + (wallState.query === q ? ' on' : '');
    b.textContent = c;
    b.addEventListener('click', () => { $('walls-search').value = q; searchWalls(q); });
    box.appendChild(b);
  });
}

function wallCard(v) {
  const b = document.createElement('button');
  b.className = 'wall-card';
  b.setAttribute('aria-label', `${v.title} by ${v.author}. Preview it behind the app.`);
  const art = document.createElement('span');
  art.className = 'wall-art';
  const img = document.createElement('img');
  img.src = v.thumb;
  img.alt = '';
  img.loading = 'lazy';
  art.appendChild(img);
  const badge = document.createElement('span');
  badge.className = 'wall-badge';
  badge.textContent = v.uhd ? '4K' : v.hd.h >= 1080 ? 'HD' : '720p';
  const len = document.createElement('span');
  len.className = 'wall-len';
  len.textContent = clock(v.seconds || 0);
  art.append(badge, len);
  const have = wallMeta()[fileFor(v, 'uhd')] || wallMeta()[fileFor(v, 'hd')];
  if (have) {
    const got = document.createElement('span');
    got.className = 'wall-got';
    got.textContent = 'Downloaded';
    art.appendChild(got);
  }
  const t = document.createElement('span');
  t.className = 'wall-title';
  t.textContent = v.title;
  const by = document.createElement('span');
  by.className = 'wall-by muted small';
  by.textContent = 'by ' + v.author;
  b.append(art, t, by);
  // Hover: play a small preview right in the card.
  b.addEventListener('mouseenter', () => startWallHover(art, v));
  b.addEventListener('mouseleave', stopWallHover);
  b.addEventListener('click', () => previewWall(v));
  return b;
}

function startWallHover(art, v) {
  stopWallHover();
  if (document.documentElement.dataset.calm) return;
  const vid = document.createElement('video');
  vid.src = v.preview.link;
  vid.muted = true;
  vid.loop = true;
  vid.autoplay = true;
  vid.playsInline = true;
  vid.className = 'wall-hover';
  art.appendChild(vid);
  wallHover = vid;
}
function stopWallHover() {
  if (!wallHover) return;
  wallHover.pause();
  wallHover.removeAttribute('src');
  wallHover.load();
  wallHover.remove();
  wallHover = null;
}

// ---------- Full preview behind the app ----------
function previewWall(v) {
  stopWallHover();
  wallPreviewing = v;
  closeWalls();
  bgPreviewVideo(v.hd.link);
  renderWallBar();
  $('wall-bar').classList.remove('hidden');
}

function wallPreviewFailed() {
  $('wall-bar-status').textContent = "This one couldn't play. Try another.";
}

function endWallPreview(backToBrowser) {
  wallPreviewing = null;
  $('wall-bar').classList.add('hidden');
  bgEndPreview();
  if (backToBrowser) openWalls();
}

function renderWallBar() {
  const v = wallPreviewing;
  if (!v) return;
  $('wall-bar-title').textContent = v.title;
  const credit = $('wall-bar-credit');
  credit.textContent = v.author;
  credit.href = v.authorUrl;
  const box = $('wall-bar-actions');
  box.innerHTML = '';
  const meta = wallMeta();
  [['hd', v.hd], ['uhd', v.uhd]].forEach(([q, file]) => {
    if (!file) return;
    const label = file.h >= 2000 ? '4K' : file.h >= 1400 ? '1440p' : file.h + 'p';
    if (!file) return;
    const name = fileFor(v, q);
    const dl = wallDownloads[name];
    if (meta[name]) {
      box.appendChild(smallButton(`Use ${label}`, () => useWallpaper(name, 'app'), 'primary'));
      if (activeFriendId) box.appendChild(smallButton(`Use ${label} in this chat`, () => useWallpaper(name, 'chat'), 'ghost'));
    } else if (dl) {
      const wrap = document.createElement('span');
      wrap.className = 'dl-progress';
      const bar = document.createElement('span');
      bar.className = 'dl-bar';
      const fill = document.createElement('span');
      fill.style.width = dl.total ? Math.round((dl.got / dl.total) * 100) + '%' : '30%';
      bar.appendChild(fill);
      const txt = document.createElement('span');
      txt.className = 'small';
      txt.textContent = `${label}: ${dl.got ? mb(dl.got) : '0 MB'}${dl.total ? ' of ' + mb(dl.total) : ''}`;
      wrap.append(bar, txt);
      box.appendChild(wrap);
      box.appendChild(smallButton('Cancel', () => window.wallpaper.cancel(v.id, q), 'link'));
    } else {
      const size = file.bytes ? ` (${mb(file.bytes)})` : '';
      box.appendChild(smallButton(`Download ${label}${size}`, () => downloadWall(v, q), q === 'hd' ? 'primary' : 'ghost'));
    }
  });
}

async function downloadWall(v, q) {
  const file = q === 'uhd' ? v.uhd : v.hd;
  const name = fileFor(v, q);
  wallDownloads[name] = { got: 0, total: file.bytes || 0 };
  renderWallBar();
  $('wall-bar-status').textContent = '';
  const res = await window.wallpaper.download(v.id, q, file.link);
  delete wallDownloads[name];
  if (res.error) { $('wall-bar-status').textContent = res.error; renderWallBar(); return; }
  if (res.canceled) { renderWallBar(); return; }
  const meta = wallMeta();
  meta[name] = { title: v.title, author: v.author, authorUrl: v.authorUrl, page: v.page, thumb: v.thumb, quality: q, height: file.h, added: Date.now() };
  saveWallMeta(meta);
  renderWallBar();
  $('wall-bar-status').textContent = `Saved (${mb(res.bytes)}). Pick "Use" to keep it on.`;
  if (wallState.tab === 'mine' && !$('walls').classList.contains('hidden')) renderMyWalls();
}

// Sets a downloaded wallpaper as the app background, or just this chat's.
function useWallpaper(name, where) {
  if (where === 'chat' && activeFriendId) setChatLook(activeFriendId, 'bg', 'lib:' + name);
  else saveSetting('fc-bg', 'lib:' + name);
  if (wallPreviewing) { wallPreviewing = null; $('wall-bar').classList.add('hidden'); }
  bgTemp = null;
  bgStart(true);
  toast(where === 'chat' ? 'Wallpaper set for this chat.' : 'Wallpaper set.');
}

window.wallpaper && window.wallpaper.onProgress && window.wallpaper.onProgress((p) => {
  if (!wallDownloads[p.name]) return;
  wallDownloads[p.name] = { got: p.got, total: p.total };
  renderWallBar();
});

// ---------- Downloaded ----------
async function renderMyWalls() {
  const list = $('walls-mine-list');
  list.innerHTML = '';
  const files = await window.wallpaper.library();
  const meta = wallMeta();
  // Forget info for files that were deleted outside the app.
  Object.keys(meta).forEach((n) => { if (!files.some((f) => f.name === n)) delete meta[n]; });
  saveWallMeta(meta);
  const total = files.reduce((s, f) => s + f.bytes, 0);
  $('walls-mine-total').textContent = files.length
    ? `${files.length} wallpaper${files.length === 1 ? '' : 's'}, ${mb(total)} on this PC`
    : 'Nothing downloaded yet. Find one in Browse.';
  const current = savedSetting('fc-bg', '');
  files.sort((a, b) => ((meta[b.name] || {}).added || 0) - ((meta[a.name] || {}).added || 0)).forEach((f) => {
    const m = meta[f.name] || { title: 'Wallpaper', author: '', quality: f.name.includes('uhd') ? 'uhd' : 'hd' };
    const li = document.createElement('li');
    li.className = 'mine-row' + (current === 'lib:' + f.name ? ' on' : '');
    const img = document.createElement('img');
    img.src = m.thumb || '';
    img.alt = '';
    const info = document.createElement('div');
    info.className = 'mine-info';
    const t = document.createElement('strong');
    t.textContent = m.title;
    const sub = document.createElement('span');
    sub.className = 'muted small';
    const h = m.height || (m.quality === 'uhd' ? 2160 : 1080);
    sub.textContent = `${h >= 2000 ? '4K' : h + 'p'}, ${mb(f.bytes)}${m.author ? ', by ' + m.author : ''}${current === 'lib:' + f.name ? ' (in use)' : ''}`;
    info.append(t, sub);
    const actions = document.createElement('div');
    actions.className = 'mine-actions';
    actions.appendChild(smallButton('Use', () => { useWallpaper(f.name, 'app'); renderMyWalls(); }, 'primary'));
    if (activeFriendId) actions.appendChild(smallButton('Use in this chat', () => useWallpaper(f.name, 'chat'), 'ghost'));
    actions.appendChild(smallButton('Delete', async () => {
      const ok = await askConfirm('Delete this wallpaper?', `${m.title} (${mb(f.bytes)}) will be removed from this PC. You can download it again anytime.`, 'Delete');
      if (!ok) return;
      if (savedSetting('fc-bg', '') === 'lib:' + f.name) saveSetting('fc-bg', 'none');
      const cl = currentChatLook();
      if (cl && cl.bg === 'lib:' + f.name) setChatLook(activeFriendId, 'bg', 'app');
      bgStart(true); // let go of the file before deleting it
      await window.wallpaper.remove(f.name);
      forgetWallpaper(f.name);
      renderMyWalls();
    }, 'link'));
    li.append(img, info, actions);
    list.appendChild(li);
  });
}

// ---------- Wiring ----------
let wallSearchTimer = null;
$('walls-search').addEventListener('input', (e) => {
  clearTimeout(wallSearchTimer);
  wallSearchTimer = setTimeout(() => searchWalls(e.target.value.trim().toLowerCase()), 450);
});
$('walls-search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { clearTimeout(wallSearchTimer); searchWalls(e.target.value.trim().toLowerCase()); }
});
$('walls-more').addEventListener('click', () => searchWalls(wallState.query, true));
$('walls-close').addEventListener('click', closeWalls);
$('walls').addEventListener('click', (e) => { if (e.target === $('walls')) closeWalls(); });
document.querySelectorAll('.walls-tabs [data-wtab]').forEach((b) => b.addEventListener('click', () => showWallTab(b.dataset.wtab)));
$('wall-bar-back').addEventListener('click', () => endWallPreview(true));
$('bg-browse').addEventListener('click', () => openWalls('browse'));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('wall-bar').classList.contains('hidden') && $('confirm').classList.contains('hidden')) endWallPreview(true);
  else if (!$('walls').classList.contains('hidden') && $('confirm').classList.contains('hidden')) closeWalls();
});
