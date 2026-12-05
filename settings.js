// Settings: profile picture, your color, app theme and accent color.
// Theme and accent are saved on this computer. Picture and color are saved
// to your profile so friends see them.

const THEMES = [
  { id: 'midnight', name: 'Midnight', tone: 'dark', swatch: ['#15131f', '#24223a', '#8f7dff'] },
  { id: 'ocean', name: 'Ocean', tone: 'dark', swatch: ['#0f1a24', '#1b2d3c', '#5b9dff'] },
  { id: 'forest', name: 'Forest', tone: 'dark', swatch: ['#121a16', '#1f2c25', '#33d1a4'] },
  { id: 'black', name: 'Black', tone: 'dark', swatch: ['#000000', '#17171b', '#f2f2f5'] },
  { id: 'grape', name: 'Grape', tone: 'dark', swatch: ['#1a1326', '#2c2142', '#b57bff'] },
  { id: 'synthwave', name: 'Synthwave', tone: 'dark', swatch: ['#140d24', '#26183f', '#ff4fd8'] },
  { id: 'rose', name: 'Rose', tone: 'dark', swatch: ['#1c1118', '#311d2a', '#ff6fb5'] },
  { id: 'crimson', name: 'Crimson', tone: 'dark', swatch: ['#1b1012', '#2f1b1f', '#ff4d6a'] },
  { id: 'sunset', name: 'Sunset', tone: 'dark', swatch: ['#1d1410', '#33241b', '#ff8a3d'] },
  { id: 'gold', name: 'Gold', tone: 'dark', swatch: ['#15120a', '#272114', '#f5c542'] },
  { id: 'coffee', name: 'Coffee', tone: 'dark', swatch: ['#17130f', '#2a221b', '#c8955c'] },
  { id: 'toxic', name: 'Toxic', tone: 'dark', swatch: ['#0d140d', '#1a271a', '#8cff3a'] },
  { id: 'deepsea', name: 'Deep sea', tone: 'dark', swatch: ['#07141a', '#12262f', '#22d3ee'] },
  { id: 'slate', name: 'Slate', tone: 'dark', swatch: ['#14171c', '#242a32', '#7aa2f7'] },
  { id: 'arctic', name: 'Arctic', tone: 'dark', swatch: ['#2b303b', '#3b4252', '#88c0d0'] },
  { id: 'light', name: 'Light', tone: 'light', swatch: ['#f6f5fb', '#ffffff', '#6d5df0'] },
  { id: 'sakura', name: 'Sakura', tone: 'light', swatch: ['#fbf1f4', '#f5e3ea', '#d6336c'] },
  { id: 'sky', name: 'Sky', tone: 'light', swatch: ['#eef5fb', '#e1ecf6', '#1f6fd1'] },
  { id: 'mint', name: 'Mint', tone: 'light', swatch: ['#eef8f3', '#dff0e7', '#0f8a5f'] },
  { id: 'sand', name: 'Sand', tone: 'light', swatch: ['#f7f2e9', '#efe6d7', '#b4621c'] },
  { id: 'lavender', name: 'Lavender', tone: 'light', swatch: ['#f4f1fc', '#e9e3f8', '#7c4ddb'] },
];

const ACCENTS = [
  { name: 'Violet', value: '' }, // the theme's own accent
  { name: 'Blue', value: '#3b82f6' },
  { name: 'Teal', value: '#0ea5a4' },
  { name: 'Green', value: '#2f9e5b' },
  { name: 'Orange', value: '#e0662a' },
  { name: 'Red', value: '#e03a4f' },
  { name: 'Pink', value: '#d9468f' },
];

// Hues offered for "Your color". null means "made from your username".
const MY_COLORS = [null, 0, 25, 45, 95, 150, 185, 210, 255, 285, 320];

function savedSetting(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function saveSetting(key, value) {
  try { localStorage.setItem(key, value); } catch {}
}

function applyLook() {
  const root = document.documentElement;
  const theme = THEMES.find((t) => t.id === savedSetting('fc-theme', 'midnight')) || THEMES[0];
  root.dataset.theme = theme.id;
  root.dataset.tone = theme.tone;
  // A chat with its own color wins over the app's accent.
  const accent = (typeof chatAccent === 'function' && chatAccent()) || savedSetting('fc-accent', '');
  if (accent) {
    root.style.setProperty('--accent', accent);
    // Dark text on bright colors, white on dark ones, so buttons stay readable.
    if (typeof readableOn === 'function' && /^#[0-9a-f]{6}$/i.test(accent)) root.style.setProperty('--on-accent', readableOn(accent));
  } else {
    root.style.removeProperty('--accent');
    root.style.removeProperty('--on-accent');
  }
  if (typeof bgThemeChanged === 'function') bgThemeChanged();
}
applyLook();

const TAB_TITLES = { profile: 'My profile', look: 'Appearance', chat: 'Chat', voice: 'Voice', privacy: 'Privacy' };
let settingsTab = 'profile';

// Only the open tab is filled in, so Settings stays light.
function showSettingsTab(tab) {
  if (settingsTab === 'voice' && tab !== 'voice') { stopListening(); stopMicMeter(); watchDevices(false); }
  if (settingsTab === 'look' && tab !== 'look') { stopBgPreview(); $('bg-list').innerHTML = ''; $('font-list').innerHTML = ''; }
  settingsTab = tab;
  document.querySelectorAll('.settings-nav [data-tab]').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === tab);
    b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  });
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== tab));
  $('settings-tab-title').textContent = TAB_TITLES[tab];
  if (tab === 'profile') {
    paintAvatar($('settings-avatar'), me.id);
    $('pic-remove').disabled = !avatarUrl[me.id];
    $('pic-status').textContent = '';
    renderMyColors();
    renderProfileTab();
  } else if (tab === 'look') {
    renderThemes();
    renderAccents();
    renderBackgrounds();
    renderLookTab();
  } else if (tab === 'chat') {
    renderChatTab();
  } else if (tab === 'voice') {
    openVoiceSettings();
    watchDevices(true);
  } else if (tab === 'privacy') {
    renderBlocked();
  }
  document.querySelector('.settings-body').scrollTop = 0;
}

document.querySelectorAll('.settings-nav [data-tab]').forEach((b) => b.addEventListener('click', () => showSettingsTab(b.dataset.tab)));

function openSettings(tab) {
  if (typeof closeProfile === 'function') closeProfile();
  $('settings').classList.remove('hidden');
  showSettingsTab(typeof tab === 'string' ? tab : settingsTab);
  $('settings-close').focus();
}

function closeSettings() {
  $('settings').classList.add('hidden');
  stopListening();
  stopMicMeter();
  watchDevices(false);
  stopBgPreview();
  $('bg-list').innerHTML = ''; // frees the preview pictures
  $('font-list').innerHTML = '';
  $('card-preview').innerHTML = '';
  trimMemory();
}

// ---------- Your color ----------
function renderMyColors() {
  const box = $('my-color');
  box.innerHTML = '';
  const current = colorOf[me.id] ?? null;
  MY_COLORS.forEach((hue) => {
    const b = document.createElement('button');
    b.className = 'swatch' + (hue === current ? ' on' : '');
    const shown = hue === null ? hueOf(myUsername) : hue;
    b.style.setProperty('--h', shown);
    if (hue === null) { b.classList.add('auto'); b.textContent = 'Auto'; }
    b.title = hue === null ? 'Automatic, based on your username' : 'Use this color';
    b.setAttribute('aria-pressed', String(hue === current));
    b.addEventListener('click', () => setMyColor(hue));
    box.appendChild(b);
  });
}

async function setMyColor(hue) {
  const before = colorOf[me.id] ?? null;
  colorOf[me.id] = hue;
  refreshPerson(me.id);
  paintAvatar($('settings-avatar'), me.id);
  renderMyColors();
  const { error } = await db.from('profiles').update({ color: hue }).eq('id', me.id);
  if (error) {
    console.error(error);
    colorOf[me.id] = before;
    refreshPerson(me.id);
    renderMyColors();
  }
}

// ---------- Theme and accent ----------
function renderThemes() {
  const box = $('theme-list');
  box.innerHTML = '';
  const current = savedSetting('fc-theme', 'midnight');
  THEMES.forEach((t, i) => {
    if (i === 0 || THEMES[i - 1].tone !== t.tone) {
      const h = document.createElement('span');
      h.className = 'theme-group';
      h.textContent = t.tone === 'light' ? 'Light' : 'Dark';
      box.appendChild(h);
    }
    const b = document.createElement('button');
    b.className = 'theme-card' + (t.id === current ? ' on' : '');
    b.setAttribute('aria-pressed', String(t.id === current));
    const preview = document.createElement('span');
    preview.className = 'theme-preview';
    t.swatch.forEach((c) => {
      const s = document.createElement('span');
      s.style.background = c;
      preview.appendChild(s);
    });
    const label = document.createElement('span');
    label.textContent = t.name;
    b.append(preview, label);
    b.addEventListener('click', () => { saveSetting('fc-theme', t.id); applyLook(); renderThemes(); });
    box.appendChild(b);
  });
}

function renderAccents() {
  const box = $('accent-list');
  box.innerHTML = '';
  const current = savedSetting('fc-accent', '');
  ACCENTS.forEach((a) => {
    const b = document.createElement('button');
    b.className = 'swatch accent' + (a.value === current ? ' on' : '');
    b.setAttribute('aria-pressed', String(a.value === current));
    b.title = a.name;
    b.setAttribute('aria-label', a.name);
    if (a.value) b.style.background = a.value;
    else b.classList.add('theme-accent');
    b.addEventListener('click', () => { saveSetting('fc-accent', a.value); applyLook(); renderAccents(); });
    box.appendChild(b);
  });
  // Any color you want
  const pick = document.createElement('input');
  pick.type = 'color';
  pick.className = 'swatch-input' + (current && !ACCENTS.some((a) => a.value === current) ? ' on' : '');
  pick.title = 'Pick any color';
  pick.setAttribute('aria-label', 'Pick any accent color');
  pick.value = current || '#8f7dff';
  pick.addEventListener('input', (e) => { saveSetting('fc-accent', e.target.value); applyLook(); });
  pick.addEventListener('change', renderAccents);
  box.appendChild(pick);
}

// ---------- Profile picture ----------
// Shrinks the picture to 256 x 256 before uploading, so it's small to store,
// quick to load and light on memory for everyone who sees it.
async function shrinkPicture(file) {
  const bitmap = await createImageBitmap(file);
  const size = 256;
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read that picture.'))), 'image/webp', 0.85));
}

async function uploadPicture(file) {
  const status = $('pic-status');
  if (!file) return;
  if (!/^image\//.test(file.type)) { status.textContent = 'Pick a picture file (PNG, JPG, WebP or GIF).'; return; }
  if (file.size > 20 * 1024 * 1024) { status.textContent = 'That picture is over 20 MB. Pick a smaller one.'; return; }
  status.textContent = 'Uploading...';
  $('pic-upload').disabled = true;
  try {
    const blob = await shrinkPicture(file);
    const path = `${me.id}/avatar.webp`;
    const { error } = await db.storage.from('avatars').upload(path, blob, {
      upsert: true, contentType: 'image/webp', cacheControl: '3600',
    });
    if (error) throw error;
    const { data } = db.storage.from('avatars').getPublicUrl(path);
    const url = `${data.publicUrl}?v=${Date.now()}`; // new address so everyone sees the new picture
    const { error: e2 } = await db.from('profiles').update({ avatar_url: url }).eq('id', me.id);
    if (e2) throw e2;
    avatarUrl[me.id] = url;
    refreshPerson(me.id);
    paintAvatar($('settings-avatar'), me.id);
    $('pic-remove').disabled = false;
    status.textContent = 'Picture updated.';
  } catch (e) {
    console.error(e);
    status.textContent = 'Upload failed: ' + (e.message || 'try again.');
  } finally {
    $('pic-upload').disabled = false;
    $('pic-file').value = '';
  }
}

async function removePicture() {
  const status = $('pic-status');
  status.textContent = 'Removing...';
  const { error } = await db.from('profiles').update({ avatar_url: null }).eq('id', me.id);
  if (error) { status.textContent = 'Could not remove it: ' + error.message; return; }
  db.storage.from('avatars').remove([`${me.id}/avatar.webp`]).then(() => {});
  avatarUrl[me.id] = null;
  refreshPerson(me.id);
  paintAvatar($('settings-avatar'), me.id);
  $('pic-remove').disabled = true;
  status.textContent = 'Picture removed.';
}

$('open-settings').addEventListener('click', openSettings);
$('settings-close').addEventListener('click', closeSettings);
$('settings').addEventListener('click', (e) => { if (e.target === $('settings')) closeSettings(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('settings').classList.contains('hidden')) closeSettings(); });
$('pic-upload').addEventListener('click', () => $('pic-file').click());
$('pic-file').addEventListener('change', (e) => uploadPicture(e.target.files[0]));
$('pic-remove').addEventListener('click', removePicture);

// ---------- Voice: microphone, speakers, volume, voice isolation ----------
// Saved on this computer. calls.js reads them when a call starts.
function voicePrefs() {
  return {
    mic: savedSetting('fc-mic', ''),          // '' means the Windows default
    speaker: savedSetting('fc-speaker', ''),
    volume: Number(savedSetting('fc-volume', '100')),
    iso: voiceMode(),
  };
}

let meterStream = null;
let meterCtx = null;
let meterFrame = 0;
let meterFilter = null;
let micListening = false;

const ISO_HELP = {
  off: 'No cleanup. Everything your mic picks up goes through.',
  basic: 'The noise cleanup built into Windows. Handles steady hum, not much else.',
  strong: 'An AI filter that keeps your voice and removes fans, typing, traffic and TV. Light on your computer.',
  max: 'A newer AI filter that removes even more noise, like loud keyboards and people talking nearby. Uses more of your computer.',
  best: 'Krisp, the noise cancellation Discord has used. The strongest option, and it runs in calls. If it can\'t start, Maximum takes over. The mic test here previews Maximum.',
};

async function openVoiceSettings() {
  const v = voicePrefs();
  $('output-volume').value = String(v.volume);
  $('output-volume-value').textContent = v.volume + '%';
  $('iso-select').value = v.iso;
  $('iso-help').textContent = ISO_HELP[v.iso];
  $('voice-status').textContent = '';
  await startMicMeter();   // also unlocks the real device names
  await fillDeviceLists();
}

async function fillDeviceLists() {
  let devices = [];
  try { devices = await navigator.mediaDevices.enumerateDevices(); } catch {}
  const v = voicePrefs();
  // Windows lists "default" and "communications" as extra copies; our "Default" option covers them.
  const real = (kind) => devices.filter((d) => d.kind === kind && d.deviceId && !['default', 'communications'].includes(d.deviceId));

  const fill = (select, list, saved, noun) => {
    select.innerHTML = '';
    const def = document.createElement('option');
    def.value = '';
    def.textContent = 'Windows default';
    select.appendChild(def);
    list.forEach((d, i) => {
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || `${noun} ${i + 1}`;
      select.appendChild(o);
    });
    // If the saved device is unplugged, show default (but keep the choice for when it's back).
    select.value = list.some((d) => d.deviceId === saved) ? saved : '';
  };

  fill($('mic-select'), real('audioinput'), v.mic, 'Microphone');
  const outs = real('audiooutput');
  const canPickSpeaker = typeof HTMLMediaElement.prototype.setSinkId === 'function';
  fill($('speaker-select'), canPickSpeaker ? outs : [], v.speaker, 'Speakers');
  $('speaker-select').disabled = !canPickSpeaker;
}

function micConstraints(v) {
  return { ...voiceConstraints(v.iso), deviceId: v.mic ? { exact: v.mic } : undefined };
}

// The bar under the microphone menu moves when you talk.
async function startMicMeter() {
  stopMicMeter();
  const v = voicePrefs();
  const bar = $('mic-meter');
  try {
    try {
      meterStream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(v) });
    } catch (e) {
      if (e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError') throw e;
      meterStream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints({ ...v, mic: '' }) });
      $('voice-status').textContent = 'Your chosen microphone isn\'t plugged in, so the default one is being used.';
    }
  } catch (e) {
    $('voice-status').textContent = e.name === 'NotAllowedError'
      ? 'Microphone is blocked. In Windows Settings, go to Privacy & security, then Microphone, and allow desktop apps.'
      : 'No microphone found.';
    bar.style.width = '0%';
    return;
  }
  // The meter (and Hear yourself) go through the same filter your friends hear.
  const ctx = new AudioContext({ sampleRate: 48000 });
  meterCtx = ctx;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  let out = ctx.createMediaStreamSource(meterStream);
  if (v.iso === 'strong' || v.iso === 'max' || v.iso === 'best') {
    try {
      const [first, last, node] = await makeVoiceChain(ctx, v.iso);
      if (meterCtx !== ctx) { node.destroy && node.destroy(); return; }
      meterFilter = node;
      out.connect(first);
      out = last;
    } catch (e) {
      console.error(e);
      $('voice-status').textContent = "Voice isolation couldn't start on this computer. Try Basic.";
    }
  }
  out.connect(analyser);
  if (micListening) {
    try { if (v.speaker && ctx.setSinkId) await ctx.setSinkId(v.speaker); } catch {}
    out.connect(ctx.destination);
  }
  const data = new Float32Array(analyser.fftSize);
  const tick = () => {
    analyser.getFloatTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const level = Math.min(1, Math.sqrt(sum / data.length) * 4);
    bar.style.width = Math.round(level * 100) + '%';
    bar.classList.toggle('loud', level > 0.85);
    meterFrame = requestAnimationFrame(tick);
  };
  tick();
}

function stopMicMeter() {
  cancelAnimationFrame(meterFrame);
  if (meterStream) { meterStream.getTracks().forEach((t) => t.stop()); meterStream = null; }
  if (meterFilter) { try { meterFilter.destroy && meterFilter.destroy(); } catch {} meterFilter = null; }
  if (meterCtx) { meterCtx.close().catch(() => {}); meterCtx = null; }
  const bar = $('mic-meter');
  if (bar) bar.style.width = '0%';
}

// A short two-note chime through the chosen speakers at the chosen volume.
async function playTestSound() {
  const v = voicePrefs();
  const ctx = new AudioContext();
  try { if (v.speaker && ctx.setSinkId) await ctx.setSinkId(v.speaker); } catch {}
  const now = ctx.currentTime;
  [[660, 0], [880, 0.18]].forEach(([freq, at]) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, now + at);
    g.gain.exponentialRampToValueAtTime(0.3 * (v.volume / 100) + 0.0001, now + at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.35);
    o.connect(g).connect(ctx.destination);
    o.start(now + at);
    o.stop(now + at + 0.4);
  });
  setTimeout(() => ctx.close().catch(() => {}), 900);
}

// Changes take effect right away, even in the middle of a call.
$('mic-select').addEventListener('change', async (e) => {
  saveSetting('fc-mic', e.target.value);
  $('voice-status').textContent = '';
  startMicMeter();
  if (room) {
    try { await room.switchActiveDevice('audioinput', e.target.value || 'default'); }
    catch (err) { console.error(err); }
  }
});

$('speaker-select').addEventListener('change', async (e) => {
  saveSetting('fc-speaker', e.target.value);
  if (room) {
    try { await room.switchActiveDevice('audiooutput', e.target.value || 'default'); }
    catch (err) { console.error(err); }
  }
});

$('output-volume').addEventListener('input', (e) => {
  const vol = Number(e.target.value);
  saveSetting('fc-volume', String(vol));
  $('output-volume-value').textContent = vol + '%';
  applyCallVolume();
});

$('iso-select').addEventListener('change', async (e) => {
  const mode = e.target.value;
  saveSetting('fc-voice-iso', mode);
  $('iso-help').textContent = ISO_HELP[mode];
  $('voice-status').textContent = '';
  startMicMeter();
  if (room) {
    const pub = room.localParticipant.getTrackPublication(LivekitClient.Track.Source.Microphone);
    if (pub && pub.track) {
      try {
        if (pub.track.getProcessor && pub.track.getProcessor()) await pub.track.stopProcessor();
        await pub.track.restartTrack(voiceConstraints(mode, voicePrefs().mic));
      } catch (err) { console.error(err); }
      await applyVoiceFilter(room);
    }
  }
});

function stopListening() {
  micListening = false;
  const b = $('mic-listen');
  b.setAttribute('aria-pressed', 'false');
  b.textContent = 'Hear yourself';
}

// Play your own mic back to you, through the filter, so you can hear the difference.
// Use headphones, or it will echo.
$('mic-listen').addEventListener('click', (e) => {
  micListening = !micListening;
  e.currentTarget.setAttribute('aria-pressed', String(micListening));
  e.currentTarget.textContent = micListening ? 'Stop hearing yourself' : 'Hear yourself';
  if (micListening) $('voice-status').textContent = 'Wear headphones so it doesn\'t echo.';
  else $('voice-status').textContent = '';
  startMicMeter();
});

$('speaker-test').addEventListener('click', playTestSound);

// Refresh the lists when a headset is plugged in or unplugged. Only listened for
// while the Voice tab is open: listening starts Windows' audio helper, which
// costs about 20 MB, so it isn't started until it's needed.
function watchDevices(on) {
  if (navigator.mediaDevices) navigator.mediaDevices.ondevicechange = on ? () => fillDeviceLists() : null;
}

// ---------- Background ----------
let bgHover = { frame: 0, prev: null, canvas: null };

function stopBgPreview() {
  cancelAnimationFrame(bgHover.frame);
  bgHover = { frame: 0, prev: null, canvas: null };
}

// Plays a scene's little preview while you hover its card.
function playBgPreview(id, canvas) {
  stopBgPreview();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const prev = bgPreview(id, canvas);
  if (!prev) return;
  bgHover = { frame: 0, prev, canvas };
  let last = 0;
  const tick = (now) => {
    bgHover.frame = requestAnimationFrame(tick);
    if (last && now - last < 33) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 30;
    last = now;
    prev.t += dt;
    prev.scene.draw(prev.ctx, canvas.width, canvas.height, prev.t, dt);
  };
  bgHover.frame = requestAnimationFrame(tick);
}

function renderBackgrounds() {
  stopBgPreview();
  const p = bgPrefs();
  // Settings shows the app's own background, not a chat's.
  p.pick = savedSetting('fc-bg', 'none');
  try { p.custom = JSON.parse(savedSetting('fc-bg-custom', 'null')); } catch { p.custom = null; }
  const box = $('bg-list');
  box.innerHTML = '';
  const card = (id, label, makeArt, onClick) => {
    const b = document.createElement('button');
    b.className = 'bg-card' + (p.pick === id ? ' on' : '');
    b.setAttribute('aria-pressed', String(p.pick === id));
    const art = document.createElement('span');
    art.className = 'bg-art';
    makeArt(art);
    const name = document.createElement('span');
    name.textContent = label;
    b.append(art, name);
    b.addEventListener('click', onClick);
    box.appendChild(b);
    return b;
  };
  const choose = (id) => { saveSetting('fc-bg', id); bgStart(); renderBackgrounds(); };

  card('none', 'None', (art) => art.classList.add('bg-none'), () => choose('none'));

  Object.entries(SCENES).forEach(([id, sc]) => {
    let cv;
    const b = card(id, sc.name, (art) => {
      cv = document.createElement('canvas');
      cv.width = 160;
      cv.height = 90;
      art.appendChild(cv);
      bgPreview(id, cv);
    }, () => choose(id));
    b.addEventListener('mouseenter', () => playBgPreview(id, cv));
    b.addEventListener('focus', () => playBgPreview(id, cv));
    b.addEventListener('mouseleave', stopBgPreview);
    b.addEventListener('blur', stopBgPreview);
  });

  Object.entries(GRADIENTS).forEach(([gid, g]) => {
    card('grad:' + gid, g.name, (art) => { art.style.background = g.css; }, () => choose('grad:' + gid));
  });
  const mine = /^grad:#/.test(p.pick) && savedSetting('fc-bg', '') === p.pick;
  card(mine ? p.pick : 'grad:mine', 'Your gradient', (art) => {
    art.style.background = `linear-gradient(160deg, ${$('bg-g1').value}, ${$('bg-g2').value})`;
  }, () => choose(`grad:${$('bg-g1').value},${$('bg-g2').value}`));

  // Live wallpapers you downloaded
  Object.entries(typeof wallMeta === 'function' ? wallMeta() : {}).forEach(([name, m]) => {
    const c = card('lib:' + name, m.title, (art) => {
      const img = document.createElement('img');
      img.src = m.thumb || '';
      img.alt = '';
      art.appendChild(img);
    }, () => choose('lib:' + name));
    c.title = `${m.title}, by ${m.author} on Pixabay`;
  });

  const own = card('custom', p.custom ? 'Your own' : 'Your own...', (art) => {
    if (p.custom && p.custom.kind === 'image') {
      const img = document.createElement('img');
      img.src = p.custom.url;
      img.alt = '';
      art.appendChild(img);
    } else if (p.custom && p.custom.kind === 'video') {
      const v = document.createElement('video');
      v.src = p.custom.url;
      v.muted = true;
      v.preload = 'metadata';
      art.appendChild(v);
    } else {
      art.classList.add('bg-add');
      art.appendChild(iconEl('i-upload'));
    }
  }, () => (p.custom ? choose('custom') : pickOwnBackground()));
  own.title = 'Use a picture, GIF or video from your computer';

  // Change or remove your own file
  const actions = $('bg-status');
  actions.innerHTML = '';
  if (p.custom) {
    const t = document.createElement('span');
    t.textContent = `Your own: ${p.custom.name || 'file'} `;
    const change = document.createElement('button');
    change.className = 'link';
    change.textContent = 'Change file';
    change.addEventListener('click', pickOwnBackground);
    const remove = document.createElement('button');
    remove.className = 'link';
    remove.textContent = 'Remove';
    remove.addEventListener('click', async () => {
      if (window.wallpaper) await window.wallpaper.clear();
      saveSetting('fc-bg-custom', 'null');
      if (bgPrefs().pick === 'custom') saveSetting('fc-bg', 'none');
      bgStart();
      renderBackgrounds();
    });
    actions.append(t, change, remove);
  }

  const g = savedSetting('fc-bg', '').match(/^grad:(#[0-9a-f]{6}),(#[0-9a-f]{6})$/i);
  if (g) { $('bg-g1').value = g[1]; $('bg-g2').value = g[2]; }
  $('bg-dim-range').value = String(p.dim);
  $('bg-dim-value').textContent = p.dim + '%';
  $('bg-speed-range').value = String(p.speed);
  $('bg-speed-value').textContent = p.speed + '%';
  $('bg-pause').checked = p.pauseAway;
}

async function pickOwnBackground() {
  if (!window.wallpaper) { $('bg-status').textContent = 'Your own background needs the desktop app.'; return; }
  $('bg-status').textContent = 'Copying your file...';
  const res = await window.wallpaper.pick();
  if (res.canceled) { renderBackgrounds(); return; }
  if (res.error) { renderBackgrounds(); $('bg-status').textContent = res.error; return; }
  saveSetting('fc-bg-custom', JSON.stringify({ url: res.url, kind: res.kind, name: res.name }));
  saveSetting('fc-bg', 'custom');
  bgStart();
  renderBackgrounds();
}

$('bg-dim-range').addEventListener('input', (e) => {
  saveSetting('fc-bg-dim', e.target.value);
  $('bg-dim-value').textContent = e.target.value + '%';
  $('bg-dim').style.opacity = String(Number(e.target.value) / 100);
});
$('bg-speed-range').addEventListener('input', (e) => {
  saveSetting('fc-bg-speed', e.target.value);
  $('bg-speed-value').textContent = e.target.value + '%';
  if (bgVideo) bgVideo.playbackRate = Number(e.target.value) / 100;
});
$('bg-pause').addEventListener('change', (e) => {
  saveSetting('fc-bg-pause', e.target.checked ? 'on' : 'off');
  bgUpdatePaused();
});

['bg-g1', 'bg-g2'].forEach((id) => $(id).addEventListener('input', () => {
  saveSetting('fc-bg', `grad:${$('bg-g1').value},${$('bg-g2').value}`);
  bgStart();
}));
['bg-g1', 'bg-g2'].forEach((id) => $(id).addEventListener('change', renderBackgrounds));
