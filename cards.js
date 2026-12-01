// Profile cards and name colors. These are saved to your profile, so friends see them.
// Edited on the "My profile" tab in Settings; opened by clicking someone's name or picture.

const NAME_PRESETS = [
  { name: 'Same as avatar', value: null },
  { name: 'Sunset', value: '#ff7a59,#ffcf5c' },
  { name: 'Ocean', value: '#3ec7ff,#7a5cff' },
  { name: 'Candy', value: '#ff5fa2,#b06bff' },
  { name: 'Toxic', value: '#9dff57,#22d3a6' },
  { name: 'Fire', value: '#ff3d3d,#ffb33d' },
  { name: 'Ice', value: '#8fe9ff,#d7c8ff' },
  { name: 'Gold', value: '#ffd36e' },
  { name: 'Mint', value: '#5ef2c2' },
  { name: 'Rose', value: '#ff8fb1' },
];

const CARD_PRESETS = [
  { name: 'None', value: null },
  { name: 'Midnight', value: '#2a1f5c,#0f2b3a' },
  { name: 'Sakura', value: '#6a2350,#2b1a3a' },
  { name: 'Forest', value: '#16402b,#0d2420' },
  { name: 'Ember', value: '#6a2414,#2b0f1f' },
  { name: 'Ocean', value: '#103a5c,#0b1f33' },
  { name: 'Gold', value: '#5c4a12,#1f170a' },
  { name: 'Mono', value: '#2e2e33,#0e0e10' },
];

const CARD_EFFECTS = [
  ['', 'None'], ['glow', 'Glow'], ['shimmer', 'Shimmer'], ['sparkle', 'Sparkle'], ['pulse', 'Pulse'],
  ['aurora', 'Aurora'], ['rainbow', 'Rainbow'], ['fire', 'Fire'], ['snow', 'Snow'], ['neon', 'Neon'], ['holo', 'Holo'],
];

// ---------- Names ----------
// One color, a two-color gradient, or (if not set) the avatar color.
function paintName(el, id, styleOverride) {
  const style = styleOverride !== undefined ? styleOverride : (cardOf[id] || {}).nameStyle;
  el.style.setProperty('--h', hueFor(id));
  el.classList.remove('name-grad', 'name-solid');
  el.style.removeProperty('--n1');
  el.style.removeProperty('--n2');
  if (!style) return;
  const [a, b] = style.split(',');
  el.style.setProperty('--n1', a);
  if (b) { el.style.setProperty('--n2', b); el.classList.add('name-grad'); }
  else el.classList.add('name-solid');
}

// ---------- The card ----------
function cardColorsFor(id, over) {
  const c = over && 'cardColors' in over ? over.cardColors : (cardOf[id] || {}).cardColors;
  return c ? c.split(',') : null;
}

function buildCard(id, over) {
  const info = { ...(cardOf[id] || {}), ...(over || {}) };
  const colors = cardColorsFor(id, over);
  const card = document.createElement('div');
  card.className = 'pcard' + (info.effect ? ' fx-' + info.effect : '') + (colors ? ' themed' : '');
  card.style.setProperty('--h', hueFor(id));
  if (colors) {
    card.style.setProperty('--c1', colors[0]);
    card.style.setProperty('--c2', colors[1]);
    card.style.setProperty('--card-text', readableOn(colors[0]));
  }

  const banner = document.createElement('div');
  banner.className = 'pcard-banner';
  if (info.banner) banner.style.backgroundImage = `url("${info.banner}")`;

  const av = makeAvatar(id, 'xl');
  av.classList.add('pcard-avatar');
  if (over) paintRing(av, id, over.ring, 'nameStyle' in over ? over.nameStyle : undefined);
  // Neon and similar effects use the same colors as the picture ring.
  paintRing(card, id, 'x', 'nameStyle' in (over || {}) ? over.nameStyle : undefined);
  delete card.dataset.ring;

  const body = document.createElement('div');
  body.className = 'pcard-body';
  const name = document.createElement('div');
  name.className = 'pcard-name name-color';
  name.dataset.uid = id;
  name.textContent = nameFor(id) || 'Unknown';
  paintName(name, id, 'nameStyle' in (over || {}) ? over.nameStyle : undefined);
  body.appendChild(name);
  av.appendChild(statusDot(id));
  const st = document.createElement('div');
  st.className = 'pcard-status';
  st.dataset.statusUid = id;
  const label = () => { const v = statusFor(id); return me && id === me.id && v === 'offline' ? 'Invisible' : STATUS_TEXT[v]; };
  st.textContent = label();
  body.appendChild(st);

  if (info.bio) {
    const h = document.createElement('div');
    h.className = 'pcard-label';
    h.textContent = 'About me';
    const bio = document.createElement('p');
    bio.className = 'pcard-bio';
    bio.textContent = info.bio; // plain text only
    body.append(h, bio);
  }

  const actions = document.createElement('div');
  actions.className = 'pcard-actions';
  if (me && id === me.id) {
    if (!over) actions.appendChild(smallButton('Edit profile', () => { closeProfile(); openSettings('profile'); }, 'primary'));
  } else if (friendshipWith(id) && friendshipWith(id).status === 'accepted') {
    actions.appendChild(smallButton('Message', () => { closeProfile(); openChat(id); }, 'primary'));
    actions.appendChild(smallButton('Call', () => { closeProfile(); openChat(id); startCall(id); }, ''));
  }
  if (actions.children.length) body.appendChild(actions);

  card.append(banner, av, body);
  return card;
}

// ---------- Opening it ----------
let profileAnchor = null;
function openProfile(id, anchor) {
  const pop = $('profile-pop');
  if (!pop.classList.contains('hidden') && pop.dataset.uid === id && profileAnchor === anchor) { closeProfile(); return; }
  hideUserMenu();
  profileAnchor = anchor;
  pop.dataset.uid = id;
  pop.innerHTML = '';
  pop.appendChild(buildCard(id));
  pop.classList.remove('hidden');
  placeMenu(pop, anchor);
}
function closeProfile() {
  $('profile-pop').classList.add('hidden');
  $('profile-pop').innerHTML = '';
  profileAnchor = null;
}
// Redraw an open card when that person changes their profile.
function refreshOpenCard(id) {
  const pop = $('profile-pop');
  if (pop.classList.contains('hidden') || pop.dataset.uid !== id) return;
  pop.innerHTML = '';
  pop.appendChild(buildCard(id));
}

// Click a picture or name in the chat to see their card.
$('messages').addEventListener('click', (e) => {
  const el = e.target.closest('.msg .avatar, .msg .name-color');
  if (el && el.dataset.uid) openProfile(el.dataset.uid, el);
});
$('me-avatar').addEventListener('click', (e) => openProfile(me.id, e.currentTarget));
$('chat-avatar').addEventListener('click', (e) => { if (activeFriendId) openProfile(activeFriendId, e.currentTarget); });
document.addEventListener('mousedown', (e) => {
  const pop = $('profile-pop');
  if (pop.classList.contains('hidden') || pop.contains(e.target)) return;
  if (profileAnchor instanceof Element && profileAnchor.contains(e.target)) return;
  closeProfile();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeProfile(); });
window.addEventListener('resize', closeProfile);

// ---------- My profile tab ----------
let draft = null; // what you're editing before you press Save

function renderProfileTab() {
  const c = cardOf[me.id] || {};
  draft = { bio: c.bio || '', nameStyle: c.nameStyle || null, cardColors: c.cardColors || null, effect: c.effect || '', ring: c.ring || '' };
  $('bio-input').value = draft.bio;
  $('bio-count').textContent = String(draft.bio.length);
  $('banner-remove').disabled = !c.banner;
  $('banner-status').textContent = '';
  $('profile-status').textContent = '';
  const [n1, n2] = (draft.nameStyle || '').split(',');
  if (n1) $('name-c1').value = n1;
  if (n2) $('name-c2').value = n2;
  $('name-grad').checked = !!n2;
  if (draft.cardColors) { const [a, b] = draft.cardColors.split(','); $('card-c1').value = a; $('card-c2').value = b; }
  renderProfileChoices();
}

function renderProfileChoices() {
  const np = $('name-presets');
  np.innerHTML = '';
  NAME_PRESETS.forEach((p) => {
    const b = document.createElement('button');
    b.className = 'name-chip' + (draft.nameStyle === p.value ? ' on' : '');
    b.setAttribute('aria-pressed', String(draft.nameStyle === p.value));
    const t = document.createElement('span');
    t.className = 'name-color';
    t.textContent = p.value ? p.name : 'Avatar color';
    paintName(t, me.id, p.value);
    b.appendChild(t);
    b.addEventListener('click', () => {
      draft.nameStyle = p.value;
      if (p.value) {
        const [a, c2] = p.value.split(',');
        $('name-c1').value = a;
        if (c2) $('name-c2').value = c2;
        $('name-grad').checked = !!c2;
      }
      renderProfileChoices();
    });
    np.appendChild(b);
  });

  const cp = $('card-presets');
  cp.innerHTML = '';
  CARD_PRESETS.forEach((p) => {
    const b = document.createElement('button');
    b.className = 'swatch card-swatch' + (draft.cardColors === p.value ? ' on' : '');
    b.title = p.name;
    b.setAttribute('aria-label', 'Card colors: ' + p.name);
    b.setAttribute('aria-pressed', String(draft.cardColors === p.value));
    if (p.value) { const [a, c2] = p.value.split(','); b.style.background = `linear-gradient(180deg, ${a}, ${c2})`; }
    else { b.classList.add('auto'); b.textContent = 'None'; }
    b.addEventListener('click', () => {
      draft.cardColors = p.value;
      if (p.value) { const [a, c2] = p.value.split(','); $('card-c1').value = a; $('card-c2').value = c2; }
      renderProfileChoices();
    });
    cp.appendChild(b);
  });

  const chips = (boxId, key) => {
    const box = $(boxId);
    box.innerHTML = '';
    CARD_EFFECTS.forEach(([val, label]) => {
      const b = document.createElement('button');
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(draft[key] === val));
      b.className = 'chip' + (draft[key] === val ? ' on' : '');
      b.textContent = label;
      b.addEventListener('click', () => { draft[key] = val; renderProfileChoices(); });
      box.appendChild(b);
    });
  };
  chips('card-effects', 'effect');
  chips('ring-effects', 'ring');

  const prev = $('card-preview');
  prev.innerHTML = '';
  prev.appendChild(buildCard(me.id, { bio: draft.bio, nameStyle: draft.nameStyle, cardColors: draft.cardColors, effect: draft.effect, ring: draft.ring }));
}

function nameFromPickers() {
  return $('name-grad').checked ? `${$('name-c1').value},${$('name-c2').value}` : $('name-c1').value;
}

$('bio-input').addEventListener('input', (e) => {
  draft.bio = e.target.value;
  $('bio-count').textContent = String(draft.bio.length);
  renderProfileChoices();
});
['name-c1', 'name-c2'].forEach((id) => $(id).addEventListener('input', () => { draft.nameStyle = nameFromPickers(); renderProfileChoices(); }));
$('name-grad').addEventListener('change', () => { draft.nameStyle = nameFromPickers(); renderProfileChoices(); });
['card-c1', 'card-c2'].forEach((id) => $(id).addEventListener('input', () => {
  draft.cardColors = `${$('card-c1').value},${$('card-c2').value}`;
  renderProfileChoices();
}));

$('profile-save').addEventListener('click', async () => {
  const status = $('profile-status');
  status.textContent = 'Saving...';
  $('profile-save').disabled = true;
  const row = {
    bio: draft.bio.trim() || null,
    name_style: draft.nameStyle ? draft.nameStyle.toLowerCase() : null,
    card_colors: draft.cardColors ? draft.cardColors.toLowerCase() : null,
    card_effect: draft.effect || null,
    ring_effect: draft.ring || null,
  };
  const { data, error } = await db.from('profiles').update(row).eq('id', me.id).select(PROFILE_COLS).single();
  $('profile-save').disabled = false;
  if (error) { console.error(error); status.textContent = "Couldn't save. Check your internet and try again."; return; }
  rememberProfile(data);
  refreshPerson(me.id);
  status.textContent = 'Saved. Friends see it now.';
});

// ---------- Banner ----------
// Cropped to 960 x 320 and saved small, so it loads fast for everyone.
async function shrinkBanner(file) {
  const bitmap = await createImageBitmap(file);
  const W = 960, H = 320;
  const scale = Math.max(W / bitmap.width, H / bitmap.height);
  const sw = W / scale, sh = H / scale;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, 0, 0, W, H);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read that picture.'))), 'image/webp', 0.85));
}

async function uploadBanner(file) {
  const status = $('banner-status');
  if (!file) return;
  if (!/^image\//.test(file.type)) { status.textContent = 'Pick a picture file (PNG, JPG, WebP or GIF).'; return; }
  if (file.size > 20 * 1024 * 1024) { status.textContent = 'That picture is over 20 MB. Pick a smaller one.'; return; }
  status.textContent = 'Uploading...';
  $('banner-upload').disabled = true;
  try {
    const blob = await shrinkBanner(file);
    const old = (cardOf[me.id] || {}).banner;
    const path = `${me.id}/banner-${Date.now()}.webp`;
    const { error } = await db.storage.from('avatars').upload(path, blob, { contentType: 'image/webp', cacheControl: '3600' });
    if (error) throw error;
    const url = db.storage.from('avatars').getPublicUrl(path).data.publicUrl;
    const { data, error: e2 } = await db.from('profiles').update({ banner_url: url }).eq('id', me.id).select(PROFILE_COLS).single();
    if (e2) throw e2;
    rememberProfile(data);
    if (old) removeBannerFile(old);
    $('banner-remove').disabled = false;
    status.textContent = 'Banner updated.';
    renderProfileChoices();
    refreshOpenCard(me.id);
  } catch (e) {
    console.error(e);
    status.textContent = 'Upload failed: ' + (e.message || 'try again.');
  } finally {
    $('banner-upload').disabled = false;
    $('banner-file').value = '';
  }
}

function removeBannerFile(url) {
  const i = url.indexOf('/avatars/');
  if (i < 0) return;
  db.storage.from('avatars').remove([url.slice(i + 9).split('?')[0]]).then(() => {});
}

$('banner-upload').addEventListener('click', () => $('banner-file').click());
$('banner-file').addEventListener('change', (e) => uploadBanner(e.target.files[0]));
$('banner-remove').addEventListener('click', async () => {
  const old = (cardOf[me.id] || {}).banner;
  const { data, error } = await db.from('profiles').update({ banner_url: null }).eq('id', me.id).select(PROFILE_COLS).single();
  if (error) { $('banner-status').textContent = "Couldn't remove it. Try again."; return; }
  rememberProfile(data);
  if (old) removeBannerFile(old);
  $('banner-remove').disabled = true;
  $('banner-status').textContent = 'Banner removed.';
  renderProfileChoices();
});
